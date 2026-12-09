// TV (painel de chamada): mostra a senha atual e as últimas, anuncia cada chamada com som e voz
// e passa o vídeo institucional quando fica um tempo sem chamadas.
// O som e a voz ficam em painel-som-voz.js (carregado antes deste arquivo).
const chave = Senhas.chaveLoja();
const el = (id) => document.getElementById(id);

// TV em pé: ?girar=90 ou ?girar=270 gira a imagem (TVs Android não giram a tela sozinhas); ?girar=0 desfaz.
const girarParam = new URLSearchParams(location.search).get('girar');
if (girarParam !== null) Senhas.guardar('girar', girarParam);
const girar = String(Senhas.ler('girar') || '0');
if (girar === '90' || girar === '270') document.documentElement.classList.add('girar' + girar);
function ajustarOrientacao() {
  const girada = girar === '90' || girar === '270';
  const w = girada ? innerHeight : innerWidth, h = girada ? innerWidth : innerHeight;
  document.documentElement.classList.toggle('vertical', h > w);
}
ajustarOrientacao();
addEventListener('resize', ajustarOrientacao);

const esc = Senhas.esc;
const nomeTipo = Senhas.nomeTipo;

// ----- Configuração da loja e vídeo institucional -----
let cfg = {}, ultimaAtividade = Date.now(), videoAtivo = false;
const video = el('video');

async function carregarConfig() {
  try {
    cfg = await Senhas.api('/api/loja', { chave });
    el('nomeLoja').textContent = cfg.nome;
    const src = cfg.video_id ? '/api/videos/' + cfg.video_id : '';
    if (video.dataset.src !== src) {
      esconderVideo();
      video.dataset.src = src;
      if (src) video.src = src; else video.removeAttribute('src');
      video.load();
    }
    video.muted = !cfg.video_som;
    if (!cfg.video_id) esconderVideo();
    if (el('offline').dataset.config) el('offline').classList.add('oculto');
    delete el('offline').dataset.config;
  } catch (e) {
    // Sem os dados da loja a TV continua chamando senhas; avisa no topo e tenta de novo em 30 s.
    console.error(e);
    el('offline').textContent = e.status === 401 ? 'Chave da loja inválida: confira a configuração da TV'
      : 'Não foi possível carregar os dados da loja. Tentando de novo...';
    el('offline').dataset.config = '1';
    el('offline').classList.remove('oculto');
    setTimeout(carregarConfig, 30000);
  }
}

function mostrarVideo() {
  videoAtivo = true;
  video.classList.remove('oculto');
  video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
}
function esconderVideo() {
  videoAtivo = false;
  video.pause();
  video.classList.add('oculto');
}
// Depois de alguns minutos sem chamadas, entra o vídeo; ele continua de onde parou na próxima vez.
setInterval(() => {
  if (cfg.video_id && !videoAtivo && !anunciando && Date.now() - ultimaAtividade >= (cfg.video_apos_seg || 120) * 1000) {
    mostrarVideo();
  }
}, 1000);
carregarConfig();

function relogio() {
  const d = new Date();
  el('relogio').innerHTML = Senhas.hora(d) +
    '<small><span class="dia">' + Senhas.maiuscula(Senhas.data(d, { weekday: 'long' })) +
    ',</span> <b>' + Senhas.data(d, { day: '2-digit', month: 'long' }) + '</b></small>';
}
relogio(); setInterval(relogio, 10000);

function blocoSenha(a) {
  return `<div class="senha"><div class="codigo">${esc(a.codigo)}</div><span class="tipo ${a.tipo}">${nomeTipo(a.tipo)}</span></div>`;
}
function blocoQuem(a) {
  if (!a.operador) return '';
  return `<div class="quem"><small>Atendimento com</small>${Senhas.avatar(a)}<div class="nome">${esc(a.operador)}</div></div>`;
}

// Mostra só as últimas chamadas que cabem inteiras no cartão (3 na TV em pé; mais numa tela mais alta).
function caberUltimas() {
  const ol = el('ultimas');
  while (ol.children.length > 1 && ol.scrollHeight > ol.clientHeight + 1) ol.lastElementChild.remove();
}
let ultimoEstado = null;
addEventListener('resize', () => ultimoEstado && mostrar(ultimoEstado));

function mostrar(estado) {
  const a = estado.atual;
  el('atual').innerHTML = a ? blocoSenha(a) + blocoQuem(a) : '<p class="vazio">Aguardando a primeira chamada do dia</p>';
  ultimoEstado = estado;
  el('ultimas').innerHTML = estado.anteriores.map((s) => `
    <li>${Senhas.avatar(s)}
      <div><div class="cod">${esc(s.codigo)}</div><div class="op">${esc(s.operador || '')}</div></div>
      <span class="hora">${Senhas.hora(s.chamada_em)}</span></li>`).join('');
  caberUltimas();
  el('espN').textContent = estado.espera.N;
  el('espP').textContent = estado.espera.P;
}

// Chamadas entram numa fila para não falar duas senhas por cima uma da outra.
const filaAnuncios = [];
let anunciando = false;
async function anunciar() {
  if (anunciando) return;
  anunciando = true;
  while (filaAnuncios.length) {
    const c = filaAnuncios.shift();
    el('anuncio').innerHTML = `<div class="bloco"><small>SENHA</small><div class="codigo">${esc(c.codigo)}</div>
      <span class="tipo ${c.tipo}">${nomeTipo(c.tipo)}</span><div class="balcao">Dirija-se ao balcão do açougue</div></div>` +
      (c.operador ? `<div class="bloco">${blocoQuem(c)}</div>` : '');
    el('anuncio').classList.add('ativo');
    const inicio = Date.now();
    try {
      await plim();
      const texto = `Senha ${c.tipo === 'P' ? 'preferencial' : 'normal'}, ${c.tipo}, ${c.numero}` +
        (c.operador ? `. Atendimento com ${c.operador.split(' ')[0]}` : '');
      await falar(texto);
      await new Promise((r) => setTimeout(r, 400));
      await falar(texto);
    } catch (e) { console.error(e); }
    await new Promise((r) => setTimeout(r, Math.max(0, 6000 - (Date.now() - inicio))));
    el('anuncio').classList.remove('ativo');
    await new Promise((r) => setTimeout(r, 500));
  }
  anunciando = false;
  ultimaAtividade = Date.now();
}

function verificarSom() {
  if (window.AndroidVoz) { contexto().resume(); return; }
  if (contexto().state === 'suspended') el('ativar').classList.remove('oculto');
}
el('ativar').addEventListener('click', () => {
  contexto().resume(); falar(' ');
  el('ativar').classList.add('oculto');
});
verificarSom();

// ----- Conexão em tempo real -----
const socket = Senhas.conectar({ chave }, {
  aoConectar: () => el('offline').classList.add('oculto'),
  aoCair: (invalida) => {
    el('offline').textContent = invalida ? 'Chave da loja inválida: confira a configuração da TV' : 'Sem conexão com o servidor. Reconectando...';
    el('offline').classList.remove('oculto');
  },
  recarregarAposSeg: 90,
});
socket.on('estado', mostrar);
socket.on('chamada', (c) => {
  ultimaAtividade = Date.now();
  esconderVideo();
  filaAnuncios.push(c); anunciar();
});
socket.on('config', carregarConfig);
