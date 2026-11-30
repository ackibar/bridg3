// Kendi sunucun: eşleşme uçları (mac-sunucu/eslesme.mjs) ve yeni cihaz tarafı (sunucu/public/yerel-eslesme.js).
// node --test mac-sunucu/eslesme.test.mjs — bellekte veritabanı, geçici dizin; ağ dinleyen deneme yalnız 127.0.0.1.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { D1, semaUygula } from './d1.mjs';
import { eslesmeKur, qrMetni, kodTemizle, IP_SINIRI, SURE_MS } from './eslesme.mjs';
import * as yeni from '../sunucu/public/yerel-eslesme.js';

const SEMA = fs.readFileSync(new URL('../sunucu/sema.sql', import.meta.url), 'utf8');
const JETON = 'y'.repeat(64);

async function kur(ek = {}) {
  const db = new D1(':memory:');
  semaUygula(db.db, SEMA);
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-es-'));
  let saat = 1_000_000;
  let sira = 0;
  const kodlar = ['482913', '111222', '333444', '555666'];
  const e = await eslesmeKur({
    db, dizin, yonetim: JETON, ad: () => 'Mac', adresler: () => ['192.168.1.20'], port: () => 47321,
    simdi: () => saat, kodUret: () => kodlar[sira++ % kodlar.length], ...ek,
  });
  return { db, dizin, e, ileri: ms => { saat += ms; } };
}

const istek = (yol, { govde, yontem = govde ? 'POST' : 'GET', jeton, koken } = {}) => new Request(`http://x${yol}`, {
  method: yontem,
  headers: { ...(govde ? { 'content-type': 'application/json' } : {}), ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(koken ? { origin: koken } : {}) },
  body: govde ? JSON.stringify(govde) : undefined,
});
const cagir = async (e, yol, sec = {}, ip = '127.0.0.1') => { const y = await e.isle(istek(yol, sec), ip); return { s: y.status, d: await y.json(), y }; };
const yonet = (e, yol, govde) => cagir(e, yol, { govde, jeton: JETON });

