// Conexão em tempo real (Socket.IO). Precisa de /socket.io/socket.io.js carregado antes.
(function () {
  // Conexão em tempo real que se recupera sozinha:
  // - volta a conectar mesmo quando o servidor encerra a conexão (o Socket.IO não tenta de novo nesse caso);
  // - recarrega a página quando sai uma versão nova do sistema;
  // - com recarregarAposSeg (telas fixas, como a TV), recarrega a página se ficar muito tempo sem conexão.
  function conectar(auth, { aoConectar, aoCair, chaveInvalida, recarregarAposSeg } = {}) {
    const socket = io({ auth });
    let versao = null, invalida = false, timerReconectar = null, timerRecarregar = null;

    async function recarregarSeServidorResponde() {
      try {
        const r = await fetch('/api/saude', { cache: 'no-store' });
        if (r.ok) return location.reload();
      } catch (e) { /* ainda sem conexão */ }
      timerRecarregar = setTimeout(recarregarSeServidorResponde, 30000);
    }
    function caiu() {
      if (aoCair) aoCair(invalida);
      if (recarregarAposSeg && !timerRecarregar) timerRecarregar = setTimeout(recarregarSeServidorResponde, recarregarAposSeg * 1000);
    }

    socket.on('versao', (v) => {
      if (versao && v !== versao) return location.reload();
      versao = v;
    });
    socket.on('chave_invalida', () => { invalida = true; if (chaveInvalida) chaveInvalida(); });
    socket.on('connect', () => {
      invalida = false;
      clearTimeout(timerReconectar); clearTimeout(timerRecarregar); timerRecarregar = null;
      if (aoConectar) aoConectar();
    });
    socket.on('disconnect', (motivo) => {
      caiu();
      if (motivo === 'io server disconnect') {
        clearTimeout(timerReconectar);
        timerReconectar = setTimeout(() => socket.connect(), invalida ? 60000 : 5000);
      }
    });
    socket.on('connect_error', caiu);
    return socket;
  }

  window.Senhas.conectar = conectar;
})();
