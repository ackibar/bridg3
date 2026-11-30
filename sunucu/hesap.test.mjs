// Hesap odaklı model, aşama 0–2 (belgeler/cok-kullanici-tasarim.md): göç, sunucunun doldurduğu alanlar, /durum,
// telefonun /t/sec'i ve rutinin otomatik seçimi. node --test sunucu/hesap.test.mjs
// Worker kodu geçici SQLite ile Node'da çalışır (terminal-ortam.mjs); ağ yok, gerçek sunucuya yazılmaz.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { ortamKur } from './terminal-ortam.mjs';
const { rutinleriTetikle } = await import('./src/rutin.js'); // shim (cloudflare:workers) terminal-ortam.mjs'te kurulur

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const oku = ad => fs.readFileSync(path.join(BURASI, ad), 'utf8').replace(/\r\n/g, '\n');
const A = 'aaaaaaaaaaaa', B = 'bbbbbbbbbbbb';

// --- Aşama 0: göç ---
// Üretimdeki veritabanı: göç 026'dan önceki şema + bütün eski göçler (zaten uygulanmış olanlar tekrarlanınca
// "duplicate column" verir; D1'de de öyle olmuştu). 026 ise hatasız uygulanmalı.
function eskiVeritabani() {
  const db = new DatabaseSync(':memory:');
  db.exec(oku('sema.sql').split('-- goc-026-hesap.sql')[0]);
  const goclar = fs.readdirSync(BURASI).filter(f => /^goc-0(0\d|1\d|2[0-5])-.+\.sql$/.test(f)).sort();
  assert.equal(goclar.length, 25);
  for (const g of goclar) {
    for (const ifade of oku(g).replace(/^--.*$/gm, '').split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) {
      try { db.exec(ifade); } catch (e) { if (!/duplicate column|already exists/.test(e.message)) throw new Error(`${g}: ${e.message}`); }
    }
  }
  return db;
}

test('göç 026: önek → makine, -GM → gemini, kullanım verisinden hesap; Hesap 1 Mac\'teki; görev ve oturum taşınır', () => {
  const db = eskiVeritabani();
  const ekle = (s, ...p) => db.prepare(s).run(...p);
  for (const ad of ['Mac', 'Mac-2', 'Mac-GM', 'Win', 'Win-2', 'Win-GM', 'Sema', 'Eski']) ekle('INSERT INTO cihazlar (ad, platform, son) VALUES (?, ?, 1)', ad, 'x');
  // Win'in hesabı (A) Mac'inkiyle aynı; Win-2 ile Mac-2 aynı (B). Win'in verisi önce gelmiş olsa da Mac'inki Hesap 1.
  for (const [cihaz, hesap] of [['Win', A], ['Win-2', B], ['Mac-2', B], ['Mac', A], ['Sema', 'cccccccccccc']]) {
    ekle('INSERT INTO eklenti (cihaz, veri, guncel) VALUES (?, ?, 1)', cihaz, JSON.stringify({ kullanim: { hesap, bes: { yuzde: 10 } } }));
  }
  ekle("INSERT INTO gorevler (id, kimden, kime, baslik, metin, durum, olusma, guncel) VALUES ('g1', 'Mac', 'Win-2', 'b', 'm', 'bitti', 1, 1)");
  ekle("INSERT INTO gorevler (id, kimden, kime, baslik, metin, durum, olusma, guncel) VALUES ('g2', 'Mac', 'Yok', 'b', 'm', 'bitti', 1, 1)");
  ekle("INSERT INTO oturumlar (id, cihaz, durum, olusma, guncel) VALUES ('o1', 'Mac-GM', 'bitti', 1, 1)");

  db.exec(oku('goc-026-hesap.sql'));
  const cihaz = Object.fromEntries(db.prepare('SELECT ad, makine, hesap FROM cihazlar').all().map(r => [r.ad, [r.makine, r.hesap]]));
  assert.deepEqual(cihaz, {
    Mac: ['Mac', A], 'Mac-2': ['Mac', B], 'Mac-GM': ['Mac', 'gemini'], Win: ['Win', A], 'Win-2': ['Win', B], 'Win-GM': ['Win', 'gemini'],
    Sema: ['Sema', 'cccccccccccc'], Eski: ['Eski', null],
  });
  assert.deepEqual(db.prepare('SELECT id, ad, tur, sira FROM hesaplar ORDER BY sira').all().map(r => ({ ...r })), [
    { id: A, ad: 'Hesap 1', tur: 'claude', sira: 1 }, { id: B, ad: 'Hesap 2', tur: 'claude', sira: 2 },
    { id: 'cccccccccccc', ad: 'Hesap 3', tur: 'claude', sira: 3 }, { id: 'gemini', ad: 'Gemini', tur: 'gemini', sira: 9 },
  ]);
  assert.deepEqual({ ...db.prepare("SELECT hesap, makine, sabit, neden FROM gorevler WHERE id = 'g1'").get() }, { hesap: B, makine: 'Win', sabit: 0, neden: null });
  assert.deepEqual({ ...db.prepare("SELECT hesap, makine FROM gorevler WHERE id = 'g2'").get() }, { hesap: null, makine: null });
  assert.equal(db.prepare("SELECT hesap FROM oturumlar WHERE id = 'o1'").get().hesap, 'gemini');
  // Yeni şema (sema.sql) ile eski şema + göçler aynı sütunlara sahip (027 çok kullanıcı: kullanici.test.mjs).
  db.exec(oku('goc-027-kullanici.sql'));
  for (const g of fs.readdirSync(BURASI).filter(f => /^goc-0(2[89]|[3-9]\d)-.+\.sql$/.test(f)).sort()) db.exec(oku(g));
  const yeni = new DatabaseSync(':memory:');
  yeni.exec(oku('sema.sql'));
  const sutunlar = v => Object.fromEntries(v.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
    .map(t => [t.name, v.prepare(`PRAGMA table_info(${t.name})`).all().map(c => c.name).sort().join(',')]));
  assert.deepEqual(sutunlar(db), sutunlar(yeni));
});

