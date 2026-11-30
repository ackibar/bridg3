// Güvenli kip (ana/guvenli-kip.js) ve sayfası (arayuz/guvenli.html + guvenli.js): sahte pencere ve sahte ipcMain.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { guvenliKipKur, SAYFA, GIRIS } = require('../ana/guvenli-kip');

const ARAYUZ = path.join(__dirname, '..', 'arayuz');

function kur({ saglam = { commit: 'abc1234', arayuz: '/s/arayuz', ortak: '/s/ortak' } } = {}) {
  const yuklenen = [], satirlar = [], kanallar = new Map(), bekciCagri = [];
  const pencere = { isDestroyed: () => false, loadURL: async u => { yuklenen.push(u); } };
  const ipcMain = { handle: (ad, fn) => kanallar.set(ad, fn) };
  const kokler = { arayuz: '/kaynak/arayuz', ortak: '/kaynak/ortak' };
  let basliklar = 0;
  const saglamFn = typeof saglam === 'function' ? saglam : () => saglam;
  const g = guvenliKipKur({ ipcMain, pencere: () => pencere, bekci: () => ({ sifirla: () => bekciCagri.push('sifirla') }), kokler, saglam: saglamFn,
    yaz: (o, a) => satirlar.push(`${o} ${a ?? ''}`), gunlukYolu: '/ev/.cihaz-koprusu-masaustu/acilis.log', baslikYenile: () => { basliklar++; } });
  const cagir = (ad, url = SAYFA, ...a) => kanallar.get(ad)({ sender: { getURL: () => url } }, ...a);
  return { g, kokler, yuklenen, satirlar, cagir, bekciCagri, basliklar: () => basliklar };
}

test('ac(): pencere güvenli sayfaya geçer ve hata özetini bilgi kanalına koyar', async () => {
  const k = kur();
  k.g.ac('nabiz yok (2 yeniden yukleme sonuc vermedi)');
  assert.deepEqual(k.yuklenen, [SAYFA]);
  const b = await k.cagir('guvenli-bilgi');
  assert.equal(b.neden, 'nabiz yok (2 yeniden yukleme sonuc vermedi)');
  assert.equal(b.gunluk, '/ev/.cihaz-koprusu-masaustu/acilis.log');
  assert.equal(b.saglamVar, true);
  assert.equal(b.saglamSurum, 'abc1234');
});

test('kanallar yalnız güvenli sayfadan: arayüz ya da başka sayfa çağıramaz', async () => {
  const k = kur();
  for (const ad of ['guvenli-bilgi', 'guvenli-yenile', 'guvenli-saglam-ac']) {
    assert.throws(() => k.cagir(ad, 'bridg3://uygulama/index.html'), /izin yok/, ad);
    assert.throws(() => k.cagir(ad, 'https://example.com/guvenli.html'), /izin yok/, ad);
    assert.throws(() => k.cagir(ad, ''), /izin yok/, ad);
  }
  assert.deepEqual(k.yuklenen, []);
});

test('"Son sağlam sürümle aç": protokol kökleri sağlam kopyaya döner, bekçi sıfırlanır, başlık yenilenir, giriş sayfası yüklenir', async () => {
  const k = kur();
  await k.cagir('guvenli-saglam-ac');
  assert.deepEqual(k.kokler, { arayuz: '/s/arayuz', ortak: '/s/ortak' });
  assert.equal(k.g.saglamKipi(), 'abc1234');
  assert.deepEqual(k.yuklenen, [GIRIS]);
  assert.deepEqual(k.bekciCagri, ['sifirla']);
  assert.equal(k.basliklar(), 1);
  assert.match(k.satirlar.join('\n'), /saglam-surum-acildi abc1234/);
});

test('saglamAc(commit): Ayarlar ekranından seçilen sağlam sürümü açar', () => {
  const kopyalar = {
    'abc1234': { commit: 'abc1234', arayuz: '/s/abc/arayuz', ortak: '/s/abc/ortak' },
    'eski999-kirli': { commit: 'eski999-kirli', arayuz: '/s/eski/arayuz', ortak: '/s/eski/ortak' },
  };
  const k = kur({ saglam: c => kopyalar[c || 'abc1234'] || null });
  assert.equal(k.g.saglamAc('eski999-kirli'), true);
  assert.deepEqual(k.kokler, { arayuz: '/s/eski/arayuz', ortak: '/s/eski/ortak' });
  assert.equal(k.g.saglamKipi(), 'eski999-kirli');
  assert.throws(() => k.g.saglamAc('olmayan'), /saglam-yok/);
});

test('sağlam kopya yoksa "saglam-yok" hatası; sayfa yüklenmez, kökler değişmez', async () => {
  const k = kur({ saglam: null });
  assert.equal((await k.cagir('guvenli-bilgi')).saglamVar, false);
  assert.throws(() => k.cagir('guvenli-saglam-ac'), /saglam-yok/);
  assert.deepEqual(k.yuklenen, []);
  assert.deepEqual(k.kokler, { arayuz: '/kaynak/arayuz', ortak: '/kaynak/ortak' });
});

