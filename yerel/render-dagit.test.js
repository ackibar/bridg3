// Dağıtık render ve proxy denemeleri: node --test yerel/render-dagit.test.js
// Premiere/AME/ffmpeg çalıştırılmaz: plan, durum, concat listesi ve JSX metni denetlenir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const rd = require('./render-dagit');
const px = require('./proxy-dagit');

const MAC = { ad: 'Mac', yetenek: { platform: 'darwin', cpu: { model: 'Apple M1 Max', cekirdek: 10 }, gpu: ['Apple M1 Max'] } };
const PC1 = { ad: 'PC1', yetenek: { platform: 'win32', cpu: { model: 'Intel i5-11400H', cekirdek: 12 }, gpu: ['NVIDIA GeForce RTX 3060 Laptop GPU'] } };

test('kare tiki: NTSC kesirli, tam hızlar, prproj tik/kare değeri', () => {
  assert.equal(rd.kareTik(25), 10160640000);
  assert.equal(rd.kareTik(29.97), 8475667200);
  assert.equal(rd.kareTik(23.976), 10594584000);
  assert.equal(rd.kareTik(59.94), 4237833600);
  assert.equal(rd.kareTik(8475667200), 8475667200);
  assert.equal(rd.fpsYaz(8475667200), '29.97');
  assert.equal(rd.sureKare('00:01:00:12', rd.kareTik(25)), 1512);
  assert.equal(rd.sureKare('90', rd.kareTik(25)), 2250);
  assert.equal(rd.sureKare('1:00', rd.kareTik(29.97)), 1798);
  assert.equal(rd.sureYaz(17982, rd.kareTik(29.97)), '10:00.00');
  assert.equal(rd.sureYaz(25 * 3725 + 5, rd.kareTik(25)), '1:02:05.20');
  assert.throws(() => rd.kareTik(0));
});

test('hız tahmini: M1 Max, i5 + RTX 3060\'dan yaklaşık iki kat', () => {
  const m = rd.hizTahmini(MAC.yetenek), r = rd.hizTahmini(PC1.yetenek);
  assert.ok(m / r > 1.7 && m / r < 2.4, `${m} / ${r}`);
  assert.equal(rd.hizTahmini(null), 1);
});

test('ağırlık: ölçüm hepsinde varsa ölçüm, yoksa tahmin', () => {
  assert.deepEqual(rd.agirliklar([MAC, PC1], { Mac: { hiz: 2 } }).map(m => m.kaynak), ['tahmin', 'tahmin']);
  const o = rd.agirliklar([MAC, PC1], { Mac: { hiz: 2 }, PC1: { hiz: 1.5 } });
  assert.deepEqual(o.map(m => [m.agirlik, m.kaynak]), [[2, 'ölçüm'], [1.5, 'ölçüm']]);
  let olcum = rd.olcumEkle({}, 'PC1', 60, 120);
  assert.equal(olcum.PC1.hiz, 0.5);
  olcum = rd.olcumEkle(olcum, 'PC1', 60, 60);
  assert.equal(olcum.PC1.hiz, 0.75);
  assert.equal(olcum.PC1.sayi, 2);
  assert.equal(rd.olcumEkle(olcum, 'PC1', 60, 0), olcum);
});

test('bölme: kare sınırı, ağırlık oranı, son parça tam sonda, boşluk yok', () => {
  const tpf = rd.kareTik(29.97), kare = 17982; // 10 dk
  const plan = rd.planla({ makineler: [{ ad: 'Mac', agirlik: 2 }, { ad: 'PC1', agirlik: 1 }], kare, tpf });
  assert.equal(plan.parcalar.length, 2);
  const [a, b] = plan.parcalar;
  assert.deepEqual([a.basPay, a.bitPay, b.basPay, b.bitPay], [0, 667, 667, 1000]);
  assert.equal(a.basKare, 0);
  assert.equal(a.bitKare, b.basKare);
  assert.equal(b.bitKare, kare);
  assert.equal(a.bitKare, Math.round(kare * 667 / 1000));
  assert.equal(BigInt(a.bitTik) % BigInt(tpf), 0n);
  assert.equal(b.bitTik, String(BigInt(kare) * BigInt(tpf)));
  assert.equal(plan.beklenenHiz, 1.5);
});