test('kod: 6 rakam, tek geçerli kod, QR adres + port + parmak izi taşır; dış adres boş', async () => {
  const { e } = await kur();
  const { s, d } = await yonet(e, '/yerel/kod', {});
  assert.equal(s, 200);
  assert.equal(d.kod, '482913');
  assert.equal(d.bitis, 1_000_000 + SURE_MS);
  assert.equal(d.dis_adres, '');
  const qr = yeni.qrCoz(d.qr);
  assert.deepEqual({ ...qr }, { v: 1, kod: '482913', adresler: ['192.168.1.20:47321'], parmak: e.kimlik.parmak, ad: 'Mac', dis: '' });
  // Yeni kod eskisini geçersiz kılar.
  await yonet(e, '/yerel/kod', {});
  assert.equal((await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon' } }, '192.168.1.50')).s, 403);
});

test('QR biçimi: tünel adresi d alanında; bozuk QR null; eski bridg3: daveti bu yola girmez', () => {
  const p = 'A'.repeat(43);
  const m = qrMetni({ kod: '123456', adresler: ['10.0.0.4'], port: 5000, parmak: p, ad: 'Ev', dis: 'https://ev.ornek.com' });
  assert.equal(yeni.qrCoz(m).dis, 'https://ev.ornek.com');
  assert.equal(yeni.qrCoz('bridg3:eyJzIjoiaHR0cHM6Ly94In0'), null);
  assert.equal(yeni.qrCoz(m.replace('v=1', 'v=9')), null);
  assert.equal(yeni.qrCoz(m.replace('c=123456', 'c=12')), null);
  assert.equal(kodTemizle('482 913'), '482913');
  assert.equal(kodTemizle('48291'), null);
});

test('yönetim uçları yalnız 127.0.0.1 + jetonla; başkasına 404', async () => {
  const { e } = await kur();
  assert.equal((await cagir(e, '/yerel/kod', { govde: {}, jeton: JETON }, '192.168.1.50')).s, 404);
  assert.equal((await cagir(e, '/yerel/kod', { govde: {}, jeton: 'yanlis' })).s, 404);
  assert.equal((await cagir(e, '/yerel/cihazlar', {})).s, 404);
  assert.equal(await e.isle(istek('/api/durum'), '127.0.0.1'), null, 'başka yollar Worker\'a geçer');
});

test('yanlış kod: IP başına sınır, sonra 429', async () => {
  const { e } = await kur();
  await yonet(e, '/yerel/kod', {});
  for (let i = 0; i < IP_SINIRI; i++) assert.equal((await cagir(e, '/bagla', { govde: { kod: '000000', tur: 'telefon' } }, '192.168.1.66')).s, 403);
  assert.equal((await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon' } }, '192.168.1.66')).s, 429, 'doğru kod da kilitli');
  // Başka IP doğru kodla girer.
  assert.equal((await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon' } }, '192.168.1.67')).s, 202);
});

test('süresi dolan kod geçmez', async () => {
  const { e, ileri } = await kur();
  await yonet(e, '/yerel/kod', {});
  ileri(SURE_MS + 1);
  assert.equal((await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon' } }, '192.168.1.50')).s, 403);
});

test('telefon: onaysız hiçbir anahtar yok; izin sonrası token bir kez verilir; liste ve çıkarma', async () => {
  const { e, db } = await kur();
  await yonet(e, '/yerel/kod', {});
  const b = await cagir(e, '/bagla', { govde: { kod: '482 913', tur: 'telefon', ad: 'Pixel' }, koken: 'https://localhost' }, '192.168.1.50');
  assert.equal(b.s, 202);
  assert.equal(b.y.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.equal(b.d.token, undefined);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM telefonlar').first('n')), 0, 'onaydan önce telefon kaydı yok');
  // Kod tek kullanımlık.
  assert.equal((await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon' } }, '192.168.1.51')).s, 403);
  assert.equal((await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: b.d.sir } })).d.durum, 'bekliyor');
  assert.equal((await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: 'x' } })).s, 404, 'sır olmadan durum yok');
  const bek = (await yonet(e, '/yerel/bekleyen')).d;
  assert.deepEqual(bek.map(x => [x.ad, x.tur, x.ip]), [['Pixel', 'telefon', '192.168.1.50']]);
  assert.equal((await yonet(e, '/yerel/karar', { id: b.d.id, izin: true })).s, 200);
  const t = await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: b.d.sir } });
  assert.equal(t.d.durum, 'tamam');
  assert.match(t.d.token, /^[0-9a-f]{64}$/);
  assert.equal((await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: b.d.sir } })).s, 410, 'ikinci kez verilmez');
  const tel = await db.prepare('SELECT onayli, iptal, ad FROM telefonlar WHERE id = ?').bind(t.d.id).first();
  assert.deepEqual({ ...tel }, { onayli: 1, iptal: 0, ad: 'Pixel' });
  const liste = (await yonet(e, '/yerel/cihazlar')).d;
  assert.deepEqual(liste.telefonlar.map(x => [x.ad, x.ip]), [['Pixel', '192.168.1.50']]);
  assert.equal((await yonet(e, '/yerel/kaldir', { tur: 'telefon', id: t.d.id })).s, 200);
  assert.equal((await yonet(e, '/yerel/cihazlar')).d.telefonlar.length, 0);
  assert.equal((await db.prepare('SELECT iptal FROM telefonlar WHERE id = ?').bind(t.d.id).first('iptal')), 1);
});

