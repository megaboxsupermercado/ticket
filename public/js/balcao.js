// Balcão: o atendente chama a próxima senha digitando o seu código e controla as senhas em atendimento.
// A calculadora embutida fica em calculadora.js.
Senhas.avisarErrosInesperados();
const el = (id) => document.getElementById(id);
const esc = Senhas.esc;
let chave = Senhas.chaveLoja();
let estado = { atendendo: [], espera: { N: 0, P: 0 } };
const DIGITOS = Senhas.config.digitosCodigo; // tamanho do código do operador
let socket = null, codigo = '', enviando = false, timerAviso;

function aviso(texto, bom) {
  clearTimeout(timerAviso);
  el('aviso').textContent = texto;
  el('aviso').className = 'aviso cartao ' + (bom ? 'bom' : 'ruim');
  timerAviso = setTimeout(() => el('aviso').classList.add('oculto'), 6000);
}

function render() {
  el('espN').textContent = estado.espera.N;
  el('espP').textContent = estado.espera.P;
  el('lista').innerHTML = estado.atendendo.length ? estado.atendendo.map((s) => `
    <div class="atend">
      ${Senhas.avatar(s)}
      <div><div class="cod">${esc(s.codigo)}</div>
        <div class="info">${esc(s.operador)} · ${Senhas.config.tipos[s.tipo]} · há ${Senhas.desde(s.chamada_em)}</div></div>
      <div class="acoes">
        <button class="btn secundario" data-acao="repetir" data-id="${s.id}">Repetir chamada</button>
        <button class="btn verde" data-acao="finalizar" data-id="${s.id}">Finalizar</button>
        <button class="btn vermelho" data-acao="ausente" data-id="${s.id}" data-cod="${esc(s.codigo)}">Ausente</button>
      </div>
    </div>`).join('') : '<div class="vazio">Nenhuma senha em atendimento</div>';
  el('qtdAtend').textContent = estado.atendendo.length;
}
setInterval(render, 15000);

function relogio() {
  const d = new Date();
  el('relogio').innerHTML = Senhas.hora(d) +
    '<small>' + Senhas.maiuscula(Senhas.data(d, { weekday: 'short', day: '2-digit', month: 'short' })) + '</small>';
}
relogio(); setInterval(relogio, 10000);

async function carregar() {
  try {
    estado = await Senhas.api('/api/balcao', { chave });
    render();
  } catch (e) {
    if (e.status === 401) return pedirChave('Chave inválida. Confira com o gestor.');
    aviso('Não foi possível atualizar a lista: ' + e.message);
  }
}

// ----- Teclado do código -----
// Um ponto para cada dígito do código; ao completar, envia sozinho.
el('pontos').innerHTML = '<i></i>'.repeat(DIGITOS);
function pintarPontos() {
  [...el('pontos').children].forEach((p, i) => p.classList.toggle('cheio', i < codigo.length));
}
function abrirTeclado() {
  codigo = ''; pintarPontos(); el('erroCodigo').textContent = '';
  el('modal').classList.remove('oculto');
}
function fecharTeclado() { el('modal').classList.add('oculto'); }

async function enviarCodigo() {
  if (enviando) return;
  enviando = true;
  try {
    const r = await Senhas.api('/api/balcao/proxima', { metodo: 'POST', corpo: { codigo }, chave });
    estado = r; render(); fecharTeclado();
    if (r.chamada) aviso(`Senha ${r.chamada.codigo} chamada por ${r.operador}`, true);
    else aviso(`${r.operador}, não há ninguém aguardando agora.`, true);
  } catch (e) {
    codigo = ''; pintarPontos();
    el('erroCodigo').textContent = e.message;
    el('teclado').classList.remove('treme'); void el('teclado').offsetWidth; el('teclado').classList.add('treme');
  } finally { enviando = false; }
}

el('teclas').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.acao === 'cancelar') return fecharTeclado();
  if (b.dataset.acao === 'apagar') { codigo = codigo.slice(0, -1); return pintarPontos(); }
  if (codigo.length >= DIGITOS) return;
  codigo += b.textContent; pintarPontos();
  if (codigo.length === DIGITOS) enviarCodigo();
});
document.addEventListener('keydown', (ev) => {
  if (el('modal').classList.contains('oculto')) return;
  if (/^[0-9]$/.test(ev.key) && codigo.length < DIGITOS) { codigo += ev.key; pintarPontos(); if (codigo.length === DIGITOS) enviarCodigo(); }
  else if (ev.key === 'Backspace') { codigo = codigo.slice(0, -1); pintarPontos(); }
  else if (ev.key === 'Escape') fecharTeclado();
});
el('proxima').addEventListener('click', abrirTeclado);

el('lista').addEventListener('click', async (ev) => {
  const b = ev.target.closest('button[data-acao]');
  if (!b) return;
  if (b.dataset.acao === 'ausente' && !confirm('Marcar ' + b.dataset.cod + ' como ausente?')) return;
  b.disabled = true;
  try {
    estado = await Senhas.api('/api/balcao/' + b.dataset.acao, { metodo: 'POST', corpo: { id: Number(b.dataset.id) }, chave });
    render();
  } catch (e) { aviso(e.message); b.disabled = false; }
});

// ----- Chave e conexão -----
function pedirChave(erro) {
  el('formChave').classList.remove('oculto'); el('tela').classList.add('oculto');
  el('erroChave').textContent = erro || '';
}
async function entrar() {
  try {
    const loja = await Senhas.api('/api/loja', { chave });
    Senhas.guardar('chave', chave);
    el('nomeLoja').textContent = loja.nome;
    el('formChave').classList.add('oculto'); el('tela').classList.remove('oculto');
    if (socket) socket.disconnect();
    socket = Senhas.conectar({ chave }, {
      aoConectar: carregar,
      aoCair: () => aviso('Sem conexão com o servidor. Reconectando...'),
      chaveInvalida: () => pedirChave('Chave inválida. Confira com o gestor.'),
    });
    socket.on('balcao', carregar);
    carregar();
  } catch (e) {
    pedirChave(e.status === 401 ? 'Chave inválida.' : e.message);
  }
}
el('formChave').addEventListener('submit', (ev) => {
  ev.preventDefault();
  chave = el('chave').value.trim();
  entrar();
});

if (chave) entrar(); else pedirChave();
