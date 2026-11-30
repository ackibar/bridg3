// flow-sablon.js sınır testleri: tarih (gece yarısı, yıl sonu, saat dilimi), konuAdi (boş/null, uzun, Türkçe,
// yasak karakter, Windows yolu), klasorAdi, baslik ve gorevMetni. Ağ yok; yalnız dışa açık işlevler denenir.

const test = require('node:test');
const assert = require('node:assert/strict');
const sablon = require('./flow-sablon');

// Yerel saatle gece yarısı ve yıl sonu: tarih() UTC'ye kaymamalı.
const YIL_BASI = new Date(2026, 0, 1, 0, 0, 0);
const YIL_SONU = new Date(2025, 11, 31, 23, 59, 59);

const ISTEK = {
  istem: 'Bir fincan kahve',
  gorseller: [],
  adet: 1,
  model: 'veo31-fast',
  konu: 'Kahve',
  kredi: { birim: 20, toplam: 20 },
};

test('tarih: ay ve gün iki haneli; gece yarısı, yıl sonu ve artık gün', () => {
  assert.equal(sablon.tarih(YIL_BASI), '2026-01-01');
  assert.equal(sablon.tarih(YIL_SONU), '2025-12-31');
  assert.equal(sablon.tarih(new Date(2026, 8, 5, 23, 59, 59)), '2026-09-05');
  assert.equal(sablon.tarih(new Date(2028, 1, 29, 0, 0, 0)), '2028-02-29');
  assert.match(sablon.tarih(), /^\d{4}-\d{2}-\d{2}$/);
});

test('tarih saat dilimi: yerel günü kullanır, UTC gününe kaymaz', () => {
  // UTC+ dilimlerinde yerel gece yarısı UTC'de önceki gündür; UTC- dilimlerinde yerel gün sonu UTC'de sonraki gün.
  // toISOString() kullanan bir uygulama bu iki sınırın en az birinde kayar.
  assert.equal(sablon.tarih(YIL_BASI), '2026-01-01');
  assert.equal(sablon.tarih(YIL_SONU), '2025-12-31');
  assert.equal(sablon.tarih(new Date(2026, 6, 1, 0, 0, 0)), '2026-07-01');
  assert.equal(sablon.tarih(new Date(2026, 6, 1, 23, 59, 59)), '2026-07-01');
});

test('konuAdi: boş, null, undefined ve yalnız boşluk "flow"', () => {
  assert.equal(sablon.konuAdi(''), 'flow');
  assert.equal(sablon.konuAdi(null), 'flow');
  assert.equal(sablon.konuAdi(undefined), 'flow');
  assert.equal(sablon.konuAdi('   '), 'flow');
  assert.equal(sablon.konuAdi('\u00a0\t\n'), 'flow');
  assert.equal(sablon.konuAdi('...'), 'flow');
  assert.equal(sablon.konuAdi('///'), 'flow');
  assert.equal(sablon.konuAdi(0), '0');
});

test('konuAdi: Türkçe karakterler ve NFC birleşimi korunur', () => {
  assert.equal(sablon.konuAdi('ğüşıöç'), 'ğüşıöç');
  assert.equal(sablon.konuAdi('ĞÜŞİÖÇ'), 'ĞÜŞİÖÇ');
  assert.equal(sablon.konuAdi('  ğüşıöç İ  '), 'ğüşıöç-İ');
  assert.equal(sablon.konuAdi('I\u0307stanbul'), 'İstanbul'); // I + birleşik nokta -> İ
  assert.equal(sablon.konuAdi('Cafe\u0301'), 'Café'); // NFD -> NFC
});

test('konuAdi: yasak dosya adı karakterleri ve kontrol karakterleri boşluğa döner', () => {
  assert.equal(sablon.konuAdi('a\\b/c:d*e?f"g<h>i|j'), 'a-b-c-d-e-f-g-h-i-j');
  for (const k of ['\\', '/', ':', '*', '?', '"', '<', '>', '|', '\u0000', '\u001f', '\n', '\r', '\t']) {
    assert.equal(sablon.konuAdi(`a${k}b`), 'a-b', JSON.stringify(k));
    assert.ok(!sablon.konuAdi(`a${k}b`).includes(k), JSON.stringify(k));
  }
  assert.equal(sablon.konuAdi('sürüm..2...3'), 'sürüm-2-3');
  assert.equal(sablon.konuAdi('v1.2'), 'v1.2');
  assert.equal(sablon.konuAdi('--.gizli'), 'gizli');
  assert.equal(sablon.konuAdi('dosya-.'), 'dosya');
});