test('bilgisayar: ret edilen istek anahtar almaz; izinli olan makine anahtarı alır, ad çakışmaz; kendini çıkaramaz', async () => {
  const { e, db } = await kur();
  await yonet(e, '/yerel/kendim', {});
  await yonet(e, '/yerel/kod', {});
  const r = await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'bilgisayar', ad: 'Laptop' } }, '192.168.1.70');
  await yonet(e, '/yerel/karar', { id: r.d.id, izin: false });
  const rd = await cagir(e, '/bagla/durum', { govde: { id: r.d.id, sir: r.d.sir } });
  assert.deepEqual([rd.s, rd.d.durum, rd.d.anahtar], [403, 'ret', undefined]);

  await yonet(e, '/yerel/kod', {});
  const b = await cagir(e, '/bagla', { govde: { kod: '111222', tur: 'bilgisayar', ad: 'Mac' } }, '192.168.1.71');
  await yonet(e, '/yerel/karar', { id: b.d.id, izin: true });
  const t = (await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: b.d.sir } })).d;
  assert.equal(t.cihaz, 'Mac 2', 'aynı ad sayıyla ayrılır');
  assert.match(t.anahtar, /^[0-9a-f]{64}$/);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM makineler').first('n'), 2);
  const l = (await yonet(e, '/yerel/cihazlar')).d.bilgisayarlar;
  assert.deepEqual(l.map(x => [x.ad, x.bu]), [['Mac', true], ['Mac 2', false]]);
  assert.equal((await yonet(e, '/yerel/kaldir', { tur: 'bilgisayar', id: 'Mac' })).s, 409);
  assert.equal((await yonet(e, '/yerel/kaldir', { tur: 'bilgisayar', id: 'Mac 2' })).s, 200);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM makineler').first('n'), 1);
});

test('bekleyen istek 10 dk sonra düşer; geç onay işlemez', async () => {
  const { e, ileri } = await kur();
  await yonet(e, '/yerel/kod', {});
  const b = await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon' } }, '192.168.1.50');
  ileri(SURE_MS + 1);
  assert.equal((await yonet(e, '/yerel/bekleyen')).d.length, 0);
  assert.equal((await yonet(e, '/yerel/karar', { id: b.d.id, izin: true })).s, 404);
  assert.equal((await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: b.d.sir } })).d.durum, 'sure');
});

// Yeni cihaz tarafı: fetch, isle'ye yönlendirilir (ağ yok).
const sahteFetch = (e, ip = '192.168.1.50', taban = 'http://192.168.1.20:47321') => async (url, sec = {}) => {
  if (!String(url).startsWith(taban)) throw new TypeError('ulaşılamadı');
  const y = await e.isle(new Request(String(url).replace(taban, 'http://x'), { method: sec.method || 'GET', headers: sec.headers, body: sec.body }), ip);
  return y || new Response('{}', { status: 404 });
};

test('yeni cihaz: QR ile bağlanır, imza ve parmak izi doğrulanır, onaydan sonra token gelir', async () => {
  const { e } = await kur();
  const { qr } = (await yonet(e, '/yerel/kod', {})).d;
  let onay = false;
  const bekle = async () => { if (!onay) { onay = true; const [b] = await e.bekleyenler(); await e.karar({ id: b.id, izin: true }); } };
  const r = await yeni.qrIleBaglan({ qr: yeni.qrCoz(qr), tur: 'telefon', ad: 'Pixel', fetch: sahteFetch(e), bekle });
  assert.equal(r.durum, 'tamam');
  assert.equal(r.taban, 'http://192.168.1.20:47321');
  assert.equal(r.sunucu.parmak, e.kimlik.parmak);
  assert.match(r.token, /^[0-9a-f]{64}$/);
});

// Tünel: birden çok tabanı aynı sunucuya bağlayan sahte fetch (tünel adresi + yerel adres).
const cokluFetch = (e, tabanlar, ip = '192.168.1.50') => async (url, sec = {}) => {
  const taban = tabanlar.find(t => String(url).startsWith(t));
  if (!taban) throw new TypeError('ulaşılamadı');
  const y = await e.isle(new Request(String(url).replace(taban, 'http://x'), { method: sec.method || 'GET', headers: sec.headers, body: sec.body }), ip);
  return y || new Response('{}', { status: 404 });
};

