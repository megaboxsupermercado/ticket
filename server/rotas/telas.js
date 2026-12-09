// Rotas usadas pelo totem, pela TV e pelo balcão. Todas se identificam pela chave da loja.
const express = require('express');
const dados = require('../dados');
const auth = require('../auth');
const { ok } = require('../util/erros');
const { difundir, emitirParaLoja } = require('../tempo-real');

const rotas = express.Router();

// A chave vem no cabeçalho X-Chave (ou em ?chave=). Sem chave válida, nada passa daqui.
async function exigirLoja(req, res, next) {
  try {
    const loja = await dados.lojaPorChave(req.headers['x-chave'] || req.query.chave);
    if (!loja) return res.status(401).json({ erro: 'Chave da loja inválida.' });
    req.loja = loja;
    next();
  } catch (e) {
    next(e);
  }
}

// ----- Totem -----
rotas.post('/api/senhas', exigirLoja, ok(async (req, res) => {
  const senha = await dados.emitir(req.loja.id, req.body && req.body.tipo);
  res.json({ ...senha, loja: req.loja.nome });
  difundir(req.loja.id);
}));

// ----- TV e balcão -----
rotas.get('/api/loja', exigirLoja, (req, res) => res.json(req.loja));
rotas.get('/api/painel', exigirLoja, ok(async (req, res) => res.json(await dados.estadoPainel(req.loja.id))));
rotas.get('/api/balcao', exigirLoja, ok(async (req, res) => res.json(await dados.estadoBalcao(req.loja.id))));

rotas.post('/api/balcao/proxima', exigirLoja, ok(async (req, res) => {
  const lojaId = req.loja.id;
  if (auth.bloqueado(lojaId)) {
    return res.status(429).json({ erro: 'Muitos códigos errados. Aguarde 1 minuto.' });
  }
  const operador = await dados.operadorPorCodigo(lojaId, req.body && req.body.codigo);
  if (!operador) {
    auth.registrarErro(lojaId);
    return res.status(400).json({ erro: 'Código não encontrado.' });
  }
  auth.limparErros(lojaId);
  const s = await dados.chamarProxima(lojaId, operador);
  res.json({ operador: operador.nome, chamada: s, ...(await dados.estadoBalcao(lojaId)) });
  difundir(lojaId, s);
}));

// Repetir, finalizar e ausente: mesma forma, só muda a ação.
const ACOES = { repetir: dados.repetir, finalizar: dados.finalizar, ausente: dados.ausente };
for (const [rota, fn] of Object.entries(ACOES)) {
  rotas.post(`/api/balcao/${rota}`, exigirLoja, ok(async (req, res) => {
    const lojaId = req.loja.id;
    const s = await fn(lojaId, req.body && req.body.id);
    const estado = await dados.estadoBalcao(lojaId);
    res.json(estado);
    // Repetir só faz a TV anunciar de novo; as outras ações mudam a fila e atualizam todas as telas.
    if (rota === 'repetir' && s) emitirParaLoja(lojaId, 'chamada', estado.atendendo.find((a) => a.id === s.id) || s);
    else difundir(lojaId);
  }));
}

// ----- Fotos dos operadores (públicas, usadas pela TV) -----
rotas.get('/api/operadores/:id/foto', ok(async (req, res) => {
  const f = await dados.fotoOperador(Number(req.params.id));
  if (!f) return res.status(404).end();
  res.setHeader('Content-Type', f.foto_tipo);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(f.foto);
}));

module.exports = rotas;
