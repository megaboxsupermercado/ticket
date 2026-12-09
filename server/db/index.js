const { pool } = require('./conexao');
const { migrar } = require('./migracao');

module.exports = { pool, migrar };
