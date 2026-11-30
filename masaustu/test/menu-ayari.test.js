// Sol menüde istasyonları gizleme ve sıralama (ana/ayar.js + arayuz/bilesen/menu-ayari.js):
// ayar kalıcılığı, sıra/gizli doğrulaması, sol menü çizimi (Ayarlar ve kullanım simgesi hep en altta) ve Ayarlar → "Menü" etkileşimi.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('url');
const { ayarDeposu, ISTASYONLAR } = require('../ana/ayar');

const ORTAK = path.join(__dirname, '..', '..', 'sunucu', 'public');
registerHooks({ resolve: (s, b, sonraki) => (s.startsWith('/ortak/') ? { url: pathToFileURL(path.join(ORTAK, s.slice(7))).href, shortCircuit: true } : sonraki(s, b)) });
const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'menu-ayari.js')).href);

const geciciYol = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-menu-')), 'ayar.json');

test('ayarDeposu: istasyonSira ve istasyonGizli kalıcı yazılır, kaldırılan/bilinmeyen/yinelenen temizlenir ve eksikler tamamlanır', () => {
  const yol = geciciYol();
  const depo = () => ayarDeposu({ yol: () => yol, varsayilan: {} });
  assert.equal(depo().al().istasyonSira, undefined);
  assert.equal(depo().al().istasyonGizli, undefined);

  // Kaldırılan eski istasyon kimlikleri (studyo, oyun, tasarim3d, finans) ve bilinmeyenler sessizce yok sayılır; eksikler tamamlanır.
  let a = depo().guncelle({
    istasyonSira: ['studyo', 'tezgah', 'oyun', 'tasarim3d', 'finans', 'tezgah', 'bilinmeyen'],
    istasyonGizli: ['tasarim3d', 'studyo', 'oyun', 'finans', 'yok', 'tezgah', 'tezgah'],
  });
  assert.deepEqual(a.istasyonSira, ['tezgah', 'yayin']);
  assert.deepEqual(a.istasyonGizli, ['tezgah']);

  // Yeniden açılışta dosyadan okunur; geçersiz tipler yok sayılır.
  assert.deepEqual(depo().al().istasyonSira, ['tezgah', 'yayin']);
  assert.deepEqual(depo().al().istasyonGizli, ['tezgah']);
  a = depo().guncelle({ istasyonSira: 'bozuk', istasyonGizli: 123 });
  assert.deepEqual(a.istasyonSira, ['tezgah', 'yayin']);
  assert.deepEqual(a.istasyonGizli, ['tezgah']);

  // Kayıtlı ayarda yalnız kaldırılmış eski kimlikler varsa varsayılan sıra döner ve gizli liste boş kalır.
  fs.writeFileSync(yol, JSON.stringify({ istasyonSira: ['oyun', 'studyo', 'tasarim3d', 'finans'], istasyonGizli: ['oyun', 'finans'] }));
  assert.deepEqual(depo().al().istasyonSira, ['yayin', 'tezgah']);
  assert.deepEqual(depo().al().istasyonGizli, []);

  // null ile varsayılana sıfırlanır.
  a = depo().guncelle({ istasyonSira: null, istasyonGizli: null });
  assert.equal(a.istasyonSira, undefined);
  assert.equal(a.istasyonGizli, undefined);
});

