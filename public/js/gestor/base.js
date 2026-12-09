// Painel do gestor. Os arquivos de js/gestor/ dividem as mesmas variáveis (el, api, lojas, token...),
// criadas em base.js, que precisa ser carregado primeiro; inicio.js vem por último.

const el = (id) => document.getElementById(id);
const esc = Senhas.esc, m = Senhas.minutos;
let token = Senhas.ler('tokenDono');
let lojas = [], aba = 'vivo', socket = null;

// Chamadas à API já com o login do gestor; se o login venceu (401), volta para a tela de senha.
const api = (caminho, op = {}) => Senhas.api(caminho, { ...op, token }).catch((e) => {
  if (e.status === 401) sair();
  throw e;
});
// Erros aparecem num aviso no topo da tela (Senhas.aviso), que some sozinho.
const mostrarErro = (e) => Senhas.aviso(e.message);

// ----- Abas -----
function trocarAba(nova) {
  aba = nova;
  document.querySelectorAll('#abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === nova));
  ['vivo', 'relatorios', 'operadores', 'lojas'].forEach((a) => el('aba-' + a).classList.toggle('oculto', a !== nova));
  ({ vivo: carregarVivo, relatorios: carregarRelatorio, operadores: carregarOps, lojas: abrirLojas })[nova]();
}
el('abas').addEventListener('click', (ev) => ev.target.dataset.aba && trocarAba(ev.target.dataset.aba));

async function carregarLojas() {
  lojas = await api('/api/dono/lojas');
  const opcoes = lojas.map((l) => `<option value="${l.id}">${esc(l.nome)}</option>`).join('');
  const atual = (id) => el(id).value;
  const r = atual('relLoja'), o = atual('opLoja');
  el('relLoja').innerHTML = '<option value="">Todas as lojas</option>' + opcoes;
  el('opLoja').innerHTML = '<option value="">Todas as lojas</option>' + opcoes;
  el('opLojaForm').innerHTML = opcoes;
  el('relLoja').value = r || ''; el('opLoja').value = o || '';
}
