const test = require('node:test');
const assert = require('node:assert');
const yukle = () => import('../arayuz/bilesen/model-secenek.js');

test('hesap türüne göre doğru model listesi', async () => {
  const m = await yukle();
  const liste = [{ id: 'h-gm', tur: 'gemini' }, { id: 'h-cx', tur: 'codex' }, { id: 'h-oc', tur: 'opencode' }];
  assert.equal(m.hedefTuru('yerel', liste), 'claude');
  assert.equal(m.hedefTuru('otomatik', liste), 'claude');
  assert.deepEqual(m.secenekler('claude').modeller.map(x => x[0]), ['opus', 'sonnet', 'haiku', 'fable']);
  assert.ok(m.secenekler(m.hedefTuru('h-gm', liste)).modeller.every(x => x[0].startsWith('gemini-')));
  assert.deepEqual(m.secenekler('gemini').eforlar, [], 'Gemini CLI efor almaz');
  assert.ok(m.secenekler(m.hedefTuru('h-cx', liste)).modeller.every(x => x[0].startsWith('gpt-')));
  assert.deepEqual(m.secenekler(m.hedefTuru('h-oc', liste)).eforlar, []);
  assert.equal(m.hedefTuru('Mac-GM', []), 'gemini');
  assert.equal(m.hedefTuru('Mac-GC', []), 'claude', 'eski -GC yuvası ayrı sağlayıcı değil');
});

test('hesap değişince sağlayıcı varsayılanı', async () => {
  const m = await yukle();
  assert.deepEqual(m.varsayilanSecim('gemini', 'opus', 'max'), { model: 'gemini-4-argon', efor: null });
  assert.deepEqual(m.varsayilanSecim('opencode', 'opus', 'max'), { model: 'opencode/deepseek-v4.1-flash-free', efor: null });
  assert.deepEqual(m.varsayilanSecim('claude', 'opus', 'max'), { model: 'opus', efor: 'max' });
});
