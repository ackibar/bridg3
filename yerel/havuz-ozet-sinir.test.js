'use strict';
// Havuz özeti sınır testleri: kredi sütunu, kapalı işçiler, boş işçi listesi,
// durum sayaçlarının TOPLAM satırıyla tutarlılığı. Ağ yok; yalnız saf fonksiyonlar.
const test = require('node:test');
const assert = require('node:assert/strict');
const { havuzOzet, ozetTablo } = require('./havuz-ozet');

const BASLIKLAR = ['İşçi', 'Durum', 'Bugün token', 'Bekliyor', 'Gönderildi', 'Bitti', 'Hata', 'İptal', 'Commit bekleyen', 'Kredi'];
const SIMDI = new Date(2026, 9, 20, 14, 0, 0);

// Tabloyu başlık sütun konumlarından keser; boş "Durum" hücresi kaybolmasın.
function tabloCoz(metin) {
  const satirlar = metin.split('\n');
  const baslik = satirlar[0];
  const bas = [];
  for (let i = 0; i < BASLIKLAR.length; i++) {
    const onceki = i === 0 ? 0 : bas[i - 1] + BASLIKLAR[i - 1].length;
    bas.push(baslik.indexOf(BASLIKLAR[i], onceki));
  }
  const coz = satir => BASLIKLAR.map((ad, i) => {
    const son = i + 1 < bas.length ? bas[i + 1] : satir.length;
    return satir.slice(bas[i], son).trim();
  });
  return satirlar.slice(1)
    .filter(s => s && !s.startsWith('En eski bekleyen:') && !s.startsWith('Diğer durumlar:'))
    .map(s => Object.fromEntries(BASLIKLAR.map((ad, i) => [ad, coz(s)[i]])));
}

function satirBul(satirlar, ad) {
  return satirlar.find(s => s['İşçi'] === ad);
}

function krediGorunumu(kredi) {
  const ozet = havuzOzet([], SIMDI, [], { krediler: { 'Mac-2': kredi } });
  return satirBul(tabloCoz(ozetTablo(ozet)), 'Mac-2')['Kredi'];
}

// Kredi alanı olmayan işçi satırını elle kurar (havuzOzet boş krediyi satıra eklemez).
function kredisizGorunum(kredi) {
  const ozet = { toplam: 0, durumlar: {}, isciler: { 'Mac-2': { kredi } }, commitIsciler: {} };
  return satirBul(tabloCoz(ozetTablo(ozet)), 'Mac-2')['Kredi'];
}

test('kredi okunamadı ve okunamayan değerler güvenli biçimde gösterilir', () => {
  assert.equal(krediGorunumu({ durum: 'okunamadi' }), 'kredi okunamadı');
  for (const kredi of [{ kalan: NaN }, { kalan: Infinity }, { kalan: -Infinity }, { kalan: 'abc' }]) {
    assert.equal(krediGorunumu(kredi), '—', JSON.stringify(kredi));
  }
  for (const kredi of [null, undefined, false, '']) assert.equal(kredisizGorunum(kredi), '—', String(kredi));
  assert.equal(krediGorunumu({ kalan: null }), '$0.00 kaldı · bugün $0.00', 'null kalan 0 sayılır');
});

test('kredi $0 ve $1.99 sınırları: iki ondalık, ucretli istek yok', () => {
  assert.equal(krediGorunumu({ kalan: 0 }), '$0.00 kaldı · bugün $0.00');
  assert.equal(krediGorunumu({ kalan: 0, bugunHarcanan: 0, ucretliIstek: 0 }), '$0.00 kaldı · bugün $0.00');
  assert.equal(krediGorunumu({ kalan: 1.99, bugunHarcanan: 0, uyari: true }), '$1.99 kaldı · bugün $0.00 · düşük');
});

test('kredi $10, $10.50 ve ücretli istek bilgisi', () => {
  assert.equal(krediGorunumu({ kalan: 10 }), '$10.00 kaldı · bugün $0.00');
  assert.equal(
    krediGorunumu({ kalan: 10.5, bugunHarcanan: 1.5, ucretliIstek: 2 }),
    '$10.50 kaldı · bugün $1.50 · 2 ücretli',
  );
  assert.equal(krediGorunumu({ kalan: 3, bugunHarcanan: 0, ucretliIstek: -1 }), '$3.00 kaldı · bugün $0.00');
});

test('çok büyük kredi: güvenli tam sayı basamaklarıyla, 1e21 bilimsel gösterimle yazılır', () => {
  assert.equal(
    krediGorunumu({ kalan: Number.MAX_SAFE_INTEGER }),
    '$9007199254740991.00 kaldı · bugün $0.00',
  );
  assert.equal(krediGorunumu({ kalan: 1e21 }), '$1e+21 kaldı · bugün $0.00');
});

test('kredi metin olarak verilirse olduğu gibi gösterilir', () => {
  assert.equal(krediGorunumu('kredi ölçülüyor'), 'kredi ölçülüyor');
  assert.equal(kredisizGorunum(''), '—');
});

// Düzeltildi: krediMetni uyari=true iken " · düşük" ekler.
// (opencode-kredi UYARI_ESIK_DOLAR=2 altında kredi.uyari=true üretir; tabloda işaretlenir.)
test('kredi $1.99 ve uyari=true iken Kredi sütununda uyarı görünür', () => {
  assert.equal(krediGorunumu({ kalan: 1.99, uyari: true }), '$1.99 kaldı · bugün $0.00 · düşük');
  assert.equal(krediGorunumu({ kalan: 5, uyari: false }), '$5.00 kaldı · bugün $0.00');
});

