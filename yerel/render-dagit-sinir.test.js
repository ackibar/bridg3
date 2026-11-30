'use strict';

// Dağıtık render sınır testleri: node --test yerel/render-dagit-sinir.test.js
// Ağ, ssh, süreç başlatma yok; yalnız saf fonksiyonlar ve geçici klasörde dosya işlemleri.
// Kapsam: makine seçimi, boş liste, bölme sınırları. Üretim kodu değiştirilmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const rd = require('./render-dagit');

const TPF25 = rd.kareTik(25);
const gecici = onek => fs.mkdtempSync(path.join(os.tmpdir(), onek));
const m = (ad, agirlik) => ({ ad, agirlik });

// makine listesi + kare/tpf ile durum üretir (planlayıcıdan geçer).
function durum(makineler, ek = {}) {
  const plan = rd.planla({ makineler, ...ek });
  return rd.durumOlustur({ id: 'r-sinir', proje: '/p/Film.prproj', sekans: 'Ana', plan, merkez: 'Mac' });
}

// --- Boş liste ve sıfır ağırlık ---

test('boş liste: makine verilmezse plan kurulamaz', () => {
  assert.throws(() => rd.paylar([]), /ağırlıkları sıfır/);
  assert.throws(() => rd.planla({ makineler: [] }), /ağırlıkları sıfır/);
  assert.deepEqual(rd.agirliklar([]), []);
});

test('boş liste: tek makine sıfır ağırlıklıysa yine hata, plan boş kalır', () => {
  assert.throws(() => rd.paylar([m('A', 0)]), /ağırlıkları sıfır/);
  assert.throws(() => rd.planla({ makineler: [m('A', 0)] }), /ağırlıkları sıfır/);
});

test('boş liste: parça listesi boşsa denetim iki hata verir, birleştirme adımı boş gelir', () => {
  const h = rd.parcalariDenetle({ kare: 300, parcalar: [] });
  assert.equal(h.length, 2);
  assert.match(h[0], /ilk parça/);
  assert.match(h[1], /son parça/);
  // Parça yokken ses geldiyse birleştirme adımı boş concat listesiyle karşılıyor.
  assert.deepEqual(
    rd.sonrakiAdimlar({ parcalar: [], ses: { durum: 'geldi' }, birlesik: null }),
    [{ tur: 'birlestir' }],
  );
  // Birleşik dosya yazıldıysa adım kalmaz.
  assert.deepEqual(
    rd.sonrakiAdimlar({ parcalar: [], ses: { durum: 'geldi' }, birlesik: '/is/out.mov' }),
    [],
  );
});

test('boş liste: concat listesi boş parçada yalnız başlık satırı', () => {
  assert.equal(rd.concatListesi({ tpf: TPF25, parcalar: [] }), 'ffconcat version 1.0\n');
});

// --- Bölme sınırları ---

test('bölme: tek makine bütün aralığı alır, beklenen hız 1', () => {
  const p = rd.planla({ makineler: [m('Mac', 2)] });
  assert.deepEqual(p.parcalar.map(x => [x.no, x.makine, x.basPay, x.bitPay]), [[1, 'Mac', 0, 1000]]);
  assert.equal(p.beklenenHiz, 1);
  assert.equal(p.kare, null);
  assert.equal(p.tpf, null);
  assert.equal(p.parcalar[0].basKare, undefined); // kare bilinmiyorsa kare aralığı yazılmaz
});

test('bölme: sıfır paylı makine atlanır, kalan paylar bozulmaz, numaralar sıkışır', () => {
  const p = rd.planla({ makineler: [m('A', 1), m('B', 0), m('C', 1)] });
  assert.deepEqual(p.parcalar.map(x => [x.no, x.makine, x.basPay, x.bitPay]), [
    [1, 'A', 0, 500], [2, 'C', 500, 1000],
  ]);
});

test('bölme: paylar tam sayı, bitişik, toplam PAYDA, son sınır tam PAYDA', () => {
  for (const adet of [1, 2, 3, 5, 8]) {
    const makineler = Array.from({ length: adet }, (_, i) => m(`M${i}`, (i % 3) + 1));
    const parcalar = rd.paylar(makineler);
    assert.equal(parcalar.length, adet, `${adet} makine`);
    assert.equal(parcalar[0].basPay, 0);
    assert.equal(parcalar.at(-1).bitPay, rd.PAYDA);
    let onceki = 0;
    for (const p of parcalar) {
      assert.ok(Number.isInteger(p.basPay) && Number.isInteger(p.bitPay), 'pay tam sayı olmalı');
      assert.equal(p.basPay, onceki, 'paylar bitişik olmalı');
      assert.ok(p.bitPay > p.basPay, 'pay aralığı boş olmamalı');
      onceki = p.bitPay;
    }
    assert.equal(onceki, rd.PAYDA, 'paylar PAYDA ile bitmeli');
  }
});

