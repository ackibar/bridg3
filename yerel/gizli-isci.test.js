'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { gizliListe, gizliMi } = require('./gizli-isci');
const { planla, yuvaSec, yuvaninHesabi, isciAdi, HESAP_YUVALARI } = require('./dagitici');
const ho = require('./havuz-ozet');

const kararlar = ['Mac-CX', 'Mac-GM'].map(hesap => ({ hesap, vites: 'yuksek', eszamanli: 3, model: 'guclu' }));
const rec = (id, extra = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'normal', ...extra });

test('varsayılan Codex gizli; ayar dizisi (boş dahil) olduğu gibi kullanılır', () => {
  assert.deepEqual(gizliListe({}), ['Mac-CX', 'Mac-OC2']);
  assert.deepEqual(gizliListe(null), ['Mac-CX', 'Mac-OC2']);
  assert.deepEqual(gizliListe({ gizli_isciler: [] }), []);
  assert.deepEqual(gizliListe({ gizli_isciler: ['Mac-OC', ' Mac-OC ', ''] }), ['Mac-OC']);
  assert.equal(gizliMi('Mac-CX', {}), true);
  assert.equal(gizliMi('Mac-CX', { gizli_isciler: [] }), false);
});

test('dağıtıcı gizli işçiye iş göndermez; ayar boşalınca geri gelir', () => {
  assert.equal(planla([rec('a')], kararlar, [], {}, {})[0].isci, 'Mac-GM');
  assert.deepEqual(planla([rec('a')], kararlar.slice(0, 1), [], {}, {}), []);
  assert.deepEqual(planla([rec('a', { kime: 'Mac-CX' })], kararlar, [], {}, {}), []);
  assert.equal(planla([rec('a')], kararlar.slice(0, 1), [], {}, { gizli_isciler: [] })[0].isci, 'Mac-CX');
});

test('havuz özeti gizli işçiyi saymaz ve listelemez', () => {
  const isler = [rec('a', { kime: 'Mac-CX', durum: 'bitti' }), rec('b', { kime: 'Mac-2', durum: 'bitti' })];
  const gizli = ho.havuzOzet(isler, undefined, ['Mac-CX', 'Mac-2'], { gizli: ['Mac-CX'] });
  assert.deepEqual(Object.keys(gizli.isciler), ['Mac-2']);
  assert.deepEqual(gizli.kapaliIsciler, ['Mac-2']);
  assert.equal(gizli.toplam, 1);
  assert.ok(!ho.ozetTablo(gizli).includes('Mac-CX'));
  assert.ok(Object.keys(ho.havuzOzet(isler, undefined, [], {}).isciler).includes('Mac-CX'));
});

test('Win-GM, Mac-GM hesabının ikinci yuvasıdır', () => {
  assert.deepEqual(HESAP_YUVALARI['Mac-GM'], ['Mac-GM', 'Win-GM']);
  assert.equal(yuvaninHesabi('Win-GM'), 'Mac-GM');
  assert.equal(isciAdi({ tur: 'gemini', cihaz: 'Win-GM' }), 'Mac-GM');
  const simdi = Date.now();
  const cihazlar = [{ ad: 'Win-GM', son: simdi, makine: 'Win' }];
  assert.equal(yuvaSec('Mac-GM', { proje: 'C:\\is' }, cihazlar, simdi), 'Win-GM');
  assert.equal(yuvaSec('Mac-GM', { kime: 'Win-GM' }, cihazlar, simdi), 'Win-GM');
  assert.equal(yuvaSec('Mac-GM', { proje: '/Users/x' }, [{ ad: 'Mac-GM', son: simdi }, ...cihazlar], simdi), 'Mac-GM');
});
