// ----- Operadores -----
// O tamanho do código vem de Senhas.config (o mesmo do servidor).
const DIGITOS = Senhas.config.digitosCodigo;
el('digitosCodigo').textContent = DIGITOS;
el('opCodigo').pattern = `[0-9]{${DIGITOS}}`;
el('opCodigo').maxLength = DIGITOS;
let operadores = [], editando = null, fotoNova = null;
async function carregarOps() {
  try {
    operadores = await api('/api/dono/operadores' + (el('opLoja').value ? '?loja=' + el('opLoja').value : ''));
    el('ops').innerHTML = operadores.length ? operadores.map((o) => `
      <div class="op cartao">
        ${Senhas.avatar({ operador_id: o.id, operador: o.nome, tem_foto: o.tem_foto, foto_versao: o.foto_versao })}
        <b>${esc(o.nome)}</b>
        <span class="muted">${esc(o.loja)} · código ${esc(o.codigo)}</span>
        ${o.codigo.length !== DIGITOS ? `<span class="alerta-codigo">Código antigo: edite e troque por ${DIGITOS} números</span>` : ''}
        <div class="acoes">
          <button class="btn secundario" data-editar="${o.id}">Editar</button>
          <button class="btn vermelho" data-remover="${o.id}">Remover</button>
        </div>
      </div>`).join('') : '<div class="bloco cartao muted">Nenhum operador cadastrado ainda. Clique em "+ Novo operador".</div>';
  } catch (e) { mostrarErro(e); }
}
el('opLoja').addEventListener('change', carregarOps);

function prevFoto(src, nome) {
  el('fotoPrev').innerHTML = src
    ? `<img class="avatar" src="${src}" alt="">`
    : `<span class="avatar sem-foto">${esc(Senhas.iniciais(nome || '?'))}</span>`;
}
function abrirOp(o) {
  editando = o || null; fotoNova = null;
  el('tituloOp').textContent = o ? 'Editar operador' : 'Novo operador';
  el('opNome').value = o ? o.nome : '';
  el('opCodigo').value = o ? o.codigo : '';
  el('opLojaForm').value = o ? o.loja_id : (el('opLoja').value || (lojas[0] && lojas[0].id));
  el('erroOp').textContent = '';
  fecharRecorte();
  prevFoto(o && o.tem_foto ? `/api/operadores/${o.id}/foto?v=${o.foto_versao}` : null, o && o.nome);
  el('modalOp').classList.remove('oculto');
  el('opNome').focus();
}
el('novoOp').addEventListener('click', () => abrirOp());
el('cancelarOp').addEventListener('click', () => el('modalOp').classList.add('oculto'));
el('opNome').addEventListener('input', () => !fotoNova && !(editando && editando.tem_foto) && prevFoto(null, el('opNome').value));
el('ops').addEventListener('click', async (ev) => {
  const ed = ev.target.dataset.editar, rem = ev.target.dataset.remover;
  if (ed) abrirOp(operadores.find((o) => o.id === Number(ed)));
  if (rem) {
    const o = operadores.find((x) => x.id === Number(rem));
    if (!confirm(`Remover ${o.nome}? O histórico de atendimentos dele continua nos relatórios.`)) return;
    try { await api('/api/dono/operadores/' + rem, { metodo: 'DELETE' }); carregarOps(); } catch (e) { mostrarErro(e); }
  }
});

// Editor de enquadramento: depois de escolher a foto, o gestor arrasta e dá
// zoom para deixar o rosto no meio do círculo. O resultado é um quadrado de
// 480 px em JPEG. "Carregar foto" abre a galeria; "Tirar foto" abre a câmera.
const LADO = 480;
const rec = { img: null, zoom: 1, x: 0, y: 0 };   // x, y = canto da imagem na tela de 480
const tela = el('recorteTela'), ctx = tela.getContext('2d');

