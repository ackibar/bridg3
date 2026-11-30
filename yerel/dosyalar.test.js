// Telefondan dosyalar, makine tarafı: node --test yerel/dosyalar.test.js
// Kökün dışına çıkılamaz ("..", mutlak yol, sembolik bağlantı); yasak dosyalar listede kilitli görünür ama
// alınamaz; kök kuralı yeni oturumdakiyle aynı; arama en çok 200 sonuç; yazma onayı, gizli hedef, üzerine yazmama.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Makinenin ev dizini geçici klasör: modül os.homedir()'i her çağrıda okur.
const EV = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dosyalar-test-')));
process.env.HOME = EV;
process.env.USERPROFILE = EV;
const d = require('./dosyalar');

const PROJE = path.join(EV, 'Projeler', 'kurgu');
const yaz = (rel, icerik = rel) => { const f = path.join(PROJE, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, icerik); return f; };
yaz('README.md', '# Kurgu');
yaz('sahne/plan.txt');
yaz('.env', 'GIZLI=1');
yaz('.ENV.production', 'GIZLI=2');
yaz('anahtar.pem');
yaz('sunucu.Key');
yaz('ayar.json', '{}');
yaz('.claude/settings.json', '{}');
yaz('.cihaz-koprusu-2/ayar.json', '{}');
yaz('alt/.ssh/id_rsa', 'OZEL');
yaz('.git/config', '[core]');
fs.mkdirSync(path.join(EV, '.ssh'));
fs.writeFileSync(path.join(EV, '.ssh', 'id_ed25519'), 'OZEL ANAHTAR');
fs.mkdirSync(path.join(EV, 'Projeler', 'baska'));
fs.writeFileSync(path.join(EV, 'Projeler', 'baska', 'sir.txt'), 'başka proje');
fs.symlinkSync(path.join(EV, '.ssh'), path.join(PROJE, 'ssh-baglanti'));
fs.symlinkSync(path.join(EV, '.ssh', 'id_ed25519'), path.join(PROJE, 'anahtar-baglanti'));
fs.symlinkSync(path.join(EV, 'Projeler', 'baska'), path.join(PROJE, 'baska-baglanti'));
fs.symlinkSync(path.join(PROJE, 'anahtar.pem'), path.join(PROJE, 'masum.txt'));
fs.symlinkSync(path.join(PROJE, 'sahne'), path.join(PROJE, 'sahne-kisayol'));
fs.symlinkSync(EV, path.join(PROJE, 'ev-baglanti'));

const ayar = { cihaz: 'Mac', gelen: path.join(EV, 'Kopru-Gelen') };
const liste = (yol, kok = PROJE, a = ayar) => d.listele(a, { kok, yol });

test('kök kuralı: ev dizini altında, gizli olmayan klasör ya da gelen; ev dizininin kendisi kök olamaz', () => {
  assert.equal(d.kokCoz(ayar, PROJE), PROJE);
  assert.equal(d.kokCoz(ayar, '~/Projeler/kurgu'), PROJE);
  assert.throws(() => d.kokCoz(ayar, EV), /ev dizini altında/);
  assert.throws(() => d.kokCoz(ayar, '~'), /ev dizini altında/);
  assert.throws(() => d.kokCoz(ayar, path.join(EV, '.ssh')), /Gizli klasör/);
  assert.throws(() => d.kokCoz(ayar, path.join(PROJE, '.claude')), /Gizli klasör/);
  assert.throws(() => d.kokCoz(ayar, os.tmpdir()), /ev dizini altında/);
  assert.throws(() => d.kokCoz(ayar, path.parse(os.homedir()).root), /ev dizini altında/);
  assert.throws(() => d.kokCoz(ayar, 'Projeler/kurgu'), /tam yol/);
  // Kök olarak verilen bağlantı da gerçek yoluyla denetlenir: proje içinden ev dizinine kaçamaz.
  assert.throws(() => d.kokCoz(ayar, path.join(PROJE, 'ev-baglanti')), /ev dizini altında/);
  // izinli_klasorler doluysa yalnız onlar (denetim.klasorIzinli).
  const sinirli = { ...ayar, izinli_klasorler: [path.join(EV, 'Projeler', 'baska')] };
  assert.throws(() => d.kokCoz(sinirli, PROJE), /açık değil/);
  assert.equal(d.kokCoz(sinirli, path.join(EV, 'Projeler', 'baska')), path.join(EV, 'Projeler', 'baska'));
  // Gelen klasörü her zaman kök olabilir.
  fs.mkdirSync(ayar.gelen, { recursive: true });
  assert.equal(d.kokCoz(sinirli, ayar.gelen), ayar.gelen);
});

