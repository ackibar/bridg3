// İşçi kartı kredi satırı testleri: isci-kart.js + isci-mantik.js ile OpenCode / OpenCode 2 kredi gösterimi,
// $2 uyarı eşiği (1.99 / 2.00), okunamadı durumu, diğer işçi türlerinde kredi satırı olmaması, HTML kaçışı ve TR/EN sözlük.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const moduleMod = require('module');

const kok = path.join(__dirname, '..', '..');
if (typeof moduleMod.registerHooks === 'function') {
  moduleMod.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '/ortak/dil/dil.js') return nextResolve(pathToFileURL(path.join(kok, 'ortak', 'dil', 'dil.js')).href, context);
      if (specifier.startsWith('/ortak/')) return nextResolve(pathToFileURL(path.join(kok, 'sunucu', 'public', specifier.slice('/ortak/'.length))).href, context);
      return nextResolve(specifier, context);
    },
  });
}

const SIMDI = Date.UTC(2026, 9, 21, 10, 0, 0);
const DK = 60000;
const cihaz = (ad, ek = {}) => ({ ad, cevrimici: true, son: SIMDI - DK, makine: 'Mac', ...ek });

async function moduller() {
  const mantik = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-mantik.js')).href);
  mantik.gizliIsciAyarla([]); // Codex kartı da sınanır
  const kart = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const dil = await import(pathToFileURL(path.join(kok, 'ortak', 'dil', 'dil.js')).href);
  return { ...mantik, ...kart, ...dil };
}

test('OpenCode ve OpenCode 2 kartı: kredi okundu ($9.59 kaldı · bugün $0.12 · 3 ücretli istek)', async () => {
  const { isciKartlari, kartHtml, dilAyarla } = await moduller();
  dilAyarla('tr');
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [
      cihaz('Mac-OC', { hesap: 'OpenCode' }),
      cihaz('Mac-OC2', { hesap: 'OpenCode 2' }),
    ],
    kota: [
      {
        hesap: 'Mac-OC',
        kaynak: 'opencode-sayac',
        pencere: 'gun',
        yuzde: 10,
        ucretliIstek: 3,
        kredi: { durum: 'olculdu', kalan: 9.59, bugunHarcanan: 0.12, ucretliIstek: 3 },
      },
      {
        hesap: 'Mac-OC2',
        kaynak: 'opencode-sayac',
        pencere: 'gun',
        yuzde: 4,
        ucretliIstek: 3,
        kredi: { toplam: 10, kullanilan: 0.41, bugun: 0.12 },
      },
    ],
  });

  for (const id of ['Mac-OC', 'Mac-OC2']) {
    const kart = r.isciler.find(k => k.id === id);
    assert.equal(kart.tur, 'opencode');
    assert.equal(kart.kredi.durum, 'olculdu');
    assert.equal(kart.kredi.kalan, 9.59);
    assert.equal(kart.kredi.bugunHarcanan, 0.12);
    assert.equal(kart.kredi.ucretliIstek, 3);
    assert.equal(kart.kredi.uyari, false);

    const html = kartHtml(kart, SIMDI);
    assert.match(html, new RegExp(`class="is-oc-kredi" data-oc-kredi="${id}"`));
    assert.match(html, /\$9\.59 kaldı/);
    assert.match(html, /bugün \$0\.12/);
    assert.match(html, /3 ücretli istek/);
    assert.equal(
      html.includes(`data-oc-kredi="${id}">Kredi: $9.59 kaldı · bugün $0.12 harcandı · 3 ücretli istek</div>`),
      true,
    );
    assert.doesNotMatch(html, /kredi-uyari/);
  }
});

test('OpenCode ve OpenCode 2 kartı: kredi okunamadı metni (ücretli istek yokken ve varken)', async () => {
  const { isciKartlari, kartHtml, dilAyarla } = await moduller();
  dilAyarla('tr');
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [
      cihaz('Mac-OC', { hesap: 'OpenCode' }),
      cihaz('Mac-OC2', { hesap: 'OpenCode 2' }),
    ],
    kota: [
      { hesap: 'Mac-OC', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 0, kredi: { durum: 'okunamadi' } },
      { hesap: 'Mac-OC2', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 5, ucretliIstek: 4, kredi: { hata: '401' } },
    ],
  });

  const oc1 = r.isciler.find(k => k.id === 'Mac-OC');
  const oc2 = r.isciler.find(k => k.id === 'Mac-OC2');
  assert.equal(oc1.kredi.durum, 'okunamadi');
  assert.equal(oc1.kredi.uyari, false);
  assert.equal(oc2.kredi.durum, 'okunamadi');
  assert.equal(oc2.kredi.ucretliIstek, 4);
  assert.equal(oc2.kredi.uyari, false);

  const oc1Html = kartHtml(oc1, SIMDI);
  assert.match(oc1Html, /class="is-oc-kredi okunamadi" data-oc-kredi="Mac-OC">Kredi okunamadı<\/div>/);
  assert.doesNotMatch(oc1Html, /kredi-uyari/);

  const oc2Html = kartHtml(oc2, SIMDI);
  assert.match(oc2Html, /class="is-oc-kredi okunamadi" data-oc-kredi="Mac-OC2">Kredi okunamadı · 4 ücretli istek<\/div>/);
  assert.doesNotMatch(oc2Html, /kredi-uyari/);

  // Hiç kota/kredi kaydı yokken de okunamadı döner
  const bosOc = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac-OC')] }).isciler.find(k => k.id === 'Mac-OC');
  assert.equal(bosOc.kredi.durum, 'okunamadi');
  assert.match(kartHtml(bosOc, SIMDI), /class="is-oc-kredi okunamadi" data-oc-kredi="Mac-OC">Kredi okunamadı<\/div>/);
});