// --- Aşama 1–2: sunucu ---
async function kur() {
  const o = await ortamKur();
  const mac = o.makine('Mac');
  const yokla = (ad, ek = '') => o.istek('GET', `/cihaz?cihaz=${encodeURIComponent(ad)}&platform=darwin&bosta=900${ek}`, { anahtar: anahtarlar[ad] });
  const anahtarlar = { Mac: mac.anahtar };
  const yuva = ad => { anahtarlar[ad] ??= o.makine(ad).anahtar; return ad; };
  const eklenti = (ad, kullanim, ek = {}) => o.istek('POST', '/eklenti', { anahtar: anahtarlar[yuva(ad)], govde: { veri: { kullanim, ...ek } } });
  return { ...o, mac, yokla: (ad, ek) => yokla(yuva(ad), ek), eklenti, anahtar: ad => anahtarlar[yuva(ad)] };
}
const olcum = (hesap, yuzde) => ({ hesap, zaman: Date.now() - 60000, bes: { yuzde, sifirlanma: Date.now() + 3600e3 } });

test('yoklama: yeni yuvanın makinesi bilgisayar adından; aynı bilgisayardaki yuva aynı makineye; ad değişince korunur', async () => {
  const t = await kur();
  await t.yokla('Ofis', '&makine=Ofis-PC.local&tur=claude');
  await t.yokla('Ofis-2', '&makine=Ofis-PC.local&tur=claude');
  await t.yokla('Ofis-GM', '&makine=Ofis-PC.local&tur=gemini');
  await t.yokla('Mac-5'); // eski servis: bilgisayar adı yok, önekten
  const satir = ad => t.sql('SELECT makine, hesap, bilgisayar FROM cihazlar WHERE ad = ?', ad)[0];
  assert.deepEqual({ ...satir('Ofis') }, { makine: 'Ofis-PC', hesap: null, bilgisayar: 'Ofis-PC' });
  assert.equal(satir('Ofis-2').makine, 'Ofis-PC');
  assert.deepEqual([satir('Ofis-GM').makine, satir('Ofis-GM').hesap], ['Ofis-PC', 'gemini']);
  assert.equal(satir('Mac-5').makine, 'Mac');
  // Telefondan ad verilir: bütün yuvalar birlikte değişir, sonraki yoklama ve yeni yuva yeni adı korur.
  const tel = await t.telefon();
  assert.equal((await tel.api('POST', '/makine/ad', { eski: 'Ofis-PC', ad: 'Ofis' })).kod, 200);
  await t.yokla('Ofis', '&makine=Ofis-PC.local&tur=claude');
  await t.yokla('Ofis-3', '&makine=Ofis-PC&tur=claude');
  assert.deepEqual(t.sql("SELECT ad FROM cihazlar WHERE makine = 'Ofis' ORDER BY ad").map(r => r.ad), ['Ofis', 'Ofis-2', 'Ofis-3', 'Ofis-GM']);
  assert.equal((await tel.api('POST', '/makine/ad', { eski: 'Yok', ad: 'X' })).kod, 400);
});