test('kök dışına kaçış: "..", mutlak yol ve kök dışını gösteren sembolik bağlantı reddedilir', () => {
  for (const yol of ['..', '../baska', 'sahne/../../baska', 'sahne/../..', './README.md', '/etc', '\\etc', 'C:\\Windows', `..${path.sep}baska`, 'a\0b']) {
    assert.throws(() => liste(yol), /Kökün dışına|köke göre/, `reddedilmeli: ${JSON.stringify(yol)}`);
  }
  assert.throws(() => liste('ssh-baglanti'), /sembolik bağlantı/);
  assert.throws(() => liste('baska-baglanti'), /sembolik bağlantı/);
  assert.throws(() => liste('ev-baglanti'), /sembolik bağlantı/);
  assert.throws(() => d.icYolCoz(PROJE, 'anahtar-baglanti'), /sembolik bağlantı/);
  assert.throws(() => d.icYolCoz(PROJE, 'baska-baglanti/sir.txt'), /sembolik bağlantı/);
  // Kök içini gösteren bağlantı izinli.
  assert.deepEqual(liste('sahne-kisayol').ogeler.map(o => o.ad), ['plan.txt']);
  // Listede kök dışı bağlantılar kilitli ve "dışarı" işaretli.
  const l = liste('').ogeler;
  for (const ad of ['ssh-baglanti', 'anahtar-baglanti', 'baska-baglanti', 'ev-baglanti']) {
    const o = l.find(x => x.ad === ad);
    assert.ok(o.kilitli && o.disari, `${ad} kilitli ve dışarı olmalı`);
  }
});

test('yasak dosyalar listede kilitli görünür, alınamaz ve içine girilemez; gizli dosyalar listelenir', () => {
  const l = liste('').ogeler;
  const kilitli = l.filter(o => o.kilitli).map(o => o.ad).sort();
  for (const ad of ['.env', '.ENV.production', 'anahtar.pem', 'sunucu.Key', 'ayar.json', '.claude', '.cihaz-koprusu-2', 'masum.txt']) assert.ok(kilitli.includes(ad), `${ad} kilitli olmalı`);
  assert.ok(l.some(o => o.ad === '.git' && o.gizli && !o.kilitli), 'gizli ama yasak olmayan klasör listelenir');
  assert.ok(!l.find(o => o.ad === 'README.md').kilitli);
  for (const yol of ['.env', '.ENV.production', 'anahtar.pem', 'sunucu.Key', 'ayar.json', '.claude/settings.json', '.cihaz-koprusu-2/ayar.json', 'alt/.ssh/id_rsa', 'masum.txt', '.CLAUDE/settings.json']) {
    assert.throws(() => d.icYolCoz(PROJE, yol), e => e.kilitli === true || /Yok/.test(e.message), `alınamamalı: ${yol}`);
  }
  assert.throws(() => liste('.claude'), /kilitli/);
  assert.throws(() => liste('alt/.ssh'), /kilitli/);
  assert.equal(d.icYolCoz(PROJE, '.git/config').rel, '.git/config');
  for (const ad of ['.ssh', '.cihaz-koprusu', '.cihaz-koprusu-sunucu', '.claude', '.claude-ikinci', 'a.key', 'b.PEM', 'ayar.json', '.env', '.envrc']) assert.ok(d.yasakMi(ad), ad);
  for (const ad of ['env', 'key.txt', 'ayarlar.json', 'pem', '.gitignore']) assert.ok(!d.yasakMi(ad), ad);
});

