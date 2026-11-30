'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { karar, sapma } = require('./vites');

const simdi = 1_800_000_000_000;
const hafta = (yuzde, leftDays = 3.5, extra = {}) => ({ hesap: 'Mac-2', pencere: 'hafta', yuzde, sifirlanma: simdi + leftDays * 86400000, okunma: simdi, ...extra });
const one = (xs, ayar) => karar(xs, ayar, simdi)[0];

test('hafta başında dengeli kullanım normaldir', () => assert.equal(one([hafta(46, 3.5)]).vites, 'normal'));
test('hafta sonunda çok kota kaldıysa yükseltir', () => assert.equal(one([hafta(20, 1)]).vites, 'yuksek'));
test('zamanın önünde giden kullanımı düşürür', () => assert.equal(one([hafta(80, 5)]).vites, 'dusuk'));
test('hedefe ulaşan uzun pencere durur', () => assert.equal(one([hafta(92)]).vites, 'dur'));
test('5s kotası doluysa uzun pencere ve kip ne olursa olsun durur', () => {
  assert.equal(one([hafta(5), { hesap: 'Mac-2', pencere: '5s', yuzde: 90 }], { vites_kip: 'tam' }).vites, 'dur');
});
test('uzun pencere okunamazsa yalnız 5s kuralını uygular ve gerekçeyi belirtir', () => {
  const x = one([{ hesap: 'Mac-2', pencere: 'hafta', hata: 'yok' }, { hesap: 'Mac-2', pencere: '5s', yuzde: 80 }]);
  assert.equal(x.vites, 'dusuk'); assert.match(x.gerekce, /Haftalık okunamadı/);
});
test('tahmini yüksek kararı normale indirir', () => assert.equal(one([hafta(20, 1, { tahmini: true })]).vites, 'normal'));
test('sakin kip normal tavanı ve ucuz modeli uygular', () => {
  const x = one([hafta(5)], { vites_kip: 'sakin' }); assert.equal(x.vites, 'normal'); assert.equal(x.model, 'ucuz'); assert.equal(x.eszamanli, 2);
});
test('tam kip dur dışında yükseltir', () => assert.equal(one([hafta(85)], { vites_kip: 'tam' }).vites, 'yuksek'));
test('otomatik kip varsayılandır', () => assert.equal(one([hafta(46)]).vites, 'normal'));
test('Gemini kapsamları ayrı karar alır, yönetici Mac karar dışıdır', () => {
  const r = karar([{ hesap: 'Mac', pencere: 'hafta', yuzde: 1 },
    { hesap: 'Mac-GM', kapsam: 'Gemini Models', pencere: 'hafta', yuzde: 5, sifirlanma: simdi + 86400000 },
    { hesap: 'Mac-GM', kapsam: 'Claude and GPT models', pencere: 'hafta', yuzde: 80, sifirlanma: simdi + 5 * 86400000 }], {}, simdi);
  assert.equal(r.length, 2); assert.notEqual(r[0].vites, r[1].vites);
});

test('hesap başına kip ve hedef genel ayarı ezer', () => {
  const simdi = Date.UTC(2026, 9, 19);
  const olc = [
    { hesap: 'Mac-CX', pencere: 'ay', yuzde: 15, sifirlanma: simdi + 28 * 86400000, okunma: simdi },
    { hesap: 'Mac-2', pencere: '5s', yuzde: 10, sifirlanma: simdi + 3600000, okunma: simdi },
  ];
  const k = karar(olc, { vites_kip: 'sakin', vites_hesaplar: { 'Mac-CX': { kip: 'tam', hedef: 100 } } }, simdi);
  const cx = k.find(x => x.hesap === 'Mac-CX'), m2 = k.find(x => x.hesap === 'Mac-2');
  assert.equal(cx.vites, 'yuksek');
  assert.notEqual(m2.vites, 'yuksek');
});

test('Mac-OC gun penceresiyle vites kararı üretir ve hedef dolunca durur', () => {
  const k1 = karar([{ hesap: 'Mac-OC', pencere: 'gun', yuzde: 10, sifirlanma: simdi + 0.5 * 86400000, okunma: simdi }], {}, simdi);
  assert.equal(k1[0].hesap, 'Mac-OC');
  assert.notEqual(k1[0].vites, 'dur');
  const k2 = karar([{ hesap: 'Mac-OC', pencere: 'gun', yuzde: 95, sifirlanma: simdi + 0.5 * 86400000, okunma: simdi }], {}, simdi);
  assert.equal(k2[0].vites, 'dur');
});

test('sapma geçen oranı doğru hesaplar: haftanın yarısı, 5 gün kala düşük', () => {
  const s = sapma({ pencere: 'hafta', yuzde: 50, sifirlanma: simdi + 5 * 86400000 }, 92, simdi);
  assert.equal(s.uzunluk, 7 * 86400000);
  assert.equal(s.kalanMs, 5 * 86400000);
  assert.ok(Math.abs(s.fark - (50 - (2 / 7) * 92)) < 1e-9, `beklenen fark ${50 - (2 / 7) * 92}, gelen ${s.fark}`);
  const x = one([hafta(50, 5)]);
  assert.equal(x.vites, 'dusuk');
  assert.equal(x.eszamanli, 1);
  assert.equal(x.model, 'ucuz');
  assert.equal(x.gerekce, 'Kota zamanın önünde');
});