test('gorunurIstasyonlar, istasyonSiraCoz, istasyonTasi ve istasyonGorunurlukDegistir: sıra ve gizleme mantığı', async () => {
  const M = await yukle();
  assert.deepEqual(M.ISTASYONLAR, ['yayin', 'tezgah']);
  assert.deepEqual(M.ISTASYONLAR, ISTASYONLAR);
  assert.deepEqual(M.gorunurIstasyonlar({}), ['yayin', 'tezgah']);
  assert.deepEqual(
    M.istasyonSiraCoz(['studyo', 'tasarim3d', 'tezgah', 'oyun', 'finans']),
    ['tezgah', 'yayin'],
  );
  assert.deepEqual(
    M.gorunurIstasyonlar({ istasyonSira: ['tasarim3d', 'studyo', 'tezgah'], istasyonGizli: ['tezgah', 'studyo', 'finans'] }),
    ['yayin'],
  );

  // Yukarı / aşağı taşıma: uçlarda taşmaz.
  let sira = M.istasyonTasi(undefined, 'yayin', 'yukari');
  assert.deepEqual(sira, ['yayin', 'tezgah']);
  sira = M.istasyonTasi(sira, 'tezgah', 'yukari');
  assert.deepEqual(sira, ['tezgah', 'yayin']);
  sira = M.istasyonTasi(sira, 'yayin', 'asagi');
  assert.deepEqual(sira, ['tezgah', 'yayin']);
  sira = M.istasyonTasi(sira, 'tezgah', 'asagi');
  assert.deepEqual(sira, ['yayin', 'tezgah']);

  // Göster / gizle anahtarı.
  let gizli = M.istasyonGorunurlukDegistir([], 'tezgah', false);
  assert.deepEqual(gizli, ['tezgah']);
  gizli = M.istasyonGorunurlukDegistir(gizli, 'yayin', false);
  assert.deepEqual(gizli, ['tezgah', 'yayin']);
  gizli = M.istasyonGorunurlukDegistir(gizli, 'tezgah', true);
  assert.deepEqual(gizli, ['yayin']);
});

test('istasyonMenusuCiz ve menuAyari: menü sıraya göre çizilir, hepsi gizlenirse ayraç kalkar, Ayarlar ve kullanım hep en altta kalır', async () => {
  const M = await yukle();

  // Sahte DOM: #menu içinde çekirdek düğmeler, Diğer (.dm-dugme.alt), Ayarlar ([data-bolum="ayarlar"].alt) ve kullanım (.kp-dugme.alt).
  function sahteEleman(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: '',
      dataset: {},
      attributes: {},
      innerHTML: '',
      children: [],
      classList: {
        _s: new Set(),
        add(c) { this._s.add(c); },
        contains(c) { return this._s.has(c); },
      },
      setAttribute(k, v) {
        this.attributes[k] = String(v);
        if (k === 'data-bolum') this.dataset.bolum = String(v);
      },
      remove() {
        if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this);
      },
      insertBefore(yeni, referans) {
        yeni.parentNode = this;
        const i = referans ? this.children.indexOf(referans) : -1;
        if (i >= 0) this.children.splice(i, 0, yeni);
        else this.children.push(yeni);
      },
      querySelectorAll(secici) {
        if (secici === '.menu-ayrac') return this.children.filter(c => c.className === 'menu-ayrac');
        return [];
      },
      querySelector(secici) {
        if (secici === '.dm-dugme') return this.children.find(c => c.className.split(' ').includes('dm-dugme')) || null;
        if (secici === '.kp-dugme') return this.children.find(c => c.className.split(' ').includes('kp-dugme')) || null;
        const m = /^\[data-bolum="([^"]+)"\]$/.exec(secici);
        if (m) return this.children.find(c => c.dataset?.bolum === m[1]) || null;
        return null;
      },
    };
  }
  const oncekiDoc = globalThis.document;
  globalThis.document = { createElement: tag => sahteEleman(tag) };
  try {
    const menu = sahteEleman('nav');
    for (const id of ['sohbet', 'kutuphane', 'terminal', 'isciler']) {
      const b = sahteEleman('button'); b.dataset.bolum = id; menu.insertBefore(b, null);
    }
    const dm = sahteEleman('button'); dm.className = 'dm-dugme alt'; menu.insertBefore(dm, null);
    const ayarBtn = sahteEleman('button'); ayarBtn.className = 'alt'; ayarBtn.dataset.bolum = 'ayarlar'; menu.insertBefore(ayarBtn, null);
    const kp = sahteEleman('button'); kp.className = 'kp-dugme alt'; menu.insertBefore(kp, null);

    const gidilen = [];
    const u = {
      ayar: { istasyonSira: ['studyo', 'tezgah', 'yayin'], istasyonGizli: [] },
      simdiki: 'tezgah',
      git: ad => gidilen.push(ad),
    };
    M.istasyonMenusuCiz(menu, u);
    const siraEtiket = menu.children.map(c => c.dataset.bolum || c.className);
    assert.deepEqual(siraEtiket, [
      'sohbet', 'kutuphane', 'terminal', 'isciler',
      'menu-ayrac',
      'tezgah', 'yayin',
      'dm-dugme alt', 'ayarlar', 'kp-dugme alt',
    ], 'istasyonlar seçilen sırada ve Ayarlar/kullanım en altta');
    assert.equal(menu.querySelector('[data-bolum="tezgah"]').classList.contains('secili'), true);
    menu.querySelector('[data-bolum="yayin"]').onclick();
    assert.deepEqual(gidilen, ['yayin']);

    // Tüm istasyonlar gizlenince ayraç da kalkar, Ayarlar ve kullanım en altta kalır.
    u.ayar.istasyonGizli = ['yayin', 'tezgah'];
    M.istasyonMenusuCiz(menu, u);
    assert.deepEqual(menu.children.map(c => c.dataset.bolum || c.className), [
      'sohbet', 'kutuphane', 'terminal', 'isciler',
      'dm-dugme alt', 'ayarlar', 'kp-dugme alt',
    ]);
  } finally {
    globalThis.document = oncekiDoc;
  }
});

