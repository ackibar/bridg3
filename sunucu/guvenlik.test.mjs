// Güvenlik incelemesi (guvenlik-2): sunucuda doğrudan tüketilen imzalı niyetlerin tekrarı, canlı yayının içeriksizliği,
// sahip sütununun yazımı ve görevin iki kez başlatılamaması. node --test sunucu/guvenlik.test.mjs
// Worker kodu geçici SQLite ile Node'da çalışır (kullanici-ortam.mjs); ağ yok, gerçek sunucuya yazılmaz.

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

// Bir telefon; Mac ve PC1 (Windows makinesi) makineleri.
async function kur() {
  const t = await kullaniciOrtami();
  const yerel = await t.telefon('Telefon', 'yerel');
  const mac = t.makine('Mac', { guvenilen: [yerel] }), win = t.makine('PC1', { guvenilen: [yerel] });
  await mac.yokla();
  await win.yokla();
  return { t, yerel, mac, win };
}

const MAC64 = 'ab'.repeat(32);
const rutinKaydi = (ek = {}) => ({ ad: 'Sabah', metin: 'Özet çıkar', zaman: { tur: 'gunluk', saat: '09:00' }, saat_dilimi: 'Europe/Istanbul', kime: 'Mac', imza: { tur: 'ekip', mac: MAC64 }, ...ek });

test('imzalı niyet sunucuda bir kez: cihazı at ve rutin çalıştır tekrarı reddedilir; rutin silme imza ister', async () => {
  const { t, yerel, mac } = await kur();
  try {
    // Cihazı at (telefon): ikinci telefonunu atar; aynı niyet ikinci kez 409.
    const ikinci = await t.telefon('Orhan tableti', 'yerel');
    const at = { imzali: await yerel.imzala({ tur: 'cihaz_at', hedef_telefon: ikinci.id }) };
    assert.equal((await yerel.api('POST', '/cihaz-at', at)).kod, 200);
    const tekrar = await yerel.api('POST', '/cihaz-at', at);
    assert.deepEqual([tekrar.kod, tekrar.veri.kod], [409, 'niyet_kullanildi']);
    // Rutin: Mac'te Orhan'ın rutini; telefondan "şimdi çalıştır" bir kez geçer.
    const { id } = await mac.gonder('/rutin', rutinKaydi());
    const calistir = { imzali: await yerel.imzala({ tur: 'rutin', islem: 'calistir', rutin: id }) };
    assert.equal((await yerel.api('POST', `/rutin/${id}/calistir`, calistir)).kod, 200);
    const r2 = await yerel.api('POST', `/rutin/${id}/calistir`, calistir);
    assert.deepEqual([r2.kod, r2.veri.kod], [409, 'niyet_kullanildi']);
    assert.equal(t.sql("SELECT COUNT(*) AS n FROM gorevler WHERE rutin IS NOT NULL")[0].n, 1);
    // Silme: imzasız istek (imza anahtarı olan telefondan) reddedilir; imza anahtarı olmayan telefon da silemez.
    assert.equal((await yerel.api('POST', `/rutin/${id}/sil`, {})).kod, 400);
    t.ekle('UPDATE telefonlar SET imza_acik = NULL WHERE id = ?', yerel.id);
    const s = await yerel.api('POST', `/rutin/${id}/sil`, {});
    assert.deepEqual([s.kod, s.veri.kod], [400, 'rutin_imza']);
    assert.equal(t.sql('SELECT COUNT(*) AS n FROM rutinler WHERE id = ?', id)[0].n, 1);
  } finally { t.kapat(); }
});

test('canlı yayın: Orhan\'ın görev ve oturum haberinde başlık, metin, rapor ya da oturum içeriği yok (herkese giden yalnız "değişti")', async () => {
  const { t, yerel, mac } = await kur();
  try {
    t.yayin.temizle();
    const id = (await yerel.api('POST', '/gorev', { kimden: 'Mac', kime: 'PC1', baslik: 'GIZLI-BASLIK', metin: 'GIZLI-METIN' })).veri.id;
    await t.istek('POST', `/gorev/${id}`, { anahtar: mac.anahtar, govde: { durum: 'basladi', rapor: 'GIZLI-RAPOR' } });
    const oturum = 'a'.repeat(8) + '-0000-4000-8000-' + 'b'.repeat(12);
    await mac.gonder('/olay', { oturum, olay: 'bitti', metin: 'GIZLI-OTURUM', baslik: 'GIZLI-OBASLIK', cwd: '/GIZLI-KLASOR' });
    const kaynaklar = t.yayin.yayinlar.map(y => y.veri.kaynak);
    assert.ok(kaynaklar.includes('gorev') && kaynaklar.includes('oturum'), JSON.stringify(kaynaklar));
    assert.ok(t.yayin.yayinlar.every(y => y.etiketler == null), 'görev/oturum haberi hedefsiz (herkese) gider; içeriksiz olmalı');
    for (const y of t.yayin.yayinlar) {
      assert.ok(!/GIZLI/.test(JSON.stringify(y.veri)), JSON.stringify(y.veri));
      assert.deepEqual(Object.keys(y.veri).filter(k => !['tur', 'yol', 'zaman', 'kaynak', 'id', 'cihaz', 'kim'].includes(k)), []);
    }
  } finally { t.kapat(); }
});

