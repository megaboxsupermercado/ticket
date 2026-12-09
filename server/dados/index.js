// Junta todas as funções de dados num só objeto: require('./dados').emitir(...), .listarLojas(...) etc.
module.exports = {
  ...require('./lojas'),
  ...require('./videos'),
  ...require('./operadores'),
  ...require('./fila'),
  ...require('./relatorios'),
};
