// Son sağlam sürüm kopyası (ana/saglam.js): geçici dizinlerde gerçek dosya sistemiyle; git ve Electron gerekmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { kopyaAl, sonSaglam, sonOku, dumanKaydet, commitBicimle, surumListesi, guvenlikAgiDurumu, liste, commitAl, KOPYALANACAK } = require('../ana/saglam');

const izler = [];
const gecici = ad => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `bridg3-saglam-${ad}-`)); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); }); // yalnız bu testin kendi geçici dizinleri
const yaz = (yol, icerik = 'x') => { fs.mkdirSync(path.dirname(yol), { recursive: true }); fs.writeFileSync(yol, icerik); };

// Küçük sahte depo: kopyalanacak her yol var; node_modules ve .git kopyalanmamalı.
function sahteDepo() {
  const d = gecici('depo');
  yaz(path.join(d, 'masaustu', 'ana', 'ana.js'), '// ana');
  yaz(path.join(d, 'masaustu', 'ana', 'node_modules', 'ic', 'x.js'));
  yaz(path.join(d, 'masaustu', 'arayuz', 'index.html'), '<html></html>');
  yaz(path.join(d, 'masaustu', 'package.json'), '{}');
  yaz(path.join(d, 'masaustu', 'node_modules', 'electron', 'package.json'), '{"version":"1.0.0"}');
  yaz(path.join(d, 'ortak', 'dil', 'dil.js'));
  yaz(path.join(d, 'mcp', 'istemci.js'));
  yaz(path.join(d, 'yerel', 'limit.js'));
  yaz(path.join(d, 'sunucu', 'public', 'dil', 'dil.js'));
  yaz(path.join(d, 'simge', 'bridg3-1024.png'));
  yaz(path.join(d, '.git', 'HEAD'));
  return d;
}

test('kopya: depo düzeniyle alınır; node_modules kopyalanmaz, kaynağa bağ olur; işaret ve son.json yazılır', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  const k = kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 1000 });
  assert.equal(k.hedef, path.join(kok, 'abc1234'));
  for (const g of KOPYALANACAK) assert.ok(fs.existsSync(path.join(k.hedef, g)), g);
  assert.ok(!fs.existsSync(path.join(k.hedef, 'masaustu', 'ana', 'node_modules')), 'iç node_modules atlanır');
  assert.ok(!fs.existsSync(path.join(k.hedef, '.git')));
  const bag = path.join(k.hedef, 'masaustu', 'node_modules');
  assert.ok(fs.lstatSync(bag).isSymbolicLink());
  assert.equal(fs.realpathSync(bag), fs.realpathSync(path.join(depo, 'masaustu', 'node_modules')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(k.hedef, 'saglam.json'), 'utf8')).commit, 'abc1234');
  assert.equal(JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8')).commit, 'abc1234');
  assert.ok(!fs.existsSync(`${k.hedef}.yeni`));
});

test('son 3 tutulur; eskiler silinir ama kaynaktaki node_modules (bağın hedefi) silinmez', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  const adlar = ['aaaaaaa', 'bbbbbbb', 'ccccccc', 'ddddddd'];
  adlar.forEach((a, i) => kopyaAl({ depo, kok, commit: a, simdi: () => 1000 + i }));
  assert.deepEqual(liste({ kok }).map(x => x.commit), ['ddddddd', 'ccccccc', 'bbbbbbb']);
  assert.ok(!fs.existsSync(path.join(kok, 'aaaaaaa')));
  assert.ok(fs.existsSync(path.join(depo, 'masaustu', 'node_modules', 'electron', 'package.json')), 'bağ silinirken hedef korunur');
  assert.equal(sonSaglam({ kok }).commit, 'ddddddd');
});

test('aynı commit yeniden alınınca kopya tazelenir (çift kayıt yok)', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 1 });
  yaz(path.join(depo, 'masaustu', 'arayuz', 'yeni.js'), 'yeni');
  kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 2 });
  assert.equal(liste({ kok }).length, 1);
  assert.ok(fs.existsSync(path.join(kok, 'abc1234', 'masaustu', 'arayuz', 'yeni.js')));
  assert.ok(!fs.existsSync(path.join(kok, 'abc1234.eski')));
});

