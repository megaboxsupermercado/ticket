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

// Recorta a foto num quadrado de 480 px e comprime em JPEG antes de enviar.
// "Carregar foto" abre a galeria/arquivos; "Tirar foto" abre a câmera.
function usarFoto(entrada) {
  const arq = entrada.files[0];
  if (!arq) return;
  const img = new Image();
  img.onload = () => {
    const lado = Math.min(img.width, img.height), t = 480;
    const c = document.createElement('canvas'); c.width = c.height = t;
    c.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, t, t);
    fotoNova = c.toDataURL('image/jpeg', 0.85);
    prevFoto(fotoNova);
    URL.revokeObjectURL(img.src);
  };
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
