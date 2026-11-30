require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Son sağlam sürüm (ana/saglam.js) sınır testleri: bozuk kayıt, geçersiz commit adı, sürüm karşılaştırma, duman/tut sınırları.
// Git, Electron ve ağ yok: git daima sahte (calistir), dosya sistemi geçici dizinlerde; üretim koduna dokunulmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { kopyaAl, paketKopyasi, sonSaglam, sonOku, dumanKaydet, commitBicimle, surumListesi, guvenlikAgiDurumu, liste, commitAl, varsayilanKok, KOPYALANACAK } = require('../ana/saglam');

const izler = [];
const gecici = ad => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `bridg3-saglam-sinir-${ad}-`)); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); }); // yalnız bu testin geçici dizinleri
const yaz = (yol, icerik = 'x') => { fs.mkdirSync(path.dirname(yol), { recursive: true }); fs.writeFileSync(yol, icerik); };

// Küçük sahte depo: kopyalanacak her yol var; iç node_modules ve .DS_Store süzgeç sınırları için.
function sahteDepo() {
  const d = gecici('depo');
  yaz(path.join(d, 'masaustu', 'ana', 'ana.js'), '// ana');
  yaz(path.join(d, 'masaustu', 'arayuz', 'index.html'), '<html></html>');
  yaz(path.join(d, 'masaustu', 'package.json'), '{}');
  yaz(path.join(d, 'ortak', 'dil', 'dil.js'));
  yaz(path.join(d, 'ortak', '.DS_Store'), 'x');
  yaz(path.join(d, 'mcp', 'istemci.js'));
  yaz(path.join(d, 'mcp', 'node_modules', 'paket', 'x.js'), 'x');
  yaz(path.join(d, 'yerel', 'limit.js'));
  yaz(path.join(d, 'sunucu', 'public', 'dil', 'dil.js'));
  yaz(path.join(d, 'simge', 'bridg3-1024.png'));
  return d;
}

// Sahte git: rev-parse sha verir, status boş (temiz) ya da kirli çıktısı verir.
const sahteGit = (sha = 'abcdef123456', durum = '') => (_k, argv) => (argv.includes('rev-parse') ? `${sha}\n` : durum);

// İşaretli kopya: saglam.json + ana/arayüz girişleri (bozuk kayıt sınırları için elle kurulur).
function isaretliKopya(kok, ad, icerik, { ana = true, arayuz = true } = {}) {
  yaz(path.join(kok, ad, 'saglam.json'), icerik);
  if (ana) yaz(path.join(kok, ad, 'masaustu', 'ana', 'ana.js'), 'a');
  if (arayuz) yaz(path.join(kok, ad, 'masaustu', 'arayuz', 'index.html'), 'h');
}

test('commitAl: sha sınırları — 6 ve 41 hane ile büyük harf geçersiz (zaman damgasına düşer), 7 ve 40 hane geçerli', () => {
  const zaman = () => 1700000000000;
  assert.equal(commitAl('/d', { calistir: sahteGit('abc123'), simdi: zaman }), 'zaman-1700000000000');
  assert.equal(commitAl('/d', { calistir: sahteGit('a'.repeat(41)), simdi: zaman }), 'zaman-1700000000000');
  assert.equal(commitAl('/d', { calistir: sahteGit('ABCDEF1234567'), simdi: zaman }), 'zaman-1700000000000');
  assert.equal(commitAl('/d', { calistir: sahteGit('abc1234'), simdi: zaman }), 'abc1234');
  assert.equal(commitAl('/d', { calistir: sahteGit('a'.repeat(40)), simdi: zaman }), 'a'.repeat(40));
});

test('commitAl: durum komutu hata verirse zaman damgasına düşer; durum çıktısı yalnız boşluk ise ağaç temiz sayılır', () => {
  const sadeceRev = (_k, argv) => { if (argv.includes('rev-parse')) return 'abcdef123456\n'; throw new Error('git yok'); };
  assert.equal(commitAl('/d', { calistir: sadeceRev, simdi: () => 42 }), 'zaman-42');
  assert.equal(commitAl('/d', { calistir: sahteGit('abcdef123456', '   \n') }), 'abcdef123456');
  assert.equal(commitAl('/d', { calistir: sahteGit('abcdef123456', ' M masaustu/ana/ana.js\n') }), 'abcdef123456-kirli');
});

