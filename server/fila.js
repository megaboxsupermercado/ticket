const { pool, TZ, novaChave } = require('./db');

// Quantas normais são chamadas antes de uma preferencial (alternância 2:1).
const NORMAIS_POR_PREFERENCIAL = Number(process.env.NORMAIS_POR_PREFERENCIAL || 2);

const HOJE = `(now() AT TIME ZONE '${TZ}')::date`;

function codigo(tipo, numero) {
  return tipo + String(numero).padStart(3, '0');
}

async function transacao(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

// ---------- Lojas ----------
// Aceita a chave com espaços nas pontas e maiúsculas/minúsculas trocadas (teclados de TV e celular
// costumam pôr maiúscula na primeira letra). Se duas chaves só diferirem nisso, vale a idêntica.
async function lojaPorChave(chave) {
  const c = String(chave || '').trim();
  if (!c) return null;
  const { rows } = await pool.query(
    `SELECT id, nome, video_id, video_apos_seg, video_som FROM lojas
      WHERE lower(chave) = lower($1) ORDER BY (chave = $1) DESC, id LIMIT 1`, [c]
  );
  return rows[0] || null;
}

async function listarLojas() {
  const { rows } = await pool.query('SELECT id, nome, chave, video_id, video_apos_seg, video_som FROM lojas ORDER BY id');
  return rows;
}

async function criarLoja(nome) {
  const { rows } = await pool.query('INSERT INTO lojas (nome, chave) VALUES ($1, $2) RETURNING id, nome, chave', [
    nome, novaChave(),
  ]);
  return rows[0];
}

async function atualizarLoja(id, { nome, chave, video_id, video_apos_seg, video_som }) {
  const { rows } = await pool.query(
    `UPDATE lojas SET nome = COALESCE($2, nome), chave = COALESCE($3, chave),
            video_id = CASE WHEN $4::boolean THEN $5::int ELSE video_id END,
            video_apos_seg = COALESCE($6, video_apos_seg),
            video_som = COALESCE($7, video_som)
      WHERE id = $1 RETURNING id, nome, chave, video_id, video_apos_seg, video_som`,
    [
      id, nome || null, chave || null,
      video_id !== undefined, video_id || null,
      Number.isInteger(video_apos_seg) ? Math.min(Math.max(video_apos_seg, 15), 3600) : null,
      typeof video_som === 'boolean' ? video_som : null,
    ]
  );
  return rows[0] || null;
}

// ---------- Vídeos institucionais ----------
async function salvarVideo(nome, tipo, buf) {
  const { rows } = await pool.query(
    'INSERT INTO videos (nome, tipo, tamanho, dados) VALUES ($1, $2, $3, $4) RETURNING id, nome, tamanho',
    [nome, tipo, buf.length, buf]
  );
  return rows[0];
}

async function listarVideos() {
  const { rows } = await pool.query('SELECT id, nome, tipo, tamanho, criado_em FROM videos ORDER BY id DESC');
  return rows;
}

async function apagarVideo(id) {
  await pool.query('DELETE FROM videos WHERE id = $1', [id]);
}

async function infoVideo(id) {
  const { rows } = await pool.query('SELECT tipo, tamanho FROM videos WHERE id = $1', [id]);
  return rows[0] || null;
}

// Lê só o trecho pedido (inicio e fim inclusivos), para o vídeo tocar sem baixar tudo de uma vez.
async function trechoVideo(id, inicio, fim) {
  const { rows } = await pool.query('SELECT substring(dados FROM $2 FOR $3) AS parte FROM videos WHERE id = $1', [
    id, inicio + 1, fim - inicio + 1,
  ]);
  return rows[0] ? rows[0].parte : null;
}

// ---------- Operadores ----------
const CAMPOS_OP = `o.id, o.loja_id, o.nome, o.codigo, o.ativo, o.foto_versao, (o.foto IS NOT NULL) AS tem_foto`;

async function listarOperadores(lojaId) {
  const { rows } = await pool.query(
    `SELECT ${CAMPOS_OP}, l.nome AS loja FROM operadores o JOIN lojas l ON l.id = o.loja_id
      WHERE o.ativo AND ($1::int IS NULL OR o.loja_id = $1) ORDER BY l.id, o.nome`,
    [lojaId || null]
  );
  return rows;
}

function lerFoto(dataUrl) {
  if (!dataUrl) return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw Object.assign(new Error('Foto inválida'), { status: 400 });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1024 * 1024) throw Object.assign(new Error('Foto muito grande'), { status: 400 });
  return { tipo: m[1], buf };
}

function validarOperador({ nome, codigo }) {
  if (!nome || !String(nome).trim()) throw Object.assign(new Error('Informe o nome.'), { status: 400 });
  if (!/^[0-9]{3}$/.test(String(codigo || ''))) {
    throw Object.assign(new Error('O código precisa ter 3 números.'), { status: 400 });
  }
}

