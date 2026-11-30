// Biyometri yeteneğinin arka planda ve zaman aşımıyla belirlenmesi (ana/biyometri.js): Touch ID sorgusu pencere
// açılışını beklemez; 3 sn aşarsa "yok" sayılır. Gerçek Electron gerekmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const { belirle, arkaPlanda, VARSAYILAN_MS } = require('../ana/biyometri');

test('belirle: hemen gelen yetenek aynen döner', async () => {
  const dogrula = async () => {};
  const r = await belirle(() => ({ tur: 'touchid', dogrula }), { ms: 50 });
  assert.equal(r.tur, 'touchid');
  assert.equal(r.dogrula, dogrula);
  assert.equal(r.zamanAsimi, undefined);
});

test('belirle: yetenek yoksa tur null; hata da "yok" sayılır', async () => {
  assert.deepEqual(await belirle(() => ({ tur: null }), { ms: 50 }), { tur: null });
  const hatali = await belirle(async () => { throw new Error('boom'); }, { ms: 50 });
  assert.equal(hatali.tur, null);
  assert.equal(hatali.hata.message, 'boom');
});

test('belirle: takılan Touch ID sorgusu zaman aşımında yok sayılır', async () => {
  const bas = Date.now();
  const r = await belirle(() => new Promise(() => {}), { ms: 60 });
  assert.equal(r.tur, null);
  assert.equal(r.zamanAsimi, true);
  assert.ok(Date.now() - bas < 1000, 'zaman aşımı sınırında döner');
  assert.equal(VARSAYILAN_MS, 3000);
});

test('arkaPlanda: yer tutucu hemen kullanılabilir, pencere beklemez; yetenek sonradan yazılır', async () => {
  let coz;
  const asili = new Promise(r => { coz = r; });
  const { biyometri, bitti } = arkaPlanda(() => asili, { ms: 5000 });
  assert.equal(biyometri.tur, null, 'çağıran anında devam eder');
  assert.equal(biyometri.dogrula, undefined);
  coz({ tur: 'touchid', dogrula: async () => {} });
  const sonuc = await bitti;
  assert.equal(sonuc.tur, 'touchid');
  assert.equal(biyometri.tur, 'touchid');
  assert.equal(typeof biyometri.dogrula, 'function');
});

test('arkaPlanda: zaman aşımında yer tutucu "yok" kalır', async () => {
  const { biyometri, bitti } = arkaPlanda(() => new Promise(() => {}), { ms: 40 });
  const sonuc = await bitti;
  assert.equal(sonuc.zamanAsimi, true);
  assert.equal(biyometri.tur, null);
  assert.equal(biyometri.dogrula, undefined);
});
