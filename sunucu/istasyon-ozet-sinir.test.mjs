// İstasyon özetinin sınır testleri: yalnız saf dışa açık yüzey (ozetTemizle, bildirimFarki, sabitler).
// Ağ, D1 ve Worker yok; girişler elle kurulmuş bozuk/uç değerler. node --test sunucu/istasyon-ozet-sinir.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { ISTASYONLAR, HATALAR, ozetTemizle, bildirimFarki } from './src/istasyon-ozet.js';

const BOS_TEZGAH = {
  ay: null,
  stok: { toplam: 0, satista: 0, tezgahta: 0 },
  buAy: { satis: 0, yatan: 0, kdvHaric: 0 },
  siparis: { kargoBekliyor: 0, kargoda: 0, teslim: 0, odeme: 0, iade: 0 },
};
const BOS_YAYIN = { markalar: [], harcama: [], onay: null };
// Kargo sayısı dışındaki alanlar bu testte ilgisiz; temiz özet sözleşmesine uyan en küçük giriş.
const kargo = (n, onceki) => bildirimFarki('tezgah', { siparis: { kargoBekliyor: n } }, onceki);

test('bilinmeyen istasyon adı ve nesne olmayan özet: null', () => {
  for (const ad of [null, undefined, '', 'TEZGAH', 'Tezgâh', 'tezgah ', 'yayin ', 'bilinmeyen', 0, false, {}]) {
    assert.equal(ozetTemizle(ad, {}), null);
  }
  for (const o of [null, undefined, 0, -1, NaN, '', 'özet', true, false, () => ({})]) {
    assert.equal(ozetTemizle('tezgah', o), null);
    assert.equal(ozetTemizle('yayin', o), null);
  }
  assert.equal(ozetTemizle(null, null), null);
});

test('sabitler: bilinen istasyonlar ve hata kodları; listede olmayan kod özete sızmaz', () => {
  assert.deepEqual(ISTASYONLAR, ['yayin', 'tezgah']);
  assert.deepEqual(HATALAR, ['anahtar', 'yetki', 'uc_yok', 'zaman', 'sunucu']);
  for (const kod of ['', 'gecici', 'SUNUCU', 'uc-yok', 'anahtar ', 'zaman\t', null, undefined, 0, {}]) {
    assert.equal(HATALAR.includes(kod), false);
  }
  // Hata kodu özete hiç kopyalanmaz; bilinmeyen kodu 'sunucu'ya çeviren yer istasyon.js (bu saf modül değil).
  const z = ozetTemizle('tezgah', { ...BOS_TEZGAH, hata: 'gecici' });
  assert.deepEqual(z, BOS_TEZGAH);
  assert.equal('hata' in z, false);
});

test('boş ve eksik tezgâh/yayın özeti: bilinen alanlar sıfır, ay null', () => {
  assert.deepEqual(ozetTemizle('tezgah', {}), BOS_TEZGAH);
  assert.deepEqual(ozetTemizle('tezgah', { stok: null, buAy: undefined, siparis: 'x', ay: '' }), BOS_TEZGAH);
  assert.deepEqual(ozetTemizle('tezgah', { stok: [], buAy: [], siparis: {} }), BOS_TEZGAH);
  assert.deepEqual(ozetTemizle('yayin', {}), BOS_YAYIN);
  assert.deepEqual(ozetTemizle('yayin', { markalar: null, harcama: {}, onay: undefined }), BOS_YAYIN);
});

test('ay alanı: yalnız YYYY-AA biçimi; bozuk ve tam genişlikli rakamlar null', () => {
  assert.equal(ozetTemizle('tezgah', { ay: '2026-10' }).ay, '2026-10');
  // Biçim yeterli: ay aralığı (13) ve sıfır yıl ayrıca doğrulanmıyor; kaynak Date'ten üretiyor.
  assert.equal(ozetTemizle('tezgah', { ay: '2026-13' }).ay, '2026-13');
  assert.equal(ozetTemizle('tezgah', { ay: '0000-00' }).ay, '0000-00');
  for (const ay of ['2026-1', '2026/10', ' 2026-10', '2026-10 ', '٢٠٢٦-١٠', '２０２６-１０', null, undefined, 0, 202610]) {
    assert.equal(ozetTemizle('tezgah', { ay }).ay, null);
  }
});

