// Dil (goc-031): telefonun dili kalıcıdır (POST /t/dil → /t/ben), bildirimler o telefonun dilinde gider (iki telefon,
// biri İngilizce), aynı telefondaki öbür kullanıcının "Sema · …" öneki de; hata yanıtı kod ve Türkçe metin taşır.
// Gerçek sunucuya yazılmaz, push gönderilmez (kullanici-ortam.mjs). node --test sunucu/dil.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';
import { metinCoz } from './src/push.js';

test('dil seçimi kalıcı: /t/dil yazar, /t/ben döner; geçersiz dil 400 (kod ve Türkçe metin); parmak izi istemez', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const yerel = await t.telefon('Orhan telefonu', 'yerel', { abone: false });
    assert.equal((await yerel.api('GET', '/ben')).veri.dil, null);
    assert.deepEqual((await yerel.api('POST', '/dil', { dil: 'en' })).veri, { ok: true, dil: 'en' });
    assert.equal((await yerel.api('GET', '/ben')).veri.dil, 'en');
    assert.deepEqual(t.sql("SELECT dil FROM telefonlar WHERE ad = 'Orhan telefonu'").map(r => r.dil), ['en']);
    assert.ok(t.sql("SELECT islem FROM kayit WHERE islem = 'dil'").length);
    const r = await yerel.api('POST', '/dil', { dil: 'de' });
    assert.equal(r.kod, 400);
    assert.deepEqual(r.veri, { hata: 'dil geçersiz', kod: 'dil_gecersiz' });
    assert.equal((await yerel.api('GET', '/ben')).veri.dil, 'en');
    // Parmak izi kilidi olan telefonda da dil yazılır (zararsız); öbür ayarlar onay ister.
    t.ekle("UPDATE telefonlar SET kilit_id = 'kilit' WHERE ad = 'Orhan telefonu'");
    assert.equal((await yerel.api('POST', '/dil', { dil: 'tr' })).kod, 200);
    const reddi = await yerel.api('POST', '/otomatik', { acik: true });
    assert.equal(reddi.kod, 403);
    assert.deepEqual(reddi.veri, { hata: 'Parmak izi doğrulaması gerekli', kod: 'parmak_izi_gerekli', onayGerekli: true });
    assert.equal((await yerel.api('GET', '/ben')).veri.dil, 'tr');
  } finally { t.kapat(); }
});

test('hata yanıtı: kod telefonda çevrilir, "hata" alanı makineler için Türkçe kalır; değişkenler d ile gelir', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const yerel = await t.telefon('Orhan telefonu', 'yerel', { abone: false });
    assert.deepEqual((await yerel.api('GET', '/oturum/yok-boyle')).veri, { hata: 'oturum yok', kod: 'oturum_yok' });
  } finally { t.kapat(); }
});

test('bildirim telefonun dilinde: aynı olay Türkçe telefona Türkçe, İngilizce telefona İngilizce (emojisiz) gider', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const tr = await t.telefon('Orhan telefonu', 'yerel'), en = await t.telefon('Orhan tablet', 'yerel');
    assert.equal((await en.api('POST', '/dil', { dil: 'en' })).kod, 200);
    const mac = t.makine('Mac', { guvenilen: [tr, en] });
    await mac.yokla();
    await mac.gonder('/olay', { oturum: 'o1', olay: 'basladi', cwd: '/ev/proje', zaman: Date.now() });
    t.bildirimAl();
    // İzin isteği (tek satır) ve çok satırlı komut.
    await mac.gonder('/izin', { oturum: 'o1', arac: 'Bash', ozet: 'npm test', cwd: '/ev/proje' });
    await mac.gonder('/izin', { oturum: 'o1', arac: 'Bash', ozet: 'git add .\ngit commit\ngit push', cwd: '/ev/proje' });
    const izin = Object.groupBy(t.bildirimAl().filter(b => b.veri.tur === 'izin'), b => b.kime);
    assert.deepEqual(izin['Orhan telefonu'].map(b => [b.veri.baslik, b.veri.govde]), [['proje', 'İzin: npm test'], ['proje', 'İzin: git add . (+2 satır)']]);
    assert.deepEqual(izin['Orhan tablet'].map(b => [b.veri.baslik, b.veri.govde]), [['proje', 'Permission: npm test'], ['proje', 'Permission: git add . (+2 lines)']]);
    // Tur bitti (metinsiz): varsayılan gövde dile göre. Tur kullanıcının istemiyle açılır (bildirim-kural.js kullaniciTuruMu).
    await mac.gonder('/olay', { oturum: 'o1', olay: 'istem', metin: 'testleri çalıştır', zaman: Date.now() });
    await mac.gonder('/olay', { oturum: 'o1', olay: 'bitti', zaman: Date.now(), bekleyecek: true });
    const yanit = Object.fromEntries(t.bildirimAl().filter(b => b.veri.tur === 'yanit').map(b => [b.kime, [b.veri.baslik, b.veri.govde]]));
    assert.deepEqual(yanit, { 'Orhan telefonu': ['proje', ''], 'Orhan tablet': ['proje', ''] });
    // Acil durdurma (güvenlik, herkese): iç içe anahtar (nereden) de çözülür.
    assert.equal((await tr.api('POST', '/acil', {})).kod, 200);
    const acil = Object.fromEntries(t.bildirimAl().map(b => [b.kime, [b.veri.baslik, b.veri.govde]]));
    assert.deepEqual(acil['Orhan telefonu'], ['Acil durdurma açıldı', '"Orhan telefonu" telefonundan. Bütün işler durdu; kaldırmak yalnız makineden: kopru acil-kapat']);
    assert.deepEqual(acil['Orhan tablet'], ['Emergency stop turned on', 'From phone “Orhan telefonu”. All work stopped. Only a machine can turn it off: kopru acil-kapat']);
    // Test bildirimi.
    await en.api('POST', '/test', {});
    assert.deepEqual(t.bildirimAl().map(b => [b.kime, b.veri.baslik, b.veri.govde]).sort(),
      [['Orhan tablet', 'Bridg3', 'Notifications are working.'], ['Orhan telefonu', 'Köprü', 'Bildirimler çalışıyor.']]);
  } finally { t.kapat(); }
});

