// ayar.js: eski çok kullanıcılı ayar.json (kullanici, kullanicilar) çökmeden okunur; alanlar çıktıya sızmaz, dosyada silinmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ayarDeposu } = require('../ana/ayar');

test('eski şema: kullanici ve kullanicilar alanları yok sayılır, kayıt dosyada kalır; tercihler üst düzey alanlardır', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ayar-eski-'));
  const yol = path.join(d, 'ayar.json');
  fs.writeFileSync(yol, JSON.stringify({ kullanici: 'sema', yaziBoyu: 17, kullanicilar: { sema: { yaziBoyu: 17 }, yerel: { yaziBoyu: 14 } } }));
  const dep = ayarDeposu({ yol: () => yol });
  const a = dep.al();
  assert.equal(a.yaziBoyu, 17);
  assert.equal('kullanici' in a, false);
  assert.equal('kullanicilar' in a, false);
  dep.guncelle({ yaziBoyu: 15 });
  assert.equal(dep.al().yaziBoyu, 15);
  assert.equal(dep.tercihlerAl().yaziBoyu, 15);
  dep.tercihlerUygula({ yaziBoyu: 16 });
  assert.equal(dep.al().yaziBoyu, 16);
  const ham = JSON.parse(fs.readFileSync(yol, 'utf8'));
  assert.equal(ham.kullanicilar.yerel.yaziBoyu, 14, 'eski kayıt silinmedi');
  fs.rmSync(d, { recursive: true, force: true });
});