test('konuAdi: Windows yolu ayraçları ve sürücü harfi temizlenir', () => {
  assert.equal(sablon.konuAdi('C:\\Users\\kullanici\\Belgeler\\v1:2*?'), 'C-Users-kullanici-Belgeler-v1-2');
  assert.equal(sablon.konuAdi('..\\..\\Windows\\System32'), 'Windows-System32');
  assert.equal(sablon.konuAdi('\\\\sunucu\\paylasim\\proje'), 'sunucu-paylasim-proje');
  const ad = sablon.konuAdi('C:\\Users\\kullanici\\Belgeler\\v1:2*?');
  assert.ok(!/[\\/:*?"<>|]/.test(ad));
});

test('konuAdi: çok uzun konu 60 kod biriminde kesilir, sonda -/. kalmaz', () => {
  assert.equal(sablon.konuAdi('a'.repeat(500)), 'a'.repeat(60));
  assert.equal(sablon.konuAdi('ğ'.repeat(100)).length, 60);
  assert.equal(sablon.konuAdi('İ'.repeat(100)).length, 60);
  assert.equal(sablon.konuAdi('a'.repeat(59) + '-b'), 'a'.repeat(59));
  assert.equal(sablon.konuAdi('a'.repeat(59) + ' b c'), 'a'.repeat(59));
  assert.ok(!/[-.]$/.test(sablon.konuAdi('a'.repeat(59) + '-')));
  assert.equal(sablon.konuAdi('😀'.repeat(40)), '😀'.repeat(30)); // 60 kod birimi = 30 emoji
});

// Düzeltildi: kesimde sondaki yarım surrogate düşürülür.
test('konuAdi: 60 sınırı emoji (surrogate çifti) ortasında kesmez', () => {
  const s = sablon.konuAdi('a'.repeat(59) + '😀😀');
  assert.equal(s, 'a'.repeat(59));
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(s), 'yarım surrogate yok');
});

test('klasorAdi: tarih + güvenli konu; boş konu ve yıl sınırı', () => {
  assert.equal(sablon.klasorAdi('Kahve', YIL_BASI), '2026-01-01-Kahve');
  assert.equal(sablon.klasorAdi(null, YIL_SONU), '2025-12-31-flow');
  assert.equal(sablon.klasorAdi('C:\\x\\y', YIL_BASI), '2026-01-01-C-x-y');
  assert.equal(sablon.klasorAdi('../../etc/passwd', YIL_BASI), '2026-01-01-etc-passwd');
  assert.ok(!sablon.klasorAdi('..\\..\\etc', YIL_BASI).includes('..'));
});

test('baslik: boş/null konu, adet 1 ve 8, Türkçe karakter, yasak karakter, uzun konu', () => {
  assert.equal(sablon.baslik({}, { konu: null, adet: 1, model: 'veo31-fast' }), '[FLOW] flow — 1 video (Veo hızlı)');
  assert.equal(sablon.baslik({}, { konu: '', adet: 1, model: 'veo31-fast' }), '[FLOW] flow — 1 video (Veo hızlı)');
  assert.equal(sablon.baslik({}, { konu: '  Ğüşiöç İ  ', adet: 8, model: 'veo31' }), '[FLOW] Ğüşiöç-İ — 8 video (Veo kalite)');
  assert.equal(sablon.baslik({}, { konu: 'a:b*c?', adet: 2, model: 'veo31-fast' }), '[FLOW] a-b-c — 2 video (Veo hızlı)');
  assert.equal(sablon.baslik({}, { konu: 'C:\\x\\y', adet: 2, model: 'veo31' }), '[FLOW] C-x-y — 2 video (Veo kalite)');
  assert.match(sablon.baslik({}, { konu: 'x'.repeat(500), adet: 1, model: 'veo31-fast' }), /^\[FLOW\] x{60} — 1 video/);
  assert.equal(sablon.baslik({ dil: 'en' }, { konu: 'Kahve', adet: 2, model: 'veo31-fast' }), '[FLOW] Kahve — 2 videos (Veo fast)');
});

// Düzeltildi: adet 1 için tekil anahtar (makine.flow.baslik_tek) kullanılır.
test('baslik: İngilizce başlıkta adet 1 tekil ("1 video")', () => {
  assert.equal(sablon.baslik({ dil: 'en' }, { konu: 'Kahve', adet: 1, model: 'veo31-fast' }), '[FLOW] Kahve — 1 video (Veo fast)');
  assert.equal(sablon.baslik({ dil: 'en' }, { konu: 'Kahve', adet: 3, model: 'veo31-fast' }), '[FLOW] Kahve — 3 videos (Veo fast)');
});

test('gorevMetni: boş/null konu güvenli klasöre düşer; dört bağlayıcı kural ve görsel yok satırı', () => {
  for (const konu of [null, undefined, '', '   ']) {
    const metin = sablon.gorevMetni({}, { ...ISTEK, konu }, YIL_BASI);
    assert.match(metin, /Konu: flow\./, JSON.stringify(konu));
    assert.match(metin, /Ortak\/Flow\/2026-01-01-flow\//, JSON.stringify(konu));
    assert.match(metin, /~\/Kopru-Gelen\/Flow\/2026-01-01-flow\//, JSON.stringify(konu));
    assert.match(metin, /İlk kare görseli yok/);
    assert.equal(metin.split('\n').filter(s => s.startsWith('- ')).length, 4);
    assert.ok(!metin.includes('null'), JSON.stringify(konu));
    assert.ok(!metin.includes('undefined'), JSON.stringify(konu));
  }
});

test('gorevMetni: Türkçe konu ve istem bozulmadan metne girer; uzun konu kırpılır', () => {
  const istem = 'Çekirge ğüşıöç İĞÜŞİÖÇ\nikinci satır';
  const metin = sablon.gorevMetni({}, { ...ISTEK, konu: 'ğüşıöç İstanbul', istem }, YIL_BASI);
  assert.match(metin, /Konu: ğüşıöç-İstanbul\./);
  assert.ok(metin.includes(`İstem:\n${istem}`), 'istem ham ve satırlı korunur');
  assert.match(metin, /Ortak\/Flow\/2026-01-01-ğüşıöç-İstanbul\//);

  const uzun = sablon.gorevMetni({}, { ...ISTEK, konu: 'a'.repeat(500) }, YIL_BASI);
  assert.match(uzun, /Ortak\/Flow\/2026-01-01-a{60}\//);
});

test('gorevMetni: yasak karakterli ve Windows yollu konu klasör adına ham girmez', () => {
  const metin = sablon.gorevMetni({}, { ...ISTEK, konu: 'C:\\Users\\kullanici\\Belgeler\\v1:2*?' }, YIL_BASI);
  assert.match(metin, /Ortak\/Flow\/2026-01-01-C-Users-kullanici-Belgeler-v1-2\//);
  assert.ok(!metin.includes('C:\\Users'), 'Windows yolu ham kalmamalı');
  const klasor = metin.match(/Ortak\/Flow\/([^/]+)\//);
  assert.ok(klasor, 'çıktı klasörü bulunmalı');
  assert.equal(klasor[1], '2026-01-01-C-Users-kullanici-Belgeler-v1-2');
  assert.ok(!/[\\:*?"<>|]/.test(klasor[1]), 'klasör adında yasak karakter yok');
});

test('gorevMetni: görsellerin yalnız dosya adı yazılır; dizin sızmaz', () => {
  const metin = sablon.gorevMetni(
    {},
    { ...ISTEK, gorseller: ['/Users/kullanici/gizli/ğüş kare.png', '/Users/kullanici/gizli/ikinci.jpg'] },
    YIL_BASI,
  );
  assert.match(metin, /- ğüş kare\.png/);
  assert.match(metin, /- ikinci\.jpg/);
  assert.ok(!metin.includes('/Users/kullanici/gizli'), 'görsel dizini metne girmemeli');
});

test('gorevMetni: gece yarısı ve yıl sonu tarihi çıktı klasörüne yansır', () => {
  const yilSonu = sablon.gorevMetni({}, { ...ISTEK, konu: 'K' }, new Date(2025, 11, 31, 23, 59, 59));
  assert.match(yilSonu, /Ortak\/Flow\/2025-12-31-K\//);
  const yilBasi = sablon.gorevMetni({}, { ...ISTEK, konu: 'K' }, new Date(2026, 0, 1, 0, 0, 0));
  assert.match(yilBasi, /Ortak\/Flow\/2026-01-01-K\//);
});

test('gorevMetni: İngilizce ayarda kurallar ve klasör adı; null konu "flow"', () => {
  const metin = sablon.gorevMetni(
    { dil: 'en' },
    { ...ISTEK, konu: null, istem: 'a coffee cup', kredi: { birim: 20, toplam: 20 } },
    YIL_BASI,
  );
  assert.match(metin, /Subject: flow\./);
  assert.match(metin, /RULES \(all binding\):/);
  assert.match(metin, /STOP/);
  assert.match(metin, /Ortak\/Flow\/2026-01-01-flow\//);
  assert.match(metin, /Prompt:\na coffee cup/);
});
