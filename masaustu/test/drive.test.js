require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Google Drive eşitleme (ana/drive.js, yol-esle.js, drive-ayna.js, drive-devam.js, wip-git.js): Drive kökü bulma, yol eşleme
// (taşınabilir disk etiketi), tek yönlü kopya (silme yansımaz), devam kaydı + kilit, yuvarlanan not zamanlaması ve wip dalı.
// Gerçek Drive'a yazılmaz: her şey geçici klasörde.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const drive = require('../ana/drive');
const ye = require('../ana/yol-esle');
const ayna = require('../ana/drive-ayna');
const devam = require('../ana/drive-devam');
const wip = require('../ana/wip-git');

const gecici = (on = 'drive-') => fs.mkdtempSync(path.join(os.tmpdir(), on));
const OT = 'aaaaaaaa-1111-2222-3333-444444444444';

test('drive: Mac kökü CloudStorage altında bulunur (Bridg3 olan hesap önce); ayardaki klasör yoksa açık hata', async () => {
  const ev = gecici();
  const bos = path.join(ev, 'Library', 'CloudStorage', 'GoogleDrive-a@x.com', 'My Drive');
  const dolu = path.join(ev, 'Library', 'CloudStorage', 'GoogleDrive-b@x.com', "Drive'ım");
  fs.mkdirSync(bos, { recursive: true });
  fs.mkdirSync(path.join(dolu, 'Bridg3'), { recursive: true });
  const r = await drive.kokBul({ platform: 'darwin', ev, ortam: {} });
  assert.equal(r.kok, dolu);
  assert.equal(r.kaynak, 'arama');
  assert.equal(drive.ortakDizini(r.kok), path.join(dolu, 'Bridg3', 'Ortak'));
  assert.equal(drive.kullaniciDizini(r.kok, 'Orhan'), path.join(dolu, 'Bridg3', 'Ortak'));
  // Ayardaki klasör öncelikli.
  assert.equal((await drive.kokBul({ platform: 'darwin', ev, ortam: {}, ayarKok: bos })).kok, bos);
  await assert.rejects(drive.kokBul({ platform: 'darwin', ev, ortam: {}, ayarKok: path.join(ev, 'yok') }), e => e.kod === 'drive_yok' && e.message.includes('yok'));
  await assert.rejects(drive.kokBul({ platform: 'darwin', ev: gecici(), ortam: {} }), e => e instanceof drive.DriveBulunamadi && /Google Drive/.test(e.message));
});

test('drive: Windows kayıt defteri çıktısından bağlama noktası; harf taraması; klasör adı temizlenir', async () => {
  const kayit = `HKEY_CURRENT_USER\\Software\\Google\\DriveFS\n    PerAccountPreferences    REG_SZ    {"per_account_preferences":[{"key":"1","value":{"mount_point_path":"H"}}]}\n    DefaultMountPoint    REG_SZ    G:\n`;
  assert.deepEqual(drive.kayittanBaglamaNoktalari(kayit), ['H:\\', 'G:\\']);
  const dizinler = new Set(['H:\\', 'H:\\My Drive', 'K:\\', "K:\\Drive'ım"]);
  const fsx = { statSync: y => { if (!dizinler.has(y)) throw new Error('yok'); return { isDirectory: () => true }; }, readdirSync: () => [] };
  const r = await drive.kokBul({ platform: 'win32', ortam: {}, fsx, kayit: async () => kayit });
  assert.equal(r.kok, 'H:\\My Drive');
  assert.deepEqual(drive.windowsAdaylari('', { fsx }), ['H:\\My Drive', "K:\\Drive'ım"]);
  await assert.rejects(drive.kokBul({ platform: 'win32', ortam: {}, fsx: { statSync: () => { throw new Error('yok'); }, readdirSync: () => [] }, kayit: async () => '' }), drive.DriveBulunamadi);
  assert.equal(drive.klasorAdi('Or/tak:'), 'Ortak');
});

