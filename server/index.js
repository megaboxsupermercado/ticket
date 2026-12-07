const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { migrar } = require('./db');
const fila = require('./fila');
const auth = require('./auth');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '3mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

const ok = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error(e);
    res.status(500).json({ erro: 'Erro no servidor. Tente de novo.' });
  }
};

// Totem, painel e balcão se identificam pela chave da loja.
async function exigirLoja(req, res, next) {
  try {
    const loja = await fila.lojaPorChave(req.headers['x-chave'] || req.query.chave);
    if (!loja) return res.status(401).json({ erro: 'Chave da loja inválida.' });
    req.loja = loja;
    next();
  } catch (e) {
    next(e);
  }
}

// Avisa as telas da loja e o painel do dono que algo mudou.
async function difundir(lojaId, chamada) {
  const estado = await fila.estadoPainel(lojaId);
  io.to(`loja:${lojaId}`).emit('estado', estado);
  // A chamada vai com o nome e a foto do operador, para a TV anunciar.
  if (chamada) {
    io.to(`loja:${lojaId}`).emit('chamada', estado.atual && estado.atual.id === chamada.id ? estado.atual : chamada);
  }
  io.to(`loja:${lojaId}`).emit('balcao');
  io.to('dono').emit('mudou', { loja_id: lojaId });
}

app.get('/api/saude', (req, res) => res.json({ ok: true }));

// ----- Totem -----
app.post('/api/senhas', exigirLoja, ok(async (req, res) => {
  const senha = await fila.emitir(req.loja.id, req.body && req.body.tipo);
  res.json({ ...senha, loja: req.loja.nome });
  difundir(req.loja.id);
}));

// ----- Painel e balcão -----
app.get('/api/loja', exigirLoja, (req, res) => res.json(req.loja));
app.get('/api/painel', exigirLoja, ok(async (req, res) => res.json(await fila.estadoPainel(req.loja.id))));
app.get('/api/balcao', exigirLoja, ok(async (req, res) => res.json(await fila.estadoBalcao(req.loja.id))));

app.post('/api/balcao/proxima', exigirLoja, ok(async (req, res) => {
  const lojaId = req.loja.id;
  if (auth.bloqueado(lojaId)) {
    return res.status(429).json({ erro: 'Muitos códigos errados. Aguarde 1 minuto.' });
  }
  const operador = await fila.operadorPorCodigo(lojaId, req.body && req.body.codigo);
  if (!operador) {
    auth.registrarErro(lojaId);
    return res.status(400).json({ erro: 'Código não encontrado.' });
  }
  auth.limparErros(lojaId);
  const s = await fila.chamarProxima(lojaId, operador);
  res.json({ operador: operador.nome, chamada: s, ...(await fila.estadoBalcao(lojaId)) });
  difundir(lojaId, s);
}));

for (const [rota, fn] of [['repetir', fila.repetir], ['finalizar', fila.finalizar], ['ausente', fila.ausente]]) {
  app.post(`/api/balcao/${rota}`, exigirLoja, ok(async (req, res) => {
    const s = await fn(req.loja.id, req.body && req.body.id);
    res.json(await fila.estadoBalcao(req.loja.id));
    if (rota === 'repetir' && s) {
      const est = await fila.estadoBalcao(req.loja.id);
      io.to(`loja:${req.loja.id}`).emit('chamada', est.atendendo.find((a) => a.id === s.id) || s);
    } else difundir(req.loja.id);
  }));
}

// ----- Fotos dos operadores (públicas, usadas pela TV) -----
app.get('/api/operadores/:id/foto', ok(async (req, res) => {
  const f = await fila.fotoOperador(Number(req.params.id));
  if (!f) return res.status(404).end();
  res.setHeader('Content-Type', f.foto_tipo);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(f.foto);
}));

// ----- Dono -----
app.post('/api/login', (req, res) => {
  const token = auth.login(req.body && req.body.senha);
  if (!token) return res.status(401).json({ erro: 'Senha incorreta.' });
  res.json({ token });
});

const dono = auth.exigirDono;
const id = (req) => Number(req.params.id);
const lojaQuery = (req) => (req.query.loja && /^\d+$/.test(req.query.loja) ? Number(req.query.loja) : null);