test('bölme: üç makine, küçük ağırlıklı makine tek kare almıyorsa atılır, sınırlar sıralı', () => {
  const plan = rd.planla({ makineler: [{ ad: 'A', agirlik: 1 }, { ad: 'B', agirlik: 1 }, { ad: 'C', agirlik: 1 }], kare: 1000 });
  assert.deepEqual(plan.parcalar.map(p => [p.basKare, p.bitKare]), [[0, 333], [333, 667], [667, 1000]]);
  const kucuk = rd.planla({ makineler: [{ ad: 'A', agirlik: 1000 }, { ad: 'B', agirlik: 0.4 }], kare: 3 });
  assert.deepEqual(kucuk.parcalar.map(p => p.makine), ['A']);
  assert.equal(kucuk.parcalar[0].bitKare, 3);
  // Kare bilinmeden yalnız paylar
  const pay = rd.planla({ makineler: [{ ad: 'A', agirlik: 1 }, { ad: 'B', agirlik: 3 }] });
  assert.deepEqual(pay.parcalar.map(p => [p.basPay, p.bitPay]), [[0, 250], [250, 1000]]);
  assert.equal(pay.parcalar[0].basKare, undefined);
  assert.throws(() => rd.paylar([{ ad: 'A', agirlik: 0 }]));
});

test('JSX: sınır formülü planlayıcıyla aynı, ExtendScript sözdizimi geçerli', () => {
  const is = { id: 'r1', no: 2, proje: 'C:\\Projeler\\Film (bu makine).prproj', sekans: 'Ana "kurgu"', basPay: 667, bitPay: 1000, cikti: 'C:\\is\\parca-2.mov', sonuc: 'C:\\is\\parca-2.sonuc.json', onayar: 'C:\\x.epr' };
  const jsx = rd.jsxUret(is);
  assert.doesNotThrow(() => new Function(jsx));
  assert.match(jsx, /Math\.round\(N \* IS\.basPay \/ PAYDA\)/);
  assert.match(jsx, /encodeSequence\(seq, IS\.cikti, IS\.onayar, alan, 1\)/);
  assert.match(jsx, /startBatch\(\)/);
  // JSX'in kendi kaçırma işlevi ExtendScript'te de doğru JSON üretmeli: aynı kodu node'da çalıştır.
  const kac = new Function(`${jsx.match(/function kac\(s\) \{[^\n]+\}/)[0]}; return kac;`)();
  assert.deepEqual(JSON.parse(`{"a":"${kac(is.proje + ' "x"\n')}"}`).a, `${is.proje} "x" `);
  const ses = rd.jsxUret({ ...is, ses: true, no: undefined });
  assert.doesNotThrow(() => new Function(ses));
});

test('concat listesi: sırayla, kare kadar outpoint, tırnaklı yol', () => {
  const tpf = rd.kareTik(25);
  const d = { tpf, kare: 250, parcalar: [
    { no: 2, basKare: 100, bitKare: 250, dosya: "/g/PC1/gorev-1/parca-2.mov" },
    { no: 1, basKare: 0, bitKare: 100, dosya: "/is/Orhan'in parca-1.mov" },
  ] };
  assert.equal(rd.concatListesi(d), [
    'ffconcat version 1.0',
    "file '/is/Orhan'\\''in parca-1.mov'", 'outpoint 4.000000',
    "file '/g/PC1/gorev-1/parca-2.mov'", 'outpoint 6.000000', '',
  ].join('\n'));
  const ntsc = { tpf: rd.kareTik(29.97), parcalar: [{ no: 1, basKare: 0, bitKare: 1, dosya: 'a.mov' }] };
  assert.match(rd.concatListesi(ntsc), /outpoint 0\.033367/);
});