test('sayı sınırları: negatif ve sayı olmayan 0; ondalık 2 hane; tam sayı 1e7 tavan', () => {
  const z = ozetTemizle('tezgah', {
    stok: { toplam: -1, satista: '12.999', tezgahta: 1e20 },
    buAy: { satis: '1e3', yatan: '12.345', kdvHaric: 'abc' },
    siparis: { kargoBekliyor: -5, kargoda: 1e20, teslim: 0, odeme: null, iade: undefined },
  });
  assert.deepEqual(z.stok, { toplam: 0, satista: 13, tezgahta: 1e7 });
  assert.deepEqual(z.buAy, { satis: 1000, yatan: 12.35, kdvHaric: 0 });
  assert.deepEqual(z.siparis, { kargoBekliyor: 0, kargoda: 1e7, teslim: 0, odeme: 0, iade: 0 });
  assert.equal(ozetTemizle('tezgah', { stok: { toplam: 1e7 } }).stok.toplam, 1e7);
  assert.equal(ozetTemizle('tezgah', { stok: { toplam: 1e7 + 1 } }).stok.toplam, 1e7);
  assert.equal(ozetTemizle('tezgah', { stok: { toplam: 2.999 } }).stok.toplam, 3);
  assert.equal(ozetTemizle('tezgah', { stok: { toplam: ' 4 ' } }).stok.toplam, 4);
  assert.equal(ozetTemizle('tezgah', { stok: { toplam: true } }).stok.toplam, 1);
  assert.equal(ozetTemizle('tezgah', { buAy: { yatan: 1e306 } }).buAy.yatan, 1e306);
});

test('sonsuz ve NaN: sıfır; negatif para sıfır', () => {
  const z = ozetTemizle('tezgah', {
    stok: { toplam: Infinity, satista: -Infinity, tezgahta: NaN },
    buAy: { satis: 'Infinity', yatan: 1e306, kdvHaric: -1e306 },
    siparis: { kargoBekliyor: Infinity, kargoda: NaN, teslim: -0.01 },
  });
  assert.deepEqual(z.stok, { toplam: 0, satista: 0, tezgahta: 0 });
  assert.deepEqual(z.buAy, { satis: 0, yatan: 1e306, kdvHaric: 0 });
  assert.deepEqual(z.siparis, { kargoBekliyor: 0, kargoda: 0, teslim: 0, odeme: 0, iade: 0 });
});

test('dizi özet: null döner, elemanları özete sızmaz ve boş dizi son iyi özeti ezmez', () => {
  const dizi = [{ gizli: 'sızmasın', stok: { toplam: 9 }, siparis: { kargoBekliyor: 7 } }];
  assert.equal(ozetTemizle('tezgah', dizi), null);
  assert.equal(ozetTemizle('yayin', dizi), null);
  assert.equal(ozetTemizle('tezgah', []), null);
  assert.equal(ozetTemizle('yayin', []), null);
});

