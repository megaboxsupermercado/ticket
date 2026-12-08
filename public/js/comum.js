// Funções compartilhadas pelas telas.
(function () {
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function apagar(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // A chave da loja vem no endereço (?chave=...) na primeira vez e fica guardada no aparelho.
  function chaveLoja() {
    const p = new URLSearchParams(location.search).get('chave');
    if (p) guardar('chave', p);
    return p || ler('chave') || '';
  }

  async function api(caminho, { metodo = 'GET', corpo, token, chave } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (chave) headers['X-Chave'] = chave;
    const r = await fetch(caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(dados.erro || 'Falha de conexão');
      e.status = r.status;
      throw e;
    }
    return dados;
  }

  function minutos(seg) {
    if (seg == null) return '–';
    if (seg < 60) return seg + ' s';
    const m = Math.floor(seg / 60), s = seg % 60;
    return m + ' min' + (s ? ' ' + String(s).padStart(2, '0') + ' s' : '');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function iniciais(nome) {
    const p = String(nome || '?').trim().split(/\s+/);
    return ((p[0] || '')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }

  // Foto do operador, ou um círculo com as iniciais quando ele não tem foto.
  function avatar(op, classe) {
    const c = 'avatar ' + (classe || '');
    if (op && op.operador_id && op.tem_foto) {
      return `<img class="${c}" src="/api/operadores/${op.operador_id}/foto?v=${op.foto_versao || 0}" alt="${esc(op.operador)}">`;
    }
    return `<span class="${c} sem-foto">${esc(iniciais(op && op.operador))}</span>`;
  }

  // Tempo decorrido desde uma data, em texto curto.
  function desde(t) {
    return minutos(Math.max(0, Math.round((Date.now() - new Date(t)) / 1000)));
  }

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

  window.Senhas = { conectar, guardar, ler, apagar, chaveLoja, api, minutos, esc, iniciais, avatar, desde };
})();