test('vites hedefi 100 üstünde 100 kabul edilir: hedef 150, %100 kullanım durur', () => {
  const x = one([hafta(100, 3.5)], { vites_hedef: 150 });
  assert.equal(x.vites, 'dur');
  assert.equal(x.eszamanli, 0);
  assert.equal(x.model, 'ucuz');
  assert.equal(x.gerekce, 'Hedef kota (%100) doldu');
});

test('5s tam %75, uzun pencere gerideyken de düşük vitese çeker', () => {
  const x = one([hafta(5, 3.5), { hesap: 'Mac-2', pencere: '5s', yuzde: 75, okunma: simdi }]);
  assert.equal(x.vites, 'dusuk');
  assert.equal(x.eszamanli, 1);
  assert.equal(x.model, 'ucuz');
  assert.equal(x.gerekce, 'Kota kullanımının gerisinde; 5s kotası yüksek');
});

test('yalnız 5s ölçümü tam %75 ise düşük vites verir', () => {
  const x = one([{ hesap: 'Mac-2', pencere: '5s', yuzde: 75, okunma: simdi }]);
  assert.equal(x.vites, 'dusuk');
  assert.equal(x.eszamanli, 1);
  assert.equal(x.model, 'ucuz');
  assert.equal(x.gerekce, '5s kotası yüksek');
});

test('eszamanli her vites için DURUM tablosuyla aynıdır', () => {
  const dur = one([hafta(92)]);
  assert.deepEqual([dur.vites, dur.eszamanli], ['dur', 0]);
  const dusuk = one([hafta(80, 5)]);
  assert.deepEqual([dusuk.vites, dusuk.eszamanli], ['dusuk', 1]);
  const normal = one([hafta(46, 3.5)]);
  assert.deepEqual([normal.vites, normal.eszamanli], ['normal', 2]);
  const yuksek = one([hafta(20, 4)]);
  assert.deepEqual([yuksek.vites, yuksek.eszamanli], ['yuksek', 3]);
});

test('model ve gerekçe kararın vitesiyle tutarlıdır', () => {
  const dur = one([hafta(92)]);
  assert.deepEqual([dur.model, dur.gerekce], ['ucuz', 'Hedef kota (%92) doldu']);
  const dusuk = one([hafta(80, 5)]);
  assert.deepEqual([dusuk.model, dusuk.gerekce], ['ucuz', 'Kota zamanın önünde']);
  const normal = one([hafta(46, 3.5)]);
  assert.deepEqual([normal.model, normal.gerekce], ['normal', 'Kota kullanımı dengeli']);
  const yuksek = one([hafta(20, 4)]);
  assert.deepEqual([yuksek.model, yuksek.gerekce], ['guclu', 'Kota kullanımının gerisinde']);
  const kisa = one([hafta(5, 3.5), { hesap: 'Mac-2', pencere: '5s', yuzde: 90, okunma: simdi }]);
  assert.deepEqual([kisa.vites, kisa.eszamanli, kisa.model, kisa.gerekce], ['dur', 0, 'ucuz', '5s kotası dolu']);
});

test('sapma ters hesabı ters yönde de yakalar: haftanın ortasında %30 normal', () => {
  const x = one([hafta(30, 5)]);
  assert.equal(x.vites, 'normal');
  assert.equal(x.eszamanli, 2);
  assert.equal(x.model, 'normal');
  assert.equal(x.gerekce, 'Kota kullanımı dengeli');
});

test('vites hedefi 100 altındayken de ham değer kullanılır: hedef 60, %65 durur', () => {
  const x = one([hafta(65, 3.5)], { vites_hedef: 60 });
  assert.equal(x.vites, 'dur');
  assert.equal(x.eszamanli, 0);
  assert.equal(x.model, 'ucuz');
  assert.equal(x.gerekce, 'Hedef kota (%60) doldu');
});

test('5s eşiği tam sınırda: 74 yükseltmez, 75 ve 76 düşürür', () => {
  const uzun = hafta(5, 3.5);
  const d74 = one([uzun, { hesap: 'Mac-2', pencere: '5s', yuzde: 74, okunma: simdi }]);
  assert.deepEqual([d74.vites, d74.eszamanli], ['yuksek', 3]);
  const d75 = one([uzun, { hesap: 'Mac-2', pencere: '5s', yuzde: 75, okunma: simdi }]);
  assert.deepEqual([d75.vites, d75.eszamanli], ['dusuk', 1]);
  const d76 = one([uzun, { hesap: 'Mac-2', pencere: '5s', yuzde: 76, okunma: simdi }]);
  assert.deepEqual([d76.vites, d76.eszamanli], ['dusuk', 1]);
});

test('yalnız 5s ölçümünde de tam sınır: 74 normal, 75 ve 76 düşük', () => {
  const d74 = one([{ hesap: 'Mac-2', pencere: '5s', yuzde: 74, okunma: simdi }]);
  assert.deepEqual([d74.vites, d74.eszamanli], ['normal', 2]);
  const d75 = one([{ hesap: 'Mac-2', pencere: '5s', yuzde: 75, okunma: simdi }]);
  assert.deepEqual([d75.vites, d75.eszamanli], ['dusuk', 1]);
  const d76 = one([{ hesap: 'Mac-2', pencere: '5s', yuzde: 76, okunma: simdi }]);
  assert.deepEqual([d76.vites, d76.eszamanli], ['dusuk', 1]);
});

