// Fila de senhas: emitir, chamar a próxima, repetir, finalizar e o estado mostrado nas telas.
const config = require('../config');
const { pool, transacao, HOJE } = require('../db/conexao');
const { erro } = require('../util/erros');

// N + número com 3 dígitos: N001, P012...
function codigo(tipo, numero) {
  return tipo + String(numero).padStart(3, '0');
}

async function emitir(lojaId, tipo) {
  if (!['N', 'P'].includes(tipo)) throw erro(400, 'tipo inválido');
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

    // Trava a fila da loja para dois balcões não decidirem ao mesmo tempo.
    await c.query(`INSERT INTO estado_fila (loja_id, dia) VALUES ($1, ${HOJE}) ON CONFLICT DO NOTHING`, [lojaId]);
    await c.query(`SELECT 1 FROM estado_fila WHERE loja_id = $1 AND dia = ${HOJE} FOR UPDATE`, [lojaId]);
    const espera = await contagem(lojaId, c);

    // A preferencial só ganha a vez depois de X normais chamadas enquanto ela já esperava
    // (contando a partir da última preferencial chamada, se ela for mais recente).
    let tipo = null;
    if (espera.P > 0 && espera.N > 0) {
      const { rows } = await c.query(
        `WITH ref AS (
           SELECT GREATEST(
             (SELECT MIN(emitida_em) FROM senhas
               WHERE loja_id = $1 AND dia = ${HOJE} AND tipo = 'P' AND status = 'aguardando'),
             (SELECT MAX(chamada_em) FROM senhas
               WHERE loja_id = $1 AND dia = ${HOJE} AND tipo = 'P' AND chamada_em IS NOT NULL)
           ) AS desde
         )
         SELECT COUNT(*)::int AS n FROM senhas, ref
          WHERE loja_id = $1 AND dia = ${HOJE} AND tipo = 'N' AND chamada_em > ref.desde`,
        [lojaId]
      );
      tipo = rows[0].n >= config.normaisPorPreferencial ? 'P' : 'N';
    } else if (espera.N > 0) tipo = 'N';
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

// Tira da fila de hoje (e dos relatórios) as senhas que ficaram paradas antes da senha normal
// escolhida, para o balcão continuar a partir dela (ex.: o tablet do balcão travou e a fila
// acumulou senhas de clientes que já foram embora). Apaga só senhas ainda aguardando:
// normais com número menor e preferenciais emitidas antes dela (todas, se ela ainda não saiu).
async function pularFilaAte(lojaId, numero) {
  return transacao(async (c) => {
    await c.query(`INSERT INTO estado_fila (loja_id, dia) VALUES ($1, ${HOJE}) ON CONFLICT DO NOTHING`, [lojaId]);
    await c.query(`SELECT 1 FROM estado_fila WHERE loja_id = $1 AND dia = ${HOJE} FOR UPDATE`, [lojaId]);
    const { rows } = await c.query(
      `DELETE FROM senhas s
        WHERE s.loja_id = $1 AND s.dia = ${HOJE} AND s.status = 'aguardando'
          AND ((s.tipo = 'N' AND s.numero < $2)
            OR (s.tipo = 'P' AND s.emitida_em < COALESCE(
                 (SELECT emitida_em FROM senhas WHERE loja_id = $1 AND dia = ${HOJE} AND tipo = 'N' AND numero = $2),
                 'infinity'::timestamptz)))
        RETURNING s.tipo`,
      [lojaId, numero]
    );
    return { normais: rows.filter((r) => r.tipo === 'N').length, preferenciais: rows.filter((r) => r.tipo === 'P').length };
  });
}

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
       MIN(s.numero) FILTER (WHERE s.status = 'aguardando' AND s.tipo = 'N') AS primeira_n,
       MAX(s.numero) FILTER (WHERE s.tipo = 'N') AS ultima_n,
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

module.exports = {
  codigo, emitir, contagem, chamarProxima, repetir, finalizar, ausente, pularFilaAte, fecharDiasAnteriores,
  estadoPainel, estadoBalcao, aoVivo,
};
