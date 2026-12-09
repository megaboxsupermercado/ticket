// Erro com mensagem para mostrar ao usuário e o código HTTP (400, 404...).
function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

const MSG_ERRO_SERVIDOR = 'Erro no servidor. Tente de novo.';

// Envolve uma rota assíncrona: erros conhecidos voltam com a mensagem; os outros, com uma mensagem genérica.
const ok = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error(e);
    res.status(500).json({ erro: MSG_ERRO_SERVIDOR });
  }
};

// Último tratamento do Express: arquivo grande demais, JSON inválido e erros inesperados.
function tratarErros(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ erro: `Arquivo grande demais. O limite é ${Math.round(err.limit / 1048576)} MB.` });
  }
  if (err.status && err.status < 500) return res.status(err.status).json({ erro: 'Requisição inválida.' });
  console.error(err);
  res.status(500).json({ erro: MSG_ERRO_SERVIDOR });
}

module.exports = { erro, ok, tratarErros };
