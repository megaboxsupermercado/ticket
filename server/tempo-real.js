// Conexão em tempo real (Socket.IO) com as telas.
// Cada tela de loja (TV, balcão) entra na sala "loja:<id>"; o painel do gestor entra na sala "dono".
const { Server } = require('socket.io');
const config = require('./config');
const dados = require('./dados');
const auth = require('./auth');

let io = null;

const sala = (lojaId) => `loja:${lojaId}`;

function emitirParaLoja(lojaId, evento, conteudo) {
  if (io) io.to(sala(lojaId)).emit(evento, conteudo);
}

// Avisa as telas da loja e o painel do gestor que algo mudou.
async function difundir(lojaId, chamada) {
  const estado = await dados.estadoPainel(lojaId);
  emitirParaLoja(lojaId, 'estado', estado);
  // A chamada vai com o nome e a foto do operador, para a TV anunciar.
  if (chamada) {
    emitirParaLoja(lojaId, 'chamada', estado.atual && estado.atual.id === chamada.id ? estado.atual : chamada);
  }
  emitirParaLoja(lojaId, 'balcao');
  io.to('dono').emit('mudou', { loja_id: lojaId });
}

function ligar(server) {
  io = new Server(server);
  io.on('connection', async (socket) => {
    socket.emit('versao', config.versao);
    const { chave, token } = socket.handshake.auth || {};
    const d = auth.lerToken(token);
    if (d && d.perfil === 'dono') {
      socket.join('dono');
      return;
    }
    try {
      const loja = await dados.lojaPorChave(chave);
      if (!loja) {
        socket.emit('chave_invalida');
        return socket.disconnect(true);
      }
      socket.join(sala(loja.id));
      socket.emit('estado', await dados.estadoPainel(loja.id));
    } catch (e) {
      // Falha passageira (ex.: banco reiniciando): a tela tenta de novo sozinha.
      console.error(e);
      socket.disconnect(true);
    }
  });
  return io;
}

module.exports = { ligar, difundir, emitirParaLoja };