function erroCodigoRepetido(e) {
  if (e.code === '23505') return Object.assign(new Error('Já existe um operador com esse código nesta loja.'), { status: 400 });
  return e;
}

async function criarOperador(d) {
  validarOperador(d);
  const foto = lerFoto(d.foto);
  try {
    const { rows } = await pool.query(
      `INSERT INTO operadores (loja_id, nome, codigo, foto, foto_tipo, foto_versao)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [d.loja_id, String(d.nome).trim().slice(0, 40), d.codigo, foto && foto.buf, foto && foto.tipo, foto ? 1 : 0]
    );
    return rows[0];
  } catch (e) {
    throw erroCodigoRepetido(e);
  }
}

async function atualizarOperador(id, d) {
  validarOperador(d);
  const foto = lerFoto(d.foto);
  try {
    const { rows } = await pool.query(
      `UPDATE operadores SET nome = $2, codigo = $3, loja_id = COALESCE($4, loja_id),
              foto = CASE WHEN $5::bytea IS NULL THEN foto ELSE $5 END,
              foto_tipo = COALESCE($6, foto_tipo),
              foto_versao = foto_versao + CASE WHEN $5::bytea IS NULL THEN 0 ELSE 1 END
        WHERE id = $1 AND ativo RETURNING id`,
      [id, String(d.nome).trim().slice(0, 40), d.codigo, d.loja_id || null, foto && foto.buf, foto && foto.tipo]
    );
    return rows[0] || null;
  } catch (e) {
    throw erroCodigoRepetido(e);
  }
}

// O histórico de atendimentos continua apontando para o operador; ele só some das listas.
async function desativarOperador(id) {
  await pool.query('UPDATE operadores SET ativo = false WHERE id = $1', [id]);
}

async function fotoOperador(id) {
  const { rows } = await pool.query('SELECT foto, foto_tipo FROM operadores WHERE id = $1', [id]);
  return rows[0] && rows[0].foto ? rows[0] : null;
}

async function operadorPorCodigo(lojaId, cod) {
  if (!/^[0-9]{3}$/.test(String(cod || ''))) return null;
  const { rows } = await pool.query(
    'SELECT id, nome FROM operadores WHERE loja_id = $1 AND codigo = $2 AND ativo',
    [lojaId, String(cod)]
  );
  return rows[0] || null;
}

// ---------- Fila ----------
async function emitir(lojaId, tipo) {
  if (!['N', 'P'].includes(tipo)) throw Object.assign(new Error('tipo inválido'), { status: 400 });
  return transacao(async (c) => {
    // Trava por loja+dia+tipo para que dois toques simultâneos não gerem o mesmo número.
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1::text || ${HOJE}::text || $2))`, [lojaId, tipo]);
    const { rows } = await c.query(
      `SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM senhas WHERE loja_id = $1 AND dia = ${HOJE} AND tipo = $2`,
      [lojaId, tipo]
    );
    const n = rows[0].n;
    const ins = await c.query(
      `INSERT INTO senhas (loja_id, dia, tipo, numero, codigo) VALUES ($1, ${HOJE}, $2, $3, $4) RETURNING *`,
      [lojaId, tipo, n, codigo(tipo, n)]
    );
    return ins.rows[0];
  });
}

async function contagem(lojaId, c = pool) {
  const { rows } = await c.query(
    `SELECT tipo, COUNT(*)::int AS n FROM senhas
      WHERE loja_id = $1 AND dia = ${HOJE} AND status = 'aguardando' GROUP BY tipo`,
    [lojaId]
  );
  const espera = { N: 0, P: 0 };
  rows.forEach((r) => (espera[r.tipo] = r.n));
  return espera;
}

