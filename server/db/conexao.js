const { Pool, types } = require('pg');
const config = require('../config');

// Datas (DATE) voltam como texto AAAA-MM-DD, sem conversão de fuso.
types.setTypeParser(1082, (v) => v);

const pool = new Pool({
  connectionString: config.bancoUrl,
  ssl: config.bancoSsl ? { rejectUnauthorized: false } : undefined,
});

// Roda várias consultas numa transação: se uma falhar, nenhuma vale.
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

// "Hoje" no fuso da loja, para usar dentro do SQL.
const HOJE = `(now() AT TIME ZONE '${config.fuso}')::date`;

module.exports = { pool, transacao, HOJE };
