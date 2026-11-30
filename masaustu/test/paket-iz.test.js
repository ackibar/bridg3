'use strict';
// "Kendi kurulumu" paketine giren dosyalarda kişiye/müşteriye özel iz kalmamalı. Bizim kurulum sabitleri ortak/kimlik.cjs'te
// toplanır (muaf); başka yerde bu kelimelerden biri çıkarsa paket üçüncü kişiye gitmeden yakalanır.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { GIRDILER, KENDI_DISI } = require('../paket/agac');

const DEPO = path.resolve(__dirname, '..', '..');
const ATLANAN_AD = new Set(['node_modules', '.git', '.DS_Store', 'fixtures', 'test', 'deneme']);
const MUAF = new Set(['ortak/kimlik.cjs', ...KENDI_DISI]);
const METIN = /\.(m?js|cjs|json|html|css|svg|sh|md|txt)$/;
// Bizim kuruluma özel yer tutucu adlar (kişi, ürün, ev yolu, Worker adresi) yalnız ortak/kimlik.cjs'te kalabilir.
// Kendi listeni eklemek için BRIDG3_YASAK_IZ (düzenli ifade) ver. PC1 (büyük harf) makine adıdır, kişi adı değil.
const YASAK_KUCUK = new RegExp(['ornekapp', 'ornekmarka', 'ornekproje', '\\/Users\\/yerel', 'Orhan-Mac', 'C:\\\\Users\\\\kullanici2', 'workers\\.dev', process.env.BRIDG3_YASAK_IZ].filter(Boolean).join('|'), 'i');
const YASAK_AYNEN = /\bAyla\b/;
const YASAK = { test: s => YASAK_KUCUK.test(s) || YASAK_AYNEN.test(s) };

function dosyalar(yol, cikti = []) {
  const ad = path.basename(yol);
  if (ATLANAN_AD.has(ad) || /\.test\.m?js$|\.map$/.test(ad) || !fs.existsSync(yol)) return cikti;
  if (fs.statSync(yol).isDirectory()) { for (const x of fs.readdirSync(yol)) dosyalar(path.join(yol, x), cikti); } else if (METIN.test(ad)) cikti.push(yol);
  return cikti;
}

test('paket ağacı dosyalarında yasak kelime kalmaz (kimlik.cjs muaf)', () => {
  const kalan = [];
  for (const g of GIRDILER) {
    for (const d of dosyalar(path.join(DEPO, g))) {
      const goreli = path.relative(DEPO, d).split(path.sep).join('/');
      if (MUAF.has(goreli)) continue;
      fs.readFileSync(d, 'utf8').split('\n').forEach((s, i) => { if (YASAK.test(s)) kalan.push(`${goreli}:${i + 1}`); });
    }
  }
  assert.deepStrictEqual(kalan, []);
});

// Derlenmiş Windows zip'i (paket-win.sh) varsa içindeki uygulama ağacı da taranır: kişisel iz, Worker adresi ve ev yolu kalmamalı.
// Zip yoksa (derleme yapılmamış makine) atlanır. Açma geçici dizine yapılır.
test('Windows kendi zip\'inde (varsa) kişisel iz kalmaz', t => {
  const os = require('os');
  const { execFileSync } = require('child_process');
  const cikti = process.env.BRIDG3_DAGITIM || path.join(DEPO, 'dagitim');
  const surum = require('../package.json').version;
  const zip = path.join(cikti, `Bridg3-${surum}-kendi-win-x64.zip`);
  if (!fs.existsSync(zip)) { t.skip('zip yok'); return; }
  const IZ = YASAK_KUCUK;
  const ac = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-win-zip-'));
  try {
    execFileSync('unzip', ['-q', zip, 'Bridg3/resources/app/*', '-d', ac]);
    const kalan = [];
    const gez = y => {
      for (const ad of fs.readdirSync(y)) {
        const tam = path.join(y, ad);
        if (IZ.test(ad)) kalan.push(path.relative(ac, tam));
        if (fs.statSync(tam).isDirectory()) gez(tam);
        else if (METIN.test(ad) && IZ.test(fs.readFileSync(tam, 'utf8'))) kalan.push(path.relative(ac, tam));
      }
    };
    gez(path.join(ac, 'Bridg3', 'resources', 'app'));
    assert.deepStrictEqual(kalan, []);
    const liste = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' });
    assert.ok(/^Bridg3\/Bridg3\.exe$/m.test(liste) && /^Bridg3\/resources\/bin\/cloudflared\.exe$/m.test(liste));
    assert.ok(!/\.pdb$|prebuilds\/darwin-|oturum-kategori-sozluk\.json$|kimlik-bizim\.json$/m.test(liste));
  } finally { fs.rmSync(ac, { recursive: true, force: true }); }
});