test('bölme: kare sınırları bitişik, düşen parça boşluk bırakmaz', () => {
  // Üç makine, 2 kare: ortadaki parça kare düşmez, kalanlar bitişik kalır.
  const p = rd.planla({ makineler: [m('A', 1), m('B', 1), m('C', 1)], kare: 2 });
  assert.deepEqual(p.parcalar.map(x => [x.no, x.makine, x.basKare, x.bitKare]), [
    [1, 'A', 0, 1], [2, 'C', 1, 2],
  ]);
  // Tek kare: yalnız ilk makine iş alır, numaralar sıkışır.
  const tek = rd.planla({ makineler: [m('A', 1), m('B', 1)], kare: 1 });
  assert.deepEqual(tek.parcalar.map(x => [x.no, x.makine, x.basKare, x.bitKare]), [[1, 'A', 0, 1]]);
  // Sıfır kare: parça hiç oluşmaz.
  const sifir = rd.planla({ makineler: [m('A', 1), m('B', 1)], kare: 0 });
  assert.deepEqual(sifir.parcalar, []);
  assert.equal(sifir.kare, 0);
});

test('bölme: tikler kare sınırında, plan denetimden temiz geçer', () => {
  const plan = rd.planla({ makineler: [m('A', 1), m('B', 1), m('C', 1)], kare: 1000, tpf: TPF25 });
  assert.deepEqual(plan.parcalar.map(p => [p.no, p.basKare, p.bitKare]), [
    [1, 0, 333], [2, 333, 667], [3, 667, 1000],
  ]);
  for (const p of plan.parcalar) {
    assert.equal(BigInt(p.bitTik) % BigInt(TPF25), 0n, 'tik kare sınırında olmalı');
    assert.equal(p.bitTik, String(BigInt(p.bitKare) * BigInt(TPF25)));
  }
  // Aynı plan durum olup parçalar geldikten sonra denetim hatasız.
  const d = durum([m('A', 1), m('B', 1), m('C', 1)], { kare: 1000, tpf: TPF25 });
  for (const p of d.parcalar) {
    rd.parcaGeldi(d, p.no, {
      kare: 1000, tpf: String(TPF25), basKare: p.basKare, bitKare: p.bitKare,
      dosya: `/is/parca-${p.no}.mov`, sure: 12,
    });
  }
  d.ses.durum = 'geldi';
  assert.deepEqual(rd.parcalariDenetle(d, { 1: 333, 2: 334, 3: 333 }), []);
  assert.deepEqual(rd.sonrakiAdimlar(d), [{ tur: 'birlestir' }]);
});

test('denetim: parça bir kare uzun olabilir, iki kare uzun hata', () => {
  const d = durum([m('A', 1), m('B', 1)], { kare: 100, tpf: TPF25 });
  for (const p of d.parcalar) {
    rd.parcaGeldi(d, p.no, {
      kare: 100, tpf: String(TPF25), basKare: p.basKare, bitKare: p.bitKare,
      dosya: `/is/parca-${p.no}.mov`, sure: 3,
    });
  }
  assert.deepEqual(rd.parcalariDenetle(d, { 1: 51, 2: 50 }), []); // bir kare fazla kabul
  assert.equal(rd.parcalariDenetle(d, { 1: 52, 2: 50 }).length, 1); // iki kare fazla hata
  assert.equal(rd.parcalariDenetle(d, { 1: 49, 2: 50 }).length, 1); // bir kare eksik hata
});

// --- Kare hızı ve süre sınırları ---

test('kare hızı: NTSC toleransı, tam hızlar, tik/kare değerleri', () => {
  assert.equal(rd.kareTik(29.97), 8475667200);
  assert.equal(rd.kareTik(23.976), 10594584000);
  assert.equal(rd.kareTik(30), 8467200000);
  assert.equal(rd.kareTik(24), 10584000000);
  assert.equal(rd.kareTik(1000), 254016000); // 1000 fps olarak yorumlanır
  assert.equal(rd.kareTik(1001), 1001); // 1001'den büyüğü tik/kare sayılır
  // 0.006 toleransının dışındaki değer NTSC'ye uymaz, doğrudan bölünür.
  assert.equal(rd.kareTik(29.976), 8473979183);
  assert.notEqual(rd.kareTik(29.976), rd.kareTik(29.97));
  assert.throws(() => rd.kareTik(0), /Geçersiz kare hızı/);
  assert.throws(() => rd.kareTik(-1), /Geçersiz kare hızı/);
  assert.throws(() => rd.kareTik(null), /Geçersiz kare hızı/);
  assert.throws(() => rd.kareTik('abc'), /Geçersiz kare hızı/);
  assert.equal(rd.fpsYaz(rd.kareTik(29.97)), '29.97');
  assert.equal(rd.fpsYaz(rd.kareTik(25)), '25');
});

