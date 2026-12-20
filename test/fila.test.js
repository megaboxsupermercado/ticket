const test = require('node:test');
const assert = require('node:assert');
const { pool, migrar } = require('../server/db');
const fila = require('../server/dados');
const auth = require('../server/auth');

let L1, L2, ana, bia, caio;
const FOTO = 'data:image/png;base64,' + Buffer.from('fakepng').toString('base64');

async function zerarSenhas() {
  await pool.query('TRUNCATE senhas, estado_fila RESTART IDENTITY');
}

test.before(async () => {
  await pool.query('DROP TABLE IF EXISTS senhas, estado_fila, estado_dia, operadores, lojas, videos CASCADE');
  await migrar();
  L1 = (await pool.query('SELECT id FROM lojas')).rows[0].id;
  L2 = (await fila.criarLoja('Loja 2')).id;
  ana = { id: (await fila.criarOperador({ loja_id: L1, nome: 'Ana', codigo: '111', foto: FOTO })).id, nome: 'Ana' };
  bia = { id: (await fila.criarOperador({ loja_id: L1, nome: 'Bia', codigo: '222' })).id, nome: 'Bia' };
  caio = { id: (await fila.criarOperador({ loja_id: L2, nome: 'Caio', codigo: '111' })).id, nome: 'Caio' };
});
test.after(() => pool.end());

test('migração cria a primeira loja com a chave antiga', async () => {
  const l = await fila.lojaPorChave(process.env.CHAVE_LOJA || 'teste');
  assert.strictEqual(l.id, L1);
});

test('chave da loja aceita espaços e maiúsculas digitados sem querer', async () => {
  const { chave } = (await pool.query('SELECT chave FROM lojas WHERE id = $1', [L2])).rows[0];
  const digitada = '  ' + chave.charAt(0).toUpperCase() + chave.slice(1) + ' ';
  assert.strictEqual((await fila.lojaPorChave(digitada)).id, L2);
  assert.strictEqual((await fila.lojaPorChave(chave.toUpperCase())).id, L2);
  assert.strictEqual(await fila.lojaPorChave(chave + 'x'), null);
  assert.strictEqual(await fila.lojaPorChave('   '), null);
});

test('migração aproveita um banco da versão anterior', async () => {
  await pool.query('DROP TABLE IF EXISTS senhas, estado_fila, operadores, lojas CASCADE');
  await pool.query(`CREATE TABLE senhas (id SERIAL PRIMARY KEY, dia DATE NOT NULL, tipo CHAR(1) NOT NULL,
    numero INTEGER NOT NULL, codigo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'aguardando',
    emitida_em TIMESTAMPTZ NOT NULL DEFAULT now(), chamada_em TIMESTAMPTZ, finalizada_em TIMESTAMPTZ,
    operador TEXT, chamadas INTEGER NOT NULL DEFAULT 0, UNIQUE (dia, tipo, numero));
    CREATE TABLE estado_dia (dia DATE PRIMARY KEY, normais_seguidas INTEGER NOT NULL DEFAULT 0);
    INSERT INTO senhas (dia, tipo, numero, codigo, status, operador, chamada_em) VALUES ('2026-11-20','N',1,'N001','finalizada','Joao','2026-11-20 10:00-03');`);
  await migrar();
  await migrar(); // rodar duas vezes não quebra
  const { rows } = await pool.query('SELECT loja_id, operador FROM senhas');
  assert.strictEqual(rows.length, 1);
  assert.ok(rows[0].loja_id);
  const r = await fila.relatorio(null, '2026-11-20', '2026-11-20');
  assert.strictEqual(r.porOperador[0].operador, 'Joao');
  // recria o cenário dos outros testes
  await pool.query('DROP TABLE IF EXISTS senhas, estado_fila, operadores, lojas CASCADE');
  await migrar();
  L1 = (await pool.query('SELECT id FROM lojas')).rows[0].id;
  L2 = (await fila.criarLoja('Loja 2')).id;
  ana = { id: (await fila.criarOperador({ loja_id: L1, nome: 'Ana', codigo: '111', foto: FOTO })).id, nome: 'Ana' };
  bia = { id: (await fila.criarOperador({ loja_id: L1, nome: 'Bia', codigo: '222' })).id, nome: 'Bia' };
  caio = { id: (await fila.criarOperador({ loja_id: L2, nome: 'Caio', codigo: '111' })).id, nome: 'Caio' };
});

