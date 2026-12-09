const config = require('../config');
const { pool } = require('../db/conexao');
const { erro } = require('../util/erros');

// O código do operador tem só números, no tamanho definido em config.digitosCodigo.
const REGEX_CODIGO = new RegExp(`^[0-9]{${config.digitosCodigo}}$`);
const codigoValido = (cod) => REGEX_CODIGO.test(String(cod || ''));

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
  if (!m) throw erro(400, 'Foto inválida');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > config.maxFotoBytes) throw erro(400, 'Foto muito grande');
  return { tipo: m[1], buf };
}

function validarOperador({ nome, codigo }) {
  if (!nome || !String(nome).trim()) throw erro(400, 'Informe o nome.');
  if (!codigoValido(codigo)) throw erro(400, `O código precisa ter ${config.digitosCodigo} números.`);
}

function erroCodigoRepetido(e) {
  if (e.code === '23505') return erro(400, 'Já existe um operador com esse código nesta loja.');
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
  if (!codigoValido(cod)) return null;
  const { rows } = await pool.query(
    'SELECT id, nome FROM operadores WHERE loja_id = $1 AND codigo = $2 AND ativo',
    [lojaId, String(cod)]
  );
  return rows[0] || null;
}

module.exports = {
  listarOperadores, criarOperador, atualizarOperador, desativarOperador, fotoOperador, operadorPorCodigo,
};
