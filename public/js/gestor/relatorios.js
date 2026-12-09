// ----- Relatórios -----
const iso = Senhas.dataIso;
const br = (s) => s.split('-').reverse().join('/');
function periodo(dias) {
  const hoje = new Date();
  el('ate').value = iso(hoje);
  el('de').value = iso(new Date(hoje.getTime() - dias * 864e5));
}
const filtroQ = () => `?de=${el('de').value}&ate=${el('ate').value}&loja=${el('relLoja').value}`;
const vazio = '<tr><td class="muted">Nenhuma senha no período</td></tr>';

async function carregarRelatorio() {
  try {
    const r = await api('/api/dono/relatorios' + filtroQ());
    const s = r.resumo;
    const kpi = (rot, val, sub) => `<div class="kpi cartao"><small>${rot}</small><b>${val}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
    el('kpis').innerHTML =
      kpi('Clientes atendidos', s.atendidas, `${s.emitidas} senhas emitidas`) +
      kpi('Espera média', m(s.espera_media), `Normal ${m(s.espera_media_n)} · Pref. ${m(s.espera_media_p)}`) +
      kpi('Maior espera', m(s.espera_max)) +
      kpi('Atendimento médio', m(s.atendimento_medio), 'no balcão') +
      kpi('Ausentes e desistências', s.ausentes + s.desistencias, `${s.ausentes} ausentes · ${s.desistencias} desistências`);

    el('blocoLojas').classList.toggle('oculto', !!el('relLoja').value);
    el('tabLoja').innerHTML = r.porLoja.length
      ? '<tr><th>Loja</th><th>Emitidas</th><th>Atendidas</th><th>Espera média</th><th>Maior espera</th><th>Atendimento médio</th></tr>' +
        r.porLoja.map((l) => `<tr><td>${esc(l.nome)}</td><td>${l.emitidas}</td><td>${l.atendidas}</td><td>${m(l.espera_media)}</td><td>${m(l.espera_max)}</td><td>${m(l.atendimento_medio)}</td></tr>`).join('')
      : vazio;

    el('tabOp').innerHTML = r.porOperador.length
      ? '<tr><th>Operador</th><th>Loja</th><th>Chamadas</th><th>Atendidos</th><th>Ausentes</th><th>Atendimento médio</th></tr>' +
        r.porOperador.map((o) => `<tr><td><div class="pessoa">${Senhas.avatar(o)}${esc(o.operador || 'Sem operador')}</div></td>
          <td>${esc(o.loja)}</td><td>${o.emitidas}</td><td>${o.atendidas}</td><td>${o.ausentes}</td><td>${m(o.atendimento_medio)}</td></tr>`).join('')
      : vazio;

    el('tabDia').innerHTML = r.porDia.length
      ? '<tr><th>Dia</th><th>Emitidas</th><th>Atendidas</th><th>Espera média</th><th>Atendimento médio</th></tr>' +
        r.porDia.map((d) => `<tr><td>${br(d.dia)}</td><td>${d.emitidas}</td><td>${d.atendidas}</td><td>${m(d.espera_media)}</td><td>${m(d.atendimento_medio)}</td></tr>`).join('')
      : vazio;

    el('tabHora').innerHTML = r.porHora.length
      ? '<tr><th>Horário</th><th>Senhas emitidas</th><th>Espera média</th></tr>' +
        r.porHora.map((h) => `<tr><td>${String(h.hora).padStart(2, '0')}h às ${String(h.hora + 1).padStart(2, '0')}h</td><td>${h.emitidas}</td><td>${m(h.espera_media)}</td></tr>`).join('')
      : vazio;
  } catch (e) { mostrarErro(e); }
}
el('aplicar').addEventListener('click', carregarRelatorio);
el('relLoja').addEventListener('change', carregarRelatorio);
document.querySelectorAll('[data-dias]').forEach((b) => b.addEventListener('click', () => { periodo(Number(b.dataset.dias)); carregarRelatorio(); }));
el('planilha').addEventListener('click', () => {
  location.href = '/api/dono/planilha' + filtroQ() + '&token=' + encodeURIComponent(token);
});
