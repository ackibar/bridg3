// drive-esitle.js uçtan uca: Mac'te "Başka cihazda devam et" → ortak (geçici) Drive klasörü → Windows'ta "Kaldığın işler",
// klasör eşleme, tam geçmişle devam, taşınabilir disk bekleme, kilit, kapanış notu ve .md yedeğinin sahibe göre gitmesi.
// Ayrıca kaldigin-mantik.js (arayüz kararları) ve ayar.js'deki yeni alanlar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { driveEsitleyici } = require('../ana/drive-esitle');
const { ayarDeposu } = require('../ana/ayar');

const gecici = (on = 'drive-es-') => fs.mkdtempSync(path.join(os.tmpdir(), on));
const A = 'aaaaaaaa-1111-2222-3333-444444444444';
const B = 'bbbbbbbb-1111-2222-3333-444444444444';

function kur({ kok, cihaz, platform, ev, ayar = {}, gecmisler = {}, diskler = {}, diskKoku = async () => null, claudeKok, jsonllar = {}, sunucu }) {
  const notlar = [];
  const es = driveEsitleyici({
    ayarAl: () => ayar, etkin: () => 'yerel', kullaniciAdi: () => 'Orhan', cihaz: () => cihaz, makine: () => cihaz,
    platform, ev, kokBul: async () => ({ kok, kaynak: 'test' }),
    diskBilgisi: async y => diskler[y] || null, diskKoku,
    gecmis: id => gecmisler[id] || { olaylar: [] },
    oturumBilgi: id => (jsonllar[id] ? { jsonl: jsonllar[id] } : null),
    notUret: async g => { notlar.push(g); return { not: `- Konu: ${g.baslik}`, kaynak: 'model' }; },
    sunucu, claudeDizinleri: () => [], yerelClaudeKok: () => claudeKok, oturumSahibi: () => 'yerel',
  });
  return { es, notlar };
}

const gecmisYap = (baslik, cwd) => ({ baslik, cwd, olaylar: [{ tur: 'ben', metin: 'kurguyu bitir' }, { tur: 'metin', metin: 'tamam, 3. sahnedeyim' }] });

