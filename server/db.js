const crypto = require('crypto');
const { Pool, types } = require('pg');

// Datas (DATE) voltam como texto AAAA-MM-DD, sem conversão de fuso.
types.setTypeParser(1082, (v) => v);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/senhas',
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

// Fuso da loja: o "dia" da senha e os relatórios usam o horário de Brasília.
const TZ = process.env.TZ_LOJA || 'America/Sao_Paulo';

function novaChave() {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(10), (b) => letras[b % letras.length]).join('');
}

async function migrar() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS lojas (
      id        SERIAL PRIMARY KEY,
      nome      TEXT        NOT NULL,
      chave     TEXT        NOT NULL UNIQUE,
      criada_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS operadores (
      id        SERIAL PRIMARY KEY,
      loja_id   INTEGER     NOT NULL REFERENCES lojas(id),
      nome      TEXT        NOT NULL,
      codigo    TEXT        NOT NULL,
      foto      BYTEA,
      foto_tipo TEXT,
      foto_versao INTEGER   NOT NULL DEFAULT 0,
      ativo     BOOLEAN     NOT NULL DEFAULT true,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS operadores_codigo_ativo ON operadores (loja_id, codigo) WHERE ativo;
    -- Código do operador: 3 números (operadores antigos, de 4 números, continuam válidos até serem editados).
    ALTER TABLE operadores DROP CONSTRAINT IF EXISTS operadores_codigo_check;
    ALTER TABLE operadores ADD CONSTRAINT operadores_codigo_check CHECK (codigo ~ '^[0-9]{3,4}$');

    CREATE TABLE IF NOT EXISTS senhas (
      id            SERIAL PRIMARY KEY,
      dia           DATE        NOT NULL,
      tipo          CHAR(1)     NOT NULL CHECK (tipo IN ('N','P')),
      numero        INTEGER     NOT NULL,
      codigo        TEXT        NOT NULL,
      status        TEXT        NOT NULL DEFAULT 'aguardando'
                    CHECK (status IN ('aguardando','chamada','finalizada','ausente','desistencia')),
      emitida_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
      chamada_em    TIMESTAMPTZ,
      finalizada_em TIMESTAMPTZ,
      operador      TEXT,
      chamadas      INTEGER     NOT NULL DEFAULT 0
    );
    ALTER TABLE senhas ADD COLUMN IF NOT EXISTS loja_id INTEGER REFERENCES lojas(id);
    ALTER TABLE senhas ADD COLUMN IF NOT EXISTS operador_id INTEGER REFERENCES operadores(id);
    ALTER TABLE senhas DROP CONSTRAINT IF EXISTS senhas_dia_tipo_numero_key;

    CREATE TABLE IF NOT EXISTS estado_fila (
      loja_id           INTEGER NOT NULL REFERENCES lojas(id),
      dia               DATE    NOT NULL,
      normais_seguidas  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (loja_id, dia)
    );
    DROP TABLE IF EXISTS estado_dia;

    CREATE TABLE IF NOT EXISTS videos (
      id        SERIAL PRIMARY KEY,
      nome      TEXT        NOT NULL,
      tipo      TEXT        NOT NULL,
      tamanho   INTEGER     NOT NULL,
      dados     BYTEA       NOT NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE lojas ADD COLUMN IF NOT EXISTS video_id INTEGER REFERENCES videos(id) ON DELETE SET NULL;
    ALTER TABLE lojas ADD COLUMN IF NOT EXISTS video_apos_seg INTEGER NOT NULL DEFAULT 120;
    ALTER TABLE lojas ADD COLUMN IF NOT EXISTS video_som BOOLEAN NOT NULL DEFAULT false;
  `);

  // Primeira loja: usa a CHAVE_LOJA antiga para que o totem e a TV já instalados continuem funcionando.
  const { rows } = await pool.query('SELECT id FROM lojas ORDER BY id LIMIT 1');
  let primeira = rows[0] && rows[0].id;
  if (!primeira) {
    const r = await pool.query('INSERT INTO lojas (nome, chave) VALUES ($1, $2) RETURNING id', [
      process.env.LOJA_NOME || 'Loja 1',
      process.env.CHAVE_LOJA || 'teste',
    ]);
    primeira = r.rows[0].id;
    // Segunda loja criada junto na primeira vez, se configurada.
    if (process.env.LOJA2_NOME) {
      await pool.query('INSERT INTO lojas (nome, chave) VALUES ($1, $2)', [process.env.LOJA2_NOME, novaChave()]);
    }
  }
  await pool.query('UPDATE senhas SET loja_id = $1 WHERE loja_id IS NULL', [primeira]);
  await pool.query(`
    ALTER TABLE senhas ALTER COLUMN loja_id SET NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS senhas_loja_numero ON senhas (loja_id, dia, tipo, numero);
    CREATE INDEX IF NOT EXISTS senhas_loja_dia_status ON senhas (loja_id, dia, status);
    CREATE INDEX IF NOT EXISTS senhas_emitida ON senhas (emitida_em);
    DROP INDEX IF EXISTS senhas_dia_status;
  `);
}

module.exports = { pool, migrar, TZ, novaChave };
