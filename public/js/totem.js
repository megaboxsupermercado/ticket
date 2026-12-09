// Totem: o cliente escolhe Normal ou Preferencial, o servidor gera a senha e o ticket é impresso.
Senhas.avisarErrosInesperados();
const chave = Senhas.chaveLoja();
const botoes = document.querySelectorAll('.tipo');
const status = document.getElementById('status');

// Nome da loja no topo e no ticket. Se falhar (chave errada ou sem internet), avisa e tenta de novo.
async function carregarLoja() {
  if (!chave) {
    status.textContent = 'Configure a chave da loja no endereço (?chave=...)';
    return;
  }
  try {
    const l = await Senhas.api('/api/loja', { chave });
    document.getElementById('nomeLoja').textContent = l.nome;
    document.getElementById('tkLoja').textContent = l.nome;
    status.textContent = '';
  } catch (e) {
    status.textContent = e.status === 401 ? 'Chave da loja inválida: confira a configuração do totem.' : e.message;
    setTimeout(carregarLoja, 30000);
  }
}
carregarLoja();

function imprimir(s) {
  const d = s.emitida_em;
  const dados = {
    codigo: s.codigo,
    tipo: Senhas.nomeTipo(s.tipo),
    data: Senhas.data(d),
    hora: Senhas.hora(d),
  };
  // No app Android do totem, a impressão vai direto para a TM-T20X pelo USB.
  // Devolve null quando deu certo, ou o texto do problema (a senha já foi gerada, então só avisa na tela).
  if (window.AndroidImpressora) {
    try {
      const r = window.AndroidImpressora.imprimir(JSON.stringify(dados));
      return r === 'ok' ? null : r;
    } catch (e) {
      return String(e && e.message || e);
    }
  }
  // Fora do app: imprime pelo navegador (útil para testes ou com o app RawBT).
  document.getElementById('tkTipo').textContent = dados.tipo;
  document.getElementById('tkCod').textContent = dados.codigo;
  document.getElementById('tkData').textContent = dados.data + ' ' + dados.hora;
  window.print();
  return null;
}

async function retirar(tipo) {
  botoes.forEach((b) => (b.disabled = true));
  try {
    const s = await Senhas.api('/api/senhas', { metodo: 'POST', corpo: { tipo }, chave });
    const falha = imprimir(s);
    document.getElementById('retireNum').textContent = s.codigo;
    const rt = document.getElementById('retireTipo');
    rt.textContent = Senhas.nomeTipo(s.tipo);
    rt.className = 'pilula ' + (s.tipo === 'P' ? 'P' : 'amarela');
    document.getElementById('retireMsg').textContent = falha
      ? 'Impressora com problema. Memorize sua senha e aguarde no painel.'
      : 'Retire o papel e aguarde ser chamado no painel';
    document.getElementById('retire').classList.remove('oculto');
    status.textContent = '';
    setTimeout(() => {
      document.getElementById('retire').classList.add('oculto');
      botoes.forEach((b) => (b.disabled = false));
    }, falha ? 8000 : 4000);
  } catch (e) {
    status.textContent = 'Não foi possível gerar a senha: ' + e.message;
    setTimeout(() => botoes.forEach((b) => (b.disabled = false)), 1500);
  }
}

botoes.forEach((b) => b.addEventListener('click', () => retirar(b.dataset.tipo)));
