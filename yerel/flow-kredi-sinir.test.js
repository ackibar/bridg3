// flow-kredi sınır testleri: model listesi/kredi tablosu, ayar null/eksik/bozuk, fiyat doğrulama, adet sınırları ve
// VARSAYILAN/MODELLER değişmezliği. Ağ yok, dosya yazımı yok: yalnız saf fonksiyonlar.

const test = require('node:test');
const assert = require('node:assert/strict');
const { VARSAYILAN, MODELLER, VARSAYILAN_MODEL, tablo, hesapla } = require('./flow-kredi');

const VARSAYILAN_KOPYA = { 'veo31-fast': 20, veo31: 100 };

test('tablo: ayar yokken varsayılan değerlerin bağımsız kopyasını verir', () => {
  assert.deepEqual(VARSAYILAN, VARSAYILAN_KOPYA);
  for (const ayar of [undefined, null, {}, { dil: 'en' }, { flow_kredi: null }, { flow_kredi: undefined }]) {
    assert.deepEqual(tablo(ayar), VARSAYILAN_KOPYA, JSON.stringify(ayar));
  }
  assert.notStrictEqual(tablo({}), tablo({}), 'her çağrı yeni nesne');
  assert.notStrictEqual(tablo({}), VARSAYILAN, 'varsayılanın kendisi dönmemeli');
});

test('MODELLER ve VARSAYILAN_MODEL varsayılan tabloyla tutarlı', () => {
  assert.deepEqual(MODELLER, Object.keys(VARSAYILAN));
  assert.deepEqual(MODELLER, ['veo31-fast', 'veo31']);
  assert.equal(VARSAYILAN_MODEL, 'veo31-fast');
  assert.ok(MODELLER.includes(VARSAYILAN_MODEL));
  for (const m of MODELLER) {
    assert.ok(Number.isInteger(VARSAYILAN[m]) && VARSAYILAN[m] > 0, m);
  }
});

test('ayar.flow_kredi nesne değilse yok sayılır', () => {
  for (const flow_kredi of [5, 0, true, 'abc', ['25']]) {
    assert.deepEqual(tablo({ flow_kredi }), VARSAYILAN_KOPYA, JSON.stringify(flow_kredi));
  }
});

test('flow_kredi bilinmeyen modeli yok sayar; geçersiz değeri bile hata vermez', () => {
  assert.deepEqual(
    tablo({ flow_kredi: { veo9: 5, VEO31: 90, 'veo31 ': -1, constructor: 1 } }),
    VARSAYILAN_KOPYA,
  );
});

test('flow_kredi bilinen modeli ezer, ondalığı yuvarlar, metin sayıyı kabul eder', () => {
  assert.deepEqual(tablo({ flow_kredi: { 'veo31-fast': 25, veo31: 90.4 } }), { 'veo31-fast': 25, veo31: 90 });
  assert.deepEqual(tablo({ flow_kredi: { veo31: 90.5 } }), { 'veo31-fast': 20, veo31: 91 });
  assert.deepEqual(tablo({ flow_kredi: { veo31: ' 80 ' } }), { 'veo31-fast': 20, veo31: 80 });
  assert.deepEqual(tablo({ flow_kredi: { veo31: '25.7' } }), { 'veo31-fast': 20, veo31: 26 });
});

test('geçersiz fiyat reddedilir: sıfır, negatif, NaN, sonsuz, boş/metin/nesne', () => {
  for (const v of [0, -0.5, -1, -1e9, NaN, Infinity, -Infinity, null, '', '  ', 'abc', '25x', {}, [], [1, 2], false]) {
    assert.throws(() => tablo({ flow_kredi: { veo31: v } }), /flow_kredi geçersiz/, String(v));
  }
  assert.throws(() => tablo({ flow_kredi: { veo31: 0 } }), /veo31 için pozitif sayı/);
});

