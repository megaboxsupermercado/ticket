// Todas as configurações do servidor num lugar só.
// Os valores vêm das variáveis de ambiente (arquivo .env no computador, aba Environment no Render).
const crypto = require('crypto');

const env = process.env;
const numero = (valor, padrao) => (valor === undefined || valor === '' ? padrao : Number(valor));

const config = {
  porta: numero(env.PORT, 3000),

  // Banco PostgreSQL
  bancoUrl: env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/senhas',
  bancoSsl: env.DATABASE_SSL === 'true',

  // Fuso da loja: o "dia" da senha e os relatórios usam o horário de Brasília.
  fuso: env.TZ_LOJA || 'America/Sao_Paulo',

  // Lojas criadas na primeira vez que o sistema sobe (depois, edite no painel do gestor).
  // São lidas na hora em que o banco é criado (por isso "get"), e não quando o arquivo é carregado.
  get lojaNome() { return env.LOJA_NOME || 'Loja 1'; },
  get lojaChave() { return env.CHAVE_LOJA || 'teste'; },
  get loja2Nome() { return env.LOJA2_NOME || ''; },

  // Acesso do gestor
  senhaGestor: env.SENHA_DONO || 'dono',
  segredoSessao: env.SEGREDO_SESSAO || crypto.randomBytes(32).toString('hex'),
  horasLogin: 24 * 7,

  // Regras da fila
  normaisPorPreferencial: numero(env.NORMAIS_POR_PREFERENCIAL, 2),
  digitosCodigo: 3, // tamanho do código do operador (o balcão usa o mesmo número em public/js/comum/config.js)
  errosAteBloquear: 5, // códigos errados seguidos no balcão
  bloqueioSeg: 60,

  // Limites de envio
  maxVideoBytes: numero(env.MAX_VIDEO_MB, 100) * 1024 * 1024,
  maxFotoBytes: 1024 * 1024,
  maxJson: '3mb',
  trechoVideoBytes: 4 * 1024 * 1024, // o vídeo é enviado em pedaços de até 4 MB

  // De quanto em quanto tempo o servidor fecha os dias anteriores e atualiza as telas.
  rotinaMin: 10,

  // Versão do sistema: muda a cada publicação. As telas recarregam sozinhas quando ela muda.
  versao: env.RENDER_GIT_COMMIT || String(Date.now()),
};

// Avisa no log quando falta uma configuração importante (o sistema funciona, mas fica inseguro).
config.avisarFaltando = function avisarFaltando() {
  const faltando = [
    ['SENHA_DONO', 'a senha do gestor fica "dono"'],
    ['CHAVE_LOJA', 'a chave da primeira loja fica "teste"'],
    ['SEGREDO_SESSAO', 'o gestor precisa entrar de novo a cada reinício'],
  ].filter(([nome]) => !env[nome]);
  for (const [nome, efeito] of faltando) console.warn(`Atenção: ${nome} não foi definida; ${efeito}.`);
};

module.exports = config;
