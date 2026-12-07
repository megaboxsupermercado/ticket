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

  window.Senhas = { guardar, ler, apagar, chaveLoja, api, minutos, esc, iniciais, avatar, desde };
})();