test('liste: klasörler önce, boyut ve tarih; dosyada önizleme türü', () => {
  const l = liste('');
  assert.equal(l.yol, '');
  const ilkDosya = l.ogeler.findIndex(o => o.tip === 'dosya');
  assert.ok(l.ogeler.slice(0, ilkDosya).every(o => o.tip === 'klasor') && l.ogeler.slice(ilkDosya).every(o => o.tip === 'dosya'));
  const r = l.ogeler.find(o => o.ad === 'README.md');
  assert.equal(r.boyut, 7);
  assert.equal(r.tur, 'metin');
  assert.ok(r.degisme > 0);
  assert.throws(() => liste('README.md'), /Klasör değil/);
});

test('arama: ad ile, Türkçe katlamayla, en çok 200 sonuç; yasak klasöre ve bağlantılara girilmez', () => {
  const kok = path.join(EV, 'Projeler', 'kalabalik');
  for (let i = 0; i < 260; i++) { const f = path.join(kok, `k${i % 7}`, `Çekim-${i}.mov`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); }
  fs.mkdirSync(path.join(kok, '.claude'));
  fs.writeFileSync(path.join(kok, '.claude', 'cekim-gizli.mov'), '');
  fs.symlinkSync(path.join(EV, 'Projeler', 'kurgu'), path.join(kok, 'kurgu-baglanti'));
  const r = d.ara(ayar, { kok, yol: '', ara: 'cekim' });
  assert.equal(r.sonuclar.length, 200);
  assert.equal(d.AZAMI_SONUC, 200);
  assert.equal(r.eksik, true);
  assert.ok(r.sonuclar.every(s => /^k\d\/Çekim-\d+\.mov$/.test(s.yol)), 'yasak klasörden ya da bağlantıdan sonuç gelmemeli');
  const az = d.ara(ayar, { kok, yol: 'k3', ara: 'ÇEKİM-10' });
  assert.ok(az.sonuclar.length >= 1 && !az.eksik);
  assert.ok(az.sonuclar.every(s => s.yol.startsWith('k3/')));
  // Yasak adlar sonuçta kilitli işaretli gelir.
  const yasak = d.ara(ayar, { kok: PROJE, yol: '', ara: 'anahtar' });
  assert.ok(yasak.sonuclar.find(s => s.ad === 'anahtar.pem').kilitli);
  assert.throws(() => d.ara(ayar, { kok, yol: '../kurgu', ara: 'a' }), /Kökün dışına/);
});

test('yazma: gelen klasörü onaysız; göz atılan klasör onaylı; gizli, yasak ve kök dışı hedef reddedilir', () => {
  const gelen = d.yazmaYeri(ayar, { hedef: 'gelen', ad: 'foto.jpg' });
  assert.equal(gelen.dizin, fs.realpathSync(ayar.gelen));
  assert.throws(() => d.yazmaYeri(ayar, { hedef: 'klasor', kok: PROJE, yol: 'sahne', ad: 'a.txt' }), /onay/);
  assert.throws(() => d.yazmaYeri(ayar, { hedef: 'klasor', kok: PROJE, yol: 'sahne', ad: 'a.txt', onay: 'evet' }), /onay/);
  assert.equal(d.yazmaYeri(ayar, { hedef: 'klasor', kok: PROJE, yol: 'sahne', ad: 'a.txt', onay: d.YAZ_ONAYI }).dizin, path.join(PROJE, 'sahne'));
  const onayli = x => d.yazmaYeri(ayar, { hedef: 'klasor', kok: PROJE, onay: d.YAZ_ONAYI, ...x });
  assert.throws(() => onayli({ yol: '.git', ad: 'hook' }), /Gizli klasör/);
  assert.throws(() => onayli({ yol: '.claude', ad: 'a' }), /kilitli/);
  assert.throws(() => onayli({ yol: '..', ad: 'a' }), /Kökün dışına/);
  assert.throws(() => onayli({ yol: 'baska-baglanti', ad: 'a' }), /sembolik/);
  assert.throws(() => onayli({ yol: 'README.md', ad: 'a' }), /klasör değil/);
  for (const ad of ['.zshrc', '.env', 'ayar.json', 'x.pem', 'a/b', '..', '', 'a\nb']) assert.throws(() => onayli({ yol: '', ad }), /geçersiz|Gizli adla|korunan/, ad);
});