test('birleştirme argümanları: kayıpsız kopya ya da tek son kodlama', () => {
  const a = rd.birlestirArgumanlari({ liste: 'l.txt', ses: 's.wav', cikti: 'o.mov' });
  assert.deepEqual(a.slice(a.indexOf('-c:v'), a.indexOf('-c:v') + 2), ['-c:v', 'copy']);
  assert.ok(a.includes('pcm_s24le'));
  assert.ok(rd.birlestirArgumanlari({ liste: 'l', ses: 's', cikti: 'o.mp4', son: 'h264' }).includes('libx264'));
  assert.ok(rd.birlestirArgumanlari({ liste: 'l', ses: 's', cikti: 'o.mp4', son: 'h265' }).includes('hvc1'));
  assert.throws(() => rd.birlestirArgumanlari({ liste: 'l', ses: 's', cikti: 'o', son: 'vp9' }));
});

function ornekDurum() {
  const plan = rd.planla({ makineler: [{ ad: 'Mac', agirlik: 2 }, { ad: 'PC1', agirlik: 1 }] });
  return rd.durumOlustur({ id: 'r-test', proje: '/p/Film.prproj', sekans: 'Ana', plan, merkez: 'Mac' });
}

test('devam: durum kaydedilir, yüklenir; adımlar sırayla gelir', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-'));
  try {
    const d = ornekDurum();
    assert.deepEqual(rd.sonrakiAdimlar(d).map(a => a.tur + (a.no || '')), ['parca1', 'parca2', 'ses']);
    d.parcalar[0].durum = 'gonderildi';
    rd.durumKaydet(d, kok);
    const y = rd.durumYukle('r-test', kok);
    assert.equal(y.parcalar[0].durum, 'gonderildi');
    assert.deepEqual(rd.sonrakiAdimlar(y).map(a => a.tur + (a.no || '')), ['parca2', 'ses']);
    const tpf = String(rd.kareTik(25));
    rd.parcaGeldi(y, 1, { kare: 300, tpf, basKare: 0, bitKare: 200, dosya: '/a.mov', sure: 40 });
    rd.parcaGeldi(y, 2, { kare: 300, tpf, basKare: 200, bitKare: 300, dosya: '/b.mov', sure: 41 });
    y.ses.durum = 'geldi';
    assert.deepEqual(rd.sonrakiAdimlar(y), [{ tur: 'birlestir' }]);
    assert.deepEqual(rd.parcalariDenetle(y, { 1: 200, 2: 101 }), []);
    assert.equal(rd.parcalariDenetle(y, { 1: 199 }).length, 1);
    assert.equal(rd.parcalariDenetle(y, { 2: 103 }).length, 1);
  } finally { fs.rmSync(kok, { recursive: true, force: true }); }
});

test('denetim: boşluk, örtüşme ve eksik son yakalanır', () => {
  const d = { kare: 300, parcalar: [{ no: 1, basKare: 0, bitKare: 199 }, { no: 2, basKare: 200, bitKare: 290 }] };
  const h = rd.parcalariDenetle(d);
  assert.equal(h.length, 2);
  assert.match(h[0], /1 kare boşluk/);
  assert.match(h[1], /290/);
});

test('yeniden deneme: başarısız parça başka makineye, hak bitince vazgeçilir', () => {
  const d = ornekDurum();
  rd.parcaBasarisiz(d, 2, 'AME çöktü');
  const p = d.parcalar[1];
  assert.deepEqual([p.makine, p.durum, p.deneme, p.denenen], ['Mac', 'bekliyor', 1, ['PC1']]);
  rd.parcaBasarisiz(d, 2, 'yine');
  assert.equal(p.makine, 'PC1'); // ikisi de denendi: diğerine geçer
  rd.parcaBasarisiz(d, 2, 'üçüncü');
  assert.equal(p.durum, 'vazgecildi');
  assert.deepEqual(rd.sonrakiAdimlar(d).at(-1), { tur: 'dur', neden: 'parça deneme hakkını bitirdi' });
  // Farklı sekans (farklı kare sayısı) gelen parça reddedilir ve yeniden dağıtılır
  const e = ornekDurum();
  rd.parcaGeldi(e, 1, { kare: 300, tpf: '10160640000', basKare: 0, bitKare: 200, dosya: '/a.mov' });
  rd.parcaGeldi(e, 2, { kare: 299, tpf: '10160640000', basKare: 199, bitKare: 299, dosya: '/b.mov' });
  assert.deepEqual([e.parcalar[1].durum, e.parcalar[1].makine], ['bekliyor', 'Mac']);
  assert.match(e.parcalar[1].hata, /sekans farklı/);
});