test('süre: kare sayısına çevirme ve geri yazma sınırları', () => {
  assert.equal(rd.sureKare('90', TPF25), 2250);
  assert.equal(rd.sureKare('1:30', TPF25), 2250);
  assert.equal(rd.sureKare('00:01:30:12', TPF25), 2262);
  assert.equal(rd.sureKare('00:00:01:12', TPF25), 37);
  assert.equal(rd.sureKare('0:60', TPF25), 1500);
  assert.throws(() => rd.sureKare('-5', TPF25), /Geçersiz süre/);
  assert.throws(() => rd.sureKare('abc', TPF25), /Geçersiz süre/);
  assert.equal(rd.sureYaz(0, TPF25), '0:00.00');
  assert.equal(rd.sureYaz(1500, TPF25), '1:00.00');
  assert.equal(rd.sureYaz(25 * 3600, TPF25), '1:00:00.00');
  assert.equal(rd.sureYaz(25 * 62 + 5, TPF25), '1:02.20');
  assert.equal(rd.sureYaz(25 * 3725 + 5, TPF25), '1:02:05.20');
});

// --- Makine seçimi ---

test('makine seçimi: başarısız parça denenmemiş makineye geçer', () => {
  const d = durum([m('A', 2), m('B', 1), m('C', 1)]);
  assert.deepEqual(d.makineler, ['A', 'B', 'C']);
  assert.deepEqual(d.parcalar.map(p => p.makine), ['A', 'B', 'C']);
  rd.parcaBasarisiz(d, 1, 'AME çöktü');
  assert.deepEqual([d.parcalar[0].makine, d.parcalar[0].deneme, d.parcalar[0].denenen], ['B', 1, ['A']]);
  rd.parcaBasarisiz(d, 1, 'yine');
  assert.deepEqual([d.parcalar[0].makine, d.parcalar[0].deneme, d.parcalar[0].denenen], ['C', 2, ['A', 'B']]);
});

test('makine seçimi: deneme hakkı bitince parça vazgeçilir', () => {
  const d = durum([m('A', 2), m('B', 1), m('C', 1)]);
  for (let i = 0; i < 3; i++) rd.parcaBasarisiz(d, 1, `hata ${i + 1}`);
  const p = d.parcalar[0];
  assert.equal(p.durum, 'vazgecildi');
  assert.equal(p.deneme, rd.AZAMI_DENEME);
  assert.deepEqual(p.denenen, ['A', 'B', 'C']);
  const adimlar = rd.sonrakiAdimlar(d);
  assert.ok(adimlar.some(a => a.tur === 'dur'), 'durdurma adımı olmalı');
  assert.ok(!adimlar.some(a => a.tur === 'birlestir'), 'vazgeçilen parça varken birleştirme olmaz');
});

test('makine seçimi: tek makine varsa aynı makineye yeniden denenir', () => {
  const d = durum([m('Mac', 1)]);
  rd.parcaBasarisiz(d, 1, 'hata 1');
  assert.deepEqual([d.parcalar[0].makine, d.parcalar[0].durum, d.parcalar[0].deneme], ['Mac', 'bekliyor', 1]);
  assert.deepEqual(d.parcalar[0].denenen, ['Mac']);
  rd.parcaBasarisiz(d, 1, 'hata 2');
  assert.equal(d.parcalar[0].deneme, 2);
  rd.parcaBasarisiz(d, 1, 'hata 3');
  assert.equal(d.parcalar[0].durum, 'vazgecildi');
});

test('makine seçimi: makine listesi boşsa parça yerinde kalır', () => {
  const d = durum([m('Mac', 1)]);
  rd.parcaBasarisiz(d, 1, 'hata', []);
  assert.deepEqual([d.parcalar[0].makine, d.parcalar[0].durum, d.parcalar[0].deneme], ['Mac', 'bekliyor', 1]);
  assert.deepEqual(d.parcalar[0].denenen, ['Mac']);
});

