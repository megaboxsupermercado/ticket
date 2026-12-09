// Aviso flutuante (vermelho) no topo da tela, que some sozinho. Use para erros que o usuário precisa ver.
(function () {
  let caixa = null, timer = null;

  function aviso(texto, segundos = 6) {
    if (!caixa) {
      caixa = document.createElement('div');
      caixa.className = 'aviso-flutuante oculto';
      caixa.setAttribute('role', 'alert');
      caixa.addEventListener('click', () => caixa.classList.add('oculto'));
      document.body.appendChild(caixa);
    }
    caixa.textContent = texto;
    caixa.classList.remove('oculto');
    clearTimeout(timer);
    timer = setTimeout(() => caixa.classList.add('oculto'), segundos * 1000);
  }

  // Erro inesperado no JavaScript da página: avisa em vez de a tela simplesmente parar de responder.
  function avisarErrosInesperados() {
    const mostrar = (e) => {
      console.error(e);
      aviso('Algo deu errado nesta tela. Se continuar, recarregue a página.');
    };
    addEventListener('error', (ev) => mostrar(ev.error || ev.message));
    addEventListener('unhandledrejection', (ev) => mostrar(ev.reason));
  }

  Object.assign(window.Senhas, { aviso, avisarErrosInesperados });
})();