test('yayın sınırları: 8 marka, 10 kanal, 4 harcama; bilinmeyen tür/durum varsayılana düşer', () => {
  const kanal = j => ({ tur: j === 0 ? 'instagram' : 'bilinmeyen', durum: j === 0 ? 'bagli' : 'bilinmeyen' });
  const markalar = Array.from({ length: 12 }, (_, i) => ({ ad: `Marka ${i}`, kanallar: Array.from({ length: 12 }, (_, j) => kanal(j)) }));
  const y = ozetTemizle('yayin', { markalar, harcama: [], onay: 3 });
  assert.equal(y.markalar.length, 8);
  assert.equal(y.markalar[0].kanallar.length, 10);
  assert.deepEqual(y.markalar[0].kanallar[0], { tur: 'instagram', durum: 'bagli' });
  assert.deepEqual(y.markalar[0].kanallar[9], { tur: 'diger', durum: 'yenilenmeli' });
  assert.equal(ozetTemizle('yayin', { harcama: Array.from({ length: 6 }, (_, i) => ({ bugun: i })) }).harcama.length, 4);
  const tuhaf = ozetTemizle('yayin', { markalar: [null, { ad: null, kanallar: [null, { tur: 'tiktok' }] }] });
  assert.equal(tuhaf.markalar[0].ad, '?');
  assert.deepEqual(tuhaf.markalar[0].kanallar, []);
  assert.equal(tuhaf.markalar[1].ad, '?');
  assert.deepEqual(tuhaf.markalar[1].kanallar, [{ tur: 'diger', durum: 'yenilenmeli' }, { tur: 'tiktok', durum: 'yenilenmeli' }]);
});

test('harcama: hata bayrağı olan atılır; bugün null, otuz 0, para 3 büyük harf; onay sınırları', () => {
  const y = ozetTemizle('yayin', {
    harcama: [
      { bugun: null, otuz: null, para: 'try', aktif: -1 },
      { bugun: 0, otuz: -1, para: 'TRYX', aktif: 1e20 },
      { bugun: -1, otuz: '12.345', para: 'USD', aktif: '2.9' },
      { bugun: 1, hata: 'ağ' },
      { bugun: 2, hata: 0 },
    ],
    onay: 1e20,
  });
  assert.deepEqual(y.harcama, [
    { bugun: null, otuz: 0, aktif: 0, para: null },
    { bugun: 0, otuz: 0, aktif: 1e7, para: null },
    { bugun: 0, otuz: 12.35, aktif: 2, para: 'USD' },
  ]);
  assert.equal(y.onay, 1e7);
  // hata yalnız doğru (truthy) ise elenir; 0/false/'' hata sayılmaz.
  const falsy = ozetTemizle('yayin', { harcama: [{ bugun: 2, hata: 0 }, { bugun: 3, hata: false }, { bugun: 4, hata: '' }] });
  assert.deepEqual(falsy.harcama.map(h => h.bugun), [2, 3, 4]);
  assert.equal(ozetTemizle('yayin', { onay: Infinity }).onay, 0);
  assert.equal(ozetTemizle('yayin', { onay: '2.7' }).onay, 2);
  assert.equal(ozetTemizle('yayin', { onay: null }).onay, null);
  assert.equal(ozetTemizle('yayin', { onay: undefined }).onay, null);
  assert.equal(ozetTemizle('yayin', { onay: NaN }).onay, 0);
});

test('uzun metin ve Türkçe: marka adı 40 karaktere kısalır, boş ad "?", Türkçe korunur', () => {
  const adlar = ['Şırnak Çağrı İğdır Öğüş', 'ş'.repeat(500), '', null, undefined, 0, 12345, 'a'.repeat(40)];
  const y = ozetTemizle('yayin', { markalar: adlar.map(ad => ({ ad })) });
  assert.equal(y.markalar[0].ad, 'Şırnak Çağrı İğdır Öğüş');
  assert.equal(y.markalar[1].ad.length, 40);
  assert.equal(y.markalar[1].ad, 'ş'.repeat(40));
  assert.equal(y.markalar[2].ad, '?');
  assert.equal(y.markalar[3].ad, '?');
  assert.equal(y.markalar[4].ad, '?');
  assert.equal(y.markalar[5].ad, '?');
  assert.equal(y.markalar[6].ad, '12345');
  assert.equal(y.markalar[7].ad.length, 40);
  assert.equal(ozetTemizle('yayin', { markalar: [{ ad: 'a'.repeat(41) }] }).markalar[0].ad.length, 40);
});

