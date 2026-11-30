// Sunucu kütüphane uçları: node --test sunucu/kutuphane.test.mjs
// D1 yerine Node'un SQLite'ı (mac-sunucu/d1.mjs), bellekte; "cloudflare:workers" Mac sunucusundaki kabukla karşılanır.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SHIM = new URL('../mac-sunucu/cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { kutuphaneYonlendir } = await import('./src/kutuphane.js');

function ortam() {
  const DB = new D1(':memory:');
  DB.db.exec(fs.readFileSync(new URL('./sema.sql', import.meta.url), 'utf8'));
  const env = { DB };
  const cagir = async (kim, y, yol, govde = {}) => {
    const url = new URL(`https://x${yol}`);
    const r = await kutuphaneYonlendir(env, kim, y, url.pathname.split('/').filter(Boolean), async () => govde, url);
    return { kod: r.status, veri: await r.json() };
  };
  const ekle = (id, kategori, ad, icerik) => DB.prepare('INSERT INTO kutuphane (id, kategori, ad, icerik, imza, kaynak, guncel) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, kategori, ad, icerik, '{}', 'makine:Mac', 1000).run();
  return { env, cagir, ekle };
}

test('q araması: ad, kategori ve içerikte; ad eşleşmesi önce; içerikten parça döner', async () => {
  const t = ortam();
  await t.ekle('a000000000000001', 'Hafıza', 'cihaz-koprusu/MEMORY', 'Köprü notları. Tailscale geçişi yapıldı.');
  await t.ekle('a000000000000002', 'Planlar', 'tailscale-plani', 'Plan metni');
  await t.ekle('a000000000000003', 'Skill\'ler', 'reels-edit', 'Kurgu kuralları');
  await t.ekle('a000000000000004', 'Tailscale Notları', 'genel', 'x');
  const { kod, veri } = await t.cagir('telefon:t1', 'GET', '/kutuphane?q=tailscale');
  assert.equal(kod, 200);
  assert.deepEqual(veri.map(k => k.id), ['a000000000000002', 'a000000000000001', 'a000000000000004']);
  assert.match(veri.find(k => k.id === 'a000000000000001').eslesme, /Tailscale geçişi/);
  assert.equal(veri[0].icerik, undefined); // içeriğin tamamı dönmez
  assert.equal(typeof veri[0].boyut, 'number');
});

test('q araması: makine ucunda da çalışır; % ve _ joker sayılmaz; en çok 50 sonuç', async () => {
  const t = ortam();
  for (let i = 0; i < 60; i++) await t.ekle(`b${String(i).padStart(15, '0')}`, 'Notlar', `not-${i}`, i === 7 ? 'yüzde %50 indirim' : 'sıradan içerik');
  assert.equal((await t.cagir('makine:Mac', 'GET', '/kutuphane?q=not-')).veri.length, 50);
  assert.deepEqual((await t.cagir('makine:Mac', 'GET', `/kutuphane?q=${encodeURIComponent('%50')}`)).veri.map(k => k.ad), ['not-7']);
  assert.deepEqual((await t.cagir('makine:Mac', 'GET', '/kutuphane?q=not_1')).veri, []);
  // q boşsa bütün liste (eski davranış).
  assert.equal((await t.cagir('makine:Mac', 'GET', '/kutuphane?q=%20')).veri.length, 60);
});

test('özet ve eşitleme damgası: parçalı kayıt tek belge; damgayı yalnız makine yazar', async () => {
  const t = ortam();
  await t.ekle('c000000000000001', 'Proje', 'Esaslar (1/3)', 'a');
  await t.ekle('c000000000000002', 'Proje', 'Esaslar (2/3)', 'b');
  await t.ekle('c000000000000003', 'Proje', 'Esaslar (3/3)', 'c');
  await t.ekle('c000000000000004', 'Proje', 'Rehber', 'd');
  await t.ekle('c000000000000005', 'Hafıza', 'ev/MEMORY', 'e');
  let o = (await t.cagir('telefon:t1', 'GET', '/kutuphane/ozet')).veri;
  assert.equal(o.belge, 3);
  assert.equal(o.kayit, 5);
  assert.deepEqual(o.kategoriler.map(k => [k.kategori, k.sayi]), [['Hafıza', 1], ['Proje', 2]]);
  assert.equal(o.esitlendi, null);
  assert.equal((await t.cagir('telefon:t1', 'POST', '/kutuphane/esitlendi')).kod, 403);
  const once = Date.now();
  assert.equal((await t.cagir('makine:Mac', 'POST', '/kutuphane/esitlendi')).kod, 200);
  o = (await t.cagir('telefon:t1', 'GET', '/kutuphane/ozet')).veri;
  assert.ok(o.esitlendi >= once);
});

const { katla, araMetni } = await import('./public/katla.js');

test('katlama: ı/İ/I→i, ş ğ ç ö ü â î û düzleşir, küçülür; uzunluk korunur', () => {
  assert.equal(katla('Kapanış'), 'kapanis');
  assert.equal(katla('İSTANBUL'), 'istanbul');
  assert.equal(katla('ISTANBUL'), 'istanbul');
  assert.equal(katla('ŞĞÇÖÜ şğçöü Âlî Ûmran'), 'sgcou sgcou ali umran');
  assert.equal(katla(null), '');
  for (const s of ['İstanbul’da Işık', 'Straße ẞ 😀 Ǆ', 'Kapanış — Ölçü']) assert.equal(katla(s).length, s.length, s);
  assert.equal(araMetni({ ad: 'Ad', kategori: 'Kat', icerik: 'İç' }), 'ad\nkat\nic');
});

const yaz = (t, kim, kategori, ad, icerik) => t.cagir(kim, 'POST', '/kutuphane', { kategori, ad, icerik, imza: { tur: 'ekip', mac: 'x' } });

test('Türkçe arama: "kapanis" Kapanış\'ı, "ISTANBUL" İstanbul\'u bulur; adda eşleşen önce; parça doğru yerden', async () => {
  const t = ortam();
  const a = (await yaz(t, 'makine:Mac', 'Kurallar', 'Kapanış kontrolü', 'Gün sonu adımları.')).veri.id;
  const b = (await yaz(t, 'telefon:t1', 'Notlar', 'gezi', 'Uzun bir giriş cümlesi burada duruyor ve sonra İstanbul’da çekim günü planlanıyor.')).veri.id;
  const c = (await yaz(t, 'makine:Mac', 'Şablonlar', 'rapor', 'Haftalık KAPANIŞ raporu.')).veri.id;
  let r = (await t.cagir('telefon:t1', 'GET', '/kutuphane?q=kapanis')).veri;
  assert.deepEqual(r.map(k => k.id), [a, c]);
  assert.match(r[1].eslesme, /KAPANIŞ raporu/);
  r = (await t.cagir('makine:Mac', 'GET', '/kutuphane?q=ISTANBUL')).veri;
  assert.deepEqual(r.map(k => k.id), [b]);
  assert.ok(r[0].eslesme.includes('İstanbul’da çekim'), r[0].eslesme);
  // Kategoride de katlanır; aranan Türkçe harfle yazılsa da bulunur.
  assert.deepEqual((await t.cagir('telefon:t1', 'GET', '/kutuphane?q=sablon')).veri.map(k => k.id), [c]);
  assert.deepEqual((await t.cagir('telefon:t1', 'GET', '/kutuphane?q=KAPANIŞ')).veri.map(k => k.id), [a, c]);
  // Güncellenen kaydın ara'sı da yenilenir.
  await t.cagir('makine:Mac', 'POST', '/kutuphane', { id: c, kategori: 'Şablonlar', ad: 'rapor', icerik: 'Aylık özet.', imza: {} });
  assert.deepEqual((await t.cagir('telefon:t1', 'GET', '/kutuphane?q=kapanis')).veri.map(k => k.id), [a]);
  assert.deepEqual((await t.cagir('telefon:t1', 'GET', '/kutuphane?q=OZET')).veri.map(k => k.id), [c]);
});

test('göçten önceki kayıtlar: ara boşken eski arama sürer; ara-doldur (yalnız makine) parça parça doldurur', async () => {
  const t = ortam();
  for (let i = 0; i < 60; i++) await t.ekle(`d${String(i).padStart(15, '0')}`, 'Notlar', `not-${i}`, i === 3 ? 'Kapanış günü' : 'x');
  // Doldurulmadan: ASCII katlama sürer, Türkçe katlama yok.
  assert.deepEqual((await t.cagir('telefon:t1', 'GET', '/kutuphane?q=NOT-59')).veri.map(k => k.ad), ['not-59']);
  assert.deepEqual((await t.cagir('telefon:t1', 'GET', '/kutuphane?q=kapanis')).veri, []);
  assert.equal((await t.cagir('telefon:t1', 'POST', '/kutuphane/ara-doldur')).kod, 403);
  assert.deepEqual((await t.cagir('makine:Mac', 'POST', '/kutuphane/ara-doldur')).veri, { dolduruldu: 50, kalan: 10 });
  assert.deepEqual((await t.cagir('makine:Mac', 'POST', '/kutuphane/ara-doldur')).veri, { dolduruldu: 10, kalan: 0 });
  assert.deepEqual((await t.cagir('makine:Mac', 'POST', '/kutuphane/ara-doldur')).veri, { dolduruldu: 0, kalan: 0 });
  const r = (await t.cagir('telefon:t1', 'GET', '/kutuphane?q=kapanis')).veri;
  assert.deepEqual(r.map(k => k.ad), ['not-3']);
  assert.match(r[0].eslesme, /^Kapanış günü/);
});
