'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const arka = require('./opencode-arka');
const or = require('./openrouter-serit');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'or-serit-'));

test('eşik 950, Inkling ilk model', () => {
  assert.strictEqual(or.ESIK, 950);
  assert.strictEqual(or.OR_MODEL, arka.YUVA_BIRINCIL_MODELLER.B);
  assert.strictEqual(arka.VARSAYILAN_MODELLER_OR[0], or.OR_MODEL);
});

test('Mac-OR zinciri Inkling ile başlar', () => {
  const z = arka.modelZinciri({ cihaz: 'Mac-OR' });
  assert.strictEqual(z[0], or.OR_MODEL);
});

test('özet zinciri: sayaç düşükken Inkling ilk', () => {
  const dizin = gecici();
  const z = or.ozetZinciri(['a/x:free', or.OR_MODEL], { dizin });
  assert.deepStrictEqual(z, [or.OR_MODEL, 'a/x:free']);
});

test('özet zinciri: 950\'de OpenRouter atlanır', () => {
  const dizin = gecici();
  for (let i = 0; i < 950; i++) arka.sayacArtir(dizin, or.OR_MODEL);
  assert.strictEqual(or.durum(dizin).uygun, false);
  assert.deepStrictEqual(or.ozetZinciri(['a/x:free', or.OR_MODEL], { dizin }), ['a/x:free']);
});

test('sonucuSay: OpenRouter dışı model sayılmaz, 429 soğutur', () => {
  const dizin = gecici();
  or.sonucuSay('opencode/foo', { kod: 0 }, { dizin });
  assert.strictEqual(or.durum(dizin).gunluk, 0);
  or.sonucuSay(or.OR_MODEL, { kod: 1, hata: '429 rate limit' }, { dizin });
  const d = or.durum(dizin);
  assert.strictEqual(d.gunluk, 1);
  assert.strictEqual(d.uygun, false);
});

test('özet sayacı Mac-OR köprü dizinindedir (aynı OpenRouter kotası)', () => {
  assert.strictEqual(or.sayacDizini('/ev'), path.join('/ev', '.cihaz-koprusu-or'));
});
