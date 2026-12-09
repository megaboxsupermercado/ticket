// ----- Ao vivo -----
let ultimoVivo = [];
function renderVivo() {
  el('aba-vivo').innerHTML = ultimoVivo.map((l) => `
    <div class="loja-vivo cartao">
      <h2 class="cartao-cab">${esc(l.nome)}<span class="ponto">ao vivo</span></h2>
      <div class="corpo">
      <div class="numeros">
        <div class="destaque"><small>Aguardando</small><b>${l.espera_n + l.espera_p}</b> <span class="muted">${l.espera_n}N · ${l.espera_p}P</span></div>
        <div class="${l.espera_atual_max > 900 ? 'alerta' : ''}"><small>Espera mais longa agora</small><b>${l.espera_atual_max ? m(l.espera_atual_max) : '–'}</b></div>
        <div><small>Atendidos hoje</small><b>${l.atendidas}</b> <span class="muted">de ${l.emitidas}</span></div>
        <div><small>Espera média hoje</small><b>${m(l.espera_media)}</b></div>
      </div>
      <div class="chips">${l.atendendo.length ? l.atendendo.map((s) => `
        <div class="chip">${Senhas.avatar(s)}<div><b>${esc(s.codigo)}</b><div class="muted nota">${esc(s.operador)}</div></div>
          <span class="tempo">há ${Senhas.desde(s.chamada_em)}</span></div>`).join('') : '<div class="muted">Ninguém em atendimento agora</div>'}</div>
      </div>
    </div>`).join('');
}
async function carregarVivo() {
  try { ultimoVivo = await api('/api/dono/aovivo'); renderVivo(); } catch (e) { mostrarErro(e); }
}
let timerVivo;
function agendarVivo() { clearTimeout(timerVivo); timerVivo = setTimeout(() => aba === 'vivo' && carregarVivo(), 400); }
setInterval(() => aba === 'vivo' && carregarVivo(), 30000);
