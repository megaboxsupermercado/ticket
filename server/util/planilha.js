// Monta a planilha CSV (aberta pelo Excel) com a lista de senhas do período.
const CABECALHO = ['Loja', 'Dia', 'Senha', 'Tipo', 'Situação', 'Operador', 'Emitida', 'Chamada', 'Finalizada',
  'Espera (min)', 'Atendimento (min)'];
const NOME_TIPO = { N: 'Normal', P: 'Preferencial' };

// Segundos -> minutos com vírgula (padrão brasileiro do Excel).
const minutos = (s) => (s == null ? '' : (s / 60).toFixed(1).replace('.', ','));
// Cada valor entre aspas (aspas internas dobradas) e separado por ponto e vírgula.
const linhaCsv = (valores) => valores.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';');

function montarCsv(linhas) {
  const corpo = [CABECALHO, ...linhas.map((l) => [
    l.loja, l.dia, l.codigo, NOME_TIPO[l.tipo], l.status, l.operador || '', l.emitida || '', l.chamada || '',
    l.finalizada || '', minutos(l.espera_seg), minutos(l.atendimento_seg),
  ])].map(linhaCsv).join('\r\n');
  return '﻿' + corpo; // BOM para o Excel abrir os acentos corretamente
}

module.exports = { montarCsv };
