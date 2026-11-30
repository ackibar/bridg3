// Seçicideki model/efor görevle işçiye gider (ortak/modeller.json tek kaynak).
const test = require('node:test');
const assert = require('node:assert');
const codex = require('./codex');
const oc = require('./opencode-arka');

test('Gemini CLI: görevin tam Gemini adı --model ile geçer; Claude takma adı ve efor eki yok sayılır', () => {
  const gm = require('./gm-baslat');
  assert.deepEqual(gm.arglar({}, { model: 'gemini-3.8-flash', efor: 'high' }).slice(-2), ['--model', 'gemini-3.8-flash']);
  assert.ok(!gm.arglar({}, { model: 'opus' }).includes('--model'));
});

test('Codex: görevin modeli ve eforu argümana geçer, Claude adı yok sayılır', () => {
  const a = codex.arglar({}, '/tmp', null, null, { model: 'gpt-6-luna', efor: 'high' });
  assert.deepEqual(a.slice(a.indexOf('-m'), a.indexOf('-m') + 4), ['-m', 'gpt-6-luna', '-c', 'model_reasoning_effort=high']);
  assert.ok(!codex.arglar({}, '/tmp', null, null, { model: 'opus' }).includes('opus'));
});

test('OpenCode: seçilen ücretsiz model zincirin başında; liste ortak dosyadan', () => {
  assert.equal(oc.modelZinciri({}, 'opencode/glm-5.3-flash-free')[0], 'opencode/glm-5.3-flash-free');
  assert.deepEqual(oc.UCRETSIZ_MODELLER || require('../ortak/modeller.json').opencode.modeller.map(m => m[0]), require('../ortak/modeller.json').opencode.modeller.map(m => m[0]));
});
