// Formatação de textos, horas e fotos usada pelas telas.
(function () {
  const { fuso, tipos } = window.Senhas.config;

  function minutos(seg) {
    if (seg == null) return '–';
    if (seg < 60) return seg + ' s';
    const m = Math.floor(seg / 60), s = seg % 60;
    return m + ' min' + (s ? ' ' + String(s).padStart(2, '0') + ' s' : '');
  }

  // Protege o HTML montado com textos digitados (nomes de operador, de loja...).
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

  // "NORMAL" ou "PREFERENCIAL".
  const nomeTipo = (t) => (tipos[t] || tipos.N).toUpperCase();

  // Data e hora no fuso da loja (não no fuso do aparelho).
  const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' });
  const data = (t, opcoes) => new Date(t).toLocaleDateString('pt-BR', { timeZone: fuso, ...opcoes });
  // AAAA-MM-DD (formato dos campos de data e da API).
  const dataIso = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: fuso });
  const maiuscula = (s) => s.replace(/^./, (c) => c.toUpperCase());

  Object.assign(window.Senhas, { minutos, esc, iniciais, avatar, desde, nomeTipo, hora, data, dataIso, maiuscula });
})();
