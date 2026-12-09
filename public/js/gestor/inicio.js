// Login, saída e início do painel do gestor (carregado por último).
Senhas.avisarErrosInesperados();

// ----- Entrada -----
function sair() {
  token = null; Senhas.apagar('tokenDono');
  if (socket) socket.disconnect();
  el('formLogin').classList.remove('oculto'); el('tela').classList.add('oculto');
}
async function entrar() {
  el('formLogin').classList.add('oculto'); el('tela').classList.remove('oculto');
  periodo(0);
  try {
    await carregarLojas();
  } catch (e) {
    // 401 já voltou para a tela de senha; outros erros (ex.: sem internet) avisam e tentam de novo.
    if (e.status !== 401) { mostrarErro(e); setTimeout(() => token && entrar(), 10000); }
    return;
  }
  socket = Senhas.conectar({ token }, { aoConectar: () => aba === 'vivo' && carregarVivo() });
  socket.on('mudou', agendarVivo);
  trocarAba(location.hash === '#relatorios' ? 'relatorios' : 'vivo');
}
el('formLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const r = await Senhas.api('/api/login', { metodo: 'POST', corpo: { senha: el('senha').value } });
    token = r.token; Senhas.guardar('tokenDono', token); entrar();
  } catch (e) { el('erroLogin').textContent = e.message; }
});
el('sair').addEventListener('click', sair);

if (token) entrar(); else sair();