test('XML\'den sekans: ad, tik/kare ve en büyük bitiş', () => {
  const xml = `<PremiereData><Sequence ObjectUID="a1" ClassID="x"><Name>Ana &amp; Son</Name><FrameRate>10160640000</FrameRate>
    <End>101606400000</End><End>3048192000000</End></Sequence><Sequence ObjectRef="a1"/></PremiereData>`;
  assert.deepEqual(rd.sekanslar(xml), [{ ad: 'Ana & Son', tpf: 10160640000, sonTik: 3048192000000 }]);
});

test('proxy: ağır seçimi, Premiere düzeninde ad, çakışma, bağlama JSX\'i', () => {
  const dosyalar = [
    { kaynak: '/Volumes/SSD/Cekim/A001.mov', goreli: 'Cekim/A001.mov', boyut: 4e9 },
    { kaynak: '/Volumes/SSD/Cekim/A001.mxf', goreli: 'Cekim/A001.mxf', boyut: 2e9 },
    { kaynak: '/Volumes/SSD/Cekim/kisa.mp4', goreli: 'Cekim/kisa.mp4', boyut: 10e6 },
    { kaynak: '/Volumes/SSD/Cekim/B.R3D', goreli: 'Cekim/B.R3D', boyut: 1e6 },
    { kaynak: '/Volumes/SSD/Cekim/Proxy/A002_Proxy.mov', goreli: 'Cekim/Proxy/A002_Proxy.mov', boyut: 9e9 },
    { kaynak: '/Volumes/SSD/Muzik/parca.wav', goreli: 'Muzik/parca.wav', boyut: 9e9 },
  ];
  const agir = px.agirlariSec(dosyalar);
  assert.deepEqual(agir.map(d => path.posix.basename(d.kaynak)), ['A001.mov', 'A001.mxf', 'B.R3D']);
  assert.equal(px.proxyYolu('/Volumes/SSD/Cekim/A001.mov'), '/Volumes/SSD/Cekim/Proxy/A001_Proxy.mov');
  assert.equal(px.proxyYolu('D:\\Cekim\\C 01.MP4'), 'D:\\Cekim\\Proxy\\C 01_Proxy.mov');
  const plan = px.proxyPlani(agir);
  assert.deepEqual(plan.map(p => p.ad), ['A001_Proxy.mov', 'A001_mxf_Proxy.mov', 'B_Proxy.mov']);
  const jsx = px.proxyJsx(plan, '/tmp/s.json');
  assert.doesNotThrow(() => new Function(jsx));
  assert.match(jsx, /attachProxy\(hedef, 0\)/);
  assert.match(px.gorevMetni({ plan, ben: 'Mac', adProje: 'Film.prproj' }), /Medya\/Cekim\/A001\.mxf → A001_mxf_Proxy\.mov/);
  assert.ok(px.ffmpegArgumanlari('a', 'b').includes('prores_ks'));
});

test('örnek proje: gzip prproj okunur, sekans bulunur', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-'));
  try {
    const f = path.join(kok, 'Film.prproj');
    fs.writeFileSync(f, zlib.gzipSync('<PremiereData><Sequence ObjectUID="s"><Name>Ana</Name><FrameRate>8475667200</FrameRate><End>5085400320000</End></Sequence></PremiereData>'));
    const [s] = rd.sekanslar(require('../mcp/premiere').projeOku(f).xml);
    assert.equal(Math.round(s.sonTik / s.tpf), 600);
  } finally { fs.rmSync(kok, { recursive: true, force: true }); }
});
