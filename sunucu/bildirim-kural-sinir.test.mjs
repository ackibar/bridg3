// Sınır testleri: ortak/bildirim-kural.js (seviyeAl, bildirimOnemi, bildirimKarari, SEVIYELER).
// KESİN KURAL doğrulamaları: yalnız 3 temel durum, hepsi kuralı delmez, kapalıda yalnız arıza/güvenlik.
// node --test sunucu/bildirim-kural-sinir.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { SEVIYELER, seviyeAl, bildirimOnemi, bildirimKarari } from './src/bildirim-kural.js';

const ONEM = ['yuksek', 'dusuk', 'gereksiz'];
const KARAR = ['sesli', 'sessiz', 'yok'];

test('SEVIYELER: tam liste, sıra ve her değer kendisine eşit', () => {
  assert.deepEqual(SEVIYELER, ['onemli', 'kapali']);
  assert.equal(SEVIYELER.length, 2);
  for (const s of SEVIYELER) assert.equal(seviyeAl(s), s);
});

test('seviyeAl: geçerli değerler döner; hepsi kuralı delmez ve onemli sayılır', () => {
  assert.equal(seviyeAl('onemli'), 'onemli');
  assert.equal(seviyeAl('kapali'), 'kapali');
  assert.equal(seviyeAl('hepsi'), 'onemli', 'hepsi seçeneği kuralı delmez, onemli sayılır');
});

test('seviyeAl: null/undefined/boş ve yanlış tipler varsayılana döner', () => {
  const varsayilan = 'onemli';
  for (const s of [null, undefined, '', ' ', 0, 1, -1, NaN, Infinity, false, true, {}, [], ['hepsi'], { seviye: 'hepsi' }, () => 'hepsi', Symbol('hepsi')]) {
    assert.equal(seviyeAl(s), varsayilan, String(s?.toString?.() ?? s));
  }
});

test('seviyeAl: büyük harf ve Türkçe İ/ı eşleşmez', () => {
  for (const s of ['ÖNEMLİ', 'Önemli', 'ONEMLI', 'HEPSİ', 'HEPSI', 'Hepsi', 'KAPALI', 'Kapalı', 'kapalı', 'KAPALİ', 'önemli', 'hepsı']) {
    assert.equal(seviyeAl(s), 'onemli', s);
  }
  assert.notEqual(seviyeAl('kapalı'), 'kapali');
});

test('seviyeAl: boşluklu ve karışık değerler kırpılmaz', () => {
  for (const s of [' hepsi', 'hepsi ', 'hepsi\n', '\thepsi', 'kapali\0']) {
    assert.equal(seviyeAl(s), 'onemli', JSON.stringify(s));
  }
});

test('seviyeAl: iki kez uygulamak sonucu değiştirmez (sabit nokta)', () => {
  for (const s of [...SEVIYELER, null, undefined, 'bilinmeyen', 'HEPSI', 0, false, {}]) {
    assert.equal(seviyeAl(seviyeAl(s)), seviyeAl(s));
  }
});

test('bildirimOnemi: HER_ZAMAN türleri her koşulda yüksek', () => {
  for (const tur of ['kapat', 'test', 'guvenlik']) {
    assert.equal(bildirimOnemi({ tur }), 'yuksek', tur);
    assert.equal(bildirimOnemi({ tur, isci: true }), 'yuksek', `${tur} + isci`);
    assert.equal(bildirimOnemi({ tur, asama: 'basladi', govde: { k: 'x' }, isci: 'evet' }), 'yuksek');
  }
});

test('bildirimOnemi: yasaklı türler gereksiz (bildirim üretmez)', () => {
  for (const tur of ['yazi', 'ara', 'bekci', 'ozet', 'basladi', 'kapandi', 'gorev', 'dosya', 'onbellek', 'limit', 'oturum', 'yeni', 'surdur', 'istasyon', 'pano', 'kopyalandi']) {
    assert.equal(bildirimOnemi({ tur }), 'gereksiz', tur);
  }
});

test('bildirimOnemi: isci doğruluk değerine göre susar (HER_ZAMAN hariç)', () => {
  for (const isci of [true, 1, -1, 'evet', 'false', {}, []]) {
    assert.equal(bildirimOnemi({ tur: 'yanit', isci }), 'gereksiz', `isci=${String(isci)}`);
    assert.equal(bildirimOnemi({ tur: 'bitti', isci }), 'gereksiz');
    assert.equal(bildirimOnemi({ tur: 'basladi', isci }), 'gereksiz');
  }
  for (const isci of [false, 0, '', null, undefined, NaN]) {
    assert.equal(bildirimOnemi({ tur: 'yanit', isci }), 'yuksek', `isci=${String(isci)}`);
    assert.equal(bildirimOnemi({ tur: 'bitti', isci }), 'yuksek');
  }
});