test('kopyaAl: commit adı sınırları — 7 hane (alt sınır) ve 40 hane (üst sınır) kabul, 6/41 hane ve büyük harf reddedilir', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  for (const kotu of ['abc123', 'a'.repeat(41), 'ABCDEF1', 'abc1234-kirli-kirli', ' abc1234 '])
    assert.throws(() => kopyaAl({ depo, kok, commit: kotu }), /gecersiz commit adi/, kotu);
  for (const iyi of ['abc1234', 'a'.repeat(40), 'abc1234-kirli']) {
    const k = kopyaAl({ depo, kok, commit: iyi, simdi: () => 1000 });
    assert.equal(k.commit, iyi);
    assert.ok(fs.existsSync(k.hedef), iyi);
  }
});

test('kopyaAl: zaman-… adı 10 haneyle kabul, 9 haneyle ve "-kirli" ekiyle reddedilir', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  for (const kotu of ['zaman-123456789', 'zaman-1234567890-kirli', 'zaman-'])
    assert.throws(() => kopyaAl({ depo, kok, commit: kotu }), /gecersiz commit adi/, kotu);
  const k = kopyaAl({ depo, kok, commit: 'zaman-1234567890', simdi: () => 1 });
  assert.equal(k.commit, 'zaman-1234567890');
  assert.ok(fs.existsSync(k.hedef));
});

test('kopyaAl: kök dizin yoksa oluşturulur; kopyalanan parçalar yerinde, işaret ve son.json yazılır', () => {
  const depo = sahteDepo();
  const kok = path.join(gecici('kok'), 'yeni', 'saglam'); // henüz yok
  const k = kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 1000 });
  assert.ok(fs.existsSync(kok), 'kök oluşturulur');
  for (const g of KOPYALANACAK) assert.ok(fs.existsSync(path.join(k.hedef, g)), g);
  assert.equal(JSON.parse(fs.readFileSync(path.join(k.hedef, 'saglam.json'), 'utf8')).commit, 'abc1234');
  assert.equal(JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8')).commit, 'abc1234');
  assert.ok(!fs.existsSync(path.join(k.hedef, 'masaustu', 'node_modules')), 'kaynakta node_modules yoksa bağ da kurulmaz');
});

test('kopyaAl: duman null → önceki kayıt korunur; duman undefined → 3/3 yazılır', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  kopyaAl({ depo, kok, commit: 'aaaaaaa', simdi: () => 10, duman: { tamam: false, gecti: 1, toplam: 3 } });
  kopyaAl({ depo, kok, commit: 'bbbbbbb', simdi: () => 20, duman: null });
  const son = JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8'));
  assert.equal(son.commit, 'bbbbbbb');
  assert.deepEqual(son.duman, { tamam: false, gecti: 1, toplam: 3, zaman: 10 }, 'önceki duman korunur');
  kopyaAl({ depo, kok, commit: 'ccccccc', simdi: () => 30, duman: undefined });
  const son2 = JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8'));
  assert.deepEqual(son2.duman, { tamam: true, gecti: 3, toplam: 3, zaman: 30 });
});

test('kopyaAl: duman başarısız sonucu ve kendi zaman damgasıyla yazılır', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  kopyaAl({ depo, kok, commit: 'aaaaaaa', simdi: () => 10, duman: { tamam: false, gecti: 2, toplam: 3 } });
  const son = JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8'));
  assert.deepEqual(son.duman, { tamam: false, gecti: 2, toplam: 3, zaman: 10 });
  kopyaAl({ depo, kok, commit: 'bbbbbbb', simdi: () => 20, duman: { tamam: true, gecti: 3, toplam: 3, zaman: 999 } });
  const son2 = JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8'));
  assert.deepEqual(son2.duman, { tamam: true, gecti: 3, toplam: 3, zaman: 999 }, 'verilen zaman korunur');
});

test('kopyaAl: tut 1 → yalnız en yeni kalır (varsayılan 3)', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  for (const [a, z] of [['aaaaaaa', 1], ['bbbbbbb', 2], ['ccccccc', 3]]) kopyaAl({ depo, kok, commit: a, simdi: () => z });
  const k = kopyaAl({ depo, kok, commit: 'ddddddd', simdi: () => 4, tut: 1 });
  assert.deepEqual(k.atilan, ['ccccccc', 'bbbbbbb', 'aaaaaaa']);
  assert.deepEqual(k.tutulan, ['ddddddd']);
  assert.deepEqual(liste({ kok }).map(x => x.commit), ['ddddddd']);
});