test('drive: kopyasız okuma sırası (Ortak > Orhan > Sema), liste birleştirme, kilidin yalnız Ortak\'ta olması ve eski köklere yazılmadığı', () => {
  const kok = gecici('kopyasiz-');
  const yaz = (rel, icerik) => {
    const tam = path.join(kok, 'Bridg3', rel);
    fs.mkdirSync(path.dirname(tam), { recursive: true });
    fs.writeFileSync(tam, icerik);
  };

  // 1) Ortak, Orhan ve Sema'da üç farklı durum:
  // a) dosya-1: Ortak, Orhan ve Sema'da var -> Ortak içeriği okunmalı
  yaz('Ortak/notlar/d1.txt', 'ortak-d1');
  yaz('Orhan/notlar/d1.txt', 'yerel-d1');
  yaz('Sema/notlar/d1.txt', 'sema-d1');

  // b) dosya-2: yalnız Orhan ve Sema'da var -> Orhan içeriği okunmalı
  yaz('Orhan/notlar/d2.txt', 'yerel-d2');
  yaz('Sema/notlar/d2.txt', 'sema-d2');

  // c) dosya-3: yalnız Sema'da var -> Sema içeriği okunmalı
  yaz('Sema/notlar/d3.txt', 'sema-d3');

  // Okuma sırası testi (Ortak > Orhan > Sema)
  assert.equal(drive.dosyaOku(kok, 'notlar/d1.txt'), 'ortak-d1');
  assert.equal(drive.dosyaOku(kok, 'notlar/d2.txt'), 'yerel-d2');
  assert.equal(drive.dosyaOku(kok, 'notlar/d3.txt'), 'sema-d3');
  assert.equal(drive.dosyaOku(kok, 'notlar/olmayan.txt'), null);

  // kd (Bridg3/Ortak) üzerinden okuma sırası testi
  const kd = path.join(kok, 'Bridg3', 'Ortak');
  assert.equal(drive.dosyaOku(kd, 'notlar/d1.txt'), 'ortak-d1');
  assert.equal(drive.dosyaOku(kd, 'notlar/d2.txt'), 'yerel-d2');
  assert.equal(drive.dosyaOku(kd, 'notlar/d3.txt'), 'sema-d3');

  // 2) Liste ekranları birleştirme testi: Ortak'taki aynı adlı olan Orhan/Sema'dakini maskeler
  const l = drive.birlestirListele(kok, 'notlar');
  assert.deepEqual(l.map(x => x.ad).sort(), ['d1.txt', 'd2.txt', 'd3.txt']);
  assert.equal(l.find(x => x.ad === 'd1.txt').kok, path.join(kok, 'Bridg3', 'Ortak'));
  assert.equal(l.find(x => x.ad === 'd2.txt').kok, path.join(kok, 'Bridg3', 'Orhan'));
  assert.equal(l.find(x => x.ad === 'd3.txt').kok, path.join(kok, 'Bridg3', 'Sema'));

  // 3) Devam kayıtları okuma ve listeleme testi
  const s1 = '11111111-1111-1111-1111-111111111111';
  const s2 = '22222222-2222-2222-2222-222222222222';
  const s3 = '33333333-3333-3333-3333-333333333333';
  yaz(`Ortak/devam/${s1}.json`, JSON.stringify({ oturum: s1, baslik: 's1-ortak', zaman: 300 }));
  yaz(`Orhan/devam/${s1}.json`, JSON.stringify({ oturum: s1, baslik: 's1-yerel', zaman: 200 }));
  yaz(`Orhan/devam/${s2}.json`, JSON.stringify({ oturum: s2, baslik: 's2-yerel', zaman: 150 }));
  yaz(`Sema/devam/${s3}.json`, JSON.stringify({ oturum: s3, baslik: 's3-sema', zaman: 100 }));

  assert.equal(devam.kayitOku(kd, s1).baslik, 's1-ortak');
  assert.equal(devam.kayitOku(kd, s2).baslik, 's2-yerel');
  assert.equal(devam.kayitOku(kd, s3).baslik, 's3-sema');

  const devamListesi = devam.kayitlariListele(kd);
  assert.deepEqual(devamListesi.map(k => k.oturum), [s1, s2, s3]);
  assert.equal(devamListesi.find(k => k.oturum === s1).baslik, 's1-ortak');

  // 4) Oturum aynası listeleme ve bulma
  yaz(`Ortak/oturumlar/${s1}.jsonl`, '{"id":"s1-ortak"}');
  yaz(`Orhan/oturumlar/${s2}.jsonl`, '{"id":"s2-yerel"}');
  yaz(`Sema/oturumlar/${s3}.jsonl`, '{"id":"s3-sema"}');

  assert.equal(ayna.jsonlBul(kd, s1), path.join(kok, 'Bridg3', 'Ortak', 'oturumlar', `${s1}.jsonl`));
  assert.equal(ayna.jsonlBul(kd, s2), path.join(kok, 'Bridg3', 'Orhan', 'oturumlar', `${s2}.jsonl`));
  assert.equal(ayna.jsonlBul(kd, s3), path.join(kok, 'Bridg3', 'Sema', 'oturumlar', `${s3}.jsonl`));

  const aynalar = ayna.oturumAynalariListele(kd);
  assert.deepEqual(aynalar.map(x => x.oturum).sort(), [s1, s2, s3]);

  // 5) Kilit yalnız Ortak'ta tutulur; Orhan ve Sema'daki kilitler yok sayılır
  const sKilit = '44444444-4444-4444-4444-444444444444';
  yaz(`Orhan/kilit/${sKilit}.json`, JSON.stringify({ cihaz: 'EskiYerelCihaz', zaman: Date.now() }));
  yaz(`Sema/kilit/${sKilit}.json`, JSON.stringify({ cihaz: 'EskiSemaCihaz', zaman: Date.now() }));

  // Ortak'ta henüz kilit yok: kilitDurumu null döner, eski köklerdeki kilitler bayatlık yaratmaz
  assert.equal(devam.kilitDurumu(kd, sKilit), null);
  assert.equal(devam.yazabilir(kd, sKilit, 'YeniCihaz'), true);

  // Kilit alınınca yalnız Ortak/kilit/ altına yazılır
  const kSonuc = devam.kilitAl(kd, sKilit, 'YeniCihaz');
  assert.equal(kSonuc.ok, true);
  assert.ok(fs.existsSync(path.join(kd, 'kilit', `${sKilit}.json`)));
  assert.equal(JSON.parse(fs.readFileSync(path.join(kd, 'kilit', `${sKilit}.json`), 'utf8')).cihaz, 'YeniCihaz');

  // Orhan ve Sema'daki eski kilitler değişmedi
  assert.equal(JSON.parse(fs.readFileSync(path.join(kok, 'Bridg3', 'Orhan', 'kilit', `${sKilit}.json`), 'utf8')).cihaz, 'EskiYerelCihaz');
  assert.equal(JSON.parse(fs.readFileSync(path.join(kok, 'Bridg3', 'Sema', 'kilit', `${sKilit}.json`), 'utf8')).cihaz, 'EskiSemaCihaz');

  // 6) Eski köklere hiçbir koşulda yazılmaz, oradan hiçbir şey silinmez
  const canDosyalarOnce = fs.readdirSync(path.join(kok, 'Bridg3', 'Orhan', 'notlar')).sort();
  const semaDosyalarOnce = fs.readdirSync(path.join(kok, 'Bridg3', 'Sema', 'notlar')).sort();

  // Yeni devam notu yazma
  const sYeni = '55555555-5555-5555-5555-555555555555';
  devam.kayitYaz(kd, { oturum: sYeni, baslik: 'Yeni Başlık', not: 'Yeni not' });
  assert.ok(fs.existsSync(path.join(kd, 'devam', `${sYeni}.json`)));
  assert.ok(!fs.existsSync(path.join(kok, 'Bridg3', 'Orhan', 'devam', `${sYeni}.json`)));
  assert.ok(!fs.existsSync(path.join(kok, 'Bridg3', 'Sema', 'devam', `${sYeni}.json`)));

  // Eski köklerin içeriği birebir aynı durur
  assert.deepEqual(fs.readdirSync(path.join(kok, 'Bridg3', 'Orhan', 'notlar')).sort(), canDosyalarOnce);
  assert.deepEqual(fs.readdirSync(path.join(kok, 'Bridg3', 'Sema', 'notlar')).sort(), semaDosyalarOnce);

  // ortakGoc ve GOC_ISARET kaldırılmıştır
  assert.equal(drive.ortakGoc, undefined);
  assert.equal(drive.GOC_ISARET, undefined);
});

