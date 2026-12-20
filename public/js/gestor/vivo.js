// ----- Ao vivo -----
let ultimoVivo = [];
function renderVivo() {
  el('aba-vivo').innerHTML = ultimoVivo.map((l) => `
    <div class="loja-vivo cartao">
      <h2 class="cartao-cab">${esc(l.nome)}<span class="ponto">ao vivo</span></h2>
      <div class="corpo">
      <div class="numeros">
        <div class="destaque"><small>Aguardando</small><b>${l.espera_n + l.espera_p}</b> <span class="muted">${l.espera_n}N · ${l.espera_p}P</span>
          ${l.primeira_n ? `<p class="muted nota fila-info">Próxima normal: N${String(l.primeira_n).padStart(3, '0')} · última emitida: N${String(l.ultima_n).padStart(3, '0')}</p>` : ''}
          ${l.espera_n + l.espera_p ? `<button class="btn mini pular-fila" type="button" data-pular-fila="${l.id}">Pular senhas paradas</button>` : ''}</div>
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
// Quando o balcão fica parado (ex.: tablet travou), a fila acumula senhas de quem já foi embora.
// O gestor escolhe a senha normal de onde o balcão continua; as anteriores saem da fila e dos relatórios.
el('aba-vivo').addEventListener('click', async (ev) => {
  const lojaId = ev.target.dataset.pularFila;
  if (!lojaId) return;
  const l = ultimoVivo.find((x) => String(x.id) === lojaId);
  const resp = prompt(`Loja ${l ? l.nome : ''}: o balcão deve continuar a partir de qual senha normal?\nDigite só o número (ex.: 182).`);
  if (resp === null) return;
  const numero = Number(String(resp).replace(/\D/g, ''));
  if (!numero) return mostrarErro(new Error('Digite o número da senha, por exemplo 182.'));
  const cod = 'N' + String(numero).padStart(3, '0');
  if (!confirm(`Tirar da fila as senhas que estão esperando antes da ${cod} (normais com número menor e preferenciais retiradas antes dela)?\n\nElas também saem dos relatórios. Isso não pode ser desfeito.`)) return;
  try {
    const r = await api('/api/dono/lojas/' + lojaId + '/pular-fila', { metodo: 'POST', corpo: { numero } });
    await carregarVivo();
    alert(`Pronto: ${r.normais} normal(is) e ${r.preferenciais} preferencial(is) tiradas da fila. O balcão continua a partir da ${cod}.`);
  } catch (e) { mostrarErro(e); }
});
async function carregarVivo() {
  try { ultimoVivo = await api('/api/dono/aovivo'); renderVivo(); } catch (e) { mostrarErro(e); }
}
let timerVivo;
function agendarVivo() { clearTimeout(timerVivo); timerVivo = setTimeout(() => aba === 'vivo' && carregarVivo(), 400); }
setInterval(() => aba === 'vivo' && carregarVivo(), 30000);
