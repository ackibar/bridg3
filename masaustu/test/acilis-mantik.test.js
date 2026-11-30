// Arayüz açılış koruyucusu (arayuz/acilis-mantik.js): sahte document / kopru ile. Kilitliyken 'gecmis' ve açılış çağrıları
// "Bridg3 kilitli" atar; arayüz bunu yakalayıp kilit ekranını çizmeli, siyahta kalmamalı.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const mantik = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'acilis-mantik.js')).href);
const dil = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'ortak', 'dil', 'dil.js')).href);

// Çok küçük sahte DOM: yalnız acilis-mantik.js'in kullandığı yüzey.
function sahteBelge(varolan = []) {
  const cocuklar = [...varolan];
  const eleman = etiket => ({ etiket, className: '', textContent: '', attrs: {}, cocuklar: [], setAttribute(k, v) { this.attrs[k] = v; },
    append(...c) { this.cocuklar.push(...c); }, remove() { const i = cocuklar.indexOf(this); if (i >= 0) cocuklar.splice(i, 1); } });
  const siniflar = e => String(e.className).split(' ');
  return {
    cocuklar, createElement: eleman,
    body: { append: e => cocuklar.push(e) },
    querySelector: sorgu => cocuklar.find(e => sorgu.split(',').some(s => siniflar(e).includes(s.trim().slice(1)))) || null,
  };
}

const KILITLI_HATASI = "Error invoking remote method 'gecmis': Error: Bridg3 kilitli";
const metinler = async () => { const { SOZLUKLER } = await dil(); return Object.values(SOZLUKLER).map(s => s['masaustu.kilit.kilitli']); };

test('kilitHatasi: Electron\'un sarmaladığı iletiyi her iki dilde tanır, başka hatayı tanımaz', async () => {
  const { kilitHatasi } = await mantik();
  const m = await metinler();
  assert.equal(m.length, 2);
  assert.ok(kilitHatasi(new Error(KILITLI_HATASI), m));
  assert.ok(kilitHatasi({ message: "Error invoking remote method 'x': Error: Bridg3 is locked" }, m) || m.every(x => !x.includes('locked')));
  assert.ok(!kilitHatasi(new Error('oturum yok'), m));
  assert.ok(!kilitHatasi(undefined, m));
  assert.ok(!kilitHatasi(new Error('x'), []));
});

test('kilitliyken açılış çağrısı kilit hatası atar → kilit ekranı çizilir, hata yutulur', async () => {
  const { kilitliysaCiz } = await mantik();
  const cizilen = [];
  const kopru = { kilitDurum: async () => ({ kilitli: true, kullanicilar: [{ id: 'yerel', ad: 'Orhan' }], etkin: 'yerel' }) };
  const r = await kilitliysaCiz({ kopru, hata: new Error(KILITLI_HATASI), metinler: await metinler(), ciz: async d => { cizilen.push(d); } });
  assert.equal(r, true);
  assert.equal(cizilen.length, 1);
  assert.equal(cizilen[0].kilitli, true);
  assert.equal(cizilen[0].kullanicilar[0].ad, 'Orhan');
});

test('kilit hatası ama durum kilitli değil (ya da sorgu düşer): çizilmez, hata yukarı çıkar', async () => {
  const { kilitliysaCiz } = await mantik();
  const m = await metinler();
  let cizildi = 0;
  const ciz = async () => { cizildi++; };
  assert.equal(await kilitliysaCiz({ kopru: { kilitDurum: async () => ({ kilitli: false }) }, hata: new Error(KILITLI_HATASI), metinler: m, ciz }), false);
  assert.equal(await kilitliysaCiz({ kopru: { kilitDurum: async () => { throw new Error('x'); } }, hata: new Error(KILITLI_HATASI), metinler: m, ciz }), false);
  assert.equal(await kilitliysaCiz({ kopru: { kilitDurum: async () => ({ kilitli: true }) }, hata: new Error('başka hata'), metinler: m, ciz }), false);
  assert.equal(cizildi, 0);
});

