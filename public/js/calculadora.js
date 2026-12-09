// Calculadora do balcão (o tablet fica travado no app, então a calculadora do Android não abre).
(function () {
  const el = (id) => document.getElementById(id);

  // A conta é guardada como lista de números (texto, com vírgula) e operadores; × e ÷ antes de + e −.
  let calc = ['0'], calcFeita = false;
  const OPS = ['+', '−', '×', '÷'];
  const ehOp = (t) => OPS.includes(t);
  const num = (t) => Number(t.replace(',', '.'));
  function formatar(n) {
    if (!isFinite(n)) return 'Erro';
    return (Math.round(n * 1e8) / 1e8 || 0).toLocaleString('pt-BR', { maximumFractionDigits: 8 });
  }
  // Primeira passada: resolve × e ÷ na hora; + e − ficam guardados para somar no fim.
  function calcular(tokens) {
    const t = ehOp(tokens[tokens.length - 1]) ? tokens.slice(0, -1) : tokens.slice();
    const soma = [num(t[0])], sinais = [];
    for (let i = 1; i < t.length; i += 2) {
      const op = t[i], v = num(t[i + 1]);
      if (op === '×') soma[soma.length - 1] *= v;
      else if (op === '÷') soma[soma.length - 1] = v === 0 ? NaN : soma[soma.length - 1] / v;
      else { sinais.push(op); soma.push(v); }
    }
    return soma.reduce((acc, v, i) => (i === 0 ? v : sinais[i - 1] === '+' ? acc + v : acc - v), 0);
  }
  function pintarCalc() {
    const texto = calc.join(' ');
    const conta = el('calcConta');
    conta.textContent = texto;
    conta.className = 'conta' + (texto.length > 22 ? ' pequena' : texto.length > 14 ? ' media' : '');
    const temOp = calc.some(ehOp) && !ehOp(calc[calc.length - 1]);
    el('calcPrevia').textContent = temOp ? '= ' + formatar(calcular(calc)) : '';
  }
  function teclaCalc(k) {
    let ult = calc[calc.length - 1];
    if (k === 'C') { calc = ['0']; calcFeita = false; return pintarCalc(); }
    if (k === '=') {
      if (calc.length < 2) return;
      const r = calcular(calc);
      calc = [isFinite(r) ? String(Math.round(r * 1e8) / 1e8).replace('.', ',') : '0'];
      el('calcPrevia').textContent = isFinite(r) ? '' : 'Não dá para dividir por zero';
      el('calcConta').textContent = isFinite(r) ? formatar(r) : '0';
      calcFeita = true;
      return;
    }
    if (/^[0-9]$/.test(k) || k === ',') {
      if (calcFeita) { calc = ['0']; calcFeita = false; ult = '0'; }
      if (ehOp(ult)) { calc.push(k === ',' ? '0,' : k); return pintarCalc(); }
      if (k === ',') { if (!ult.includes(',')) calc[calc.length - 1] = ult + ','; }
      else if (ult.replace(/[^0-9]/g, '').length < 12) calc[calc.length - 1] = ult === '0' ? k : ult === '-0' ? '-' + k : ult + k;
      return pintarCalc();
    }
    calcFeita = false;
    if (k === 'apagar') {
      if (ehOp(ult) || (ult.replace('-', '').length <= 1 && calc.length > 1)) calc.pop();
      else calc[calc.length - 1] = ult.length > 1 ? ult.slice(0, -1) : '0';
      if (calc[calc.length - 1] === '-') calc[calc.length - 1] = '0';
      return pintarCalc();
    }
    if (k === '%') {
      if (!ehOp(ult)) calc[calc.length - 1] = String(Math.round(num(ult) / 100 * 1e10) / 1e10).replace('.', ',');
      return pintarCalc();
    }
    if (ehOp(k)) {
      if (ehOp(ult)) calc[calc.length - 1] = k; else calc.push(k);
      return pintarCalc();
    }
  }
  function abrirCalc() { el('modalCalc').classList.remove('oculto'); pintarCalc(); }
  function fecharCalc() { el('modalCalc').classList.add('oculto'); }
  el('abrirCalc').addEventListener('click', abrirCalc);
  el('fecharCalc').addEventListener('click', fecharCalc);
  el('modalCalc').addEventListener('click', (ev) => { if (ev.target === el('modalCalc')) fecharCalc(); });
  el('calcTeclas').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-k]');
    if (b) teclaCalc(b.dataset.k);
  });
  document.addEventListener('keydown', (ev) => {
    if (el('modalCalc').classList.contains('oculto')) return;
    const mapa = { '*': '×', 'x': '×', '/': '÷', '-': '−', '+': '+', '.': ',', ',': ',', 'Enter': '=', '=': '=',
                   'Backspace': 'apagar', 'Delete': 'C', '%': '%' };
    if (/^[0-9]$/.test(ev.key)) teclaCalc(ev.key);
    else if (mapa[ev.key]) { ev.preventDefault(); teclaCalc(mapa[ev.key]); }
    else if (ev.key === 'Escape') fecharCalc();
  });
})();