test('eklenti verisi: hesap yuvaya yazılır, ilk görülen Claude hesabı "Hesap N" olur; ad değiştirilebilir ve benzersiz', async () => {
  const t = await kur();
  for (const ad of ['Mac', 'Win-2', 'Win']) await t.yokla(ad); // satırı servis yoklaması açar
  await t.eklenti('Mac', olcum(A, 30));
  await t.eklenti('Win-2', olcum(B, 10));
  await t.eklenti('Win', olcum(A, 31));
  assert.deepEqual(t.sql('SELECT ad, hesap FROM cihazlar ORDER BY ad').map(r => [r.ad, r.hesap]), [['Mac', A], ['Win', A], ['Win-2', B]]);
  assert.deepEqual(t.sql("SELECT id, ad, sira FROM hesaplar WHERE tur = 'claude' ORDER BY sira").map(r => [r.id, r.ad, r.sira]), [[A, 'Hesap 1', 1], [B, 'Hesap 2', 2]]);
  const tel = await t.telefon();
  assert.equal((await tel.api('POST', `/hesap/${B}/ad`, { ad: 'İş hesabı' })).kod, 200);
  assert.match((await tel.api('POST', `/hesap/${A}/ad`, { ad: 'iş HESABI' })).veri.hata, /başka hesapta/);
  assert.match((await tel.api('POST', `/hesap/${A}/ad`, { ad: 'Win' })).veri.hata, /yuvanın/);
  assert.match((await tel.api('POST', `/hesap/${A}/ad`, { ad: 'otomatik' })).veri.hata, /kullanılamaz/);
  // Gemini yuvası Claude hesabı bildirse de Gemini kalır.
  await t.yokla('Mac-GM', '&tur=gemini');
  await t.eklenti('Mac-GM', olcum(A, 1));
  assert.equal(t.sql("SELECT hesap FROM cihazlar WHERE ad = 'Mac-GM'")[0].hesap, 'gemini');
  // Codex yuvası (tur=codex ya da -CX) Codex hesabıdır; Claude hesabı bildirse de Codex kalır.
  await t.yokla('Mac-CX', '&makine=mac-1.local&tur=codex');
  await t.eklenti('Mac-CX', olcum(A, 1));
  await t.yokla('Win-CX');
  assert.deepEqual([t.sql("SELECT hesap FROM cihazlar WHERE ad = 'Mac-CX'")[0].hesap, t.sql("SELECT hesap FROM cihazlar WHERE ad = 'Win-CX'")[0].hesap], ['codex', 'codex']);
  // OpenCode yuvası (tur=opencode ya da -OC) OpenCode hesabıdır; görev oluşturulduğunda hesap='opencode' korunur.
  await t.yokla('Mac-OC', '&makine=mac-1.local&tur=opencode');
  await t.eklenti('Mac-OC', olcum(A, 1));
  assert.equal(t.sql("SELECT hesap FROM cihazlar WHERE ad = 'Mac-OC'")[0].hesap, 'opencode');
  const ocGorev = await t.istek('POST', '/gorev', { anahtar: t.anahtar('Mac'), govde: { kime: 'Mac-OC', baslik: 'oc', metin: 'm', hesap: 'opencode', sabit: 1 } });
  assert.deepEqual({ ...t.sql('SELECT hesap, sabit FROM gorevler WHERE id = ?', ocGorev.veri.id)[0] }, { hesap: 'opencode', sabit: 1 });
});