test('cada loja tem sua própria numeração', async () => {
  await zerarSenhas();
  const a = await fila.emitir(L1, 'N');
  const b = await fila.emitir(L1, 'P');
  const c = await fila.emitir(L2, 'N');
  const d = await fila.emitir(L1, 'N');
  assert.deepStrictEqual([a.codigo, b.codigo, c.codigo, d.codigo], ['N001', 'P001', 'N001', 'N002']);
});

test('não repete número com muitos toques ao mesmo tempo', async () => {
  await zerarSenhas();
  await Promise.all(Array.from({ length: 30 }, () => fila.emitir(L1, 'P')));
  const { rows } = await pool.query("SELECT COUNT(*)::int n, COUNT(DISTINCT numero)::int d FROM senhas WHERE tipo='P'");
  assert.strictEqual(rows[0].n, 30);
  assert.strictEqual(rows[0].n, rows[0].d);
});

test('alterna 2 normais para 1 preferencial', async () => {
  await zerarSenhas();
  for (const t of ['N', 'N', 'N', 'N', 'P', 'P']) await fila.emitir(L1, t);
  const ordem = [];
  for (let i = 0; i < 7; i++) {
    const s = await fila.chamarProxima(L1, ana);
    ordem.push(s && s.codigo);
  }
  assert.deepStrictEqual(ordem, ['N001', 'N002', 'P001', 'N003', 'N004', 'P002', null]);
});

test('preferencial que acaba de chegar espera 2 normais que já estavam na fila', async () => {
  await zerarSenhas();
  // Manhã sem preferencial: várias normais chamadas.
  for (const t of ['N', 'N', 'N']) await fila.emitir(L1, t);
  for (let i = 0; i < 3; i++) await fila.chamarProxima(L1, ana);
  // Duas pessoas esperando e chega uma preferencial.
  await fila.emitir(L1, 'N');
  await fila.emitir(L1, 'N');
  await fila.emitir(L1, 'P');
  const ordem = [];
  for (let i = 0; i < 3; i++) ordem.push((await fila.chamarProxima(L1, ana)).codigo);
  assert.deepStrictEqual(ordem, ['N004', 'N005', 'P001']);
});

test('sem normais na fila, a preferencial é chamada na hora', async () => {
  await zerarSenhas();
  await fila.emitir(L1, 'P');
  assert.strictEqual((await fila.chamarProxima(L1, ana)).codigo, 'P001');
});

test('uma loja não chama senhas da outra', async () => {
  await zerarSenhas();
  await fila.emitir(L2, 'N');
  assert.strictEqual(await fila.chamarProxima(L1, ana), null);
  assert.strictEqual((await fila.chamarProxima(L2, caio)).codigo, 'N001');
});

test('código do operador vale só na loja dele', async () => {
  assert.strictEqual((await fila.operadorPorCodigo(L1, '111')).nome, 'Ana');
  assert.strictEqual((await fila.operadorPorCodigo(L2, '111')).nome, 'Caio');
  assert.strictEqual(await fila.operadorPorCodigo(L2, '222'), null);
  assert.strictEqual(await fila.operadorPorCodigo(L1, 'abc'), null);
});