test('tünel: /yerel/tunel adresi kaydeder, cihaz kayıtlarına tunel_adresi yazar, yayın çağrılır; geçersiz adres reddedilir', async () => {
  let dis = '';
  const yayin = [];
  const { e } = await kur({ disAdres: () => dis, tunelDegisti: a => { dis = a; yayin.push(a); } });
  await yonet(e, '/yerel/kod', {});
  const b = await cagir(e, '/bagla', { govde: { kod: '482913', tur: 'telefon', ad: 'Pixel' } }, '192.168.1.50');
  await yonet(e, '/yerel/karar', { id: b.d.id, izin: true });
  const t1 = await cagir(e, '/bagla/durum', { govde: { id: b.d.id, sir: b.d.sir } });
  assert.equal(t1.d.tunel_adresi, '');
  assert.equal((await yonet(e, '/yerel/tunel', { adres: 'http://duz.ornek.com' })).d.hata, 'adres_gecersiz');
  assert.deepEqual(yayin, []);
  assert.equal((await yonet(e, '/yerel/tunel', { adres: 'https://sakin-deniz.trycloudflare.com' })).s, 200);
  assert.deepEqual(yayin, ['https://sakin-deniz.trycloudflare.com']);
  const liste = (await yonet(e, '/yerel/cihazlar')).d;
  assert.equal(liste.telefonlar[0].tunel_adresi, 'https://sakin-deniz.trycloudflare.com');
  // Yönetim ucu: jetonsuz ya da dışarıdan çağrılamaz.
  assert.equal((await cagir(e, '/yerel/tunel', { govde: { adres: 'https://kotu.ornek.com' } })).s, 404);
  assert.equal((await cagir(e, '/yerel/tunel', { govde: { adres: 'https://kotu.ornek.com' }, jeton: JETON }, '192.168.1.50')).s, 404);
  assert.deepEqual(yayin, ['https://sakin-deniz.trycloudflare.com']);
  // Kod: QR tünel adresini taşır.
  const { qr } = (await yonet(e, '/yerel/kod', {})).d;
  assert.equal(yeni.qrCoz(qr).dis, 'https://sakin-deniz.trycloudflare.com');
});

test('tünel: /bagla/adres imzalı; telefon parmak iziyle doğrular, sahte sunucuyu kabul etmez', async () => {
  let dis = 'https://yeni-adres.trycloudflare.com';
  const { e } = await kur({ disAdres: () => dis });
  const f = sahteFetch(e);
  assert.equal((await cagir(e, '/bagla/adres', { govde: {} }, '192.168.1.50')).s, 400);
  const r = await yeni.adresSor({ taban: 'http://192.168.1.20:47321', parmak: e.kimlik.parmak, fetch: f });
  assert.deepEqual(r, { taban: 'http://192.168.1.20:47321', dis: 'https://yeni-adres.trycloudflare.com' });
  // Başka bir Bridg3 (farklı anahtar) aynı adreste: parmak tutmaz.
  const { e: baska } = await kur({ disAdres: () => 'https://kotu.trycloudflare.com' });
  assert.equal(await yeni.adresSor({ taban: 'http://192.168.1.20:47321', parmak: e.kimlik.parmak, fetch: sahteFetch(baska) }), null);
  // Yanıt yolda değiştirilirse (dis başka) imza tutmaz.
  const bozan = async (url, sec) => { const y = await f(url, sec); const d = await y.json(); return new Response(JSON.stringify({ ...d, dis: 'https://kotu.trycloudflare.com' }), { status: 200 }); };
  assert.equal(await yeni.adresSor({ taban: 'http://192.168.1.20:47321', parmak: e.kimlik.parmak, fetch: bozan }), null);
  // Kurtarma: bilinen yerel adres önce denenir; bulunca yeni tünel adresi döner.
  const istenen = [];
  const sayan = async (url, sec) => { istenen.push(String(url)); return f(url, sec); };
  const k = await yeni.adresKurtar({ baglanti: { parmak: e.kimlik.parmak, yerel: 'http://192.168.1.20:47321', adresler: ['192.168.1.20:47321'] }, fetch: sayan, aglar: [], paralel: 1 });
  assert.equal(k.dis, 'https://yeni-adres.trycloudflare.com');
  assert.equal(istenen[0], 'http://192.168.1.20:47321/bagla/adres');
  // Parmak izi yoksa (bizim bulut sunucusu) hiç tarama yapılmaz.
  istenen.length = 0;
  assert.equal(await yeni.adresKurtar({ baglanti: { taban: 'https://x' }, fetch: sayan }), null);
  assert.equal(istenen.length, 0);
  dis = '';
  assert.equal((await yeni.adresSor({ taban: 'http://192.168.1.20:47321', parmak: e.kimlik.parmak, fetch: f })).dis, '');
});