test('yol-esle: Claude proje adı, disk etiketi ve eşleme sırası (disk → eşleme → ev → aynı yol)', async () => {
  assert.equal(ye.claudeProjeAdi('/Users/kullanici/cihaz-koprusu'), '-Users-kullanici-cihaz-koprusu');
  assert.equal(ye.claudeProjeAdi('C:\\Users\\kullanici2\\x y'), 'C--Users-kullanici2-x-y');
  assert.deepEqual(await ye.diskBilgisi('/Volumes/MEDYA/proje/159', { platform: 'darwin', sistemKoku: () => false }), { etiket: 'MEDYA', ic: ['proje', '159'] });
  assert.equal(await ye.diskBilgisi('/Volumes/Macintosh HD/x', { platform: 'darwin', sistemKoku: () => true }), null);
  assert.equal(await ye.diskBilgisi('/Users/kullanici/x', { platform: 'darwin' }), null);
  assert.deepEqual(await ye.diskBilgisi('E:\\proje\\159', { platform: 'win32', etiketBul: async h => (h === 'E' ? 'MEDYA' : null) }), { etiket: 'MEDYA', ic: ['proje', '159'] });
  assert.equal(await ye.diskBilgisi('C:\\Users\\kullanici2', { platform: 'win32', etiketBul: async () => 'OS' }), null);

  // Mac'teki disk işi Windows'ta: etiketin harfi bulunur; disk takılı değilse disk-yok.
  const kayit = { cwd: '/Volumes/MEDYA/proje/159', disk: { etiket: 'MEDYA', ic: ['proje', '159'] }, ev: '/Users/kullanici' };
  assert.deepEqual(await ye.yolEsle(kayit, { platform: 'win32', diskKokuBul: async () => 'F:\\' }), { durum: 'tamam', yol: 'F:\\proje\\159', neden: 'disk' });
  assert.deepEqual(await ye.yolEsle(kayit, { platform: 'win32', diskKokuBul: async () => null }), { durum: 'disk-yok', etiket: 'MEDYA', kaynak: kayit.cwd });

  // Eşleme: en uzun önek kazanır, Windows kaynağında büyük/küçük harf duyarsız.
  const eslemeler = [{ kaynak: '/Users/kullanici', hedef: 'D:\\yerel' }, { kaynak: '/Users/kullanici/cihaz-koprusu', hedef: 'C:\\depo\\kopru' }];
  assert.equal((await ye.yolEsle({ cwd: '/Users/kullanici/cihaz-koprusu/masaustu' }, { platform: 'win32', eslemeler })).yol, 'C:\\depo\\kopru\\masaustu');
  assert.equal((await ye.yolEsle({ cwd: 'c:\\USERS\\kullanici2\\proje' }, { platform: 'darwin', eslemeler: [{ kaynak: 'C:\\Users\\kullanici2', hedef: '/Users/kullanici/sema' }] })).yol, '/Users/kullanici/sema/proje');
  // Ev klasörü: karşılığı varsa.
  assert.deepEqual(await ye.yolEsle({ cwd: '/Users/kullanici/cihaz-koprusu', ev: '/Users/kullanici' }, { platform: 'win32', ev: 'C:\\Users\\kullanici2', varMi: y => y === 'C:\\Users\\kullanici2\\cihaz-koprusu' }),
    { durum: 'tamam', yol: 'C:\\Users\\kullanici2\\cihaz-koprusu', neden: 'ev' });
  assert.deepEqual(await ye.yolEsle({ cwd: '/Users/kullanici/baska', ev: '/Users/kullanici' }, { platform: 'win32', ev: 'C:\\Users\\kullanici2', varMi: () => false }), { durum: 'esleme-yok', kaynak: '/Users/kullanici/baska' });
  // Aynı platformda yol varsa olduğu gibi.
  assert.equal((await ye.yolEsle({ cwd: os.tmpdir() }, { platform: process.platform === 'win32' ? 'win32' : 'darwin' })).neden, 'ayni');

  assert.deepEqual(ye.eslemeleriTemizle([{ kaynak: 'goreli', hedef: '/x' }, { kaynak: '/a', hedef: 'C:\\b' }, { kaynak: '/a', hedef: '/c' }]), [{ kaynak: '/a', hedef: '/c' }]);
  assert.equal(ye.eslemeleriTemizle('x'), null);
});