test('drive-esitle: Mac\'te yazılan not Windows\'ta listelenir, klasör eşlenir, tam geçmiş içe alınır; kilit Mac\'i durdurur', async () => {
  const kok = gecici();
  const proje = path.join(gecici(), 'site');
  fs.mkdirSync(proje); fs.writeFileSync(path.join(proje, 'index.html'), '<p>');
  const jsonl = path.join(gecici(), `${A}.jsonl`);
  fs.writeFileSync(jsonl, JSON.stringify({ type: 'user', cwd: proje, sessionId: A }));
  const sunucuYazilan = [];
  const sunucu = { yaz: async k => { sunucuYazilan.push(k); }, liste: async () => sunucuYazilan, al: async () => ({ ok: true }), bitir: async () => ({ ok: true }) };

  const mac = kur({ kok, cihaz: 'Mac', platform: 'darwin', ev: '/Users/kullanici', gecmisler: { [A]: gecmisYap('Kurgu 159', proje), [B]: gecmisYap('Disk işi', '/Volumes/MEDYA/159') },
    diskler: { '/Volumes/MEDYA/159': { etiket: 'MEDYA', ic: ['159'] } }, jsonllar: { [A]: jsonl }, sunucu });
  const k = await mac.es.notKaydet(A, { neden: 'elle' });
  assert.equal(k.not, '- Konu: Kurgu 159');
  assert.equal(k.jsonl, path.join('oturumlar', `${A}.jsonl`));
  assert.equal(k.proje.yol, path.join('projeler', 'site'), 'git olmayan proje Drive\'a aynalanır');
  const kd = path.join(kok, 'Bridg3', 'Ortak');
  assert.ok(fs.existsSync(path.join(kd, 'devam', `${A}.md`)));
  assert.ok(fs.existsSync(path.join(kd, 'projeler', 'site', 'index.html')));
  assert.equal(sunucuYazilan[0].oturum, A);
  assert.equal(sunucuYazilan[0].not, '- Konu: Kurgu 159');
  await mac.es.notKaydet(B, { neden: 'elle' });

  // Boş dökümde yuvarlanan not yazılmaz.
  assert.deepEqual(await mac.es.notKaydet('cccccccc-1111-2222-3333-444444444444', { neden: 'yuvarlak' }), { atlandi: 'bos' });

  // Windows: Drive ortak klasör, sunucu da aynı. Eşleme: Mac klasörü → C:\proje\site.
  const claudeKok = gecici();
  const win = kur({ kok, cihaz: 'Win', platform: 'win32', ev: 'C:\\Users\\kullanici2', claudeKok, sunucu,
    ayar: { yolEslemeleri: [{ kaynak: path.dirname(proje), hedef: 'C:\\proje' }] } });
  const r = await win.es.kaldiginIsler();
  assert.equal(r.drive, true);
  const ka = r.liste.find(x => x.oturum === A), kb = r.liste.find(x => x.oturum === B);
  assert.equal(ka.tamGecmis, true);
  assert.equal(ka.buCihazda, false);
  assert.equal(kb.diskTakili, false);
  assert.equal(ka.ev, undefined);

  const n = await win.es.devamEt(A, { tam: false });
  assert.equal(n.tur, 'not');
  assert.equal(n.cwd, 'C:\\proje\\site');
  assert.match(n.istem, /Kurgu 159/);
  assert.match(n.istem, /projeler/);
  const tam = await win.es.devamEt(A, { tam: true });
  assert.equal(tam.tur, 'tam');
  assert.equal(tam.jsonl, path.join(claudeKok, 'projects', 'C--proje-site', `${A}.jsonl`));
  assert.equal(JSON.parse(fs.readFileSync(tam.jsonl, 'utf8')).cwd, 'C:\\proje\\site');

  // Windows işi aldı: Mac yuvarlanan not yazamaz (elle yazabilir, kilidi geri alır).
  assert.deepEqual(await mac.es.notKaydet(A, { neden: 'yuvarlak' }), { atlandi: 'kilit' });
  assert.equal((await mac.es.kaldiginIsler()).liste.find(x => x.oturum === A).baskaCihazda, 'Win');

  // Disk takılı değil → disk-yok; takılınca eşlenir.
  assert.deepEqual(await win.es.devamEt(B), { durum: 'disk-yok', etiket: 'MEDYA', kaynak: '/Volumes/MEDYA/159', oturum: B, baslik: 'Disk işi' });
  const win2 = kur({ kok, cihaz: 'Win', platform: 'win32', ev: 'C:\\Users\\kullanici2', claudeKok, sunucu, diskKoku: async e => (e === 'MEDYA' ? 'E:\\' : null) });
  assert.equal((await win2.es.devamEt(B)).cwd, 'E:\\159');
  // Eşleme yoksa klasör sorulur; seçilen klasörle açılır.
  const win3 = kur({ kok, cihaz: 'Win', platform: 'win32', ev: 'C:\\Users\\kullanici2', claudeKok });
  assert.equal((await win3.es.devamEt(A)).durum, 'esleme-yok');
  assert.equal((await win3.es.devamEt(A, { hedefCwd: 'D:\\site' })).cwd, 'D:\\site');

  // Bitir: listeden düşer.
  await win.es.bitir(B);
  assert.equal((await win3.es.kaldiginIsler()).liste.some(x => x.oturum === B), false);
});