test('reddKarari: kilitliyken gecmis reddi → sayfa yenilenir (kilit ekranı gelir); kilitli değilse ve çizim varsa dokunulmaz', async () => {
  const { reddKarari } = await mantik();
  const m = await metinler();
  const hata = new Error(KILITLI_HATASI);
  const kilitli = { kilitDurum: async () => ({ kilitli: true }) }, acik = { kilitDurum: async () => ({ kilitli: false }) };
  const bos = sahteBelge(), dolu = sahteBelge([{ className: 'bolum-ic' }]);
  assert.equal(await reddKarari({ hata, metinler: m, kopru: kilitli, doc: dolu }), 'yenile');
  assert.equal(await reddKarari({ hata, metinler: m, kopru: kilitli, doc: bos }), 'yenile');
  assert.equal(await reddKarari({ hata, metinler: m, kopru: acik, doc: dolu }), 'yok');
  assert.equal(await reddKarari({ hata, metinler: m, kopru: acik, doc: bos }), 'panel');
  assert.equal(await reddKarari({ hata: new Error('x'), metinler: m, kopru: kilitli, doc: bos }), 'panel');
  assert.equal(await reddKarari({ hata: new Error('x'), metinler: m, kopru: kilitli, doc: dolu }), 'yok');
});

test('cizildi: kilit ekranı ya da bölüm sayılır; hata paneli sayılmaz', async () => {
  const { cizildi } = await mantik();
  assert.equal(cizildi(sahteBelge()), false);
  assert.equal(cizildi(sahteBelge([{ className: 'acilis-hata' }])), false);
  assert.equal(cizildi(sahteBelge([{ className: 'kilit-kok' }])), true);
  assert.equal(cizildi(sahteBelge([{ className: 'bolum-ic' }])), true);
});

test('hataPaneli: sözlük metinleriyle başlık, kısa hata ve Yeniden yükle düğmesi; ikinci çağrı öncekini değiştirir', async () => {
  const { hataPaneli, hataOzeti } = await mantik();
  const { SOZLUKLER } = await dil();
  const tr = SOZLUKLER.tr;
  const doc = sahteBelge();
  let yenilendi = 0;
  const ozet = hataOzeti(new Error("Error invoking remote method 'ayar-al': Error: disk\ndolu"));
  assert.equal(ozet, 'disk dolu');
  hataPaneli(doc, { baslik: tr['masaustu.acilis.baslik'], ayrinti: ozet, dugme: tr['masaustu.acilis.yeniden'], yenile: () => { yenilendi++; } });
  const panel = doc.querySelector('.acilis-hata');
  assert.equal(panel.attrs.role, 'alert');
  const [h, p, d] = panel.cocuklar;
  assert.deepEqual([h.textContent, p.textContent, d.textContent], ['Bridg3 açılamadı', 'disk dolu', 'Yeniden yükle']);
  d.onclick();
  assert.equal(yenilendi, 1);
  hataPaneli(doc, { baslik: 'a', ayrinti: 'b', dugme: 'c', yenile() {} });
  assert.equal(doc.cocuklar.filter(e => e.className === 'acilis-hata').length, 1);
});

test('hataOzeti uzun iletiyi kırpar', async () => {
  const { hataOzeti } = await mantik();
  assert.ok(hataOzeti('x'.repeat(500)).length <= 161);
});

test('açılış sözlük anahtarları iki dilde var; index.html koruyucuyu yükler, hata stili bağlı', async () => {
  const { SOZLUKLER } = await dil();
  for (const dl of ['tr', 'en']) for (const k of ['baslik', 'yavas', 'yeniden']) assert.ok(SOZLUKLER[dl][`masaustu.acilis.${k}`], `${dl} ${k}`);
  const html = require('fs').readFileSync(path.join(__dirname, '..', 'arayuz', 'index.html'), 'utf8');
  assert.match(html, /<script type="module" src="\/acilis\.js"><\/script>/);
  assert.ok(!html.includes('src="/uygulama.js"'));
  assert.match(html, /href="\/acilis-hata\.css"/);
  const js = require('fs').readFileSync(path.join(__dirname, '..', 'arayuz', 'acilis.js'), 'utf8');
  assert.match(js, /import\('\/uygulama\.js'\)\.catch/);
});

test('pencere arka planı temanın zemini (stil.css --zemin) ile aynı: siyah değil tema zemini', () => {
  const css = require('fs').readFileSync(path.join(__dirname, '..', 'arayuz', 'stil.css'), 'utf8');
  const ana = require('fs').readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  const zemin = css.match(/--zemin:\s*(#[0-9A-Fa-f]{6})/)[1].toUpperCase();
  assert.equal(ana.match(/backgroundColor:\s*'(#[0-9A-Fa-f]{6})'/)[1].toUpperCase(), zemin);
  assert.match(ana, new RegExp(`titleBarOverlay: \\{ color: '${zemin}'`, 'i'));
});