test('kopyaAl: varsayılan süzgeç .DS_Store ve iç node_modules’i atlar; özel kopyala her girdi için çağrılır (paket.json dâhil)', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  yaz(path.join(depo, 'paket.json'), '{"commit":"abc1234"}');
  const k = kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 1 });
  assert.ok(!fs.existsSync(path.join(k.hedef, 'ortak', '.DS_Store')), '.DS_Store atlanır');
  assert.ok(!fs.existsSync(path.join(k.hedef, 'mcp', 'node_modules')), 'iç node_modules atlanır');
  assert.ok(fs.existsSync(path.join(k.hedef, 'paket.json')), 'isteğe bağlı paket.json kopyalanır');

  const cagrilar = [], kok2 = gecici('kok2');
  kopyaAl({
    depo, kok: kok2, commit: 'abc1234', simdi: () => 1,
    kopyala: (kaynak, hedef) => cagrilar.push([path.relative(depo, kaynak), path.relative(kok2, hedef)]),
  });
  assert.deepEqual(cagrilar.map(c => c[0]), [...KOPYALANACAK, 'paket.json']);
  for (const [, hedef] of cagrilar) assert.ok(hedef.startsWith(`abc1234.yeni${path.sep}`), hedef);
});

test('liste: bozuk işaretli kopyalar sayılmaz (bozuk JSON, zaman sayı değil, zaman yok, ana/arayüz eksik)', () => {
  const kok = gecici('kok');
  isaretliKopya(kok, 'aaaaaaa', '{bozuk json');
  isaretliKopya(kok, 'bbbbbbb', JSON.stringify({ commit: 'bbbbbbb', zaman: '5' }));
  isaretliKopya(kok, 'ccccccc', JSON.stringify({ commit: 'ccccccc' }));
  isaretliKopya(kok, 'ddddddd', JSON.stringify({ commit: 'ddddddd', zaman: 5 }), { arayuz: false });
  isaretliKopya(kok, 'eeeeeee', JSON.stringify({ commit: 'eeeeeee', zaman: 5 }), { ana: false });
  assert.deepEqual(liste({ kok }), [], 'bozuk kopyalar listelenmez');
  assert.equal(sonSaglam({ kok }), null);
  isaretliKopya(kok, 'fffffff', JSON.stringify({ commit: 'fffffff', zaman: 7 }));
  assert.deepEqual(liste({ kok }).map(x => x.commit), ['fffffff']);
});

test('liste: aynı zaman damgalı iki kopya ikisi de listelenir', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  kopyaAl({ depo, kok, commit: 'aaaaaaa', simdi: () => 1000 });
  kopyaAl({ depo, kok, commit: 'bbbbbbb', simdi: () => 1000 });
  const l = liste({ kok });
  assert.equal(l.length, 2);
  assert.deepEqual(l.map(x => x.commit).sort(), ['aaaaaaa', 'bbbbbbb']);
});

test('sonOku: bozuk son.json (geçersiz JSON, dizi, sayı, metin, null) → null', () => {
  const kok = gecici('kok');
  for (const icerik of ['{bozuk', '[]', '5', '"abc"', 'null', '']) {
    fs.writeFileSync(path.join(kok, 'son.json'), icerik);
    assert.equal(sonOku({ kok }), null, icerik);
  }
  assert.equal(sonOku({ kok: path.join(kok, 'yok') }), null, 'kok yoksa null');
});

test('sonOku: eski biçim (duman anahtarı yok) 3/3 sayılır; duman:null anahtarı eski biçim sayılmaz', () => {
  const kok = gecici('kok');
  fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: 'abc1234', dizin: '/x', zaman: 5 }));
  assert.deepEqual(sonOku({ kok }).duman, { tamam: true, gecti: 3, toplam: 3, zaman: 5 });
  fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: 'abc1234', dizin: '/x', zaman: 5, duman: null }));
  const s = sonOku({ kok });
  assert.equal(s.commit, 'abc1234');
  assert.equal(s.duman, null);
});

test('sonOku: duman.tamam boolean değilse duman null; gecti/toplam eksikse tamam durumuna göre varsayılan', () => {
  const kok = gecici('kok');
  const yazSon = duman => fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: 'abc1234', zaman: 5, duman }));
  yazSon({ tamam: 'true', gecti: 3, toplam: 3, zaman: 7 });
  assert.equal(sonOku({ kok }).duman, null, 'tamam boolean olmalı');
  yazSon({ tamam: true, toplam: 3, zaman: 7 });
  assert.deepEqual(sonOku({ kok }).duman, { tamam: true, gecti: 3, toplam: 3, zaman: 7 });
  yazSon({ tamam: false, toplam: 3, zaman: 7 });
  assert.deepEqual(sonOku({ kok }).duman, { tamam: false, gecti: 0, toplam: 3, zaman: 7 });
  yazSon({ tamam: true, gecti: 1, zaman: 7 });
  assert.deepEqual(sonOku({ kok }).duman, { tamam: true, gecti: 1, toplam: 3, zaman: 7 });
});