test('kalan < $2 uyarı sınıfı: 1.99 uyarı alır, 2.00 uyarı almaz', async () => {
  const { isciKartlari, kartHtml, KREDI_UYARI_ESIK, dilAyarla } = await moduller();
  dilAyarla('tr');
  assert.equal(KREDI_UYARI_ESIK, 2);

  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [
      cihaz('Mac-OC', { hesap: 'OpenCode' }),
      cihaz('Mac-OC2', { hesap: 'OpenCode 2' }),
    ],
    kota: [
      {
        hesap: 'Mac-OC',
        kaynak: 'opencode-sayac',
        pencere: 'gun',
        yuzde: 15,
        kredi: { kalan: 1.99, bugunHarcanan: 0.01, ucretliIstek: 1 },
      },
      {
        hesap: 'Mac-OC2',
        kaynak: 'opencode-sayac',
        pencere: 'gun',
        yuzde: 15,
        kredi: { kalan: 2.00, bugunHarcanan: 0.5, ucretliIstek: 2 },
      },
    ],
  });

  const oc199 = r.isciler.find(k => k.id === 'Mac-OC');
  const oc200 = r.isciler.find(k => k.id === 'Mac-OC2');

  assert.equal(oc199.kredi.kalan, 1.99);
  assert.equal(oc199.kredi.uyari, true, '1.99 < 2.00 olduğu için uyarı aktif');
  const html199 = kartHtml(oc199, SIMDI);
  assert.match(html199, /<article class="[^"]*\bkredi-uyari\b[^"]*" data-yuva="Mac-OC"/);
  assert.match(html199, /class="is-oc-kredi uyari" data-oc-kredi="Mac-OC">Kredi: \$1\.99 kaldı · bugün \$0\.01 harcandı · 1 ücretli istek<\/div>/);

  assert.equal(oc200.kredi.kalan, 2);
  assert.equal(oc200.kredi.uyari, false, '2.00 tam sınırda uyarı olmamalı');
  const html200 = kartHtml(oc200, SIMDI);
  assert.doesNotMatch(html200, /\bkredi-uyari\b/);
  assert.doesNotMatch(html200, /class="is-oc-kredi uyari"/);
  assert.match(html200, /class="is-oc-kredi" data-oc-kredi="Mac-OC2">Kredi: \$2\.00 kaldı · bugün \$0\.50 harcandı · 2 ücretli istek<\/div>/);
});

test('Claude, Codex ve Gemini kartlarında kredi alanı yokken kredi satırı çıkmaz', async () => {
  const { isciKartlari, kartHtml, dilAyarla } = await moduller();
  dilAyarla('tr');
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [
      cihaz('Mac', { hesap: 'Claude Max' }),
      cihaz('Mac-2', { hesap: 'Claude Teams' }),
      cihaz('Mac-CX', { hesap: 'Codex' }),
      cihaz('Mac-GM', { hesap: 'Gemini' }),
    ],
  });

  const claudeVeDigerleri = [
    r.yonetici,
    r.isciler.find(k => k.id === 'Mac-2'),
    r.isciler.find(k => k.id === 'Mac-CX'),
    r.isciler.find(k => k.id === 'Mac-GM'),
  ];
  assert.deepEqual(claudeVeDigerleri.map(k => k.tur), ['claude', 'claude', 'codex', 'gemini']);

  for (const k of claudeVeDigerleri) {
    assert.equal(k.kredi, undefined, `${k.id} kartında kredi alanı olmamalı`);
    const html = kartHtml(k, SIMDI);
    assert.doesNotMatch(html, /is-oc-kredi/);
    assert.doesNotMatch(html, /data-oc-kredi/);
    assert.doesNotMatch(html, /kredi-uyari/);
  }
});