test('"Yeniden yükle": güncel kaynağa döner (güvenli sürümdeyse kökler geri alınır), bekçi sıfırlanır', async () => {
  const k = kur();
  await k.cagir('guvenli-saglam-ac');
  await k.cagir('guvenli-yenile');
  assert.deepEqual(k.kokler, { arayuz: '/kaynak/arayuz', ortak: '/kaynak/ortak' });
  assert.equal(k.g.saglamKipi(), null);
  assert.deepEqual(k.yuklenen, [GIRIS, GIRIS]);
  assert.equal(k.bekciCagri.length, 2);
});

test('güvenli sayfa bağımsızdır: modül, stil dosyası, sözlük ya da harici kaynak yüklemez; iki düğme ve iki dil gömülü', () => {
  const html = fs.readFileSync(path.join(ARAYUZ, 'guvenli.html'), 'utf8');
  const js = fs.readFileSync(path.join(ARAYUZ, 'guvenli.js'), 'utf8');
  assert.doesNotMatch(html, /type=["']module["']/);
  assert.doesNotMatch(html, /<link\b/);
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ''), /\/ortak\/|\/dil\/|\/uygulama\.js|\/acilis\.js|\/ekranlar\/|\/bilesen\//);
  assert.deepEqual([...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(m => m[1]), ['/guvenli.js']);
  assert.doesNotMatch(js, /^\s*(import|export)\b|import\(/m, 'klasik betik: içe aktarma yok');
  assert.match(html, /id="yenile"/); assert.match(html, /id="saglam"/);
  assert.match(html, /Yeniden yükle/); assert.match(html, /Reload/);
  assert.match(html, /Son sağlam sürümle aç/); assert.match(html, /Open last working version/);
  assert.match(html, /id="gunluk"/); assert.match(html, /id="neden"/);
  // Her Türkçe-harfli satır lang="tr" taşır (dil testinin istisnası bunu varsayar).
  for (const s of html.replace(/<!--[\s\S]*?-->/g, '').split('\n')) if (/[çğıöşüÇĞİÖŞÜ]/.test(s)) assert.match(s, /lang="tr"/, s);
});

test('güvenli sayfa betiği: window.kopru yokken "Yeniden yükle" doğrudan adrese gider, "Son sağlam" kapalı kalır', async () => {
  const js = fs.readFileSync(path.join(ARAYUZ, 'guvenli.js'), 'utf8');
  const el = {};
  const dugme = id => (el[id] ??= { id, hidden: false, disabled: false, textContent: '', onclick: null });
  const belge = { documentElement: { setAttribute: (a, v) => { belge.nitelik = [a, v]; } }, getElementById: dugme };
  const konum = { href: '' };
  new Function('window', 'document', 'navigator', 'location', js)({}, belge, { language: 'tr-TR' }, konum);
  assert.deepEqual(belge.nitelik, ['data-dil', 'tr']);
  assert.equal(el.saglam.disabled, true);
  assert.equal(el['not-yok'].hidden, false);
  el.yenile.onclick();
  assert.equal(konum.href, 'bridg3://uygulama/index.html');
});

test('güvenli sayfa betiği: bilgi gelince hata özeti, günlük yolu ve sağlam düğmesi; İngilizce dil seçimi', async () => {
  const js = fs.readFileSync(path.join(ARAYUZ, 'guvenli.js'), 'utf8');
  const el = {};
  const dugme = id => (el[id] ??= { id, hidden: true, disabled: false, textContent: '', onclick: null });
  const belge = { documentElement: { setAttribute: (a, v) => { belge.nitelik = [a, v]; } }, getElementById: dugme };
  let yenile = 0, saglam = 0;
  const kopru = { guvenliBilgi: async () => ({ neden: 'nabiz yok', gunluk: '/x/acilis.log', saglamVar: true }), guvenliYenile: async () => { yenile++; },
    guvenliSaglamAc: async () => { saglam++; throw new Error("Error invoking remote method 'guvenli-saglam-ac': Error: saglam-yok"); } };
  new Function('window', 'document', 'navigator', 'location', js)({ kopru }, belge, { language: 'en-GB' }, {});
  await new Promise(r => setImmediate(r));
  assert.deepEqual(belge.nitelik, ['data-dil', 'en']);
  assert.equal(el.neden.textContent, 'nabiz yok');
  assert.equal(el.gunluk.textContent, '/x/acilis.log');
  assert.equal(el.saglam.disabled, false);
  assert.equal(el['not-yok'].hidden, true);
  el.yenile.onclick(); assert.equal(yenile, 1);
  el.saglam.onclick(); await new Promise(r => setImmediate(r));
  assert.equal(saglam, 1);
  assert.equal(el.not.textContent, 'Failed: saglam-yok');
});