test('drive-esitle: Drive bulunamazsa açık hata; kapanış notu modelle yazılmış notu korur; .md yedeği Ortak klasörüne gider', async () => {
  const yok = driveEsitleyici({ ayarAl: () => ({}), etkin: () => 'yerel', kullaniciAdi: () => 'Orhan', cihaz: () => 'Win', makine: () => 'Win',
    kokBul: async () => { const e = new Error('Google Drive klas\u00f6r\u00fc bulunamad\u0131'); e.kod = 'drive_yok'; throw e; }, gecmis: () => ({}), claudeDizinleri: () => [] });
  assert.deepEqual(await yok.durum(), { ok: false, hata: 'Google Drive klas\u00f6r\u00fc bulunamad\u0131', kod: 'drive_yok' });
  const kl = await yok.kaldiginIsler();
  assert.equal(kl.drive, false);
  assert.ok(kl.hata);

  const kok = gecici();
  const { es } = kur({ kok, cihaz: 'Mac', platform: 'darwin', ev: '/Users/kullanici', gecmisler: { [A]: gecmisYap('Kurgu', '') } });
  assert.equal(await es.kapanisNotlari([{ oturum: A, sahip: 'yerel', sahipAd: 'Orhan' }]), 0, 'kök önbellekte değilken yazılmaz');
  await es.notKaydet(A, { neden: 'elle' });
  assert.equal(await es.kapanisNotlari([{ oturum: A, sahip: 'yerel', sahipAd: 'Orhan' }]), 1);
  const json = JSON.parse(fs.readFileSync(path.join(kok, 'Bridg3', 'Ortak', 'devam', `${A}.json`), 'utf8'));
  assert.equal(json.neden, 'kapanis');
  assert.match(json.not, /^- Konu: Kurgu\n\n/);

  const c1 = gecici(), c2 = gecici();
  fs.writeFileSync(path.join(c1, 'CLAUDE.md'), 'hesap1');
  fs.writeFileSync(path.join(c2, 'CLAUDE.md'), 'ekhesap');
  const md = driveEsitleyici({ ayarAl: () => ({}), etkin: () => 'yerel', kullaniciAdi: () => 'Orhan', cihaz: () => 'Mac', makine: () => 'Mac',
    kokBul: async () => ({ kok, kaynak: 'test' }), gecmis: () => ({}), claudeDizinleri: () => [{ dizin: c1, sahip: 'yerel' }, { dizin: c2, sahip: 'yerel' }] });
  const s = await md.mdYedekle();
  assert.equal(s.kopyalanan, 2);
  assert.equal(fs.readFileSync(path.join(kok, 'Bridg3', 'Ortak', 'md-yedek', path.basename(c1), 'CLAUDE.md'), 'utf8'), 'hesap1');
  assert.equal(fs.readFileSync(path.join(kok, 'Bridg3', 'Ortak', 'md-yedek', path.basename(c2), 'CLAUDE.md'), 'utf8'), 'ekhesap');
});

test('kaldigin-mantik: bu cihazdakiler gizlenir, durum etiketi önceliği ve devam eylemi', async () => {
  const m = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'kaldigin-mantik.js')).href);
  const t = (a, p) => `${a}${p ? JSON.stringify(p) : ''}`;
  assert.deepEqual(m.gorunurKayitlar([{ oturum: '1', buCihazda: true }, { oturum: '2' }, null]).map(k => k.oturum), ['2']);
  assert.equal(m.gorunurKayitlar(Array.from({ length: 9 }, (_, i) => ({ oturum: String(i) }))).length, 6);
  assert.equal(m.durumEtiketi({ disk: { etiket: 'MEDYA' }, diskTakili: false, esitleniyor: true }, t).metin.includes('disk_yok'), true);
  assert.ok(m.durumEtiketi({ baskaCihazda: 'Win', esitleniyor: true }, t).metin.includes('Win'));
  assert.ok(m.durumEtiketi({ esitleniyor: true }, t));
  assert.equal(m.durumEtiketi({}, t), null);
  assert.equal(m.devamEylemi({ tur: 'tam' }), 'oturum-ac');
  assert.equal(m.devamEylemi({ tur: 'not' }), 'notla-baslat');
  assert.equal(m.devamEylemi({ durum: 'esleme-yok' }), 'klasor-sor');
  assert.equal(m.devamEylemi({ durum: 'disk-yok' }), 'disk-bekle');
  assert.equal(m.devamEylemi({ durum: 'yok' }), 'yok');
  assert.equal(m.altSatir({ makine: 'Mac', cwd: '/Users/kullanici/site', zaman: 1 }, () => 'az önce'), 'Mac · site · az önce');
});

test('ayar: Drive alanları doğrulanır (göreli yol, yanlış tür ve bozuk eşleme reddedilir)', () => {
  const dir = gecici();
  const depo = ayarDeposu({ yol: () => path.join(dir, 'ayar.json') });
  depo.guncelle({ driveKok: 'goreli', driveOtoNot: 'evet', driveProjeSinirMb: 5, yolEslemeleri: [{ kaynak: '/a', hedef: 'x' }, { kaynak: '/Users/kullanici/p', hedef: 'C:\\p' }] });
  const a = depo.al();
  assert.equal(a.driveKok, undefined);
  assert.equal(a.driveOtoNot, undefined);
  assert.equal(a.driveProjeSinirMb, 10);
  assert.deepEqual(a.yolEslemeleri, [{ kaynak: '/Users/kullanici/p', hedef: 'C:\\p' }]);
  depo.guncelle({ driveKok: '/Users/kullanici/Drive', driveOtoNot: false });
  assert.equal(depo.al().driveKok, '/Users/kullanici/Drive');
  assert.equal(depo.al().driveOtoNot, false);
  depo.guncelle({ driveKok: null });
  assert.equal(depo.al().driveKok, undefined);
});
