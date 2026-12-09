// Vídeos institucionais: ficam guardados no próprio banco (coluna BYTEA).
const { pool } = require('../db/conexao');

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

module.exports = { salvarVideo, listarVideos, apagarVideo, infoVideo, trechoVideo };