test('kapalı işçi görev yokken de satırda "kapalı" olarak listelenir; tekrarlar tekilleşir', () => {
  const ozet = havuzOzet([], SIMDI, ['Mac-OC2', ' Mac-OC2 ', '', null]);
  assert.deepEqual(ozet.kapaliIsciler, ['Mac-OC2']);
  assert.equal(ozet.toplam, 0);
  const satirlar = tabloCoz(ozetTablo(ozet));
  const oc2 = satirBul(satirlar, 'Mac-OC2');
  assert.ok(oc2, 'Mac-OC2 satırı yok');
  assert.equal(oc2['Durum'], 'kapalı');
  assert.equal(oc2['Bekliyor'], '0');
  assert.equal(satirlar.filter(s => s['İşçi'] === 'Mac-OC2').length, 1);
});

test('işçi listesi boş: yalnız başlık ve sıfır TOPLAM satırı yazılır', () => {
  for (const ozet of [havuzOzet([], SIMDI), havuzOzet(undefined, SIMDI, [], { krediler: {} })]) {
    assert.deepEqual(ozet.isciler, {});
    const metin = ozetTablo(ozet);
    const satirlar = tabloCoz(metin);
    assert.equal(satirlar.length, 1);
    assert.equal(satirlar[0]['İşçi'], 'TOPLAM');
    for (const ad of ['Bekliyor', 'Gönderildi', 'Bitti', 'Hata', 'İptal', 'Commit bekleyen']) {
      assert.equal(satirlar[0][ad], '0', ad);
    }
    assert.match(metin, /En eski bekleyen: yok/);
  }
});

test('Mac-OC2 görev yokken kredi kaydıyla listelenir', () => {
  const ozet = havuzOzet([], SIMDI, [], { krediler: { 'Mac-OC2': { durum: 'okunamadi' } } });
  const oc2 = satirBul(tabloCoz(ozetTablo(ozet)), 'Mac-OC2');
  assert.ok(oc2, 'Mac-OC2 satırı yok');
  assert.equal(oc2['Bekliyor'], '0');
  assert.equal(oc2['Bitti'], '0');
  assert.equal(oc2['Kredi'], 'kredi okunamadı');
});

test('durum sayaçları işçi satırlarının ve TOPLAM satırının toplamıyla tutarlı', () => {
  const isler = [
    { id: '1', kime: 'Mac-2', durum: 'bekliyor' },
    { id: '2', kime: 'Mac-2', durum: 'gonderildi' },
    { id: '3', kime: 'Mac-2', durum: 'bitti' },
    { id: '4', kime: 'Mac-2', durum: 'hata' },
    { id: '5', kime: 'Mac-2', durum: 'iptal' },
    { id: '6', kime: 'Mac-CX', durum: 'bitti' },
    { id: '7', kime: 'Mac-CX', durum: 'hata' },
    { id: '8', kime: '', durum: 'bekliyor' },
    { id: '9', kime: 'Mac-2', durum: 'bilinmiyor' },
    { id: '10', kime: 'Mac-2', durum: 'bilinmiyor' },
  ];
  const ozet = havuzOzet(isler, SIMDI);
  const satirlar = tabloCoz(ozetTablo(ozet));
  const toplam = satirBul(satirlar, 'TOPLAM');
  const isciSatirlari = satirlar.filter(s => s['İşçi'] !== 'TOPLAM');
  const adlar = { bekliyor: 'Bekliyor', gonderildi: 'Gönderildi', bitti: 'Bitti', hata: 'Hata', iptal: 'İptal' };

  assert.equal(ozet.toplam, 10);
  assert.equal(ozet.durumlar.diger, 2);
  assert.equal(isciSatirlari.length, 3);

  for (const durum of Object.keys(adlar)) {
    const satirToplami = isciSatirlari.reduce((n, s) => n + Number(s[adlar[durum]] || 0), 0);
    assert.equal(Number(toplam[adlar[durum]]), satirToplami, `${adlar[durum]}: TOPLAM işçi satırlarıyla uyuşmuyor`);
    assert.equal(Number(toplam[adlar[durum]]), ozet.durumlar[durum], `${adlar[durum]}: özet sayacıyla uyuşmuyor`);
  }
  assert.equal(
    Object.entries(ozet.durumlar).reduce((n, [, v]) => n + v, 0),
    ozet.toplam,
    'tüm durumların toplamı kayıt sayısına eşit olmalı',
  );
  assert.match(ozetTablo(ozet), /Diğer durumlar: 2/);
});

// Düzeltildi: commitIsciler reduce'u null kaydı atlar.

test('havuz listesindeki null kayıt çökme olmadan diger sayılır', () => {
  const ozet = havuzOzet([null, { id: '1', kime: 'Mac-2', durum: 'bitti', commit: 'yonetici' }, undefined], SIMDI);
  assert.equal(ozet.toplam, 3);
  assert.equal(ozet.durumlar.diger, 2);
  assert.equal(ozet.commitBekleyen, 1);
  assert.deepEqual(ozet.commitIsciler, { 'Mac-2': 1 });
  assert.ok(ozetTablo(ozet).includes('Diğer durumlar: 2'));
});
