el('limiteVideo').textContent = Senhas.config.maxVideoMb;

// ----- Vídeos -----
let videos = [];
const mb = (b) => (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
async function carregarVideos() {
  videos = await api('/api/dono/videos');
  el('tabVideos').innerHTML = videos.length
    ? '<tr><th>Vídeo</th><th>Tamanho</th><th>Em uso</th><th></th></tr>' + videos.map((v) => `<tr><td>${esc(v.nome)}</td><td>${mb(v.tamanho)}</td>
        <td>${esc(lojas.filter((l) => l.video_id === v.id).map((l) => l.nome).join(', ') || '–')}</td>
        <td><button class="btn vermelho mini" data-apagar-video="${v.id}">Apagar</button></td></tr>`).join('')
    : '<tr><td class="muted">Nenhum vídeo enviado ainda.</td></tr>';
}
el('arquivoVideo').addEventListener('change', () => {
  const arq = el('arquivoVideo').files[0];
  el('arquivoVideo').value = '';
  if (!arq) return;
  if (arq.size > Senhas.config.maxVideoMb * 1048576) return mostrarErro(new Error(`O vídeo tem mais de ${Senhas.config.maxVideoMb} MB. Exporte em resolução menor (720p ou 1080p) e tente de novo.`));
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/dono/videos?nome=' + encodeURIComponent(arq.name.replace(/\.[^.]+$/, '')));
  xhr.setRequestHeader('Authorization', 'Bearer ' + token);
  xhr.setRequestHeader('Content-Type', arq.type || 'video/mp4');
  xhr.upload.onprogress = (e) => e.lengthComputable && (el('progressoVideo').textContent = 'Enviando... ' + Math.round(e.loaded / e.total * 100) + '%');
  xhr.onload = async () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      el('progressoVideo').textContent = 'Vídeo enviado. Agora escolha a loja acima e clique em Salvar.';
      await carregarVideos(); renderLojas();
    } else {
      el('progressoVideo').textContent = '';
      let msg = 'Não foi possível enviar o vídeo.';
      try { msg = JSON.parse(xhr.responseText).erro || msg; } catch {}
      mostrarErro(new Error(msg));
    }
  };
  xhr.onerror = () => { el('progressoVideo').textContent = ''; mostrarErro(new Error('Falha de conexão ao enviar o vídeo.')); };
  xhr.send(arq);
});
el('tabVideos').addEventListener('click', async (ev) => {
  const vid = ev.target.dataset.apagarVideo;
  if (!vid || !confirm('Apagar este vídeo? As TVs que usam ele deixam de mostrar vídeo.')) return;
  try { await api('/api/dono/videos/' + vid, { metodo: 'DELETE' }); await carregarLojas(); await carregarVideos(); renderLojas(); } catch (e) { mostrarErro(e); }
});