test('não aceita código repetido na mesma loja, mas aceita após desativar', async () => {
  await assert.rejects(fila.criarOperador({ loja_id: L1, nome: 'Outra', codigo: '222' }), /código/);
  const t = await fila.criarOperador({ loja_id: L1, nome: 'Temp', codigo: '999' });
  await fila.desativarOperador(t.id);
  assert.ok(await fila.criarOperador({ loja_id: L1, nome: 'Nova', codigo: '999' }));
});

test('valida nome, código e foto', async () => {
  await assert.rejects(fila.criarOperador({ loja_id: L1, nome: '', codigo: '123' }), /nome/);
  await assert.rejects(fila.criarOperador({ loja_id: L1, nome: 'X', codigo: '12' }), /3 números/);
  await assert.rejects(fila.criarOperador({ loja_id: L1, nome: 'X', codigo: '1234' }), /3 números/);
  // Operador antigo, cadastrado com 4 números antes da mudança: o banco continua aceitando.
  await pool.query("INSERT INTO operadores (loja_id, nome, codigo) VALUES ($1, 'Antigo', '4321')", [L1]);
  await assert.rejects(fila.criarOperador({ loja_id: L1, nome: 'X', codigo: '125', foto: 'data:text/html;base64,AAAA' }), /Foto/);
});

test('a chamada guarda o operador e a TV recebe nome e foto', async () => {
  await zerarSenhas();
  await fila.emitir(L1, 'N');
  await fila.chamarProxima(L1, ana);
  const p = await fila.estadoPainel(L1);
  assert.strictEqual(p.atual.operador, 'Ana');
  assert.strictEqual(p.atual.operador_id, ana.id);
  assert.strictEqual(p.atual.tem_foto, true);
  const f = await fila.fotoOperador(ana.id);
  assert.strictEqual(f.foto_tipo, 'image/png');
});

test('trocar a foto aumenta a versão (para a TV não usar a antiga)', async () => {
  await fila.atualizarOperador(ana.id, { nome: 'Ana', codigo: '111', foto: FOTO });
  const ops = await fila.listarOperadores(L1);
  assert.strictEqual(ops.find((o) => o.id === ana.id).foto_versao, 2);
  await fila.atualizarOperador(ana.id, { nome: 'Ana Paula', codigo: '111' });
  const o = (await fila.listarOperadores(L1)).find((x) => x.id === ana.id);
  assert.strictEqual(o.nome, 'Ana Paula');
  assert.strictEqual(o.foto_versao, 2);
  assert.strictEqual(o.tem_foto, true);
});

test('dois operadores atendem ao mesmo tempo e chamar a próxima finaliza só a sua', async () => {
  await zerarSenhas();
  for (let i = 0; i < 4; i++) await fila.emitir(L1, 'N');
  const a1 = await fila.chamarProxima(L1, ana);
  const b1 = await fila.chamarProxima(L1, bia);
  assert.notStrictEqual(a1.id, b1.id);
  await fila.chamarProxima(L1, ana);
  const { rows } = await pool.query('SELECT id, status FROM senhas WHERE id IN ($1, $2) ORDER BY id', [a1.id, b1.id]);
  assert.deepStrictEqual(rows.map((r) => r.status), ['finalizada', 'chamada']);
  const balcao = await fila.estadoBalcao(L1);
  assert.deepStrictEqual(balcao.atendendo.map((s) => s.operador).sort(), ['Ana Paula', 'Bia']);
});

test('dois operadores nunca chamam a mesma senha', async () => {
  await zerarSenhas();
  const ops = [];
  for (let i = 0; i < 5; i++) ops.push({ id: (await fila.criarOperador({ loja_id: L2, nome: 'Op' + i, codigo: '5' + i + '0' })).id });
  for (let i = 0; i < 10; i++) await fila.emitir(L2, 'N');
  const r = await Promise.all(ops.map((o) => fila.chamarProxima(L2, o)));
  assert.strictEqual(new Set(r.map((s) => s.codigo)).size, 5);
});