test('makine seçimi: ölçüm tam ise ölçüm, eksik ya da sıfırsa tahmin', () => {
  const yetenek = { cpu: { model: 'Intel Core i7', cekirdek: 8 }, gpu: [] };
  const iki = [{ ad: 'A', yetenek }, { ad: 'B', yetenek }];
  const tam = rd.agirliklar(iki, { A: { hiz: 2 }, B: { hiz: 1 } });
  assert.deepEqual(tam.map(x => [x.agirlik, x.kaynak]), [[2, 'ölçüm'], [1, 'ölçüm']]);
  // B'nin ölçümü sıfır: hepsi tahmine döner.
  const yari = rd.agirliklar(iki, { A: { hiz: 2 }, B: { hiz: 0 } });
  assert.deepEqual(yari.map(x => x.kaynak), ['tahmin', 'tahmin']);
  // Ölçüm hiç yoksa tahmin.
  assert.deepEqual(rd.agirliklar(iki).map(x => x.kaynak), ['tahmin', 'tahmin']);
});

test('hız tahmini sınırları: çekirdek yok sayılır, Apple çarpanları, GPU', () => {
  assert.equal(rd.hizTahmini(null), 1);
  assert.equal(rd.hizTahmini({}), 2.4);
  assert.equal(rd.hizTahmini({ cpu: { cekirdek: 0 } }), 2.4); // 0 çekirdek de "yok" sayılır
  assert.equal(rd.hizTahmini({ cpu: { model: 'Apple M1 Max', cekirdek: 10 }, gpu: [] }), 19.5);
  assert.equal(rd.hizTahmini({ cpu: { model: 'Apple M3 Pro', cekirdek: 12 } }), 20.7);
  assert.equal(rd.hizTahmini({ cpu: { model: 'Intel Core i7', cekirdek: 4 }, gpu: ['NVIDIA RTX 3060'] }), 3.1);
});

test('ölçüm: geçersiz ölçüm kaydı değiştirmez, geçerli ölçüm yeni nesne üretir', () => {
  const o = { Mac: { hiz: 1, sayi: 1 } };
  assert.equal(rd.olcumEkle(o, 'Mac', 0, 10), o);
  assert.equal(rd.olcumEkle(o, 'Mac', 10, 0), o);
  assert.equal(rd.olcumEkle(o, 'Mac', -5, 10), o);
  assert.equal(o.Mac.hiz, 1);
  // İlk ölçüm: hız = sekans/duvar, sayı 1.
  const bos = {};
  const y = rd.olcumEkle(bos, 'Mac', 60, 120);
  assert.notEqual(y, bos);
  assert.equal(y.Mac.hiz, 0.5);
  assert.equal(y.Mac.sayi, 1);
  assert.equal(bos.Mac, undefined); // önceki kayıt değişmez
  // İkinci ölçüm: üstel ortalama, sayı artar.
  const z = rd.olcumEkle(y, 'Mac', 60, 60);
  assert.equal(z.Mac.hiz, 0.75);
  assert.equal(z.Mac.sayi, 2);
  assert.equal(y.Mac.hiz, 0.5); // önceki kayıt değişmez
});

// --- Sonuç ve durum sınırları ---

test('sonuç: bilinmeyen parça numarası hata verir', () => {
  const d = durum([m('Mac', 1)]);
  assert.throws(() => rd.parcaGeldi(d, 7, { kare: 100 }), /Böyle bir parça yok/);
});

test('sonuç: tpf metin olarak geldiğinde de kabul edilir, farklı kare reddedilir', () => {
  const d = durum([m('Mac', 1)], { kare: 300, tpf: TPF25 });
  rd.parcaGeldi(d, 1, { kare: 300, tpf: String(TPF25), basKare: 0, bitKare: 300, dosya: '/is/a.mov', sure: 9 });
  assert.equal(d.parcalar[0].durum, 'geldi');
  assert.equal(d.parcalar[0].dosya, '/is/a.mov');
  const e = durum([m('Mac', 1)], { kare: 300, tpf: TPF25 });
  rd.parcaGeldi(e, 1, { kare: 299, tpf: String(TPF25) });
  assert.equal(e.parcalar[0].durum, 'bekliyor');
  assert.match(e.parcalar[0].hata, /sekans farklı/);
});

test('durum: kaydedilir, yüklenir, olmayan kayıt hata verir', () => {
  const kok = gecici('rd-sinir-durum-');
  try {
    const d = durum([m('Mac', 1), m('PC1', 1)]);
    rd.durumKaydet(d, kok);
    const y = rd.durumYukle(d.id, kok);
    assert.equal(y.id, 'r-sinir');
    assert.equal(y.parcalar.length, 2);
    assert.equal(y.ses.makine, 'Mac');
    assert.throws(() => rd.durumYukle('olmayan-kayit', kok), /ENOENT/);
  } finally { fs.rmSync(kok, { recursive: true, force: true }); }
});