test('drive-ayna: md yedeği yalnız .md (node_modules ve plugins hariç), silme yansımaz, değişmeyen yeniden kopyalanmaz', () => {
  const claude = path.join(gecici(), '.claude'), kd = gecici();
  const yaz = (rel, s) => { fs.mkdirSync(path.dirname(path.join(claude, rel)), { recursive: true }); fs.writeFileSync(path.join(claude, rel), s); };
  yaz('CLAUDE.md', '# kurallar'); yaz('projects/-Users-kullanici/memory/MEMORY.md', '- not'); yaz('skills/a/SKILL.md', 'beceri');
  yaz('plugins/x/README.md', 'eklenti'); yaz('skills/a/node_modules/b/README.md', 'paket'); yaz('settings.json', '{}');
  const r1 = ayna.mdYedekle([claude], kd)[claude];
  assert.equal(r1.kopyalanan, 3);
  const hedef = path.join(kd, 'md-yedek', '.claude');
  assert.ok(fs.existsSync(path.join(hedef, 'projects', '-Users-kullanici', 'memory', 'MEMORY.md')));
  assert.ok(!fs.existsSync(path.join(hedef, 'plugins')));
  assert.ok(!fs.existsSync(path.join(hedef, 'settings.json')));
  assert.ok(!fs.existsSync(path.join(hedef, 'skills', 'a', 'node_modules')));
  // Yeniden: değişen yok; yerelde silinen Drive'da kalır; değişen yeniden kopyalanır.
  assert.equal(ayna.mdYedekle([claude], kd)[claude].kopyalanan, 0);
  fs.unlinkSync(path.join(claude, 'CLAUDE.md'));
  yaz('skills/a/SKILL.md', 'beceri, güncel');
  assert.equal(ayna.mdYedekle([claude], kd)[claude].kopyalanan, 1);
  assert.equal(fs.readFileSync(path.join(hedef, 'CLAUDE.md'), 'utf8'), '# kurallar');
  assert.equal(fs.readFileSync(path.join(hedef, 'skills', 'a', 'SKILL.md'), 'utf8'), 'beceri, güncel');
});