test('sonOku: commit adı desene uymuyorsa commit null (duman varsa korunur)', () => {
  const kok = gecici('kok');
  fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: '../x', dizin: '/x', zaman: 5, duman: { tamam: true, gecti: 3, toplam: 3, zaman: 7 } }));
  const s = sonOku({ kok });
  assert.equal(s.commit, null);
  assert.deepEqual(s.duman, { tamam: true, gecti: 3, toplam: 3, zaman: 7 });
  fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: '../x', zaman: 5 }));
  assert.equal(sonOku({ kok }), null, 'commit ve duman yoksa null');
});

test('sonSaglam: boş commit seçim sayılmaz (en yeni döner); bilinmeyen commit → null', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  assert.equal(sonSaglam({ kok }), null);
  kopyaAl({ depo, kok, commit: 'aaaaaaa', simdi: () => 1 });
  kopyaAl({ depo, kok, commit: 'bbbbbbb', simdi: () => 2 });
  assert.equal(sonSaglam({ kok, commit: '' }).commit, 'bbbbbbb');
  assert.equal(sonSaglam({ kok, commit: 'yok1234' }), null);
});

test('surumListesi: son.json commit’i listede yoksa en son en yeni kopyadır; etkinCommit listede yoksa hiçbiri etkin değil', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  kopyaAl({ depo, kok, commit: 'aaaaaaa', simdi: () => 1 });
  kopyaAl({ depo, kok, commit: 'bbbbbbb', simdi: () => 2 });
  fs.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit: 'zzzzzzz', dizin: '/x', zaman: 9 }));
  const l = surumListesi({ kok, etkinCommit: 'yok1234' });
  assert.deepEqual(l.map(x => [x.commit, x.enSon, x.etkin]), [['bbbbbbb', true, false], ['aaaaaaa', false, false]]);
  const l2 = surumListesi({ kok, etkinCommit: 'aaaaaaa' });
  assert.deepEqual(l2.map(x => [x.commit, x.enSon, x.etkin]), [['bbbbbbb', true, false], ['aaaaaaa', false, true]]);
  assert.deepEqual(surumListesi({ kok: path.join(kok, 'yok') }), []);
});

