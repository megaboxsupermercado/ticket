const crypto = require('crypto');

const SEGREDO = process.env.SEGREDO_SESSAO || crypto.randomBytes(32).toString('hex');
const SENHA_DONO = process.env.SENHA_DONO || 'dono';

const b64 = (s) => Buffer.from(s).toString('base64url');
const assinar = (s) => crypto.createHmac('sha256', SEGREDO).update(s).digest('base64url');

function iguais(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function criarToken(dados, horas = 24 * 7) {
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
  return iguais(senha || '', SENHA_DONO) ? criarToken({ perfil: 'dono' }) : null;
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

// Limita tentativas de código errado no balcão: 5 erros seguidos bloqueiam a loja por 1 minuto.
const erros = new Map();
function bloqueado(lojaId) {
  const e = erros.get(lojaId);
  return e && e.ate > Date.now();
}
function registrarErro(lojaId) {
  const e = erros.get(lojaId) || { n: 0, ate: 0 };
  e.n += 1;
  if (e.n >= 5) { e.ate = Date.now() + 60e3; e.n = 0; }
  erros.set(lojaId, e);
}
function limparErros(lojaId) { erros.delete(lojaId); }

module.exports = { login, lerToken, exigirDono, bloqueado, registrarErro, limparErros };