function escalaRec() { return (LADO / Math.min(rec.img.width, rec.img.height)) * rec.zoom; }
function limitarRec() {
  const s = escalaRec(), w = rec.img.width * s, h = rec.img.height * s;
  rec.x = Math.min(0, Math.max(LADO - w, rec.x));
  rec.y = Math.min(0, Math.max(LADO - h, rec.y));
}
function desenharRec(comMascara = true) {
  const s = escalaRec();
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, LADO, LADO);
  ctx.drawImage(rec.img, rec.x, rec.y, rec.img.width * s, rec.img.height * s);
  if (!comMascara) return;
  // Escurece o que fica fora do círculo (é o que some no avatar redondo).
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.beginPath();
  ctx.rect(0, 0, LADO, LADO); ctx.arc(LADO / 2, LADO / 2, LADO / 2 - 4, 0, Math.PI * 2, true);
  ctx.fill('evenodd'); ctx.restore();
  ctx.strokeStyle = '#ffc20e'; ctx.lineWidth = 6; ctx.beginPath();
  ctx.arc(LADO / 2, LADO / 2, LADO / 2 - 4, 0, Math.PI * 2); ctx.stroke();
}
function zoomRec(novo) {
  const antes = escalaRec(), cx = (LADO / 2 - rec.x) / antes, cy = (LADO / 2 - rec.y) / antes;
  rec.zoom = Math.min(4, Math.max(1, novo));
  const s = escalaRec();
  rec.x = LADO / 2 - cx * s; rec.y = LADO / 2 - cy * s;
  limitarRec(); desenharRec();
  el('recorteZoom').value = rec.zoom;
}
function abrirRecorte(img) {
  rec.img = img; rec.zoom = 1;
  const s = escalaRec();
  rec.x = (LADO - img.width * s) / 2; rec.y = (LADO - img.height * s) / 2;
  el('recorteZoom').value = 1;
  desenharRec();
  el('recorte').classList.remove('oculto');
  el('recorte').scrollIntoView({ block: 'nearest' });
}
function fecharRecorte() { el('recorte').classList.add('oculto'); rec.img = null; }

// Arrastar com dedo ou mouse; dois dedos dão zoom (pinça).
const toques = new Map();
let pinca = null;
tela.addEventListener('pointerdown', (ev) => {
  tela.setPointerCapture(ev.pointerId);
  toques.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (toques.size === 2) { const [p, q] = [...toques.values()]; pinca = { d: Math.hypot(p.x - q.x, p.y - q.y), zoom: rec.zoom }; }
});
tela.addEventListener('pointermove', (ev) => {
  const ant = toques.get(ev.pointerId);
  if (!ant || !rec.img) return;
  toques.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (toques.size === 2 && pinca) {
    const [p, q] = [...toques.values()];
    zoomRec(pinca.zoom * Math.hypot(p.x - q.x, p.y - q.y) / pinca.d);
    return;
  }
  const fator = LADO / tela.getBoundingClientRect().width;
  rec.x += (ev.clientX - ant.x) * fator; rec.y += (ev.clientY - ant.y) * fator;
  limitarRec(); desenharRec();
});
['pointerup', 'pointercancel'].forEach((t) => tela.addEventListener(t, (ev) => {
  toques.delete(ev.pointerId); if (toques.size < 2) pinca = null;
}));
tela.addEventListener('wheel', (ev) => { ev.preventDefault(); zoomRec(rec.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
el('recorteZoom').addEventListener('input', () => zoomRec(Number(el('recorteZoom').value)));
el('recorteCancelar').addEventListener('click', fecharRecorte);
el('recorteOk').addEventListener('click', () => {
  desenharRec(false);
  fotoNova = tela.toDataURL('image/jpeg', 0.85);
  prevFoto(fotoNova);
  fecharRecorte();
});

function usarFoto(entrada) {
  const arq = entrada.files[0];
  if (!arq) return;
  const img = new Image();
  img.onload = () => { abrirRecorte(img); URL.revokeObjectURL(img.src); };
  img.onerror = () => (el('erroOp').textContent = 'Não foi possível abrir essa imagem.');
  img.src = URL.createObjectURL(arq);
  entrada.value = '';
}
['arquivoFoto', 'cameraFoto'].forEach((id) => el(id).addEventListener('change', () => usarFoto(el(id))));

el('formOp').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const corpo = { nome: el('opNome').value, codigo: el('opCodigo').value, loja_id: Number(el('opLojaForm').value) };
  if (fotoNova) corpo.foto = fotoNova;
  try {
    if (editando) await api('/api/dono/operadores/' + editando.id, { metodo: 'PUT', corpo });
    else await api('/api/dono/operadores', { metodo: 'POST', corpo });
    el('modalOp').classList.add('oculto');
    carregarOps();
  } catch (e) { el('erroOp').textContent = e.message; }
});