test('sonSaglam: arayüz ve ortak yolları; yarım kopya (.yeni, ana.js yok, işaret yok) sayılmaz; kopya yoksa null', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  assert.equal(sonSaglam({ kok }), null);
  assert.equal(sonSaglam({ kok: path.join(kok, 'yok') }), null);
  const k = kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 10 });
  // Daha yeni ama bozuk: ana.js eksik.
  fs.cpSync(k.hedef, path.join(kok, 'fffffff'), { recursive: true, verbatimSymlinks: true });
  fs.writeFileSync(path.join(kok, 'fffffff', 'saglam.json'), JSON.stringify({ commit: 'fffffff', zaman: 99 }));
  fs.unlinkSync(path.join(kok, 'fffffff', 'masaustu', 'ana', 'ana.js'));
  fs.mkdirSync(path.join(kok, 'eeeeeee.yeni'));
  const s = sonSaglam({ kok });
  assert.equal(s.commit, 'abc1234');
  assert.equal(s.arayuz, path.join(k.hedef, 'masaustu', 'arayuz'));
  assert.equal(s.ortak, path.join(k.hedef, 'sunucu', 'public'));
});

test('geçersiz commit adı (yol atlatma) reddedilir; eksik kaynak parça hata verir ve yarım kopya bırakmaz', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  for (const kotu of ['../x', 'a/b', '', 'ABCDEFG', 'abc', 'zaman-1']) assert.throws(() => kopyaAl({ depo, kok, commit: kotu }), /gecersiz commit adi/, kotu);
  fs.unlinkSync(path.join(depo, 'yerel', 'limit.js')); fs.rmSync(path.join(depo, 'yerel'), { recursive: true });
  assert.throws(() => kopyaAl({ depo, kok, commit: 'abc1234' }), /kopyalanacak yok: yerel/);
  assert.deepEqual(liste({ kok }), []);
});

test('commitAl: temiz depoda kısa sha, kirli çalışma ağacında -kirli eki, git yoksa zaman damgası', () => {
  const cagrilar = [];
  const sahte = kirli => (komut, argv) => { cagrilar.push(argv.join(' ')); return argv.includes('rev-parse') ? 'abcdef123456\n' : kirli ? ' M masaustu/ana/ana.js\n' : ''; };
  assert.equal(commitAl('/depo', { calistir: sahte(false) }), 'abcdef123456');
  assert.equal(commitAl('/depo', { calistir: sahte(true) }), 'abcdef123456-kirli');
  assert.ok(cagrilar.every(c => c.startsWith('-C /depo ')));
  assert.equal(commitAl('/depo', { calistir: () => { throw new Error('git yok'); }, simdi: () => 1792000000000 }), 'zaman-1792000000000');
  assert.equal(commitAl('/depo', { calistir: () => 'not-a-sha' }).startsWith('zaman-'), true);
});

test('commitBicimle ve surumListesi: kısa ad, -kirli ayrımı, en son ve etkin sürüm işareti, seçilen commit ile sonSaglam', () => {
  assert.deepEqual(commitBicimle('abcdef123456-kirli'), { commit: 'abcdef123456-kirli', kisa: 'abcdef123456', kirli: true });
  assert.deepEqual(commitBicimle('abcdef1234567890-kirli'), { commit: 'abcdef1234567890-kirli', kisa: 'abcdef123456', kirli: true });
  assert.deepEqual(commitBicimle('abc1234'), { commit: 'abc1234', kisa: 'abc1234', kirli: false });
  assert.deepEqual(commitBicimle(''), { commit: '', kisa: '', kirli: false });

  const depo = sahteDepo(), kok = gecici('kok');
  kopyaAl({ depo, kok, commit: 'aaaaaaa', simdi: () => 1000 });
  kopyaAl({ depo, kok, commit: 'bbbbbbb-kirli', simdi: () => 2000 });
  const l = surumListesi({ kok, etkinCommit: 'aaaaaaa' });
  assert.deepEqual(l, [
    { commit: 'bbbbbbb-kirli', kisa: 'bbbbbbb', kirli: true, zaman: 2000, enSon: true, etkin: false },
    { commit: 'aaaaaaa', kisa: 'aaaaaaa', kirli: false, zaman: 1000, enSon: false, etkin: true },
  ]);
  assert.equal(sonSaglam({ kok, commit: 'aaaaaaa' }).commit, 'aaaaaaa');
  assert.equal(sonSaglam({ kok, commit: 'yok1234' }), null);
});

