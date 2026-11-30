// Sessiz süre sınır testleri: bitiş hesabı, kalan süre kırpması, etkinlik eşiği,
// geçersiz girdiler, saat taşması ve gece yarısı / yaz saati sınırları.
const test = require('node:test');
const assert = require('node:assert/strict');
const { SAAT_MS, bitisHesapla, kalan, etkinMi } = require('../ana/sessiz-sure');

const SIMDI = 1_000_000;

test('SAAT_MS tam olarak bir saat ve bitiş hesabı bu sınırı korur', () => {
  assert.equal(SAAT_MS, 3_600_000);
  assert.equal(bitisHesapla(0), SAAT_MS);
  assert.equal(bitisHesapla(-1), SAAT_MS - 1);
  assert.equal(bitisHesapla(-SAAT_MS), 0);
  assert.equal(bitisHesapla(1e12), 1e12 + SAAT_MS);
  assert.equal(bitisHesapla(SIMDI) - SIMDI, SAAT_MS);
});

test('bitisHesapla varsayılan olarak çağrı anındaki saati kullanır', t => {
  const an = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => an);
  assert.equal(bitisHesapla(), an + SAAT_MS);
  assert.equal(kalan(an + SAAT_MS), SAAT_MS);
  assert.equal(etkinMi(an + SAAT_MS), true);
  assert.equal(etkinMi(an), false);
});

test('kalan süre tam saat sınırında ve sınırın iki yanında değişir', () => {
  assert.equal(kalan(SAAT_MS, 0), SAAT_MS);
  assert.equal(kalan(SAAT_MS - 1, 0), SAAT_MS - 1);
  assert.equal(kalan(SAAT_MS + 1, 0), SAAT_MS + 1);
  assert.equal(kalan(SIMDI, SIMDI), 0);
  assert.equal(kalan(SIMDI - 1, SIMDI), 0);
  assert.equal(kalan(SIMDI + 1, SIMDI), 1);
  assert.equal(kalan(bitisHesapla(SIMDI), SIMDI + SAAT_MS - 1), 1);
  assert.equal(kalan(bitisHesapla(SIMDI), SIMDI + SAAT_MS), 0);
});

test('kalan geçersiz bitişi sıfıra indirger', () => {
  const gecersizler = [null, undefined, NaN, 'geçersiz', '', {}, [], Infinity, -Infinity];
  for (const bitis of gecersizler) {
    assert.equal(kalan(bitis, SIMDI), 0, `sıfır olmalı: ${String(bitis)}`);
  }
  assert.equal(kalan('5000', 2000), 3000);
  assert.equal(kalan('  7000  ', 2000), 5000);
  assert.equal(kalan('0', SIMDI), 0);
});

test('kalan negatif ve çok büyük değerleri kırpar', () => {
  assert.equal(kalan(-1, 0), 0);
  assert.equal(kalan(-SAAT_MS, 0), 0);
  assert.equal(kalan(0, -SAAT_MS), SAAT_MS);
  assert.equal(kalan(Number.MAX_SAFE_INTEGER, 0), Number.MAX_SAFE_INTEGER);
  assert.equal(kalan(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), 0);
  assert.equal(kalan(Number.MAX_VALUE, 0), Number.MAX_VALUE);
  assert.equal(kalan(0, Number.MAX_SAFE_INTEGER), 0);
  assert.equal(etkinMi(Number.MAX_SAFE_INTEGER, 0), true);
  assert.equal(etkinMi(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), false);
});

test('etkinMi bitişin geçmiş, eşit ve gelecek olduğu sınırlarda doğrudur', () => {
  assert.equal(etkinMi(SIMDI, SIMDI), false);
  assert.equal(etkinMi(SIMDI - 1, SIMDI), false);
  assert.equal(etkinMi(SIMDI + 1, SIMDI), true);
  assert.equal(etkinMi(SAAT_MS, 0), true);
  assert.equal(etkinMi(SAAT_MS, SAAT_MS), false);
  assert.equal(etkinMi(bitisHesapla(SIMDI), SIMDI), true);
  assert.equal(etkinMi(bitisHesapla(SIMDI), SIMDI + SAAT_MS), false);
});

test('etkinMi null, undefined, NaN ve metin bitişlerde güvenlidir', () => {
  const gecersizler = [null, undefined, NaN, 'geçersiz', 'Infinity', {}, []];
  for (const bitis of gecersizler) {
    assert.equal(etkinMi(bitis, SIMDI), false, `etkin olmamalı: ${String(bitis)}`);
    assert.equal(kalan(bitis, SIMDI), 0, `kalan sıfır olmalı: ${String(bitis)}`);
  }
  assert.equal(etkinMi('1', 0), true);
  assert.equal(etkinMi('0', 0), false);
  assert.equal(etkinMi('  42  ', 41), true);
  assert.equal(etkinMi('42', 42), false);
});

test('gece yarısı geçişi takvime bağlı değildir', () => {
  const geceYarisi = Date.UTC(2026, 9, 21, 23, 30, 0, 0);
  const bitis = bitisHesapla(geceYarisi);
  assert.equal(new Date(bitis).getUTCDate(), 22);
  assert.equal(bitis - geceYarisi, SAAT_MS);
  assert.equal(kalan(bitis, geceYarisi + 30 * 60 * 1000), 30 * 60 * 1000);
  const sifir = new Date(2026, 9, 22, 0, 0, 0, 0).getTime();
  assert.equal(bitisHesapla(sifir) - sifir, SAAT_MS);
  assert.equal(kalan(bitisHesapla(sifir), sifir), SAAT_MS);
});

test('yaz saati ileri/geri geçişleri süreyi değiştirmez', () => {
  const anlar = [
    Date.UTC(2026, 2, 8, 6, 59, 59, 999),
    Date.UTC(2026, 2, 8, 7, 0, 0, 0),
    Date.UTC(2026, 10, 1, 5, 59, 59, 999),
    Date.UTC(2026, 10, 1, 6, 0, 0, 0),
  ];
  for (const an of anlar) {
    const bitis = bitisHesapla(an);
    assert.equal(bitis - an, SAAT_MS, `saat farkı: ${new Date(an).toISOString()}`);
    assert.equal(kalan(bitis, an), SAAT_MS);
    assert.equal(kalan(bitis, an + SAAT_MS - 1), 1);
    assert.equal(kalan(bitis, an + SAAT_MS), 0);
    assert.equal(etkinMi(bitis, an + SAAT_MS - 1), true);
    assert.equal(etkinMi(bitis, an + SAAT_MS), false);
  }
});

test.todo('bitisHesapla metin girdisini sayıya çevirmiyor, birleştiriyor: bitisHesapla("1000") => "10003600000"');
test.todo('bitisHesapla NaN/Infinity girdisini reddetmiyor, aynen döndürüyor');
test.todo('kalan geçersiz simdi değerinde 0 değil NaN döndürüyor: kalan(5000, NaN)');
