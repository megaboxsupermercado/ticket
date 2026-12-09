const crypto = require('crypto');
const { pool } = require('../db/conexao');

// Chave nova e fácil de digitar (sem letras e números que se confundem, como l/1 e o/0).
function novaChave() {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(10), (b) => letras[b % letras.length]).join('');
}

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

module.exports = { novaChave, lojaPorChave, listarLojas, criarLoja, atualizarLoja };