test('finalizar, ausente e repetir só valem na loja certa', async () => {
  await zerarSenhas();
  await fila.emitir(L1, 'N'); await fila.emitir(L1, 'N');
  const s = await fila.chamarProxima(L1, ana);
  assert.strictEqual(await fila.finalizar(L2, s.id), null);
  assert.strictEqual((await fila.repetir(L1, s.id)).chamadas, 2);
  assert.strictEqual((await fila.finalizar(L1, s.id)).status, 'finalizada');
  const s2 = await fila.chamarProxima(L1, ana);
  assert.strictEqual((await fila.ausente(L1, s2.id)).status, 'ausente');
});

test('senhas esperando de dias anteriores viram desistência', async () => {
  await zerarSenhas();
  await pool.query("INSERT INTO senhas (loja_id, dia, tipo, numero, codigo) VALUES ($1, CURRENT_DATE - 2, 'N', 1, 'N001')", [L1]);
  await fila.fecharDiasAnteriores();
  const { rows } = await pool.query('SELECT status FROM senhas');
  assert.strictEqual(rows[0].status, 'desistencia');
});

test('relatório por loja, por operador e somado', async () => {
  await zerarSenhas();
  await pool.query(`INSERT INTO senhas (loja_id, operador_id, operador, dia, tipo, numero, codigo, status, emitida_em, chamada_em, finalizada_em) VALUES
    ($1,$3,'Ana','2026-01-05','N',1,'N001','finalizada','2026-01-05 10:00:00-03','2026-01-05 10:10:00-03','2026-01-05 10:14:00-03'),
    ($1,$3,'Ana','2026-01-05','P',1,'P001','ausente','2026-01-05 10:05:00-03','2026-01-05 10:07:00-03',NULL),
    ($2,$4,'Caio','2026-01-05','N',1,'N001','finalizada','2026-01-05 11:00:00-03','2026-01-05 11:02:00-03','2026-01-05 11:08:00-03')`,
  [L1, L2, ana.id, caio.id]);
  const r1 = await fila.relatorio(L1, '2026-01-05', '2026-01-05');
  assert.strictEqual(r1.resumo.atendidas, 1);
  assert.strictEqual(r1.resumo.ausentes, 1);
  assert.strictEqual(r1.resumo.espera_max, 600);
  assert.strictEqual(r1.resumo.espera_media, 360);
  assert.strictEqual(r1.resumo.atendimento_medio, 240);
  const todas = await fila.relatorio(null, '2026-01-05', '2026-01-05');
  assert.strictEqual(todas.resumo.atendidas, 2);
  assert.deepStrictEqual(todas.porLoja.map((l) => l.atendidas), [1, 1]);
  assert.deepStrictEqual(todas.porOperador.map((o) => [o.operador, o.atendidas]), [['Ana Paula', 1], ['Caio', 1]]);
  assert.deepStrictEqual(todas.porHora.map((h) => h.hora), [10, 11]);
  const linhas = await fila.listaSenhas(null, '2026-01-05', '2026-01-05');
  assert.strictEqual(linhas.length, 3);
});

test('ao vivo mostra as duas lojas', async () => {
  await zerarSenhas();
  await fila.emitir(L1, 'N'); await fila.emitir(L1, 'P'); await fila.emitir(L2, 'N');
  await fila.chamarProxima(L2, caio);
  const v = await fila.aoVivo();
  assert.strictEqual(v.length, 2);
  assert.deepStrictEqual([v[0].espera_n, v[0].espera_p, v[1].espera_n], [1, 1, 0]);
  assert.strictEqual(v[1].atendendo[0].operador, 'Caio');
});

test('login do dono e limite de códigos errados', () => {
  const t = auth.login(process.env.SENHA_DONO || 'dono');
  assert.strictEqual(auth.lerToken(t).perfil, 'dono');
  assert.strictEqual(auth.login('errada'), null);
  assert.strictEqual(auth.lerToken(t + 'x'), null);
  for (let i = 0; i < 5; i++) auth.registrarErro(99);
  assert.ok(auth.bloqueado(99));
  assert.ok(!auth.bloqueado(98));
});

