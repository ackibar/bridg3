const test = require('node:test');
const assert = require('node:assert/strict');
const { kullanimKaynagi, hesapKullanimlari } = require('../ana/kullanim');
const gercekIsciSec = require('../../mcp/isci-sec');

const SIMDI = 1_800_000_000_000, DK = 60000;
const SINIR = SIMDI + 90 * DK;
const satir = (bes, yedi, ek = {}) => ({
  id: 'h1', ad: 'Hesap 1', tur: 'claude', zaman: SIMDI - DK, bes, yedi, ...ek,
});
const tek = h => hesapKullanimlari([h], SIMDI)[0];

test('kullanım sınırı: yüzde 0 ve 100 olduğu gibi kalır', () => {
  const sifir = tek(satir({ yuzde: 0, sifirlanma: SINIR }, { yuzde: 0 }));
  assert.deepEqual(sifir.bes, { yuzde: 0, sifirlanma: SINIR });
  assert.deepEqual(sifir.yedi, { yuzde: 0, sifirlanma: null });

  const yuz = tek(satir({ yuzde: 100, sifirlanma: SINIR }, { yuzde: 100, sifirlanma: SINIR }));
  assert.equal(yuz.bes.yuzde, 100);
  assert.equal(yuz.yedi.yuzde, 100);
});

test('kullanım sınırı: 100 üstü 100e, negatif 0a kırpılır', () => {
  assert.equal(tek(satir({ yuzde: 100.4 })).bes.yuzde, 100);
  assert.equal(tek(satir({ yuzde: 140 })).bes.yuzde, 100);
  assert.equal(tek(satir({ yuzde: -0.4 })).bes.yuzde, 0);
  assert.equal(tek(satir({ yuzde: -5 })).bes.yuzde, 0);
  assert.equal(tek(satir({ yuzde: -120 })).bes.yuzde, 0);
});

test('kullanım sınırı: NaN, sonsuz ve sayıya çevrilemeyen yüzde bilinmiyor', () => {
  for (const yuzde of [NaN, Infinity, -Infinity, 'abc', {}, undefined, null]) {
    const s = tek(satir({ yuzde }));
    assert.deepEqual(s.bes, { yuzde: null, sifirlanma: null }, `bes ${String(yuzde)}`);
  }
  assert.equal(tek(satir({ yuzde: '42' })).bes.yuzde, 42, 'sayısal metin kabul');
});

test('kullanım sınırı: sıfırlanma geçmişte ya da tam şimdi ise pencere bilinmiyor', () => {
  const gecmis = tek(satir({ yuzde: 90, sifirlanma: SIMDI - 1 }, { yuzde: 80, sifirlanma: SIMDI - DK }));
  assert.deepEqual(gecmis.bes, { yuzde: null, sifirlanma: null });
  assert.deepEqual(gecmis.yedi, { yuzde: null, sifirlanma: null });

  const tam = tek(satir({ yuzde: 90, sifirlanma: SIMDI }, { yuzde: 80 }));
  assert.deepEqual(tam.bes, { yuzde: null, sifirlanma: null }, 'tam sıfırlanma anı geçmiş sayılır');
  assert.equal(tam.yedi.yuzde, 80, 'öbür pencere etkilenmez');
});

test('kullanım sınırı: ölçüm 30 dakikadan eskiyse tahmini bilinmiyor, tam sınır geçerli', () => {
  const tam = tek({ ...satir({ yuzde: 33 }), zaman: SIMDI - 30 * DK });
  assert.equal(tam.bes.yuzde, 33, 'tam 30 dk sınırda geçerli');

  const eski = tek({ ...satir({ yuzde: 33 }), zaman: SIMDI - 30 * DK - 1 });
  assert.deepEqual(eski.bes, { yuzde: null, sifirlanma: null });
  assert.deepEqual(eski.yedi, { yuzde: null, sifirlanma: null });

  const pencereZamani = tek({ ...satir({ yuzde: 44, zaman: SIMDI - 31 * DK }), zaman: SIMDI - DK });
  assert.equal(pencereZamani.bes.yuzde, null, 'pencerenin kendi zamanı ölçüm zamanından önce gelir');
});

test('kullanım sınırı: veri hiç yoksa liste boş döner', () => {
  assert.deepEqual(hesapKullanimlari(), []);
  assert.deepEqual(hesapKullanimlari([]), []);
  assert.deepEqual(hesapKullanimlari(null, SIMDI), []);
  const bos = tek({ id: 'h1', ad: 'Hesap 1', tur: 'claude' });
  assert.deepEqual(bos.bes, { yuzde: null, sifirlanma: null });
  assert.deepEqual(bos.yedi, { yuzde: null, sifirlanma: null });
  assert.equal(bos.dolu, null);
});

test('kullanım sınırı: hesap adı değişse de (Claude Max) ölçüm eşleşir', async () => {
  const cihazlar = [{ ad: 'Mac', son: SIMDI, hesap: 'h1' }];
  const kullanim = {
    Mac: {
      hesap: 'h1', zaman: SIMDI - DK,
      bes: { yuzde: 42, sifirlanma: SINIR },
      yedi: { yuzde: 63, sifirlanma: SIMDI + 2 * 24 * 60 * DK },
    },
  };
  const hesaplar = [{ id: 'h1', ad: 'Claude Max', tur: 'claude', sira: 1 }];
  const istemci = {
    durum: async () => ({ simdi: SIMDI, cihazlar, hesaplar }),
    kullanim: async () => ({ simdi: SIMDI, kullanim }),
  };
  const ozet = kullanimKaynagi({ istemci: () => istemci, isciSec: () => gercekIsciSec, saat: () => SIMDI });
  const s = await ozet();
  assert.equal(s.hesaplar.length, 1);
  assert.equal(s.hesaplar[0].id, 'h1');
  assert.equal(s.hesaplar[0].ad, 'Claude Max', 'yeniden adlandırılan hesap adı korunur');
  assert.deepEqual(s.hesaplar[0].bes, { yuzde: 42, sifirlanma: SINIR });
  assert.equal(s.hesaplar[0].yedi.yuzde, 63);
  assert.equal(s.hesaplar[0].zaman, SIMDI - DK);
});
