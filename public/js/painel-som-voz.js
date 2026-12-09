// Som ("plim") e voz que anunciam a senha na TV. Usado por painel.js.
// O navegador só libera o som depois de um toque na tela; o AudioContext é criado uma vez e reaproveitado.
let audio;
function contexto() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  return audio;
}
// Três notas curtas subindo (sol, si, ré), feitas na hora pelo navegador: não precisa de arquivo de áudio.
function plim() {
  const ctx = contexto();
  return new Promise((fim) => {
    [[784, 0], [988, 0.22], [1175, 0.44]].forEach(([f, t]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.6, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.7);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.75);
    });
    setTimeout(fim, 1200);
  });
}
let voz = null;
function escolherVoz() {
  const vs = speechSynthesis.getVoices();
  voz = vs.find((v) => /pt[-_]BR/i.test(v.lang)) || vs.find((v) => /^pt/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }
function falar(texto) {
  return new Promise((fim) => {
    // No app Android da TV a voz vem do próprio Android (o WebView não tem speechSynthesis).
    if (window.AndroidVoz) {
      const t = setTimeout(() => { window.__vozFim = null; fim(); }, 8000);
      window.__vozFim = () => { clearTimeout(t); window.__vozFim = null; fim(); };
      try { window.AndroidVoz.falar(texto); } catch (e) { window.__vozFim(); }
      return;
    }
    if (!('speechSynthesis' in window)) return fim();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR'; u.rate = 0.9; if (voz) u.voice = voz;
    u.onend = fim; u.onerror = fim;
    speechSynthesis.speak(u);
    setTimeout(fim, 7000);
  });
}
