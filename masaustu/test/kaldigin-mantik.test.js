// Kaldığın işler arka plan yenilemesi: sekme gizliyken ağ/disk turu yapılmaz, görünürken seyrek tazelenir.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'kaldigin-mantik.js')).href);

test('kaldığın işler: 5 dakikalık yenileme, gizliyken hiç yenileme yok', async () => {
  const m = await yukle();
  assert.equal(m.YENILEME_MS, 300000);
  assert.equal(m.gizliMi({ hidden: true }), true);
  assert.equal(m.gizliMi({ hidden: false }), false);
  assert.equal(m.gizliMi(null), false);
  assert.equal(m.yenilenmeliMi({ belge: { hidden: true } }), false);
  assert.equal(m.yenilenmeliMi({ belge: { hidden: false } }), true);
});

test('kaldığın işler: canlı olaylar 30 sn içinde birleşir, gizliyken hiç tur atmaz', async () => {
  const { CANLI_ESIK_MS, yenilenmeliMi } = await yukle();
  const simdi = 1000000;
  assert.equal(CANLI_ESIK_MS, 30000);
  assert.equal(yenilenmeliMi({ belge: { hidden: false }, simdi, sonCanli: simdi - 29999 }), false);
  assert.equal(yenilenmeliMi({ belge: { hidden: false }, simdi, sonCanli: simdi - 30000 }), true);
  assert.equal(yenilenmeliMi({ belge: { hidden: true }, simdi, sonCanli: 0 }), false);
});