// --- guvenlik-sunucu: makinenin "?kullanici=" ile başkası olması, kullanıcısı belli olmayan makine, boş sahip ---

test('B8: görev, rutin, oturum ve dosya yazan her INSERT kullanici sütununu yazar; boş sahip yazılmaz', async () => {
  const fs = await import('node:fs'), path = await import('node:path');
  const kok = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'src');
  let n = 0;
  for (const ad of fs.readdirSync(kok).filter(x => x.endsWith('.js'))) {
    const s = fs.readFileSync(path.join(kok, ad), 'utf8');
    for (const m of s.matchAll(/INSERT INTO (gorevler|rutinler|oturumlar|dosyalar) \(([^)]*)\)/g)) {
      n++;
      assert.ok(m[2].split(',').map(x => x.trim()).includes('kullanici'), `${ad}: INSERT INTO ${m[1]} kullanici yazmıyor`);
    }
  }
  assert.ok(n >= 10, `beklenenden az INSERT bulundu (${n})`);
  const { sahipZorunlu } = await import('./src/ortak.js');
  for (const bos of [null, undefined, '', 'Orhan', ' yerel']) assert.throws(() => sahipZorunlu(bos));
  assert.equal(sahipZorunlu('yerel'), 'yerel');
});

test('görev iki kez başlatılamaz: "basladi" yalnız bekleyenden; başlamışta yalnız raporlu yeniden yazım geçer', async () => {
  const { t, yerel, win } = await kur();
  try {
    const id = (await yerel.api('POST', '/gorev', { kimden: 'Mac', kime: 'PC1', baslik: 'b', metin: 'm' })).veri.id;
    const bas = govde => t.istek('POST', `/gorev/${id}`, { anahtar: win.anahtar, govde: { durum: 'basladi', ...govde } });
    assert.equal((await bas({})).kod, 200);
    assert.equal((await bas({})).kod, 409, 'ikinci başlatıcı (masaüstü/eklenti) reddedilir');
    assert.equal((await bas({ rapor: 'sürdürülüyor' })).kod, 200, 'servisin raporlu sürdürmesi geçer');
  } finally { t.kapat(); }
});

// R2 yerine bellek (yalnız bu deneme).
const sahteR2 = () => {
  const m = new Map();
  return { put: async (k, v) => { m.set(k, Buffer.from(await new Response(v).arrayBuffer())); }, get: async k => (m.has(k) ? { body: m.get(k), size: m.get(k).length } : null), delete: async k => { m.delete(k); } };
};

test('POST /telefon/:id/iptal: tek hesapta her makine telefonu iptal edebilir; tekrar iptal 404 döner', async () => {
  const { t, mac, win } = await kur();
  try {
    const tel1 = await t.telefon('Telefon 1', 'yerel');
    const tel2 = await t.telefon('Telefon 2', 'yerel');
    assert.equal((await t.istek('POST', `/telefon/${tel1.id}/iptal`, { anahtar: win.anahtar, govde: { cihaz: 'PC1' } })).kod, 200);
    assert.equal(t.sql('SELECT iptal FROM telefonlar WHERE id = ?', tel1.id)[0].iptal, 1);
    assert.equal((await t.istek('POST', `/telefon/${tel1.id}/iptal`, { anahtar: win.anahtar, govde: { cihaz: 'PC1' } })).kod, 404);
    assert.equal((await t.istek('POST', `/telefon/${tel2.id}/iptal`, { anahtar: mac.anahtar, govde: { cihaz: 'Mac' } })).kod, 200);
    assert.equal(t.sql('SELECT iptal FROM telefonlar WHERE id = ?', tel2.id)[0].iptal, 1);
  } finally { t.kapat(); }
});