test('/durum: eski alanlar aynen, yeni alanlar eklenir (hesaplar tek kota, yuvalar, isler, secim=1 klasör adları)', async () => {
  const t = await kur();
  for (const [ad, h, y] of [['Mac', A, 30], ['Mac-2', B, 10], ['Win', A, 30]]) { await t.yokla(ad, '&makine=x'); await t.eklenti(ad, olcum(h, y), { klasorler: ['/Users/kullanici/kod/bridg3'] }); }
  await t.yokla('Mac-GM', '&tur=gemini');
  const r = await t.istek('GET', '/durum?cihaz=Mac&since=0&secim=1', { anahtar: t.anahtar('Mac') });
  assert.equal(r.kod, 200);
  for (const alan of ['simdi', 'otomatik', 'cihazlar', 'gorevler', 'dosyalar']) assert.ok(alan in r.veri, alan);
  const mac = r.veri.cihazlar.find(c => c.ad === 'Mac');
  for (const alan of ['ad', 'platform', 'son', 'tailscale', 'yetenek']) assert.ok(alan in mac, alan);
  assert.deepEqual(r.veri.yuvalar, { Mac: A, 'Mac-2': B, 'Mac-GM': 'gemini', Win: A });
  assert.deepEqual(r.veri.hesaplar.map(h => [h.ad, h.yuvalar.join('+'), h.doluluk]), [['Hesap 1', 'Mac+Win', 30], ['Hesap 2', 'Mac-2', 10], ['Gemini', 'Mac-GM', null]]);
  assert.deepEqual(r.veri.klasorler.Mac, ['bridg3'], 'makine yanıtında yalnız klasör adı');
  const eski = await t.istek('GET', '/durum?cihaz=Mac&since=0', { anahtar: t.anahtar('Mac') });
  assert.equal(eski.veri.klasorler, undefined);
});

