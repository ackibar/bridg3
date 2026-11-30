// Hesap başına tek kota çubuğu (public/kota.js; telefon Ana ve masaüstü Ana aynı dosyayı kullanır).
// node --test sunucu/kota.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { tekCubuk, pencereYuzdesi, ikiDeger, ikiDegerKalan, kotaKalan, kotaRenk } from './public/kota.js';

const SIMDI = 1_000_000_000_000, SA = 3600 * 1000;
const w = (yuzde, sifirlanma = SIMDI + 2 * SA) => ({ yuzde, sifirlanma });

test('tek çubuk: 5 saatlik ve haftalıktan daha dolu olanı; iki değer altta', () => {
  const a = tekCubuk({ bes: w(62), yedi: w(38) }, SIMDI);
  assert.deepEqual(a, { pencere: 'bes', ad: '5 saatlik', y: 62, sifirlanma: SIMDI + 2 * SA, bes: 62, yedi: 38 });
  assert.equal(ikiDeger(a), '5 saatlik %62 · Haftalık %38');
  const b = tekCubuk({ bes: w(24), yedi: w(51, SIMDI + 72 * SA) }, SIMDI);
  assert.deepEqual([b.pencere, b.ad, b.y, b.sifirlanma], ['yedi', 'Haftalık', 51, SIMDI + 72 * SA]);
  // Eşitlikte 5 saatlik (daha önce açılır); yuvarlanır ve 0–100'e sıkıştırılır.
  assert.equal(tekCubuk({ bes: w(40.4), yedi: w(40) }, SIMDI).pencere, 'bes');
  assert.equal(tekCubuk({ bes: w(140), yedi: w(10) }, SIMDI).y, 100);
});

test('tek çubuk: sıfırlanmış pencere 0 sayılır; tek pencere ölçülmüşse o; hiç ölçüm yoksa null', () => {
  const c = tekCubuk({ bes: w(90, SIMDI - 1), yedi: w(30) }, SIMDI);
  assert.deepEqual([c.pencere, c.y, c.bes], ['yedi', 30, 0]);
  assert.equal(pencereYuzdesi(w(90, SIMDI - 1), SIMDI), 0);
  const d = tekCubuk({ bes: null, yedi: w(12) }, SIMDI);
  assert.deepEqual([d.pencere, d.y, ikiDeger(d)], ['yedi', 12, 'Haftalık %12']);
  assert.equal(tekCubuk({ bes: null, yedi: null }, SIMDI), null);
  assert.equal(tekCubuk({ bes: { yuzde: null } }, SIMDI), null);
});

test('telefon kota kalan dönüşümü ve 5 kademeli renk ölçeği (80/60/40/20 sınırları)', () => {
  assert.equal(kotaKalan(21), 79);
  assert.equal(kotaKalan(0), 100);
  assert.equal(kotaKalan(100), 0);
  assert.deepEqual([81, 80, 60, 59, 40, 39, 20, 19].map(kotaRenk), [
    'koyu-yesil', 'acik-yesil', 'acik-yesil', 'sari', 'sari', 'turuncu', 'turuncu', 'kirmizi',
  ]);
  const a = tekCubuk({ bes: w(62), yedi: w(38) }, SIMDI);
  assert.equal(ikiDegerKalan(a), '5 saatlik %38 kaldı · Haftalık %62 kaldı');
});