app.get('/api/dono/lojas', dono, ok(async (req, res) => res.json(await fila.listarLojas())));
app.post('/api/dono/lojas', dono, ok(async (req, res) => {
  const nome = String((req.body && req.body.nome) || '').trim();
  if (!nome) return res.status(400).json({ erro: 'Informe o nome da loja.' });
  res.json(await fila.criarLoja(nome.slice(0, 60)));
}));
app.put('/api/dono/lojas/:id', dono, ok(async (req, res) => {
  const chave = req.body.chave && String(req.body.chave).trim();
  if (chave && !/^[A-Za-z0-9_-]{6,40}$/.test(chave)) {
    return res.status(400).json({ erro: 'A chave precisa ter de 6 a 40 letras ou números, sem espaços.' });
  }
  try {
    res.json(await fila.atualizarLoja(id(req), { nome: req.body.nome && String(req.body.nome).trim().slice(0, 60), chave }));
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ erro: 'Essa chave já é usada por outra loja.' });
    throw e;
  }
}));

app.get('/api/dono/operadores', dono, ok(async (req, res) => res.json(await fila.listarOperadores(lojaQuery(req)))));
app.post('/api/dono/operadores', dono, ok(async (req, res) => res.json(await fila.criarOperador(req.body || {}))));
app.put('/api/dono/operadores/:id', dono, ok(async (req, res) => {
  const r = await fila.atualizarOperador(id(req), req.body || {});
  if (!r) return res.status(404).json({ erro: 'Operador não encontrado.' });
  res.json(r);
}));
app.delete('/api/dono/operadores/:id', dono, ok(async (req, res) => {
  await fila.desativarOperador(id(req));
  res.json({ ok: true });
}));

app.get('/api/dono/aovivo', dono, ok(async (req, res) => res.json(await fila.aoVivo())));

const DATA = /^\d{4}-\d{2}-\d{2}$/;
function periodo(req) {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const de = DATA.test(req.query.de) ? req.query.de : hoje;
  const ate = DATA.test(req.query.ate) ? req.query.ate : hoje;
  return [de, ate];
}
app.get('/api/dono/relatorios', dono, ok(async (req, res) => {
  res.json(await fila.relatorio(lojaQuery(req), ...periodo(req)));
}));
app.get('/api/dono/planilha', dono, ok(async (req, res) => {
  const [de, ate] = periodo(req);
  const linhas = await fila.listaSenhas(lojaQuery(req), de, ate);
  const cab = ['Loja', 'Dia', 'Senha', 'Tipo', 'Situação', 'Operador', 'Emitida', 'Chamada', 'Finalizada', 'Espera (min)', 'Atendimento (min)'];
  const min = (s) => (s == null ? '' : (s / 60).toFixed(1).replace('.', ','));
  const tipo = { N: 'Normal', P: 'Preferencial' };
  const csv = [cab, ...linhas.map((l) => [
    l.loja, l.dia, l.codigo, tipo[l.tipo], l.status, l.operador || '', l.emitida || '', l.chamada || '',
    l.finalizada || '', min(l.espera_seg), min(l.atendimento_seg),
  ])].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="senhas-${de}-a-${ate}.csv"`);
  res.send('﻿' + csv); // BOM para o Excel abrir os acentos corretamente
}));

// Endereços antigos continuam funcionando.
app.get('/relatorios', (req, res) => res.redirect('/dono'));

// ----- Tempo real -----
io.on('connection', async (socket) => {
  const { chave, token } = socket.handshake.auth || {};
  const d = auth.lerToken(token);
  if (d && d.perfil === 'dono') {
    socket.join('dono');
    return;
  }
  const loja = await fila.lojaPorChave(chave).catch(() => null);
  if (!loja) return socket.disconnect(true);
  socket.join(`loja:${loja.id}`);
  socket.emit('estado', await fila.estadoPainel(loja.id));
});

const PORT = process.env.PORT || 3000;

async function iniciar() {
  await migrar();
  await fila.fecharDiasAnteriores();
  setInterval(async () => {
    try {
      await fila.fecharDiasAnteriores();
      for (const l of await fila.listarLojas()) await difundir(l.id);
    } catch (e) { console.error(e); }
  }, 10 * 60e3);
  server.listen(PORT, () => console.log(`Sistema de senhas rodando na porta ${PORT}`));
}

if (require.main === module) {
  iniciar().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { app, server, iniciar };
