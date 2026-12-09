// Ponto de entrada do servidor: monta o Express, as rotas e o tempo real, e inicia tudo.
const path = require('path');
const http = require('http');
const express = require('express');
const config = require('./config');
const { migrar } = require('./db');
const dados = require('./dados');
const tempoReal = require('./tempo-real');
const { tratarErros } = require('./util/erros');

const PASTA_TELAS = path.join(__dirname, '..', 'public');

const app = express();
const server = http.createServer(app);
tempoReal.ligar(server);

app.use(express.json({ limit: config.maxJson }));
// As telas ficam em public/: /totem abre public/totem.html, e assim por diante.
app.use(express.static(PASTA_TELAS, { extensions: ['html'] }));

app.get('/api/saude', (req, res) => res.json({ ok: true }));
app.use(require('./rotas/telas'));
app.use(require('./rotas/gestor'));
app.use(require('./rotas/videos'));

// Endereços antigos continuam funcionando.
app.get('/relatorios', (req, res) => res.redirect('/gestor'));
app.get('/operador', (req, res) => res.redirect('/balcao'));
// Painel do gestor (o endereço antigo /dono continua funcionando, servido direto de public/dono.html).
app.get('/gestor', (req, res) => res.sendFile(path.join(PASTA_TELAS, 'dono.html')));

app.use(tratarErros);

// A cada 10 minutos: senhas de dias anteriores viram desistência e as telas recebem o estado atualizado
// (é isso que "zera" a TV na virada do dia).
async function rotina() {
  try {
    await dados.fecharDiasAnteriores();
    for (const l of await dados.listarLojas()) await tempoReal.difundir(l.id);
  } catch (e) {
    console.error(e);
  }
}

async function iniciar() {
  config.avisarFaltando();
  await migrar();
  await dados.fecharDiasAnteriores();
  setInterval(rotina, config.rotinaMin * 60e3);
  server.listen(config.porta, () => console.log(`Sistema de senhas rodando na porta ${config.porta}`));
}

if (require.main === module) {
  iniciar().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { app, server, iniciar };