test('sonOku, dumanKaydet ve guvenlikAgiDurumu: son.json duman sonucu, eski biçim geriye uyumu ve başarısız duman kaydı', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  assert.equal(sonOku({ kok }), null);
  kopyaAl({ depo, kok, commit: 'abc1234-kirli', simdi: () => 5000 });
  const ilk = sonOku({ kok });
  assert.equal(ilk.commit, 'abc1234-kirli');
  assert.deepEqual(ilk.duman, { tamam: true, gecti: 3, toplam: 3, zaman: 5000 });

  // Eski son.json (duman alanı yok): zaman damgasından 3/3 geçti okunur.
  fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: 'abc1234-kirli', dizin: path.join(kok, 'abc1234-kirli'), zaman: 4200 }));
  assert.deepEqual(sonOku({ kok }).duman, { tamam: true, gecti: 3, toplam: 3, zaman: 4200 });

  // Başarısız duman testi: son sağlam commit korunur, sonDuman başarısız olarak güncellenir.
  dumanKaydet({ kok, tamam: false, gecti: 2, toplam: 3, simdi: () => 6000 });
  const sonra = sonOku({ kok });
  assert.equal(sonra.commit, 'abc1234-kirli');
  assert.deepEqual(sonra.duman, { tamam: false, gecti: 2, toplam: 3, zaman: 6000 });

  const gunlukYolu = path.join(kok, 'acilis.log');
  fs.writeFileSync(gunlukYolu, 'test');
  const durum = guvenlikAgiDurumu({
    depo, kok, gunlukYolu, saglamKipi: 'abc1234-kirli',
    calistir: (_k, argv) => (argv.includes('rev-parse') ? 'fedcba654321\n' : ''),
  });
  assert.deepEqual(durum.calisan, { commit: 'fedcba654321', kisa: 'fedcba654321', kirli: false });
  assert.deepEqual(durum.saglamKipi, { commit: 'abc1234-kirli', kisa: 'abc1234', kirli: true });
  assert.deepEqual(durum.sonDuman, { tamam: false, gecti: 2, toplam: 3, zaman: 6000 });
  assert.equal(durum.gunlukVar, true);
  assert.equal(durum.surumler[0].etkin, true);
});


test('kendi paketi: mac-sunucu, sunucu/src, sema.sql, sunucu/package.json ve ws (mac-sunucu/node_modules) kopyaya alınır; bizimde alınmaz', () => {
  const { KENDI_EK } = require('../ana/saglam');
  const ekle = d => {
    yaz(path.join(d, 'mac-sunucu', 'sunucu.mjs'), '// sunucu');
    yaz(path.join(d, 'mac-sunucu', 'node_modules', 'ws', 'package.json'), '{"name":"ws"}');
    yaz(path.join(d, 'sunucu', 'src', 'index.js'), '// src');
    yaz(path.join(d, 'sunucu', 'sema.sql'), '-- sema');
    yaz(path.join(d, 'sunucu', 'package.json'), '{}');
  };
  const kendi = sahteDepo(); ekle(kendi);
  yaz(path.join(kendi, 'paket.json'), JSON.stringify({ tur: 'kendi', commit: 'abc1234' }));
  const k = kopyaAl({ depo: kendi, kok: gecici('kok'), commit: 'abc1234', simdi: () => 1 });
  for (const g of KENDI_EK) assert.ok(fs.existsSync(path.join(k.hedef, g)), g);
  const ws = path.join(k.hedef, 'mac-sunucu', 'node_modules', 'ws', 'package.json');
  assert.ok(fs.existsSync(ws), 'ws kopyada');
  assert.ok(!fs.lstatSync(path.join(k.hedef, 'mac-sunucu', 'node_modules')).isSymbolicLink(), 'ws bağ değil kopya');

  const bizim = sahteDepo(); ekle(bizim);
  const b = kopyaAl({ depo: bizim, kok: gecici('kok'), commit: 'abc1234', simdi: () => 1 });
  for (const g of KENDI_EK) assert.ok(!fs.existsSync(path.join(b.hedef, g)), `bizimde yok: ${g}`);

  const eksik = sahteDepo(); // kendi ama sunucu parçaları yoksa hata vermeden geçer
  yaz(path.join(eksik, 'paket.json'), JSON.stringify({ tur: 'kendi' }));
  assert.doesNotThrow(() => kopyaAl({ depo: eksik, kok: gecici('kok'), commit: 'abc1234', simdi: () => 1 }));
});