test('/t/sec ve /t/durum: telefon hesap seçer, sunucu yuvayı önerir; görev hesap ve makineyle saklanır', async () => {
  const t = await kur();
  for (const [ad, m, h, y] of [['Mac', 'Orhan-Mac', A, 40], ['Mac-2', 'Orhan-Mac', B, 20], ['Win', 'PC1', A, 40], ['Win-2', 'PC1', B, 20]]) {
    await t.yokla(ad, `&makine=${m}`);
    await t.eklenti(ad, olcum(h, y), { klasorler: ad === 'Win' ? ['C:\\Projeler\\kurgu'] : [] });
  }
  const tel = await t.telefon();
  const sec = async q => (await tel.api('GET', `/sec?${q}`)).veri;
  assert.deepEqual(await sec('hesap=otomatik'), { kime: 'Mac-2', ad: 'Mac-2', hesap: B, hesapAd: 'Hesap 2', makine: 'Orhan-Mac', sabit: false, neden: 'en boş (%20 dolu)', nedenler: [{ k: 'secim.neden.en_bos', d: { dolu: 20 } }] });
  assert.equal((await sec('hesap=otomatik&proje=kurgu')).kime, 'Win-2');
  assert.equal((await sec('hesap=otomatik&proje=kurgu')).neden, 'en boş (%20 dolu) · dosya burada');
  assert.equal((await sec('hesap=Hesap%201&makine=PC1&sabit=1')).kime, 'Win');
  assert.equal((await sec('tur=oturum&cwd=' + encodeURIComponent('C:\\Projeler\\kurgu'))).kime, 'Win-2', 'yeni oturum: klasörü bilen makine');
  assert.match((await sec('gerekenler=photoshop')).hata || (await tel.api('GET', '/sec?gerekenler=photoshop')).veri.hata, /Bilinmeyen gereken/);
  const d = (await tel.api('GET', '/durum')).veri;
  assert.deepEqual(d.hesaplar.map(h => [h.ad, h.acik.join('+')]), [['Hesap 1', 'Orhan-Mac+PC1'], ['Hesap 2', 'Orhan-Mac+PC1'], ['Gemini', '']]);
  assert.equal(d.cihazlar.find(c => c.ad === 'Win').makine, 'PC1');
  // Görev: telefonun seçimi kime yuvasıdır; hesap ve makine yuvadan, sabit ve neden telefondan.
  const g = await tel.api('POST', '/gorev', { kimden: 'Mac', kime: 'Win-2', baslik: 'b', metin: 'm', hesap: B, sabit: 0, neden: 'en boş (%20 dolu) · dosya burada' });
  assert.equal(g.kod, 200);
  assert.deepEqual({ ...t.sql('SELECT hesap, makine, sabit, neden FROM gorevler WHERE id = ?', g.veri.id)[0] }, { hesap: B, makine: 'PC1', sabit: 0, neden: 'en boş (%20 dolu) · dosya burada' });
  // Gerekçenin kodu (nedenler) gelirse metinle birlikte saklanır; /durum ikisini ayrı verir. Bozuk kod saklanmaz.
  const nedenler = [{ k: 'secim.neden.en_bos', d: { dolu: 20 } }, { k: 'secim.neden.dosya' }];
  const gk = await tel.api('POST', '/gorev', { kimden: 'Mac', kime: 'Win-2', baslik: 'k', metin: 'm', hesap: B, neden: 'en boş (%20 dolu) · dosya burada', nedenler });
  const gb = await tel.api('POST', '/gorev', { kimden: 'Mac', kime: 'Win-2', baslik: 'z', metin: 'm', hesap: B, neden: 'en boş', nedenler: [{ k: 'hata.sunucu' }] });
  const liste = (await tel.api('GET', '/durum')).veri.gorevler;
  assert.deepEqual(liste.filter(x => [gk.veri.id, gb.veri.id].includes(x.id)).map(x => [x.baslik, x.neden, x.nedenler]).sort(),
    [['k', 'en boş (%20 dolu) · dosya burada', nedenler], ['z', 'en boş', undefined]]);
  // Makinenin görevi (MCP): seçim alanları gelmezse yuvadan doldurulur; eski istemci bozulmaz.
  const m = await t.istek('POST', '/gorev', { anahtar: t.anahtar('Mac'), govde: { kime: 'Win', baslik: 'b', metin: 'm' } });
  assert.deepEqual({ ...t.sql('SELECT hesap, makine, sabit, neden FROM gorevler WHERE id = ?', m.veri.id)[0] }, { hesap: A, makine: 'PC1', sabit: 0, neden: null });
  assert.equal(d.gorevler.length, 0);
});