test('vídeo: guarda, lê trechos e liga na loja', async () => {
  const buf = Buffer.from('0123456789abcdef');
  const v = await fila.salvarVideo('Institucional', 'video/mp4', buf);
  assert.strictEqual(v.tamanho, 16);
  assert.strictEqual((await fila.trechoVideo(v.id, 0, 3)).toString(), '0123');
  assert.strictEqual((await fila.trechoVideo(v.id, 10, 15)).toString(), 'abcdef');
  const l = await fila.atualizarLoja(L1, { video_id: v.id, video_apos_seg: 90, video_som: true });
  assert.deepStrictEqual([l.video_id, l.video_apos_seg, l.video_som], [v.id, 90, true]);
  const cfg = await fila.lojaPorChave(process.env.CHAVE_LOJA || 'teste');
  assert.strictEqual(cfg.video_id, v.id);
  // mudar só o nome não mexe no vídeo
  assert.strictEqual((await fila.atualizarLoja(L1, { nome: 'Sumarézinho' })).video_id, v.id);
  // tempo mínimo de 15 s
  assert.strictEqual((await fila.atualizarLoja(L1, { video_apos_seg: 1 })).video_apos_seg, 15);
  await fila.apagarVideo(v.id);
  assert.strictEqual((await fila.lojaPorChave(process.env.CHAVE_LOJA || 'teste')).video_id, null);
});

test('pular senhas paradas tira da fila só as anteriores da loja escolhida', async () => {
  await zerarSenhas();
  for (let i = 0; i < 5; i++) await fila.emitir(L2, 'N'); // N001..N005
  await fila.emitir(L2, 'P');                              // P001, antes da N006
  await fila.emitir(L1, 'N');                              // outra loja
  const a = await fila.chamarProxima(L2, caio);            // N001 em atendimento
  assert.strictEqual(a.codigo, 'N001');
  await pool.query(`UPDATE senhas SET emitida_em = now() - interval '1 minute' WHERE loja_id = $1`, [L2]);
  await fila.emitir(L2, 'N');                              // N006
  await fila.emitir(L2, 'P');                              // P002, depois da N006

  const r = await fila.pularFilaAte(L2, 6);
  assert.deepStrictEqual(r, { normais: 4, preferenciais: 1 });
  const { rows } = await pool.query('SELECT codigo FROM senhas WHERE loja_id = $1 ORDER BY id', [L2]);
  assert.deepStrictEqual(rows.map((x) => x.codigo), ['N001', 'N006', 'P002']);
  assert.strictEqual((await fila.contagem(L1)).N, 1);
  assert.strictEqual((await fila.chamarProxima(L2, caio)).codigo, 'N006');
  assert.strictEqual((await fila.emitir(L2, 'N')).codigo, 'N007');
  const vivo = (await fila.aoVivo()).find((l) => l.id === L2);
  assert.strictEqual(vivo.primeira_n, 7);
  assert.strictEqual(vivo.ultima_n, 7);
});

test('segunda loja criada na primeira vez quando LOJA2_NOME está definido', async () => {
  await pool.query('DROP TABLE IF EXISTS senhas, estado_fila, operadores, lojas, videos CASCADE');
  process.env.LOJA_NOME = 'Sumarézinho';
  process.env.LOJA2_NOME = 'Planalto Verde';
  await migrar();
  await migrar();
  const l = await fila.listarLojas();
  assert.deepStrictEqual(l.map((x) => x.nome), ['Sumarézinho', 'Planalto Verde']);
  assert.notStrictEqual(l[0].chave, l[1].chave);
  delete process.env.LOJA_NOME; delete process.env.LOJA2_NOME;
});