test('dumanKaydet: yoksa kök oluşturulur; mevcut commit korunur, bozuk son.json’da yalnız duman yazılır', () => {
  const kok = path.join(gecici('kok'), 'saglam');
  assert.deepEqual(dumanKaydet({ kok, tamam: true, gecti: 3, toplam: 3, simdi: () => 10 }), { tamam: true, gecti: 3, toplam: 3, zaman: 10 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8')), { duman: { tamam: true, gecti: 3, toplam: 3, zaman: 10 } });
  const depo = sahteDepo();
  kopyaAl({ depo, kok, commit: 'abc1234', simdi: () => 20 });
  dumanKaydet({ kok, tamam: false, gecti: 2, toplam: 3, simdi: () => 30 });
  const son = JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8'));
  assert.equal(son.commit, 'abc1234', 'mevcut commit korunur');
  assert.deepEqual(son.duman, { tamam: false, gecti: 2, toplam: 3, zaman: 30 });
});

test('paketKopyasi: paket.json commit’i geçersizse derleme zamanından ad (zaman-<ms>); bozuk kopya yeniden yazılır', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  yaz(path.join(depo, 'paket.json'), JSON.stringify({ surum: '1', commit: 'ABCDEF1', zaman: 1700000000000 }));
  const k = paketKopyasi({ depo, kok, simdi: () => 5 });
  assert.equal(k.commit, 'zaman-1700000000000');
  assert.equal(sonSaglam({ kok }).commit, 'zaman-1700000000000');
  fs.unlinkSync(path.join(k.hedef, 'masaustu', 'ana', 'ana.js'));
  const k2 = paketKopyasi({ depo, kok, simdi: () => 6 });
  assert.notEqual(k2.atlandi, true, 'bozuk kopya yeniden yazılır');
  assert.ok(fs.existsSync(path.join(k2.hedef, 'masaustu', 'ana', 'ana.js')));
});

test('paketKopyasi: geçerli kopya atlanır; son.json’daki duman kaydı korunur', () => {
  const depo = sahteDepo(), kok = gecici('kok');
  yaz(path.join(depo, 'paket.json'), JSON.stringify({ commit: 'abc1234', zaman: 1700000000000 }));
  paketKopyasi({ depo, kok, simdi: () => 5 });
  dumanKaydet({ kok, tamam: false, gecti: 1, toplam: 3, simdi: () => 6 });
  const k = paketKopyasi({ depo, kok, simdi: () => 7 });
  assert.equal(k.atlandi, true);
  const son = JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8'));
  assert.equal(son.commit, 'abc1234');
  assert.deepEqual(son.duman, { tamam: false, gecti: 1, toplam: 3, zaman: 6 });
});

test('guvenlikAgiDurumu: depo/saglam.json geçerliyse git çağrılmaz; bozuksa paket.json’a, o da yoksa git’e düşülür', () => {
  const kok = gecici('kok');
  const gitCagrilmadi = () => { throw new Error('git çağrılmamalı'); };
  const depo = sahteDepo();
  yaz(path.join(depo, 'saglam.json'), JSON.stringify({ commit: 'abc1234def56', zaman: 3 }));
  const durum = guvenlikAgiDurumu({ depo, kok, calistir: gitCagrilmadi });
  assert.deepEqual(durum.calisan, { commit: 'abc1234def56', kisa: 'abc1234def56', kirli: false });

  const depo2 = sahteDepo();
  yaz(path.join(depo2, 'saglam.json'), JSON.stringify({ commit: 'BOZUK' }));
  yaz(path.join(depo2, 'paket.json'), JSON.stringify({ commit: 'abcdef123456', zaman: 1700000000000 }));
  const durum2 = guvenlikAgiDurumu({ depo: depo2, kok, calistir: gitCagrilmadi });
  assert.equal(durum2.calisan.commit, 'abcdef123456', 'paket.json commit’i kullanılır');

  const depo3 = sahteDepo();
  yaz(path.join(depo3, 'saglam.json'), JSON.stringify({ commit: 'BOZUK' }));
  const durum3 = guvenlikAgiDurumu({ depo: depo3, kok, calistir: sahteGit('feedface1234') });
  assert.equal(durum3.calisan.commit, 'feedface1234', 'son çare git');
});

test('guvenlikAgiDurumu: depo yoksa çalışan boş; günlük yolu yoksa gunlukVar false', () => {
  const kok = gecici('kok');
  const durum = guvenlikAgiDurumu({ kok });
  assert.deepEqual(durum.calisan, { commit: '', kisa: '', kirli: false });
  assert.equal(durum.saglamKipi, null);
  assert.equal(durum.sonCommit, null);
  assert.equal(durum.gunlukVar, false);
  const gunluk = path.join(kok, 'acilis.log');
  assert.equal(guvenlikAgiDurumu({ kok, gunlukYolu: gunluk }).gunlukVar, false, 'günlük dosyası yok');
  fs.writeFileSync(gunluk, 'x');
  assert.equal(guvenlikAgiDurumu({ kok, gunlukYolu: gunluk }).gunlukVar, true);
  assert.equal(guvenlikAgiDurumu({ kok, gunlukYolu: '' }).gunlukVar, false);
});

test('commitBicimle: 12 hane kısaltılmaz, 13 hane 12’ye iner; "-kirli" tek başına kısa adı boş bırakır', () => {
  assert.deepEqual(commitBicimle('abcdef123456'), { commit: 'abcdef123456', kisa: 'abcdef123456', kirli: false });
  assert.deepEqual(commitBicimle('abcdef1234567'), { commit: 'abcdef1234567', kisa: 'abcdef123456', kirli: false });
  assert.deepEqual(commitBicimle('-kirli'), { commit: '-kirli', kisa: '', kirli: true });
  assert.deepEqual(commitBicimle(null), { commit: '', kisa: '', kirli: false });
  assert.deepEqual(commitBicimle(undefined), { commit: '', kisa: '', kirli: false });
  assert.deepEqual(commitBicimle('  abc1234  '), { commit: 'abc1234', kisa: 'abc1234', kirli: false });
  assert.equal(varsayilanKok('/ev'), path.join('/ev', '.cihaz-koprusu-masaustu', 'saglam'));
});

// Bulunan kusurlar (üretim kodu değiştirilmedi): düzeltilince bu satırlar çalışan teste dönüşür.
test.todo('kopyaAl: tut 0 (1\'den küçük) verilirse yeni kopya hemen siliniyor; son.json var olmayan dizini gösteriyor');
test.todo('kopyaAl: kaynak parça eksikse hata sonrası .yeni geçici dizini kökte kalıyor (disk artığı)');
test.todo('sonOku: sayıya çevrilemeyen duman.gecti NaN oluyor (null/0 değil)');
test.todo('dumanKaydet: tamam false verilip gecti/toplam boş bırakılırsa 3/3 yazıyor (sonOku geriye uyumunda 0/3 beklenir)');
