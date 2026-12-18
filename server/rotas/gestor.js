// Rotas do painel do gestor: login, lojas, operadores, ao vivo, relatórios e planilha.
// (No código o gestor ainda se chama "dono": os endereços /api/dono/... ficaram como estavam.)
const express = require('express');
const config = require('../config');
const dados = require('../dados');
const auth = require('../auth');
const { ok } = require('../util/erros');
const { montarCsv } = require('../util/planilha');
const { emitirParaLoja, difundir } = require('../tempo-real');

const rotas = express.Router();
const dono = auth.exigirDono;
const id = (req) => Number(req.params.id);
const lojaQuery = (req) => (req.query.loja && /^\d+$/.test(req.query.loja) ? Number(req.query.loja) : null);

rotas.post('/api/login', (req, res) => {
  const token = auth.login(req.body && req.body.senha);
  if (!token) return res.status(401).json({ erro: 'Senha incorreta.' });
  res.json({ token });
});

// ----- Lojas -----
rotas.get('/api/dono/lojas', dono, ok(async (req, res) => res.json(await dados.listarLojas())));

rotas.post('/api/dono/lojas', dono, ok(async (req, res) => {
  const nome = String((req.body && req.body.nome) || '').trim();
  if (!nome) return res.status(400).json({ erro: 'Informe o nome da loja.' });
  res.json(await dados.criarLoja(nome.slice(0, 60)));
}));

rotas.put('/api/dono/lojas/:id', dono, ok(async (req, res) => {
  const chave = req.body.chave && String(req.body.chave).trim();
  if (chave && !/^[A-Za-z0-9_-]{4,40}$/.test(chave)) {
    return res.status(400).json({ erro: 'A chave precisa ter de 4 a 40 letras ou números, sem espaços.' });
  }
  try {
    const b = req.body;
    // undefined = "não mexer neste campo".
    const loja = await dados.atualizarLoja(id(req), {
      nome: b.nome && String(b.nome).trim().slice(0, 60),
      chave,
      video_id: b.video_id === undefined ? undefined : (Number(b.video_id) || null),
      video_apos_seg: b.video_apos_seg === undefined ? undefined : Math.round(Number(b.video_apos_seg)),
      video_som: typeof b.video_som === 'boolean' ? b.video_som : undefined,
    });
    res.json(loja);
    // A TV da loja recarrega a configuração do vídeo na hora.
    if (loja) emitirParaLoja(loja.id, 'config');
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ erro: 'Essa chave já é usada por outra loja.' });
    throw e;
  }
}));

// ----- Operadores -----
rotas.get('/api/dono/operadores', dono, ok(async (req, res) => res.json(await dados.listarOperadores(lojaQuery(req)))));
rotas.post('/api/dono/operadores', dono, ok(async (req, res) => res.json(await dados.criarOperador(req.body || {}))));
rotas.put('/api/dono/operadores/:id', dono, ok(async (req, res) => {
  const r = await dados.atualizarOperador(id(req), req.body || {});
  if (!r) return res.status(404).json({ erro: 'Operador não encontrado.' });
  res.json(r);
}));
rotas.delete('/api/dono/operadores/:id', dono, ok(async (req, res) => {
  await dados.desativarOperador(id(req));
  res.json({ ok: true });
}));

// ----- Ao vivo e relatórios -----
rotas.get('/api/dono/aovivo', dono, ok(async (req, res) => res.json(await dados.aoVivo())));

// Período pedido em ?de=AAAA-MM-DD&ate=AAAA-MM-DD; sem datas válidas, vale hoje.
const DATA = /^\d{4}-\d{2}-\d{2}$/;
function periodo(req) {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: config.fuso });
  const de = DATA.test(req.query.de) ? req.query.de : hoje;
  const ate = DATA.test(req.query.ate) ? req.query.ate : hoje;
  return [de, ate];
}

rotas.get('/api/dono/relatorios', dono, ok(async (req, res) => {
  res.json(await dados.relatorio(lojaQuery(req), ...periodo(req)));
}));

rotas.get('/api/dono/planilha', dono, ok(async (req, res) => {
  const [de, ate] = periodo(req);
  const linhas = await dados.listaSenhas(lojaQuery(req), de, ate);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="senhas-${de}-a-${ate}.csv"`);
  res.send(montarCsv(linhas));
}));

// ----- Apagar atendimentos de teste -----
rotas.get('/api/dono/historico', dono, ok(async (req, res) => res.json(await dados.resumoHistorico())));

// Corpo: { ate: 'AAAA-MM-DDTHH:MM' } no horário da loja. Apaga só as senhas desta loja emitidas até lá.
rotas.post('/api/dono/lojas/:id/apagar-senhas', dono, ok(async (req, res) => {
  const ate = String((req.body && req.body.ate) || '');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(ate)) return res.status(400).json({ erro: 'Informe a data e a hora.' });
  const apagadas = await dados.apagarSenhas(id(req), ate);
  res.json({ apagadas });
  // TV, balcão e o painel do gestor desta loja se atualizam na hora.
  await difundir(id(req));
}));

module.exports = rotas;
