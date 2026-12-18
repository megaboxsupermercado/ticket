// Relatórios do painel do gestor (por loja, operador, dia e horário) e a lista para a planilha.
const config = require('../config');
const { pool, transacao } = require('../db/conexao');

const ESPERA = `EXTRACT(EPOCH FROM (s.chamada_em - s.emitida_em))`;
const ATEND = `EXTRACT(EPOCH FROM (s.finalizada_em - s.chamada_em))`;
const MEDIDAS = `
  COUNT(*)::int                                              AS emitidas,
  COUNT(*) FILTER (WHERE s.status = 'finalizada')::int       AS atendidas,
  COUNT(*) FILTER (WHERE s.status = 'ausente')::int          AS ausentes,
  COUNT(*) FILTER (WHERE s.status = 'desistencia')::int      AS desistencias,
  ROUND(AVG(${ESPERA}))::int                                 AS espera_media,
  ROUND(MAX(${ESPERA}))::int                                 AS espera_max,
  ROUND(AVG(${ESPERA}) FILTER (WHERE s.tipo = 'N'))::int     AS espera_media_n,
  ROUND(AVG(${ESPERA}) FILTER (WHERE s.tipo = 'P'))::int     AS espera_media_p,
  ROUND(AVG(${ATEND}) FILTER (WHERE s.status = 'finalizada'))::int AS atendimento_medio`;

async function relatorio(lojaId, de, ate) {
  const p = [de, ate, lojaId || null];
  const filtro = `s.dia BETWEEN $1 AND $2 AND ($3::int IS NULL OR s.loja_id = $3)`;

  const [resumo, porDia, porHora, porOperador, porLoja] = await Promise.all([
    pool.query(`SELECT ${MEDIDAS} FROM senhas s WHERE ${filtro}`, p),
    pool.query(
      `SELECT to_char(s.dia, 'YYYY-MM-DD') AS dia, ${MEDIDAS}
         FROM senhas s WHERE ${filtro} GROUP BY s.dia ORDER BY s.dia`, p),
    pool.query(
      `SELECT EXTRACT(HOUR FROM s.emitida_em AT TIME ZONE '${config.fuso}')::int AS hora, ${MEDIDAS}
         FROM senhas s WHERE ${filtro} GROUP BY hora ORDER BY hora`, p),
    pool.query(
      `SELECT s.operador_id, COALESCE(o.nome, s.operador) AS operador, l.nome AS loja,
              (o.foto IS NOT NULL) AS tem_foto, o.foto_versao, ${MEDIDAS}
         FROM senhas s JOIN lojas l ON l.id = s.loja_id LEFT JOIN operadores o ON o.id = s.operador_id
        WHERE ${filtro} AND s.chamada_em IS NOT NULL
        GROUP BY s.operador_id, COALESCE(o.nome, s.operador), l.id, l.nome, o.foto, o.foto_versao
        ORDER BY atendidas DESC`, p),
    pool.query(
      `SELECT l.id, l.nome, ${MEDIDAS}
         FROM senhas s JOIN lojas l ON l.id = s.loja_id
        WHERE ${filtro} GROUP BY l.id ORDER BY l.id`, p),
  ]);

  return {
    resumo: resumo.rows[0],
    porDia: porDia.rows,
    porHora: porHora.rows,
    porOperador: porOperador.rows,
    porLoja: porLoja.rows,
  };
}

async function listaSenhas(lojaId, de, ate) {
  const { rows } = await pool.query(
    `SELECT l.nome AS loja, to_char(s.dia, 'DD/MM/YYYY') AS dia, s.codigo, s.tipo, s.status,
            COALESCE(o.nome, s.operador) AS operador,
            to_char(s.emitida_em AT TIME ZONE '${config.fuso}', 'HH24:MI:SS') AS emitida,
            to_char(s.chamada_em AT TIME ZONE '${config.fuso}', 'HH24:MI:SS') AS chamada,
            to_char(s.finalizada_em AT TIME ZONE '${config.fuso}', 'HH24:MI:SS') AS finalizada,
            ROUND(${ESPERA})::int AS espera_seg,
            ROUND(${ATEND})::int AS atendimento_seg
       FROM senhas s JOIN lojas l ON l.id = s.loja_id LEFT JOIN operadores o ON o.id = s.operador_id
      WHERE s.dia BETWEEN $1 AND $2 AND ($3::int IS NULL OR s.loja_id = $3)
      ORDER BY l.id, s.emitida_em`,
    [de, ate, lojaId || null]
  );
  return rows;
}

// Quantos atendimentos cada loja tem guardados, e de quando a quando (para a aba Lojas).
async function resumoHistorico() {
  const { rows } = await pool.query(
    `SELECT loja_id, COUNT(*)::int AS total,
            to_char(MIN(emitida_em) AT TIME ZONE '${config.fuso}', 'DD/MM/YYYY HH24:MI') AS primeira,
            to_char(MAX(emitida_em) AT TIME ZONE '${config.fuso}', 'DD/MM/YYYY HH24:MI') AS ultima
       FROM senhas GROUP BY loja_id`
  );
  return rows;
}

// Apaga as senhas de uma loja emitidas até uma data e hora (no fuso da loja), para tirar testes
// dos relatórios. Outras lojas, operadores e configurações não são tocados.
async function apagarSenhas(lojaId, ate) {
  return transacao(async (c) => {
    const r = await c.query(
      `DELETE FROM senhas WHERE loja_id = $1 AND emitida_em < (($2::timestamp + interval '1 minute') AT TIME ZONE '${config.fuso}')`,
      [lojaId, ate]
    );
    // Dias que ficaram sem nenhuma senha recomeçam a alternância normal/preferencial do zero.
    await c.query(
      `DELETE FROM estado_fila e WHERE e.loja_id = $1
          AND NOT EXISTS (SELECT 1 FROM senhas s WHERE s.loja_id = e.loja_id AND s.dia = e.dia)`,
      [lojaId]
    );
    return r.rowCount;
  });
}

module.exports = { relatorio, listaSenhas, resumoHistorico, apagarSenhas };