test('drive-ayna: jsonl aynası ve öbür cihazda içe alma (cwd eşlenir, yerelde daha uzun döküm ezilmez)', () => {
  const kd = gecici(), claudeKok = gecici();
  const yerel = path.join(gecici(), `${OT}.jsonl`);
  fs.writeFileSync(yerel, [JSON.stringify({ type: 'user', cwd: '/Users/kullanici/proje', sessionId: OT }), JSON.stringify({ type: 'assistant', cwd: '/Users/kullanici/proje/alt' }), JSON.stringify({ type: 'x', cwd: '/baska' })].join('\n'));
  assert.equal(ayna.jsonlAynala(yerel, kd, OT), path.join('oturumlar', `${OT}.jsonl`));
  assert.equal(ayna.jsonlAynala(yerel, kd, '../kotu'), null);
  const r = ayna.jsonlIceAl({ kd, oturum: OT, claudeKok, eskiCwd: '/Users/kullanici/proje', yeniCwd: 'C:\\Users\\kullanici2\\proje' });
  assert.equal(r.yazildi, true);
  assert.equal(r.yol, path.join(claudeKok, 'projects', 'C--Users-kullanici2-proje', `${OT}.jsonl`));
  const satirlar = fs.readFileSync(r.yol, 'utf8').split('\n').map(s => JSON.parse(s));
  assert.equal(satirlar[0].cwd, 'C:\\Users\\kullanici2\\proje');
  assert.equal(satirlar[1].cwd, 'C:\\Users\\kullanici2\\proje\\alt');
  assert.equal(satirlar[2].cwd, '/baska');
  fs.appendFileSync(r.yol, '\n{"type":"user","cwd":"C:\\\\Users\\\\kullanici2\\\\proje"}');
  assert.equal(ayna.jsonlIceAl({ kd, oturum: OT, claudeKok, eskiCwd: '/Users/kullanici/proje', yeniCwd: 'C:\\Users\\kullanici2\\proje' }).yazildi, false);
});