test('bildirim farkı: tezgâh dışı ve boş özet bildirim üretmez, önceki aynen döner', () => {
  const onceki = { kargo: 4, ek: true };
  assert.deepEqual(bildirimFarki('yayin', { siparis: { kargoBekliyor: 9 } }, onceki), { bildir: [], bildirilen: onceki });
  assert.deepEqual(bildirimFarki('bilinmeyen', null), { bildir: [], bildirilen: {} });
  assert.deepEqual(bildirimFarki('tezgah', null, onceki), { bildir: [], bildirilen: onceki });
  assert.deepEqual(bildirimFarki('tezgah', undefined, onceki), { bildir: [], bildirilen: onceki });
  assert.deepEqual(bildirimFarki('tezgah', 0, onceki), { bildir: [], bildirilen: onceki });
  assert.deepEqual(bildirimFarki(), { bildir: [], bildirilen: {} });
});

test('bildirim farkı: yalnız kargoBekliyor artınca; eşit/azalan ve sayı sınırları', () => {
  assert.deepEqual(kargo(0, {}), { bildir: [], bildirilen: { kargo: 0 } });
  assert.deepEqual(kargo(0), { bildir: [], bildirilen: { kargo: 0 } });
  assert.deepEqual(kargo(1, {}), { bildir: [{ k: 'kargo', n: 1 }], bildirilen: { kargo: 1 } });
  assert.deepEqual(kargo(2, { kargo: 2 }), { bildir: [], bildirilen: { kargo: 2 } });
  assert.deepEqual(kargo(2, { kargo: 3 }), { bildir: [], bildirilen: { kargo: 2 } });
  assert.deepEqual(kargo(2, { kargo: 1, ek: 9 }), { bildir: [{ k: 'kargo', n: 2 }], bildirilen: { kargo: 2 } });
  assert.deepEqual(kargo(-1, {}), { bildir: [], bildirilen: { kargo: -1 } });
  assert.deepEqual(kargo(1e7, { kargo: 9999999 }), { bildir: [{ k: 'kargo', n: 1e7 }], bildirilen: { kargo: 1e7 } });
  assert.deepEqual(kargo(1e307, { kargo: 0 }), { bildir: [{ k: 'kargo', n: 1e307 }], bildirilen: { kargo: 1e307 } });
  assert.deepEqual(kargo(undefined, { kargo: 0 }), { bildir: [], bildirilen: { kargo: undefined } });
});

test('bildirim farkı: sayısal metin karşılaştırmada sayıya zorlanır, ham değer korunur', () => {
  assert.deepEqual(kargo(1, { kargo: '0' }).bildir, [{ k: 'kargo', n: 1 }]);
  assert.deepEqual(kargo(1, { kargo: '5' }).bildir, []);
  assert.deepEqual(kargo('3', { kargo: 2 }).bildir, [{ k: 'kargo', n: '3' }]);
  assert.deepEqual(kargo('x', { kargo: 0 }).bildir, []);
});

test('bildirim farkı: ilkel önceki değerler çökmeden boş sayılır', () => {
  for (const onceki of [5, 'x', true, [], () => {}]) {
    assert.deepEqual(bildirimFarki('tezgah', { siparis: { kargoBekliyor: 1 } }, onceki), { bildir: [{ k: 'kargo', n: 1 }], bildirilen: { kargo: 1 } });
  }
});

test('siparis alanı olmayan özet bildirim farkında çökmemeli', () => {
  assert.doesNotThrow(() => bildirimFarki('tezgah', {}, {}));
  assert.doesNotThrow(() => bildirimFarki('tezgah', { siparis: null }, {}));
});

test('önceki null çökmemeli (boş sayılmalı)', () => {
  assert.deepEqual(bildirimFarki('tezgah', { siparis: { kargoBekliyor: 1 } }, null), { bildir: [{ k: 'kargo', n: 1 }], bildirilen: { kargo: 1 } });
});

test('önceki kargo -1 iken 0 sipariş bildirim üretmemeli', () => {
  assert.deepEqual(kargo(0, { kargo: -1 }).bildir, []);
});

test('çok büyük para değeri (1e307) sonlu kalmalı', () => {
  assert.equal(Number.isFinite(ozetTemizle('tezgah', { buAy: { yatan: 1e307 } }).buAy.yatan), true);
});