async function chamarProxima(lojaId, operador) {
  return transacao(async (c) => {
    // Chamar a próxima encerra o atendimento atual do operador, caso ele não tenha finalizado.
    await c.query(
      `UPDATE senhas SET status = 'finalizada', finalizada_em = now()
        WHERE loja_id = $1 AND status = 'chamada' AND operador_id = $2`,
      [lojaId, operador.id]
    );

    await c.query(`INSERT INTO estado_fila (loja_id, dia) VALUES ($1, ${HOJE}) ON CONFLICT DO NOTHING`, [lojaId]);
    const est = await c.query(
      `SELECT normais_seguidas FROM estado_fila WHERE loja_id = $1 AND dia = ${HOJE} FOR UPDATE`,
      [lojaId]
    );
    const seguidas = est.rows[0].normais_seguidas;
    const espera = await contagem(lojaId, c);

    let tipo = null;
    if (espera.P > 0 && (seguidas >= NORMAIS_POR_PREFERENCIAL || espera.N === 0)) tipo = 'P';
    else if (espera.N > 0) tipo = 'N';
    else if (espera.P > 0) tipo = 'P';
    if (!tipo) return null;

    const prox = await c.query(
      `SELECT id FROM senhas WHERE loja_id = $1 AND dia = ${HOJE} AND status = 'aguardando' AND tipo = $2
        ORDER BY numero LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [lojaId, tipo]
    );
    if (!prox.rows.length) return null;

    const upd = await c.query(
      `UPDATE senhas SET status = 'chamada', chamada_em = now(), operador_id = $2, operador = $3, chamadas = 1
        WHERE id = $1 RETURNING *`,
      [prox.rows[0].id, operador.id, operador.nome]
    );
    await c.query(`UPDATE estado_fila SET normais_seguidas = $2 WHERE loja_id = $1 AND dia = ${HOJE}`, [
      lojaId, tipo === 'N' ? seguidas + 1 : 0,
    ]);
    return upd.rows[0];
  });
}

async function mudar(lojaId, id, sql) {
  const { rows } = await pool.query(
    `UPDATE senhas SET ${sql} WHERE id = $1 AND loja_id = $2 AND status = 'chamada' RETURNING *`,
    [id, lojaId]
  );
  return rows[0] || null;
}
const repetir = (lojaId, id) => mudar(lojaId, id, 'chamadas = chamadas + 1');
const finalizar = (lojaId, id) => mudar(lojaId, id, "status = 'finalizada', finalizada_em = now()");
const ausente = (lojaId, id) => mudar(lojaId, id, "status = 'ausente'");

// Senhas de dias anteriores que ficaram esperando viram desistência.
async function fecharDiasAnteriores() {
  await pool.query(`UPDATE senhas SET status = 'desistencia' WHERE dia < ${HOJE} AND status = 'aguardando'`);
  await pool.query(`UPDATE senhas SET status = 'finalizada' WHERE dia < ${HOJE} AND status = 'chamada'`);
}

const CAMPOS_CHAMADA = `s.id, s.codigo, s.tipo, s.numero, s.status, s.chamada_em, s.emitida_em, s.chamadas,
  s.operador_id, COALESCE(o.nome, s.operador) AS operador, (o.foto IS NOT NULL) AS tem_foto, o.foto_versao`;

async function estadoPainel(lojaId) {
  const { rows } = await pool.query(
    `SELECT ${CAMPOS_CHAMADA} FROM senhas s LEFT JOIN operadores o ON o.id = s.operador_id
      WHERE s.loja_id = $1 AND s.dia = ${HOJE} AND s.chamada_em IS NOT NULL
      ORDER BY s.chamada_em DESC LIMIT 5`,
    [lojaId]
  );
  return { loja_id: lojaId, atual: rows[0] || null, anteriores: rows.slice(1), espera: await contagem(lojaId) };
}

async function estadoBalcao(lojaId) {
  const { rows } = await pool.query(
    `SELECT ${CAMPOS_CHAMADA} FROM senhas s LEFT JOIN operadores o ON o.id = s.operador_id
      WHERE s.loja_id = $1 AND s.status = 'chamada' ORDER BY s.chamada_em`,
    [lojaId]
  );
  return { loja_id: lojaId, atendendo: rows, espera: await contagem(lojaId) };
}

// Resumo de hoje de todas as lojas, para o painel do dono.
async function aoVivo() {
  const { rows } = await pool.query(
    `SELECT l.id, l.nome,
       COUNT(s.id) FILTER (WHERE s.status = 'aguardando' AND s.tipo = 'N')::int AS espera_n,
       COUNT(s.id) FILTER (WHERE s.status = 'aguardando' AND s.tipo = 'P')::int AS espera_p,
       COUNT(s.id) FILTER (WHERE s.status = 'finalizada')::int AS atendidas,
       COUNT(s.id)::int AS emitidas,
       ROUND(AVG(EXTRACT(EPOCH FROM (s.chamada_em - s.emitida_em))))::int AS espera_media,
       ROUND(EXTRACT(EPOCH FROM (now() - MIN(s.emitida_em) FILTER (WHERE s.status = 'aguardando'))))::int AS espera_atual_max
     FROM lojas l LEFT JOIN senhas s ON s.loja_id = l.id AND s.dia = ${HOJE}
     GROUP BY l.id ORDER BY l.id`
  );
  const atend = await pool.query(
    `SELECT s.loja_id, ${CAMPOS_CHAMADA} FROM senhas s LEFT JOIN operadores o ON o.id = s.operador_id
      WHERE s.status = 'chamada' ORDER BY s.chamada_em`
  );
  return rows.map((l) => ({ ...l, atendendo: atend.rows.filter((a) => a.loja_id === l.id) }));
}

// ---------- Relatórios ----------
const ESPERA = `EXTRACT(EPOCH FROM (s.chamada_em - s.emitida_em))`;
const ATEND = `EXTRACT(EPOCH FROM (s.finalizada_em - s.chamada_em))`;
const MEDIDAS = `
  COUNT(*)::int                                              AS emitidas,
  COUNT(*) FILTER (WHERE s.status = 'finalizada')::int       AS atendidas,
  COUNT(*) FILTER (WHERE s.status = 'ausente')::int          AS ausentes,
  COUNT(*) FILTER (WHERE s.status = 'desistencia')::int      AS desistencias,
  ROUND(AVG(${ESPERA}))::int                                 AS espera_media,
  ROUND(MAX(${ESPERA}))::int                                 AS espera_max,
  ROUND(AVG(${ESPERA}) FILTER (WHERE s.tipo = 'N'))::int     AS espera_media_n,
  ROUND(AVG(${ESPERA}) FILTER (WHERE s.tipo = 'P'))::int     AS espera_media_p,
  ROUND(AVG(${ATEND}) FILTER (WHERE s.status = 'finalizada'))::int AS atendimento_medio`;

async function relatorio(lojaId, de, ate) {
  const p = [de, ate, lojaId || null];
  const filtro = `s.dia BETWEEN $1 AND $2 AND ($3::int IS NULL OR s.loja_id = $3)`;

  const [resumo, porDia, porHora, porOperador, porLoja] = await Promise.all([
    pool.query(`SELECT ${MEDIDAS} FROM senhas s WHERE ${filtro}`, p),
    pool.query(
      `SELECT to_char(s.dia, 'YYYY-MM-DD') AS dia, ${MEDIDAS}
         FROM senhas s WHERE ${filtro} GROUP BY s.dia ORDER BY s.dia`, p),
    pool.query(
      `SELECT EXTRACT(HOUR FROM s.emitida_em AT TIME ZONE '${TZ}')::int AS hora, ${MEDIDAS}
         FROM senhas s WHERE ${filtro} GROUP BY hora ORDER BY hora`, p),
    pool.query(
      `SELECT s.operador_id, COALESCE(o.nome, s.operador) AS operador, l.nome AS loja,
              (o.foto IS NOT NULL) AS tem_foto, o.foto_versao, ${MEDIDAS}
         FROM senhas s JOIN lojas l ON l.id = s.loja_id LEFT JOIN operadores o ON o.id = s.operador_id
        WHERE ${filtro} AND s.chamada_em IS NOT NULL
        GROUP BY s.operador_id, COALESCE(o.nome, s.operador), l.id, l.nome, o.foto, o.foto_versao
        ORDER BY atendidas DESC`, p),
    pool.query(
      `SELECT l.id, l.nome, ${MEDIDAS}
         FROM senhas s JOIN lojas l ON l.id = s.loja_id
        WHERE ${filtro} GROUP BY l.id ORDER BY l.id`, p),
  ]);

  return {
    resumo: resumo.rows[0],
    porDia: porDia.rows,
    porHora: porHora.rows,
    porOperador: porOperador.rows,
    porLoja: porLoja.rows,
  };
}

async function listaSenhas(lojaId, de, ate) {
  const { rows } = await pool.query(
    `SELECT l.nome AS loja, to_char(s.dia, 'DD/MM/YYYY') AS dia, s.codigo, s.tipo, s.status,
            COALESCE(o.nome, s.operador) AS operador,
            to_char(s.emitida_em AT TIME ZONE '${TZ}', 'HH24:MI:SS') AS emitida,
            to_char(s.chamada_em AT TIME ZONE '${TZ}', 'HH24:MI:SS') AS chamada,
            to_char(s.finalizada_em AT TIME ZONE '${TZ}', 'HH24:MI:SS') AS finalizada,
            ROUND(${ESPERA})::int AS espera_seg,
            ROUND(${ATEND})::int AS atendimento_seg
       FROM senhas s JOIN lojas l ON l.id = s.loja_id LEFT JOIN operadores o ON o.id = s.operador_id
      WHERE s.dia BETWEEN $1 AND $2 AND ($3::int IS NULL OR s.loja_id = $3)
      ORDER BY l.id, s.emitida_em`,
    [de, ate, lojaId || null]
  );
  return rows;
}

module.exports = {
  codigo, lojaPorChave, listarLojas, criarLoja, atualizarLoja,
  salvarVideo, listarVideos, apagarVideo, infoVideo, trechoVideo,
  listarOperadores, criarOperador, atualizarOperador, desativarOperador, fotoOperador, operadorPorCodigo,
  emitir, chamarProxima, repetir, finalizar, ausente, fecharDiasAnteriores,
  estadoPainel, estadoBalcao, aoVivo, relatorio, listaSenhas,
};