test('metinCoz: düz metin olduğu gibi; anahtar, iç içe anahtar, dile göre değer ve parça listesi çözülür', () => {
  assert.equal(metinCoz('en', 'Claude: merhaba'), 'Claude: merhaba');
  assert.equal(metinCoz('en', { k: 'push.at.baslik', d: { ad: 'Win' } }), 'Win revoked');
  assert.equal(metinCoz('tr', { k: 'push.baglanti.baslik', d: { makine: 'PC1', hedef: { tr: "Mac'e", en: 'Mac' }, hizmet: 'SSH', saat: '14:32' } }), "PC1 Mac'e SSH ile bağlandı · 14:32");
  assert.equal(metinCoz('en', { k: 'push.baglanti.baslik', d: { makine: { k: 'push.baglanti.bilinmeyen' }, hedef: { tr: "Mac'e", en: 'Mac' }, hizmet: 'SSH', saat: '14:32' } }), 'Someone unknown connected to Mac via SSH · 14:32');
  const ozet = [{ k: 'ozet.calisma', d: { oturum: { k: 'ozet.oturum', d: { n: 1 } }, mesaj: { k: 'ozet.mesaj', d: { n: 3 } } } }, '\n', '• kopru · Dil'];
  assert.equal(metinCoz('en', ozet), '3 messages in 1 session.\n• kopru · Dil');
  assert.equal(metinCoz('tr', ozet), '1 oturumda 3 mesaj.\n• kopru · Dil');
});

test('kodlu neden iç içe (imza hatasının kodu): saklanır, açılır, bildirim iki dilde; çok derin ve yabancı kod saklanmaz', async () => {
  const { kodluSakla, kodluAc, kodluGecerli } = await import('./src/ortak.js');
  const kod = { k: 'neden.imza_dogrulanamadi_mac', d: { hata: { k: 'neden.niyet_guvenilmeyen' } } };
  assert.deepEqual(kodluAc(kodluSakla(null, kod)), { metin: 'İmza doğrulanamadı (niyet güvenilen bir telefondan değil). Telefon Mac\'te "kopru telefon-guven" ile onaylı mı?', kod });
  assert.equal(metinCoz('en', kod), 'The signature couldn’t be verified (the intent isn’t from a trusted phone). Is the phone approved on the Mac with “kopru telefon-guven”?');
  const at = { k: 'neden.cihaz_atildi_bekleyen', d: { ssh: { k: 'neden.cihaz_at_cikan', d: { n: 1 } }, liste: 'RustDesk' } };
  assert.equal(kodluAc(kodluSakla(null, at)).metin, '1 SSH anahtar satırı çıkarıldı; RustDesk kapatıldı; RustDesk kapatılamadı (yeniden deneniyor).');
  assert.equal(metinCoz('en', at), 'Removed 1 SSH key line; RustDesk closed; couldn’t close RustDesk (retrying).');
  let derin = { k: 'neden.imzasiz' };
  for (let i = 0; i < 3; i++) derin = { k: 'neden.ard_arda', d: { a: derin, b: 'x' } };
  assert.equal(kodluGecerli(derin), true, 'üç kat');
  assert.equal(kodluGecerli({ k: 'neden.ard_arda', d: { a: derin, b: 'x' } }), false, 'dört kat');
  assert.equal(kodluGecerli({ k: 'neden.ard_arda', d: { a: { k: 'hata.sunucu' }, b: 'x' } }), false);
  assert.equal(kodluSakla('düz', { k: 'push.uyari.onbellek_soguktu' }), 'düz');
});