test('menuAyari: Ayarlar → Menü kartında her istasyon için göster/gizle ve yukarı/aşağı düğmeleri çalışır', async () => {
  const M = await yukle();
  let cizSayisi = 0;
  const u = {
    ayar: {},
    menuCiz() { cizSayisi++; },
    kopru: {
      async ayarYaz(yama) {
        u.ayar = { ...u.ayar, ...yama };
        return u.ayar;
      },
    },
  };
  const dugmeler = { goster: [], yukari: [], asagi: [] };
  const kok = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) {
      this._html = v;
      dugmeler.goster = [...v.matchAll(/<button[^>]*aria-checked="([^"]+)"[^>]*data-istasyon-goster="([^"]+)"[^>]*data-acik="([^"]+)"/g)].map(m => ({
        checked: m[1],
        dataset: { istasyonGoster: m[2], acik: m[3] },
        getAttribute(k) { return k === 'aria-checked' ? this.checked : null; },
      }));
      dugmeler.yukari = [...v.matchAll(/<button[^>]*data-istasyon-yukari="([^"]+)"([^>]*)/g)].map(m => ({
        disabled: m[2].includes('disabled'),
        dataset: { istasyonYukari: m[1] },
      }));
      dugmeler.asagi = [...v.matchAll(/<button[^>]*data-istasyon-asagi="([^"]+)"([^>]*)/g)].map(m => ({
        disabled: m[2].includes('disabled'),
        dataset: { istasyonAsagi: m[1] },
      }));
    },
    querySelectorAll(secici) {
      if (secici === '[data-istasyon-goster]') return dugmeler.goster;
      if (secici === '[data-istasyon-yukari]') return dugmeler.yukari;
      if (secici === '[data-istasyon-asagi]') return dugmeler.asagi;
      return [];
    },
  };
  M.menuAyari(kok, u);
  assert.deepEqual([...kok.innerHTML.matchAll(/data-menu-istasyon="([^"]+)"/g)].map(m => m[1]), ['yayin', 'tezgah']);
  assert.equal(dugmeler.yukari[0].disabled, true, 'ilk öğenin yukarı düğmesi pasif');
  assert.equal(dugmeler.asagi.at(-1).disabled, true, 'son öğenin aşağı düğmesi pasif');

  // Tezgâh gizlenir.
  const tezgahGizle = dugmeler.goster.find(d => d.dataset.istasyonGoster === 'tezgah' && d.dataset.acik === 'false');
  await tezgahGizle.onclick();
  assert.deepEqual(u.ayar.istasyonGizli, ['tezgah']);
  assert.equal(cizSayisi, 1);

  // Tezgâh yukarı taşınır.
  const tezgahYukari = dugmeler.yukari.find(d => d.dataset.istasyonYukari === 'tezgah');
  await tezgahYukari.onclick();
  assert.deepEqual(u.ayar.istasyonSira, ['tezgah', 'yayin']);
  assert.equal(cizSayisi, 2);
});

