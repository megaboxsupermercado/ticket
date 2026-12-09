// Conversa com o servidor e guarda dados no aparelho (localStorage).
(function () {
  // localStorage pode falhar (modo anônimo, WebView sem armazenamento): nesses casos, segue sem guardar.
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function apagar(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // A chave da loja vem no endereço (?chave=...) na primeira vez e fica guardada no aparelho.
  function chaveLoja() {
    const p = new URLSearchParams(location.search).get('chave');
    if (p) guardar('chave', p);
    return p || ler('chave') || '';
  }

  // Chama a API do servidor. Em caso de erro, lança um Error com a mensagem do servidor e o status HTTP
  // (status 0 = sem conexão), para a tela mostrar ao usuário.
  async function api(caminho, { metodo = 'GET', corpo, token, chave } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (chave) headers['X-Chave'] = chave;
    let r;
    try {
      r = await fetch(caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
    } catch (e) {
      throw Object.assign(new Error('Sem conexão com o servidor. Confira a internet.'), { status: 0 });
    }
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(dados.erro || 'Falha de conexão');
      e.status = r.status;
      throw e;
    }
    return dados;
  }

  Object.assign(window.Senhas, { guardar, ler, apagar, chaveLoja, api });
})();