test('bildirimOnemi: null/undefined veri TypeError atar (mevcut davranış)', () => {
  assert.throws(() => bildirimOnemi(null), TypeError);
  assert.throws(() => bildirimOnemi(undefined), TypeError);
});

test('bildirimOnemi: yalnız üç sabit değerden birini döner', () => {
  const ornekler = [{}, 'metin', { tur: 'yazi' }, { tur: 'guvenlik' }, { tur: 'basladi' }, { tur: 'onbellek' }, { tur: 'gorev', asama: 'basladi' }];
  for (const v of ornekler) {
    assert.ok(ONEM.includes(bildirimOnemi(v)), JSON.stringify(v));
  }
});

test('bildirimKarari: HER_ZAMAN türleri her seviyede sesli', () => {
  for (const tur of ['kapat', 'test', 'guvenlik']) {
    for (const s of [...SEVIYELER, null, undefined, 'bilinmeyen', '', 'ÖNEMLİ', 'HEPSİ', 'KAPALI', 0, false, {}, []]) {
      assert.equal(bildirimKarari({ tur }, s), 'sesli', `${tur} / ${String(s)}`);
    }
  }
});

test('bildirimKarari: kapali seviyede yalnız arıza/güvenlik sesli; diğer her şey yok', () => {
  for (const v of [{ tur: 'hata' }, { tur: 'komut' }, { tur: 'gorev-hata' }, { tur: 'guvenlik' }, { tur: 'test' }]) {
    assert.equal(bildirimKarari(v, 'kapali'), 'sesli', `${v.tur} kapalıda da kesilmez`);
  }
  for (const v of [{ tur: 'izin' }, { tur: 'soru' }, { tur: 'bitti' }, { tur: 'yanit' }, { tur: 'yazi' }, { tur: 'gorev' }, { tur: 'dosya' }]) {
    assert.equal(bildirimKarari(v, 'kapali'), 'yok', `${v.tur} kapalıda gitmez`);
  }
});

test('bildirimKarari: hepsi seviyesi onemli sayılır, kuralı delmez', () => {
  for (const tur of ['yazi', 'bekci', 'ara', 'ozet', 'basladi', 'kapandi', 'gorev', 'dosya', 'onbellek']) {
    assert.equal(bildirimKarari({ tur }, 'hepsi'), 'yok', `${tur} hepsi seviyesinde bile bildirim üretmez`);
  }
  assert.equal(bildirimKarari({ tur: 'izin' }, 'hepsi'), 'sesli');
  assert.equal(bildirimKarari({ tur: 'bitti' }, 'hepsi'), 'sesli');
  assert.equal(bildirimKarari({ tur: 'hata' }, 'hepsi'), 'sesli');
});

test('bildirimKarari: geçersiz/eksik seviye "onemli" gibi davranır', () => {
  for (const s of [null, undefined, '', 'bilinmeyen', 'ÖNEMLİ', 'HEPSİ', 'KAPALI', 'kapalı', 0, 1, false, true, {}, [], ['hepsi']]) {
    assert.equal(bildirimKarari({ tur: 'izin' }, s), 'sesli', String(s));
    assert.equal(bildirimKarari({ tur: 'yazi' }, s), 'yok', String(s));
    assert.equal(bildirimKarari({ tur: 'basladi' }, s), 'yok', String(s));
  }
});

test('bildirimKarari: null/undefined veri her seviyede TypeError atar', () => {
  for (const s of [...SEVIYELER, undefined, null, 'bilinmeyen']) {
    assert.throws(() => bildirimKarari(null, s), TypeError);
    assert.throws(() => bildirimKarari(undefined, s), TypeError);
  }
});

test('bildirimKarari: yanlış tip veri (null/undefined hariç) hata atmaz, yalnız karar döner', () => {
  for (const v of ['metin', '', 0, 1, true, false, [], ['gorev'], () => {}]) {
    for (const s of [...SEVIYELER, null, undefined, 'bilinmeyen']) {
      assert.ok(KARAR.includes(bildirimKarari(v, s)), `${typeof v} / ${String(s)}`);
    }
  }
});