test('tünel: QR tünel adresi önce denenir; bağlantı kaydı tünel adresini kullanır, yerel adresi saklar', async () => {
  const dis = 'https://sakin-deniz.trycloudflare.com';
  const { e } = await kur({ disAdres: () => dis });
  const { qr } = (await yonet(e, '/yerel/kod', {})).d;
  let onay = false;
  const bekle = async () => { if (!onay) { onay = true; const [b] = await e.bekleyenler(); await e.karar({ id: b.id, izin: true }); } };
  const r = await yeni.qrIleBaglan({ qr: yeni.qrCoz(qr), tur: 'telefon', ad: 'Pixel', fetch: cokluFetch(e, ['http://192.168.1.20:47321', dis]), bekle });
  assert.equal(r.taban, dis);
  assert.equal(r.dis, dis);
  const k = yeni.baglantiKaydi(r);
  assert.equal(k.taban, dis);
  assert.equal(k.parmak, e.kimlik.parmak);
  // Tünel yoksa yerel adres kalır.
  assert.equal(yeni.baglantiKaydi({ taban: 'http://192.168.1.20:47321', sunucu: { parmak: 'p' }, dis: '' }).taban, 'http://192.168.1.20:47321');
  assert.equal(yeni.baglantiKaydi({ taban: 'http://192.168.1.20:47321', sunucu: { parmak: 'p' }, dis: 'http://duz' }).taban, 'http://192.168.1.20:47321');
});

test('yerelFetchYap: http istekleri yerel katmana gider, https olağan fetch ile', async () => {
  const yerelCagri = [], normalCagri = [];
  const yerel = { yerelHttp: async o => { yerelCagri.push(o); return { status: 200, data: { bridg3: true } }; } };
  const f = yeni.yerelFetchYap(yerel, async (u) => { normalCagri.push(u); return new Response('{}'); });
  const y = await f('http://192.168.1.20:47321/bagla', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kod: '1' }) });
  assert.equal(y.ok, true);
  assert.deepEqual(await y.json(), { bridg3: true });
  assert.deepEqual(yerelCagri[0].data, { kod: '1' });
  assert.equal(yerelCagri[0].method, 'POST');
  await f('https://x.trycloudflare.com/bagla/kimlik');
  assert.deepEqual(normalCagri, ['https://x.trycloudflare.com/bagla/kimlik']);
  // Yerel katman yoksa olağan fetch döner.
  const n = async () => {};
  assert.equal(yeni.yerelFetchYap(undefined, n), n);
});

test('yeni cihaz: QR parmak izi tutmazsa bağlanmaz; ret edilirse hata', async () => {
  const { e } = await kur();
  const { qr } = (await yonet(e, '/yerel/kod', {})).d;
  const sahte = { ...yeni.qrCoz(qr), parmak: 'B'.repeat(43) };
  await assert.rejects(yeni.qrIleBaglan({ qr: sahte, tur: 'telefon', ad: 'P', fetch: sahteFetch(e) }), { kod: 'kimlik_tutmadi' });
  await yonet(e, '/yerel/kod', {});
  const bekle = async () => { const [b] = await e.bekleyenler(); if (b) await e.karar({ id: b.id, izin: false }); };
  await assert.rejects(yeni.koddanBaglan({ kod: '111222', tur: 'bilgisayar', ad: 'L', yerel: ['192.168.1.9'], fetch: sahteFetch(e), bekle }), { kod: 'reddedildi' });
});

