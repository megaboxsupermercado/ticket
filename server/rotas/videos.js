// Vídeo institucional: envio e exclusão (gestor) e reprodução (TV).
const express = require('express');
const config = require('../config');
const dados = require('../dados');
const auth = require('../auth');
const { ok } = require('../util/erros');
const { emitirParaLoja } = require('../tempo-real');

const rotas = express.Router();
const dono = auth.exigirDono;

rotas.get('/api/dono/videos', dono, ok(async (req, res) => res.json(await dados.listarVideos())));

rotas.post('/api/dono/videos', dono,
  express.raw({ type: ['video/mp4', 'video/webm'], limit: config.maxVideoBytes }),
  ok(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      return res.status(400).json({ erro: 'Envie um vídeo MP4 ou WebM.' });
    }
    const nome = String(req.query.nome || 'Vídeo').slice(0, 80);
    res.json(await dados.salvarVideo(nome, req.headers['content-type'], req.body));
  }));

rotas.delete('/api/dono/videos/:id', dono, ok(async (req, res) => {
  await dados.apagarVideo(Number(req.params.id));
  // As TVs recarregam a configuração (a loja que usava o vídeo fica sem).
  for (const l of await dados.listarLojas()) emitirParaLoja(l.id, 'config');
  res.json({ ok: true });
}));

// Lê o cabeçalho "Range: bytes=inicio-fim" que o navegador manda para pedir só um pedaço do vídeo.
// Devolve { inicio, fim } (inclusivos), null se não pediu pedaço, ou false se o pedaço é inválido.
function lerRange(cabecalho, total) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecalho || '');
  if (!m) return null;
  let inicio = 0, fim = total - 1;
  if (m[1] === '' && m[2] !== '') {
    inicio = Math.max(0, total - Number(m[2])); // "bytes=-500": os últimos 500 bytes
  } else {
    inicio = Number(m[1] || 0);
    if (m[2] !== '') fim = Math.min(Number(m[2]), total - 1);
  }
  if (inicio > fim || inicio >= total) return false;
  // Pedaços de até 4 MB para não pesar na memória do servidor.
  return { inicio, fim: Math.min(fim, inicio + config.trechoVideoBytes - 1) };
}

// Toca o vídeo aos pedaços (Range), como um servidor de vídeo comum.
rotas.get('/api/videos/:id', ok(async (req, res) => {
  const vid = Number(req.params.id);
  const info = await dados.infoVideo(vid);
  if (!info) return res.status(404).end();
  res.setHeader('Content-Type', info.tipo);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  const total = info.tamanho;
  let inicio = 0, fim = total - 1;
  const pedaco = lerRange(req.headers.range, total);
  if (pedaco === false) {
    res.setHeader('Content-Range', `bytes */${total}`);
    return res.status(416).end();
  }
  if (pedaco) {
    ({ inicio, fim } = pedaco);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${inicio}-${fim}/${total}`);
  }
  res.setHeader('Content-Length', fim - inicio + 1);
  if (req.method === 'HEAD') return res.end();
  res.end(await dados.trechoVideo(vid, inicio, fim));
}));

module.exports = rotas;