test('HTML kaçışı: hesap adı "<b>x</b>" ise ham HTML basılmaz', async () => {
  const { isciKartlari, kartHtml, dilAyarla } = await moduller();
  dilAyarla('tr');
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [
      cihaz('Mac-OC', { hesap: '<b>x</b>' }),
      cihaz('Mac-2', { hesap: '<b>x</b>' }),
    ],
    hesaplar: [
      { id: 'h-oc', ad: '<b>x</b>', tur: 'opencode', yuvalar: ['Mac-OC'] },
      { id: 'h-2', ad: '<b>x</b>', tur: 'claude', yuvalar: ['Mac-2'] },
    ],
  });

  for (const id of ['Mac-OC', 'Mac-2']) {
    const kart = r.isciler.find(k => k.id === id);
    assert.equal(kart.ad, '<b>x</b>');
    const html = kartHtml(kart, SIMDI);
    assert.equal(html.includes('<b>&lt;b&gt;x&lt;/b&gt;</b>'), true, 'hesap adı kaçışlı basılmalı');
    assert.equal(html.includes('<b><b>x</b></b>'), false, 'ham <b>x</b> etiketi basılmamalı');
    assert.doesNotMatch(html, /aria-label="[^"]*<b>x<\/b>/);
  }
});

test('TR ve EN kredi metinleri sözlükten gelir', async () => {
  const { isciKartlari, kartHtml, dilAyarla, t, SOZLUKLER } = await moduller();
  try {
    const girdi = {
      simdi: SIMDI,
      cihazlar: [
        cihaz('Mac-OC', { hesap: 'OpenCode' }),
        cihaz('Mac-OC2', { hesap: 'OpenCode 2' }),
      ],
      kota: [
        {
          hesap: 'Mac-OC',
          kaynak: 'opencode-sayac',
          pencere: 'gun',
          yuzde: 8,
          ucretliIstek: 3,
          kredi: { kalan: 9.59, bugunHarcanan: 0.12, ucretliIstek: 3 },
        },
        {
          hesap: 'Mac-OC2',
          kaynak: 'opencode-sayac',
          pencere: 'gun',
          yuzde: 0,
          kredi: { durum: 'okunamadi' },
        },
      ],
    };

    const r = isciKartlari(girdi);
    const oc1 = r.isciler.find(k => k.id === 'Mac-OC');
    const oc2 = r.isciler.find(k => k.id === 'Mac-OC2');
    const ucretliOkunamadi = { ...oc2, ucretliIstek: 3, kredi: { durum: 'okunamadi', ucretliIstek: 3, uyari: false } };

    for (const dil of ['tr', 'en']) {
      dilAyarla(dil);
      assert.ok(SOZLUKLER[dil]['masaustu.isciler.kota.kredi_satir']);
      assert.ok(SOZLUKLER[dil]['masaustu.isciler.kota.kredi_okunamadi']);
      assert.ok(SOZLUKLER[dil]['masaustu.isciler.kota.kredi_okunamadi_ucretli']);

      const beklenenSatir = t('masaustu.isciler.kota.kredi_satir', { kalan: '9.59', harcanan: '0.12', ucretli: 3 });
      const beklenenOkunamadi = t('masaustu.isciler.kota.kredi_okunamadi');
      const beklenenOkunamadiUcretli = t('masaustu.isciler.kota.kredi_okunamadi_ucretli', { ucretli: 3 });

      assert.equal(kartHtml(oc1, SIMDI).includes(`data-oc-kredi="Mac-OC">${beklenenSatir}</div>`), true);
      assert.equal(kartHtml(oc2, SIMDI).includes(`data-oc-kredi="Mac-OC2">${beklenenOkunamadi}</div>`), true);
      assert.equal(kartHtml(ucretliOkunamadi, SIMDI).includes(`data-oc-kredi="Mac-OC2">${beklenenOkunamadiUcretli}</div>`), true);
    }

    dilAyarla('en');
    assert.match(kartHtml(oc1, SIMDI), /Credit: \$9\.59 left · \$0\.12 spent today · 3 paid requests/);
    assert.match(kartHtml(oc2, SIMDI), /Credit unreadable/);
  } finally {
    dilAyarla('tr');
  }
});

test('OpenCode model etiketi arayüz dilinde: EN arayüzde "(ücretsiz)" kalmaz', async () => {
  const { ocModelMetni, dilAyarla } = await moduller();
  try {
    dilAyarla('en');
    assert.equal(ocModelMetni('DeepSeek Flash (ücretsiz)'), 'DeepSeek Flash (free)');
    assert.equal(ocModelMetni('openrouter/nvidia/nemotron-3-ultra-550b-a55b:free'), 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', 'ham kimlik değişmez');
    assert.equal(ocModelMetni('Inkling · ücretli'), 'Inkling · paid');
    dilAyarla('tr');
    assert.equal(ocModelMetni('DeepSeek Flash (free)'), 'DeepSeek Flash (ücretsiz)');
    assert.equal(ocModelMetni(''), '');
  } finally {
    dilAyarla('tr');
  }
});

test('isciler.css: havuz anahtarı geçersiz font kısaltması kullanmaz, OpenCode bilgi satırının stili var', () => {
  const fs = require('fs');
  const css = fs.readFileSync(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isciler.css'), 'utf8');
  assert.doesNotMatch(css, /font:\s*[^;]*\d[^;]*\binherit\s*;/, '"font" kısaltmasında inherit tek başına olmalı, aile yerine geçmez');
  assert.match(css, /\.is-oc-bilgi\s*\{/);
  assert.match(css, /\.is-ad b, \.is-ad \.is-yuva \{ white-space: nowrap; \}/);
});