test('rutin "otomatik": aynı seçim işlevi; görev hesap, makine ve gerekçeyle oluşur', async () => {
  const t = await kur();
  for (const [ad, h, y] of [['Mac', A, 70], ['Mac-2', B, 15]]) { await t.yokla(ad, '&makine=Orhan-Mac'); await t.eklenti(ad, olcum(h, y)); }
  const simdi = Date.now();
  const rutin = (id, kime) => t.env.DB.db.prepare(`INSERT INTO rutinler (id, ad, metin, zaman, saat_dilimi, kime, bildir, onay_iste, acik, imza, kaynak, sonraki, olusma, guncel)
    VALUES (?, 'Sabah', 'Özet çıkar', '{"tur":"gunluk","saat":"09:00"}', 'Europe/Istanbul', ?, 0, 0, 1, '{}', 'makine:Mac', ?, ?, ?)`).run(id, kime, simdi - 1000, simdi, simdi);
  rutin('0123456789abcdef', 'otomatik');
  rutin('fedcba9876543210', 'Mac');
  assert.equal(await rutinleriTetikle(t.env, simdi), 2);
  // Gerekçe kodlu saklanır (src/hesap.js nedenAc ile açılır).
  const { nedenAc } = await import('./src/hesap.js');
  const gorev = id => nedenAc({ ...t.sql("SELECT kime, hesap, makine, sabit, neden FROM gorevler WHERE rutin LIKE ?", `%${id}%`)[0] });
  assert.deepEqual(gorev('0123456789abcdef'), { kime: 'Mac-2', hesap: B, makine: 'Orhan-Mac', sabit: 0, neden: 'en boş (%15 dolu)', nedenler: [{ k: 'secim.neden.en_bos', d: { dolu: 15 } }] });
  assert.deepEqual(gorev('fedcba9876543210'), { kime: 'Mac', hesap: A, makine: 'Orhan-Mac', sabit: 1, neden: null });
});

test('makine anahtarıyla ad değiştirme (masaüstü Ayarlar): telefondakiyle aynı kurallar, kayda geçer', async () => {
  const t = await kur();
  await t.yokla('Mac', '&makine=Orhan-Mac');
  await t.eklenti('Mac', olcum(A, 30));
  const m = (yol, govde) => t.istek('POST', yol, { anahtar: t.anahtar('Mac'), govde });
  assert.equal((await m(`/hesap/${A}/ad`, { ad: 'Ana hesap' })).kod, 200);
  assert.equal(t.sql('SELECT ad FROM hesaplar WHERE id = ?', A)[0].ad, 'Ana hesap');
  assert.match((await m(`/hesap/${A}/ad`, { ad: 'Gemini' })).veri.hata, /başka hesapta/);
  assert.equal((await m('/makine/ad', { eski: 'Orhan-Mac', ad: 'Mac' })).kod, 200);
  assert.equal(t.sql("SELECT makine FROM cihazlar WHERE ad = 'Mac'")[0].makine, 'Mac');
  assert.deepEqual(t.sql("SELECT kim, islem FROM kayit WHERE islem IN ('hesap_ad', 'makine_ad') ORDER BY id").map(r => [r.kim, r.islem]), [['makine:Mac', 'hesap_ad'], ['makine:Mac', 'makine_ad']]);
  assert.equal((await t.istek('POST', '/makine/ad', { govde: { eski: 'Mac', ad: 'X' } })).kod, 401, 'anahtarsız olmaz');
});

test('/t/durum ve /durum: cihazlar, eklenti ve ayarlar tabloları aynı istekte tekrarlı okunmaz', async () => {
  const t = await kur();
  await t.yokla('Mac', '&makine=Orhan-Mac');
  await t.eklenti('Mac', olcum(A, 25));
  const tel = await t.telefon();
  const sorgular = [];
  const asilPrepare = t.env.DB.prepare.bind(t.env.DB);
  t.env.DB.prepare = sql => { sorgular.push(sql); return asilPrepare(sql); };
  const td = await tel.api('GET', '/durum');
  assert.equal(td.kod, 200);
  assert.equal(sorgular.filter(s => /FROM cihazlar\b/.test(s)).length, 1, '/t/durum cihazlar tablosunu yalnız 1 kez okumalı');
  assert.equal(sorgular.filter(s => /FROM eklenti\b/.test(s)).length, 1, '/t/durum eklenti tablosunu yalnız 1 kez okumalı');
  assert.equal(sorgular.filter(s => /FROM ayarlar\b/.test(s)).length, 1, '/t/durum ayarlar tablosunu yalnız 1 kez okumalı');
  sorgular.length = 0;
  const md = await t.istek('GET', '/durum?cihaz=Mac', { anahtar: t.anahtar('Mac') });
  assert.equal(md.kod, 200);
  assert.equal(sorgular.filter(s => /FROM ayarlar\b/.test(s)).length, 1, '/durum ayarlar tablosunu yalnız 1 kez okumalı');
});
