const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { quoteEnv, setEnvValues, normalizeField } = require('../src/settings');
const { cleanKnightCustom } = require('../src/knight');

test('quoteEnv: só põe aspas quando precisa', () => {
  assert.equal(quoteEnv('abc123'), 'abc123');
  assert.equal(quoteEnv('tem espaço'), "'tem espaço'");
  assert.equal(quoteEnv("it's"), '"it\'s"');
  assert.throws(() => quoteEnv(`'"`), /aspas/);
});

test('setEnvValues: troca, descomenta, comenta e acrescenta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-'));
  const f = path.join(dir, '.env');
  fs.writeFileSync(f, 'A=1\n# B=\nC=3\n');
  setEnvValues(f, { A: '9', B: 'x y', C: null, D: 'novo' });
  assert.equal(fs.readFileSync(f, 'utf8'), "A=9\nB='x y'\n# C=\nD=novo\n");
  fs.rmSync(dir, { recursive: true });
});

test('normalizeField: limites e tipos', () => {
  const txt = { key: 'BOT_NAME', type: 'text', label: 'Nome', max: 5 };
  assert.equal(normalizeField(txt, '  Zote '), 'Zote');
  assert.throws(() => normalizeField(txt, 'comprido demais'), /máximo/);
});

test('cleanKnightCustom: valida nomes, conflitos e resposta', () => {
  const ok = cleanKnightCustom({ '!Regras': { aliases: ['R', 'r'], response: 'linha 1\nlinha 2', vip: true } });
  assert.deepEqual(ok, { regras: { aliases: ['r'], response: 'linha 1 linha 2', vip: true } });
  assert.throws(() => cleanKnightCustom({ morte: { response: 'x' } }), /já é um comando/);
  assert.throws(() => cleanKnightCustom({ a: { response: 'x' }, b: { aliases: ['a'], response: 'y' } }), /repetido/);
  assert.throws(() => cleanKnightCustom({ 'com espaço': { response: 'x' } }), /nome inválido/);
  assert.throws(() => cleanKnightCustom({ vazio: { response: '  ' } }), /vazia/);
  assert.throws(() => cleanKnightCustom({ grande: { response: 'x'.repeat(451) } }), /450/);
});