// --- XML ve panel sınırları ---

test('XML: eksik alanlı sekanslar atlanır, kare hızı ve bitiş okunmazsa null', () => {
  assert.deepEqual(rd.sekanslar('<Sequence ObjectUID="a"><Name></Name></Sequence>'), []);
  assert.deepEqual(rd.sekanslar('<Sequence ObjectRef="a"><Name>Ana</Name></Sequence>'), []);
  assert.deepEqual(
    rd.sekanslar('<Sequence ObjectUID="a"><Name>Ana</Name><FrameRate>0</FrameRate></Sequence>'),
    [{ ad: 'Ana', tpf: null, sonTik: null }],
  );
  const iki = rd.sekanslar(
    '<Sequence ObjectUID="a"><Name>A</Name></Sequence><Sequence ObjectUID="b"><Name>B</Name></Sequence>',
  );
  assert.deepEqual(iki.map(x => x.ad), ['A', 'B']);
});

test('panel: JSX geçerli, geçici klasöre parça ve ses dosyası yazılır', () => {
  const kok = gecici('rd-sinir-panel-');
  try {
    const is = {
      id: 'r1', no: 1, proje: 'C:\\Projeler\\Film (bu makine).prproj', sekans: 'Ana',
      basPay: 0, bitPay: 1000, cikti: 'C:\\is\\parca-1.mov',
      sonuc: 'C:\\is\\parca-1.sonuc.json', onayar: 'C:\\onayar\\ProRes422.epr',
    };
    const f = rd.paneleBirak(is, kok);
    assert.equal(path.basename(f), 'r1-1.jsx');
    const metin = fs.readFileSync(f, 'utf8');
    assert.doesNotThrow(() => new Function(metin));
    assert.match(metin, /Math\.round\(N \* IS\.basPay \/ PAYDA\)/);
    const ses = rd.paneleBirak({ ...is, ses: true, no: undefined }, kok);
    assert.equal(path.basename(ses), 'r1-ses.jsx');
    assert.doesNotThrow(() => new Function(fs.readFileSync(ses, 'utf8')));
  } finally { fs.rmSync(kok, { recursive: true, force: true }); }
});

test('görev metni: proje adı aynen yazılır, .prproj eki "(bu makine)" adında atılır', () => {
  const is = { no: 1, sekans: 'Ana', basPay: 0, bitPay: 1000 };
  const uzantili = rd.gorevMetni({ is, ben: 'Mac', adProje: 'Film.prproj' });
  assert.match(uzantili, /"Film\.prproj" projesinin/);
  assert.match(uzantili, /"Film \(bu makine\)\.prproj" hazırlanır/);
  const uzantısız = rd.gorevMetni({ is, ben: 'Mac', adProje: 'Film' });
  assert.match(uzantısız, /"Film" projesinin/);
  assert.match(uzantısız, /"Film \(bu makine\)\.prproj" hazırlanır/);
});

test('birleştirme: bilinmeyen son biçim hata verir, boş metin kayıpsız kopyaya düşer', () => {
  assert.throws(
    () => rd.birlestirArgumanlari({ liste: 'l', ses: 's', cikti: 'o', son: 'vp9' }),
    /Bilinmeyen son biçim/,
  );
  const bos = rd.birlestirArgumanlari({ liste: 'l', ses: 's', cikti: 'o', son: '' });
  assert.ok(bos.includes('copy'));
  assert.ok(bos.includes('pcm_s24le'));
});

// --- Bulunan hatalar (test.todo: üretim kodu değiştirilmedi) ---

test.todo('Hata: negatif ağırlık paylarda negatif sınır üretiyor (basPay -1000)');
test.todo('Hata: beş parçalı süre "SS:DD:SN:KARE" sayılarak sessizce yanlış kare sayısı veriyor');
test.todo('Hata: ölçüm ağırlığı metin (ör. "2") ise toplam birleştirilip paylar bozuluyor (95/1000)');
test.todo('Hata: hesap sınırları — ondalık tpf BigInt hatası, tpf 0 "Infinity", negatif kare "-1:-1:-4.00"');
test.todo('Hata: boş makine listesinde hata "ağırlıkları sıfır" diyor (makine yok demeli)');
test.todo('Hata: eksik alanlı sonuc.json parçayı "geldi" sayıyor (dosya ve kare undefined kalıyor)');
test.todo('Hata: durum.json\'da ses ya da parcalar alanı yoksa sonrakiAdimlar TypeError atıyor');