test('drive-ayna: proje aynası node_modules, .git, medya ve boyut sınırını atlar', () => {
  const p = path.join(gecici(), 'site'), kd = gecici();
  const yaz = (rel, n) => { fs.mkdirSync(path.dirname(path.join(p, rel)), { recursive: true }); fs.writeFileSync(path.join(p, rel), Buffer.alloc(n, 65)); };
  yaz('index.html', 10); yaz('node_modules/a/i.js', 10); yaz('.git/HEAD', 5); yaz('medya/klip.mp4', 10); yaz('proje.prproj', 20); yaz('dist/x.js', 3);
  const r = ayna.projeAynala(p, kd);
  assert.equal(r.yol, path.join('projeler', 'site'));
  const kopya = path.join(kd, 'projeler', 'site');
  assert.ok(fs.existsSync(path.join(kopya, 'index.html')) && fs.existsSync(path.join(kopya, 'proje.prproj')));
  for (const y of ['node_modules', '.git', 'medya/klip.mp4', 'dist']) assert.ok(!fs.existsSync(path.join(kopya, y)), y);
  const s = ayna.tekYonluKopya(p, gecici(), { suz: ayna.projeSuzgeci, boyutSiniri: 15 });
  assert.equal(s.sinirAsildi, true);
});

test('drive-devam: kayıt yazma/okuma/listeleme, kilit (başka cihaz tazeyken yazılmaz, bayatsa ya da zorla alınır)', () => {
  const kd = gecici();
  devam.kayitYaz(kd, { oturum: OT, baslik: 'Kurgu', cihaz: 'Mac', makine: 'Mac', cwd: '/x', not: '- Konu: kurgu', git: { dal: 'wip/mac', sha: '1234567890abc' }, zaman: 1000 });
  const md = fs.readFileSync(path.join(kd, 'devam', `${OT}.md`), 'utf8');
  assert.match(md, /^# Kurgu/);
  assert.match(md, /- Cihaz: Mac/);
  assert.match(md, /wip\/mac \(1234567890\)/);
  assert.match(md, /- Konu: kurgu/);
  assert.equal(devam.kayitOku(kd, OT).not, '- Konu: kurgu');
  const B = 'bbbbbbbb-1111-2222-3333-444444444444';
  devam.kayitYaz(kd, { oturum: B, zaman: 2000 });
  devam.kayitYaz(kd, { oturum: 'cccccccc-1111-2222-3333-444444444444', zaman: 3000, bitti: true });
  assert.deepEqual(devam.kayitlariListele(kd).map(k => k.oturum), [B, OT]);
  assert.throws(() => devam.kayitYaz(kd, { oturum: '../x' }));

  assert.equal(devam.kilitAl(kd, OT, 'Mac', { simdi: 0 }).ok, true);
  assert.deepEqual(devam.kilitAl(kd, OT, 'Win', { simdi: 1000 }), { ok: false, cihaz: 'Mac', makine: 'Mac', zaman: 0 });
  assert.equal(devam.yazabilir(kd, OT, 'Win', { simdi: 1000 }), false);
  assert.equal(devam.yazabilir(kd, OT, 'Mac', { simdi: 1000 }), true);
  assert.equal(devam.yazabilir(kd, OT, 'Win', { simdi: devam.KILIT_MS + 1 }), true);
  assert.deepEqual(devam.kilitAl(kd, OT, 'Win', { simdi: 1000, zorla: true }), { ok: true, devraldi: true });
  assert.equal(devam.yazabilir(kd, OT, 'Mac', { simdi: 2000 }), false);
});

test('drive-devam: sunucu ve Drive birleşir; sunucu yeniyse ya da Drive\'da yoksa "eşitleniyor"', () => {
  const B = 'bbbbbbbb-1111-2222-3333-444444444444', C = 'cccccccc-1111-2222-3333-444444444444';
  const l = devam.birlestir(
    [{ oturum: OT, zaman: 100000, baslik: 'Yeni ad', alan_cihaz: 'Win' }, { oturum: B, zaman: 50000, cihaz: 'Mac' }, { oturum: C, zaman: 1, bitti: true }],
    [{ oturum: OT, zaman: 1000, cihaz: 'Mac', baslik: 'Eski' }, { oturum: 'dddddddd-1111-2222-3333-444444444444', zaman: 60000, cihaz: 'Win' }],
    { buCihaz: 'Win' });
  assert.deepEqual(l.map(k => [k.oturum.slice(0, 1), k.esitleniyor, k.buCihazda]), [['a', true, false], ['d', false, true], ['b', true, false]]);
  assert.equal(l[0].baslik, 'Yeni ad');
  assert.equal(l[0].alanCihaz, 'Win');
  // Drive güncelse eşitleniyor değil.
  assert.equal(devam.birlestir([{ oturum: OT, zaman: 1000 }], [{ oturum: OT, zaman: 1000 }])[0].esitleniyor, false);
});

test('drive-devam: yuvarlanan not 10 yanıtta, 15 dakikada ya da 30 dakika boşta tetiklenir; kapalıysa hiç', async () => {
  let simdi = 0, acik = true;
  const uretilen = [];
  const y = new devam.YuvarlakNot({ uret: async (a, n) => { uretilen.push([a, n]); }, acikMi: () => acik, simdi: () => simdi });
  for (let i = 0; i < 9; i++) assert.equal(y.yanit('s1'), null);
  assert.equal(await y.yanit('s1'), 'yuvarlak');
  assert.deepEqual(uretilen, [['s1', 'yuvarlak']]);
  // 15 dk dolunca tek yanıt bile yeter.
  simdi += 15 * 60 * 1000;
  assert.equal(await y.yanit('s1'), 'yuvarlak');
  // Boşta: yanıt var, 30 dk etkinlik yok → tik tetikler; yanıt yoksa tetiklemez.
  y.yanit('s2');
  simdi += 31 * 60 * 1000;
  await y.tik();
  assert.deepEqual(uretilen.at(-1), ['s2', 'bosta']);
  const once = uretilen.length;
  await y.tik();
  assert.equal(uretilen.length, once, 'değişiklik yoksa yeniden yazılmaz');
  acik = false;
  for (let i = 0; i < 12; i++) y.yanit('s3');
  await y.tik();
  assert.equal(uretilen.length, once);
});

const gitVar = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();
test('wip-git: yarım iş wip/<makine> dalına (uzak depo yoksa Drive\'daki çıplak depoya); çalışma klasörü ve dal değişmez', { skip: !gitVar }, async () => {
  const depo = gecici('wip-'), kd = gecici();
  const g = (...a) => execFileSync('git', a, { cwd: depo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();
  g('init', '-q', '-b', 'ana');
  fs.writeFileSync(path.join(depo, 'a.txt'), '1');
  fs.writeFileSync(path.join(depo, '.gitignore'), 'gizli.txt\n');
  g('add', '-A'); g('commit', '-q', '-m', 'ilk');
  const bas = g('rev-parse', 'HEAD');
  // Değişiklik yok → wip yok.
  assert.equal((await wip.wipKaydet({ cwd: depo, makine: 'mac-1', kd })).degisiklikYok, true);
  fs.writeFileSync(path.join(depo, 'a.txt'), '2');
  fs.writeFileSync(path.join(depo, 'yeni.txt'), 'izlenmeyen');
  fs.writeFileSync(path.join(depo, 'gizli.txt'), 'yok sayılır');
  const durumOnce = g('status', '--porcelain');
  const r = await wip.wipKaydet({ cwd: depo, makine: 'mac-1', kd });
  assert.equal(r.dal, 'wip/mac-1');
  assert.equal(r.uzak, path.join(kd, 'git', `${path.basename(depo)}.git`));
  assert.equal(r.itilemedi, undefined);
  // Çıplak depoda dal var, içinde değişiklik ve izlenmeyen dosya var, .gitignore'daki yok.
  const ciplak = (...a) => execFileSync('git', ['--git-dir', r.uzak, ...a], { encoding: 'utf8' }).trim();
  assert.equal(ciplak('rev-parse', 'refs/heads/wip/mac-1'), r.sha);
  assert.equal(ciplak('show', `${r.sha}:a.txt`), '2');
  assert.equal(ciplak('show', `${r.sha}:yeni.txt`), 'izlenmeyen');
  assert.throws(() => ciplak('show', `${r.sha}:gizli.txt`));
  assert.equal(ciplak('rev-parse', `${r.sha}^`), bas);
  // Çalışma klasörü, index ve dal aynı.
  assert.equal(g('rev-parse', 'HEAD'), bas);
  assert.equal(g('rev-parse', '--abbrev-ref', 'HEAD'), 'ana');
  assert.equal(g('status', '--porcelain'), durumOnce);
  // Aynı ağaç yeniden itilmez.
  assert.equal((await wip.wipKaydet({ cwd: depo, makine: 'mac-1', kd, sonAgac: r.agac })).degisiklikYok, true);
  // Git olmayan klasör: null.
  assert.equal(await wip.wipKaydet({ cwd: gecici(), makine: 'x', kd }), null);
});
