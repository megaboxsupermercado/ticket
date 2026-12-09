// Login do gestor (token assinado, sem guardar sessão no banco) e bloqueio de códigos errados no balcão.
const crypto = require('crypto');
const config = require('./config');

const b64 = (s) => Buffer.from(s).toString('base64url');
const assinar = (s) => crypto.createHmac('sha256', config.segredoSessao).update(s).digest('base64url');

// Compara sem vazar pelo tempo de resposta quantos caracteres batem.
function iguais(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Token = dados em base64 + assinatura. Só o servidor (que conhece o segredo) consegue gerar um válido.
function criarToken(dados, horas = config.horasLogin) {
  const corpo = b64(JSON.stringify({ ...dados, exp: Date.now() + horas * 3600e3 }));
  return `${corpo}.${assinar(corpo)}`;
}

function lerToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [corpo, ass] = token.split('.');
  if (!corpo || !ass || !iguais(ass, assinar(corpo))) return null;
  try {
    const d = JSON.parse(Buffer.from(corpo, 'base64url').toString());
    return d.exp > Date.now() ? d : null;
  } catch {
    return null;
  }
}

function login(senha) {
  return iguais(senha || '', config.senhaGestor) ? criarToken({ perfil: 'dono' }) : null;
}

function tokenDaRequisicao(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return req.query.token;
}

const exigirDono = (req, res, next) => {
  const d = lerToken(tokenDaRequisicao(req));
  if (!d || d.perfil !== 'dono') return res.status(401).json({ erro: 'Faça login novamente.' });
  next();
};

// Limita tentativas de código errado no balcão: 5 erros seguidos bloqueiam a loja por 1 minuto (ver config).
const erros = new Map();
function bloqueado(lojaId) {
  const e = erros.get(lojaId);
  return e && e.ate > Date.now();
}
function registrarErro(lojaId) {
  const e = erros.get(lojaId) || { n: 0, ate: 0 };
  e.n += 1;
  if (e.n >= config.errosAteBloquear) { e.ate = Date.now() + config.bloqueioSeg * 1000; e.n = 0; }
  erros.set(lojaId, e);
}
function limparErros(lojaId) { erros.delete(lojaId); }

module.exports = { login, lerToken, exigirDono, bloqueado, registrarErro, limparErros };