test('hata metni ayar.dil ile değişir, sınırlar değişmez', () => {
  assert.throws(() => tablo({ flow_kredi: { veo31: 0 } }), /ayar\.flow_kredi geçersiz/);
  assert.throws(() => tablo({ dil: 'en', flow_kredi: { veo31: 0 } }), /ayar\.flow_kredi is invalid/);
  assert.throws(() => hesapla('veo9', 1, {}), /Bilinmeyen Flow modeli: veo9 .*veo31-fast, veo31/);
  assert.throws(() => hesapla('veo9', 1, { dil: 'en' }), /Unknown Flow model: veo9/);
});

test('hesapla bilinmeyen/eksik modelde hata verir', () => {
  for (const m of ['veo9', 'Veo31', 'veo31 ', '', 0, false, null, undefined, {}, []]) {
    assert.throws(() => hesapla(m, 1, {}), /Bilinmeyen Flow modeli/, JSON.stringify(m));
  }
});

test('hesapla: geçerli modelde birim × adet; ezilen tablo kullanılır', () => {
  assert.deepEqual(hesapla('veo31-fast', 1), { model: 'veo31-fast', adet: 1, birim: 20, toplam: 20 });
  assert.deepEqual(hesapla('veo31', 3, null), { model: 'veo31', adet: 3, birim: 100, toplam: 300 });
  assert.deepEqual(hesapla('veo31', 2, { flow_kredi: { veo31: 50 } }), { model: 'veo31', adet: 2, birim: 50, toplam: 100 });
});

test('adet sınırları: hesapla doğrulamaz, çarpımı olduğu gibi döndürür', () => {
  assert.equal(hesapla('veo31-fast', 0, {}).toplam, 0);
  assert.equal(hesapla('veo31-fast', -1, {}).toplam, -20);
  assert.equal(hesapla('veo31-fast', 2.5, {}).toplam, 50);
  assert.equal(hesapla('veo31-fast', '3', {}).toplam, 60);
  assert.equal(hesapla('veo31-fast', '3', {}).adet, '3');
  assert.ok(Number.isNaN(hesapla('veo31-fast', NaN, {}).toplam));
  assert.ok(Number.isNaN(hesapla('veo31-fast', 'abc', {}).toplam));
  assert.ok(Number.isNaN(hesapla('veo31-fast', undefined, {}).toplam));
  assert.equal(hesapla('veo31-fast', null, {}).toplam, 0);
  assert.equal(hesapla('veo31-fast', 2 ** 53 - 1, {}).toplam, 20 * (2 ** 53 - 1));
  assert.equal(hesapla('veo31-fast', 1e308, {}).toplam, Infinity);
});

test('tablo/hesapla VARSAYILAN ve MODELLER değerlerini değiştirmez', () => {
  const t = tablo({ flow_kredi: { 'veo31-fast': 25, veo31: 90 } });
  hesapla('veo31', 4, { flow_kredi: { veo31: 1 } });
  assert.deepEqual(VARSAYILAN, VARSAYILAN_KOPYA);
  assert.deepEqual(MODELLER, ['veo31-fast', 'veo31']);
  t['veo31-fast'] = 999;
  t.veo31 = 999;
  assert.equal(VARSAYILAN['veo31-fast'], 20);
  assert.equal(VARSAYILAN.veo31, 100);
  const h = hesapla('veo31', 2, { flow_kredi: { veo31: 50 } });
  h.birim = 1;
  h.toplam = 1;
  assert.equal(hesapla('veo31', 2, { flow_kredi: { veo31: 50 } }).toplam, 100);
});

test.todo('TODO: flow_kredi 0 < v < 0.5 (ör. 0.4) yuvarlanınca 0 oluyor; hesapla geçerli modeli "bilinmeyen model" diye reddediyor');
test.todo("TODO: hesapla('toString') gibi Object.prototype anahtarları model sanılıyor; birim fonksiyon, toplam NaN dönüyor");
test.todo('TODO: flow_kredi true değeri 1 kredi olarak kabul ediliyor; boolean fiyat reddedilmeli');
test.todo('TODO: adet 1e308 gibi taşan değerde toplam Infinity oluyor; üst sınır/taşma denetimi yok');