// ----- Lojas -----
let historico = [];
async function carregarHistorico() { historico = await api('/api/dono/historico'); }
async function abrirLojas() {
  try { await Promise.all([carregarVideos(), carregarHistorico()]); } catch (e) { mostrarErro(e); }
  renderLojas();
}
// Agora no formato do campo de data e hora (AAAA-MM-DDTHH:MM), no horário da loja.
function agoraCampo() {
  return new Date().toLocaleString('sv-SE', { timeZone: Senhas.config.fuso }).slice(0, 16).replace(' ', 'T');
}
function blocoHistorico(l) {
  const h = historico.find((x) => x.loja_id === l.id);
  const texto = h
    ? `${h.total} senha${h.total === 1 ? '' : 's'} guardada${h.total === 1 ? '' : 's'}, de ${esc(h.primeira)} a ${esc(h.ultima)}.`
    : 'Nenhuma senha guardada.';
  return `<div class="apagar-hist">
      <b>Apagar atendimentos de teste</b>
      <span class="muted nota">${texto} Apaga só as senhas desta loja emitidas até a data e hora escolhidas. Os relatórios deixam de contar essas senhas e isso não pode ser desfeito.</span>
      <div class="campos">
        <label class="muted rotulo">Apagar senhas emitidas até<input name="apagar_ate" type="datetime-local" value="${agoraCampo()}" class="campo"></label>
        <span></span>
        <button class="btn vermelho" type="button" data-apagar-senhas="${l.id}" ${h ? '' : 'disabled'}>Apagar</button>
      </div>
    </div>`;
}
function renderLojas() {
  const base = location.origin;
  el('lojas').innerHTML = lojas.map((l) => {
    const q = '?chave=' + encodeURIComponent(l.chave);
    const link = (rot, url) => `<div><b>${rot}</b><code>${esc(url)}</code><button type="button" data-copiar="${esc(url)}">Copiar</button></div>`;
    return `<form class="loja-cfg cartao" data-loja="${l.id}">
      <h2 class="cartao-cab">${esc(l.nome)}</h2>
      <div class="corpo">
      <div class="campos">
        <label class="muted rotulo">Nome<input name="nome" value="${esc(l.nome)}" class="campo"></label>
        <label class="muted rotulo">Chave da loja<input name="chave" value="${esc(l.chave)}" class="campo"></label>
        <button class="btn" type="submit">Salvar</button>
      </div>
      <div class="campos video">
        <label class="muted rotulo">Vídeo na TV<select name="video_id" class="campo">
          <option value="">Nenhum</option>${videos.map((v) => `<option value="${v.id}" ${v.id === l.video_id ? 'selected' : ''}>${esc(v.nome)}</option>`).join('')}</select></label>
        <label class="muted rotulo">Mostrar após (min sem chamadas)<input name="video_apos" type="number" min="0.5" max="60" step="0.5" value="${(l.video_apos_seg || 120) / 60}" class="campo"></label>
        <label class="muted rotulo caixa"><input name="video_som" type="checkbox" ${l.video_som ? 'checked' : ''}> Com som</label>
      </div>
      <div class="ok"></div>
      <div class="links">
        ${link('TV', base + '/painel' + q)}
        ${link('Balcão', base + '/balcao' + q)}
        ${link('Endereço', base)}
        ${link('Chave', l.chave)}
      </div>
      <span class="muted nota">No app do totem e da TV, use o Endereço e a Chave. Se trocar a chave, atualize a TV, o balcão e o totem desta loja.</span>
      ${blocoHistorico(l)}
      </div>
    </form>`;
  }).join('');
}
el('lojas').addEventListener('click', async (ev) => {
  const lojaApagar = ev.target.dataset.apagarSenhas;
  if (lojaApagar) return apagarSenhas(ev.target.closest('form'), lojaApagar);
  const url = ev.target.dataset.copiar;
  if (!url) return;
  try { await navigator.clipboard.writeText(url); ev.target.textContent = 'Copiado!'; } catch { prompt('Copie o endereço:', url); }
});
el('lojas').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target, ok = f.querySelector('.ok');
  try {
    await api('/api/dono/lojas/' + f.dataset.loja, { metodo: 'PUT', corpo: {
      nome: f.nome.value,
      chave: f.chave.value !== f.chave.defaultValue ? f.chave.value : undefined,
      video_id: f.video_id.value ? Number(f.video_id.value) : null,
      video_apos_seg: Math.round(Number(f.video_apos.value || 2) * 60),
      video_som: f.video_som.checked,
    } });
    await carregarLojas(); await carregarVideos(); renderLojas();
    document.querySelector(`[data-loja="${f.dataset.loja}"] .ok`).textContent = 'Salvo. A TV desta loja já recebeu a mudança.';
  } catch (e) { ok.textContent = ''; mostrarErro(e); }
});
el('formLoja').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    await api('/api/dono/lojas', { metodo: 'POST', corpo: { nome: el('novaLoja').value } });
    el('novaLoja').value = '';
    await carregarLojas(); renderLojas();
  } catch (e) { mostrarErro(e); }
});

async function apagarSenhas(f, lojaId) {
  const ate = f.apagar_ate.value;
  if (!ate) return mostrarErro(new Error('Escolha a data e a hora.'));
  const loja = lojas.find((l) => String(l.id) === lojaId);
  const quando = ate.slice(8, 10) + '/' + ate.slice(5, 7) + '/' + ate.slice(0, 4) + ' às ' + ate.slice(11);
  if (!confirm(`Apagar todas as senhas da loja ${loja ? loja.nome : ''} emitidas até ${quando}?\n\nIsso não pode ser desfeito.`)) return;
  try {
    const r = await api('/api/dono/lojas/' + lojaId + '/apagar-senhas', { metodo: 'POST', corpo: { ate } });
    await carregarHistorico(); renderLojas();
    document.querySelector(`[data-loja="${lojaId}"] .ok`).textContent =
      r.apagadas ? `${r.apagadas} senha${r.apagadas === 1 ? '' : 's'} apagada${r.apagadas === 1 ? '' : 's'}.` : 'Nenhuma senha nesse período.';
  } catch (e) { mostrarErro(e); }
}