test('yazma: var olan dosyanın üzerine yazılmaz', () => {
  const dizin = fs.mkdtempSync(path.join(EV, 'yaz-'));
  assert.equal(d.benzersizYaz(dizin, 'not.txt', 'bir'), 'not.txt');
  assert.equal(d.benzersizYaz(dizin, 'not.txt', 'iki'), 'not (2).txt');
  assert.equal(d.benzersizYaz(dizin, 'not.txt', 'üç'), 'not (3).txt');
  assert.equal(fs.readFileSync(path.join(dizin, 'not.txt'), 'utf8'), 'bir');
});

test('Windows ad süzgeci: sondaki nokta/boşluk, NTFS ADS, 8.3 kısa adlar ve aygıt adları reddedilir; meşru adlar geçer', () => {
  for (const ad of ['server.key.', 'x.pem ', 'ayar.json::$DATA', 'a.txt:gizli', 'CIHAZ-~1', '.env.', '.ssh ']) {
    assert.ok(d.yasakMi(ad), `yasakMi olmalı: ${ad}`);
    assert.throws(() => d.icYolCoz(PROJE, ad), e => e.nedenKod === 'dosya_kilitli' && e.kilitli === true, `icYolCoz kilitli olmalı: ${ad}`);
  }
  assert.throws(() => d.icYolCoz(PROJE, 'sahne:gizli/plan.txt'), e => e.nedenKod === 'dosya_kilitli');
  assert.throws(() => d.icYolCoz(PROJE, 'SAHNE~1/plan.txt'), e => e.nedenKod === 'dosya_kilitli');

  const yazKorunan = [
    'server.key.', 'x.pem ', 'ayar.json::$DATA', 'a.txt:gizli', 'CIHAZ-~1',
    'a:b.txt', 'a<b.txt', 'a>b.txt', 'a"b.txt', 'a|b.txt', 'a?b.txt', 'a*b.txt',
    'a\x00b.txt', 'a\x01b.txt', 'a\x1fb.txt', 'a\nb.txt',
    'CON', 'con', 'PRN', 'AUX', 'NUL', 'nul.txt', 'COM1', 'com9.log', 'LPT1', 'lpt9.doc',
    'not.txt.', 'not.txt ',
  ];
  for (const ad of yazKorunan) {
    assert.throws(
      () => d.yazmaYeri(ayar, { hedef: 'gelen', ad }),
      e => e.nedenKod === 'dosya_korunan_ad' && e.kilitli === true,
      `yazmaYeri dosya_korunan_ad olmalı: ${JSON.stringify(ad)}`,
    );
  }

  yaz('rapor.v2.txt', 'rapor');
  yaz('a~b.txt', 'tilde');
  for (const ad of ['rapor.v2.txt', 'a~b.txt']) {
    assert.ok(!d.yasakMi(ad), `meşru ad yasak olmamalı: ${ad}`);
    assert.equal(d.icYolCoz(PROJE, ad).rel, ad);
    assert.equal(d.yazmaYeri(ayar, { hedef: 'gelen', ad }).dizin, fs.realpathSync(ayar.gelen));
    assert.equal(d.yazmaYeri(ayar, { hedef: 'klasor', kok: PROJE, yol: 'sahne', ad, onay: d.YAZ_ONAYI }).dizin, path.join(PROJE, 'sahne'));
  }
});