test('POST /makine/katil: hatalı davet kodu denemeleri hız sınırına (5 deneme / 10 dk → 429) takılır', async () => {
  const { t } = await kur();
  try {
    for (let i = 0; i < 5; i++) {
      const r = await t.istek('POST', '/makine/katil', { govde: { kod: 'ABCDEF234567' } });
      assert.equal(r.kod, 403);
    }
    const engelli = await t.istek('POST', '/makine/katil', { govde: { kod: 'ABCDEF234567' } });
    assert.equal(engelli.kod, 429);
    assert.equal(t.sql("SELECT COUNT(*) AS n FROM kayit WHERE islem = 'davet_hata'")[0].n, 5);
  } finally { t.kapat(); }
});

test('ekIndir, dosyaIndir ve desifre: geçersiz kimlik R2\'ye gitmez, indirmelerde güvenlik başlıkları var, AI hatası yol sızdırmaz', async () => {
  const { t, yerel, mac } = await kur();
  let r2Okuma = 0;
  const taban = sahteR2();
  t.env.DOSYA = { ...taban, get: async k => { r2Okuma++; return taban.get(k); } };
  try {
    // Geçersiz kimlik biçimi R2'ye hiç gitmeden 404 döner.
    assert.equal((await t.istek('GET', '/ek/gecersiz-kimlik!', { anahtar: mac.anahtar })).kod, 404);
    assert.equal((await t.istek('GET', '/dosya/gecersiz-kimlik!', { anahtar: mac.anahtar })).kod, 404);
    assert.equal(r2Okuma, 0);
    // Geçerli ek indirmede güvenlik başlıkları döner.
    const ekId = '0123456789abcdef';
    await t.env.DOSYA.put(`ek/${ekId}`, 'merhaba');
    const { default: worker } = await import('./src/index.js');
    const ekYanit = await worker.fetch(new Request(`http://kopru.deneme/ek/${ekId}`, {
      headers: { authorization: `Bearer ${mac.anahtar}` },
    }), t.env, { waitUntil() {} });
    assert.equal(ekYanit.status, 200);
    assert.equal(ekYanit.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(ekYanit.headers.get('cache-control'), 'no-store');
    // Deşifre hatasında yerel dosya yolu ve çok satırlı yığın sızmaz.
    t.env.AI = { run: async () => { throw new Error('whisper failed: /Users/kullanici/.cache/ggml.bin not found\nstack line 2'); } };
    const sesYanit = await worker.fetch(new Request('http://kopru.deneme/t/desifre', {
      method: 'POST',
      headers: { authorization: `Bearer ${yerel.token}`, 'content-type': 'audio/webm', 'content-length': '4' },
      body: new Uint8Array([1, 2, 3, 4]),
      duplex: 'half',
    }), t.env, { waitUntil() {} });
    assert.equal(sesYanit.status, 502);
    const sesVeri = await sesYanit.json();
    assert.ok(!sesVeri.hata.includes('/Users/kullanici'), sesVeri.hata);
    assert.ok(!sesVeri.hata.includes('stack line 2'), sesVeri.hata);
  } finally { t.kapat(); }
});

test('temizle cron: süresi dolmuş meydanlar, makine davetleri ve eski devam kayıtları silinir', async () => {
  const { t } = await kur();
  t.env.DOSYA = { ...sahteR2(), list: async () => ({ objects: [] }) };
  try {
    const simdi = Date.now(), eski = simdi - 10 * 24 * 3600 * 1000;
    t.ekle("INSERT INTO meydanlar (deger, telefon, tur, bitis) VALUES ('m-eski', 't1', 'onay', ?), ('m-yeni', 't1', 'onay', ?)", simdi - 1000, simdi + 60000);
    t.ekle("INSERT INTO makine_davetleri (ozet, cihazlar, olusturan, bitis) VALUES ('d-eski', '[\"X\"]', 'Mac', ?), ('d-yeni', '[\"Y\"]', 'Mac', ?)", simdi - 1000, simdi + 60000);
    t.ekle("INSERT INTO devam_kayit (oturum, kullanici, cihaz, bitti, zaman) VALUES ('k-eski', 'yerel', 'Mac', 1, ?), ('k-aktif', 'yerel', 'Mac', 0, ?)", eski, simdi);
    const { default: worker } = await import('./src/index.js');
    const bekleyenler = [];
    await worker.scheduled({ cron: '17 3 * * *' }, t.env, { waitUntil: p => bekleyenler.push(p) });
    await Promise.all(bekleyenler);
    assert.deepEqual(t.sql('SELECT deger FROM meydanlar').map(r => r.deger), ['m-yeni']);
    assert.deepEqual(t.sql('SELECT ozet FROM makine_davetleri').map(r => r.ozet), ['d-yeni']);
    assert.deepEqual(t.sql('SELECT oturum FROM devam_kayit').map(r => r.oturum), ['k-aktif']);
  } finally { t.kapat(); }
});
