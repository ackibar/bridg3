// Flow isteği: kredi hesabı, görev şablonunun kesin kuralları, adet sınırı, kuru çıktı (CLI), gönderim. Ağ yok: gorevGonder sahte.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const kredi = require('./flow-kredi');
const sablon = require('./flow-sablon');
const flow = require('./flow');

const SIMDI = new Date(2026, 9, 20, 14, 0, 0); // yerel saat: 2026-10-20
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flow-test-'));
function resim(dizin, ad = 'kare.png', boyut = 4) { const y = path.join(dizin, ad); fs.writeFileSync(y, Buffer.alloc(boyut, 1)); return y; }

test('kredi: model başına tablo × adet; ayar.flow_kredi değiştirir; geçersiz değer ve model hata', () => {
  assert.deepEqual(kredi.hesapla('veo31-fast', 3), { model: 'veo31-fast', adet: 3, birim: 20, toplam: 60 });
  assert.equal(kredi.hesapla('veo31', 2).toplam, 200);
  assert.equal(kredi.hesapla('veo31-fast', 4, { flow_kredi: { 'veo31-fast': 25 } }).toplam, 100);
  assert.equal(kredi.hesapla('veo31', 1, { flow_kredi: { 'veo31-fast': 25 } }).birim, 100); // ayarda olmayan model varsayılanda kalır
  assert.throws(() => kredi.tablo({ flow_kredi: { veo31: -5 } }), /flow_kredi geçersiz/);
  assert.throws(() => kredi.hesapla('veo9', 1), /Bilinmeyen Flow modeli/);
  assert.deepEqual(kredi.VARSAYILAN, { 'veo31-fast': 20, 'veo31': 100 }); // sabit tablo
});