test('yeni cihaz: 6 rakamla yerel ağda bulur (alt ağ taraması, tercih edilen port)', async () => {
  const { e } = await kur();
  await yonet(e, '/yerel/kod', {});
  const ad = yeni.aramaAdaylari({ yerel: ['192.168.1.9'] });
  assert.equal(ad.length, 254);
  assert.ok(ad.includes('http://192.168.1.20:47321'));
  assert.equal(yeni.aramaAdaylari({}).length, 254 * yeni.YAYGIN_AGLAR.length);
  const bekle = async () => { const [b] = await e.bekleyenler(); if (b) await e.karar({ id: b.id, izin: true }); };
  const r = await yeni.koddanBaglan({ kod: '482913', tur: 'bilgisayar', ad: 'Laptop', yerel: ['192.168.1.9'], fetch: sahteFetch(e), bekle });
  assert.equal(r.cihaz, 'Laptop');
  assert.equal(r.taban, 'http://192.168.1.20:47321');
  await assert.rejects(yeni.koddanBaglan({ kod: '482913', tur: 'telefon', ad: 'x', yerel: ['10.9.9.9'], fetch: sahteFetch(e) }), { kod: 'bulunamadi' });
});

// --- Sunucu süreci: yerel_eslesme yoksa yeni yollar kapalı; varsa açık (yalnız 127.0.0.1) ---
const wsVar = fs.existsSync(new URL('./node_modules/ws', import.meta.url));

async function sunucuDene(ayar) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-es-sv-'));
  const port = await new Promise(r => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ port, ...ayar }));
  const c = spawn(process.execPath, [new URL('./sunucu.mjs', import.meta.url).pathname], { env: { ...process.env, KOPRU_SUNUCU_DIZIN: dizin }, stdio: 'ignore' });
  try {
    const taban = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i++) { try { await fetch(`${taban}/`); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
    return {
      kimlik: await fetch(`${taban}/bagla/kimlik`).then(y => y.status),
      kod: await fetch(`${taban}/yerel/kod`, { method: 'POST', headers: { authorization: `Bearer ${JETON}` } }).then(async y => [y.status, (await y.json()).kod]),
      // Tünelden gelen istek (127.0.0.1'den ama cf-connecting-ip başlıklı) yerel yönetim ucuna giremez.
      tuneldenKod: await fetch(`${taban}/yerel/kod`, { method: 'POST', headers: { authorization: `Bearer ${JETON}`, 'cf-connecting-ip': '203.0.113.9' } }).then(y => y.status),
      tuneldenTunel: await fetch(`${taban}/yerel/tunel`, { method: 'POST', headers: { authorization: `Bearer ${JETON}`, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ adres: 'https://kotu.ornek.com' }) }).then(y => y.status),
      dosyalar: fs.readdirSync(dizin),
    };
  } finally { c.kill(); }
}

test('sunucu: yerel_eslesme ayarı yoksa /bagla ve /yerel yok, kimlik dosyası üretilmez (canlı davranış aynı)', { skip: !wsVar && 'mac-sunucu/node_modules yok' }, async () => {
  const r = await sunucuDene({ yonetim_jetonu: JETON });
  assert.notEqual(r.kimlik, 200);
  assert.notEqual(r.kod[0], 200);
  assert.ok(!r.dosyalar.includes('kimlik.json'));
});

test('sunucu: yerel_eslesme açıkken uçlar çalışır', { skip: !wsVar && 'mac-sunucu/node_modules yok' }, async () => {
  const r = await sunucuDene({ yonetim_jetonu: JETON, yerel_eslesme: true, dinle: '127.0.0.1' });
  assert.equal(r.kimlik, 200);
  assert.equal(r.kod[0], 200);
  assert.match(r.kod[1], /^\d{6}$/);
  assert.notEqual(r.tuneldenKod, 200);
  assert.notEqual(r.tuneldenTunel, 200);
  assert.ok(r.dosyalar.includes('kimlik.json'));
});