test('şablon: kesin kurallar, istek alanları ve Drive çıktı klasörü metinde', () => {
  const metin = sablon.gorevMetni({}, { istem: 'Bir fincan kahve', gorseller: ['/x/kare.png'], adet: 3, model: 'veo31', konu: 'Kahve Reklamı', kredi: { birim: 100, toplam: 300 } }, SIMDI);
  assert.match(metin, /İnsan hızında/);
  assert.match(metin, /tek tek/);
  assert.match(metin, /Toplu basma yok/);
  assert.match(metin, /Captcha.*DUR/);
  assert.match(metin, /gerçek kişi adı yazma/);
  assert.match(metin, /Ortak\/Flow\/2026-10-20-Kahve-Reklamı\//);
  assert.match(metin, /~\/Library\/CloudStorage\//);
  assert.match(metin, /~\/Kopru-Gelen\/Flow\/2026-10-20-Kahve-Reklamı\//);
  assert.match(metin, /Veo kalite \(veo31\)/);
  assert.match(metin, /3 × 100 = 300 kredi/);
  assert.match(metin, /- kare\.png/);
  assert.match(metin, /İstem:\nBir fincan kahve/);
  // İngilizce makinede aynı kurallar İngilizce
  const en = sablon.gorevMetni({ dil: 'en' }, { istem: 'p', gorseller: [], adet: 1, model: 'veo31-fast', konu: 'x', kredi: { birim: 20, toplam: 20 } }, SIMDI);
  assert.match(en, /human speed/); assert.match(en, /STOP/); assert.match(en, /real person's name/);
});

test('konuAdi: yol ayracı ve yasak karakterler temizlenir, boşsa "flow"', () => {
  assert.equal(sablon.konuAdi('  Kahve  Reklamı '), 'Kahve-Reklamı');
  assert.equal(sablon.konuAdi('../../etc/passwd'), 'etc-passwd');
  assert.equal(sablon.konuAdi('a:b*c?"d'), 'a-b-c-d');
  assert.equal(sablon.konuAdi(''), 'flow');
  assert.equal(sablon.konuAdi(undefined), 'flow');
  assert.ok(sablon.konuAdi('x'.repeat(200)).length <= 60);
  assert.equal(sablon.klasorAdi('Kahve', SIMDI), '2026-10-20-Kahve');
});

test('adet sınırı: 1–8 tam sayı; dışı ve kesirli hata', () => {
  const g = { istem: 'x' };
  for (const a of [1, 8, '5']) assert.equal(flow.dogrula({ ...g, adet: a }, {}).adet, Number(a));
  for (const a of [0, 9, -1, 2.5, 'abc']) assert.throws(() => flow.dogrula({ ...g, adet: a }, {}), /Adet 1 ile 8/, String(a));
  assert.equal(flow.dogrula(g, {}).adet, 1); // varsayılan
  assert.equal(flow.dogrula(g, {}).model, 'veo31-fast');
});

test('doğrulama: boş istem, bilinmeyen model, görsel uzantısı/yokluğu/sayısı/boyutu', () => {
  const d = gecici();
  try {
    assert.throws(() => flow.dogrula({ istem: '   ' }, {}), /istemi boş/);
    assert.throws(() => flow.dogrula({ istem: 'x', model: 'veo2' }, {}), /Bilinmeyen Flow modeli/);
    assert.throws(() => flow.dogrula({ istem: 'x', gorseller: [path.join(d, 'yok.png')] }, {}), /bulunamadı/);
    const metin = path.join(d, 'a.txt'); fs.writeFileSync(metin, 'x');
    assert.throws(() => flow.dogrula({ istem: 'x', gorseller: [metin] }, {}), /resim olmalı/);
    const buyuk = resim(d, 'b.png', 21 * 1048576);
    assert.throws(() => flow.dogrula({ istem: 'x', gorseller: [buyuk] }, {}), /çok büyük/);
    const dokuz = Array.from({ length: 9 }, (_, i) => resim(d, `r${i}.jpg`));
    assert.throws(() => flow.dogrula({ istem: 'x', gorseller: dokuz }, {}), /En çok 8/);
    const iyi = resim(d, 'iyi.webp');
    assert.deepEqual(flow.dogrula({ istem: ' x ', gorseller: [iyi, iyi] }, {}).gorseller, [iyi]); // tekrar atılır
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: kime Mac, başlık, ekler ve kredi; hiçbir şey göndermez', () => {
  const d = gecici();
  try {
    const r = resim(d);
    const h = flow.hazirla({ istem: 'Bir fincan', adet: 2, model: 'veo31-fast', gorseller: [r], konu: 'Kahve' }, { simdi: SIMDI });
    assert.equal(h.kime, 'Mac');
    assert.equal(h.baslik, '[FLOW] Kahve — 2 video (Veo hızlı)');
    assert.deepEqual(h.ekler, [r]);
    assert.deepEqual(h.kredi, { model: 'veo31-fast', adet: 2, birim: 20, toplam: 40 });
    assert.equal(h.klasor, '2026-10-20-Kahve');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('gonder: görev kime Mac, görseller ek olarak; gorevGonder hatası yukarı çıkar', async () => {
  const d = gecici();
  try {
    const r = resim(d);
    const cagrilar = [];
    const s = await flow.gonder({ istem: 'x', adet: 2, gorseller: [r] }, { simdi: SIMDI, gorevGonder: async o => { cagrilar.push(o); return { id: 'g7' }; } });
    assert.deepEqual([s.id, s.kime, s.kredi.toplam, s.gorsel], ['g7', 'Mac', 40, 1]);
    assert.equal(cagrilar.length, 1);
    assert.equal(cagrilar[0].kime, 'Mac'); assert.deepEqual(cagrilar[0].ekler, [r]);
    assert.match(cagrilar[0].metin, /Captcha/);
    await assert.rejects(flow.gonder({ istem: 'x' }, { gorevGonder: async () => ({ hata: 'ulaşılamadı' }) }), /ulaşılamadı/);
    await assert.rejects(flow.gonder({ istem: '' }, { gorevGonder: async () => assert.fail('gönderilmemeli') }), /istemi boş/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('CLI --kuru: görev metnini yazar, göndermez; geçersiz adet ve eksik prompt hata verir', () => {
  const calistir = (...a) => spawnSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'flow', ...a], { encoding: 'utf8' });
  const d = gecici();
  try {
    const r = resim(d);
    const o = calistir('--prompt', 'Bir fincan kahve', '--adet', '3', '--model', 'veo31', '--konu', 'Kahve', '--gorsel', r, '--kuru');
    assert.equal(o.status, 0, o.stderr);
    assert.match(o.stdout, /tahmini 300 kredi/);
    assert.match(o.stdout, /1 ilk kare görseli/);
    assert.match(o.stdout, /\[FLOW\] Kahve — 3 video \(Veo kalite\)/);
    assert.match(o.stdout, /Captcha/);
    assert.match(o.stdout, /hiçbir şey gönderilmedi/);
    assert.notEqual(calistir('--prompt', 'x', '--adet', '9', '--kuru').status, 0);
    assert.notEqual(calistir('--adet', '2', '--kuru').status, 0);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
