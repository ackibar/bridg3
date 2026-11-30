#!/usr/bin/env node
// Köprü sunucusu Mac'te: Cloudflare Worker kodu (../sunucu/src) değiştirilmeden Node'da çalışır.
// D1 → yerel SQLite, R2 → disk, Durable Object yayını → ws, Workers AI → yerel Whisper.
// Yalnız 127.0.0.1'i dinler; telefon Tailscale (tailscale serve) üzerinden HTTPS ile gelir,
// internete açık hiçbir kapı yoktur. Bildirimler Mac'ten doğrudan push servisine gider.
// Kullanım: node sunucu.mjs   (ayar: ~/.cihaz-koprusu-sunucu/ayar.json, bkz. kur.mjs)
// Kendi sunucun modu (ayar.yerel_eslesme, yalnız masaüstü uygulaması yazar, bkz. masaustu/ana/yerel-sunucu.js): yerel ağı da
// dinler (ayar.dinle), cihaz eşleşmesi uçları (eslesme.mjs: /bagla, /yerel/*) açılır. Bu ayar yoksa davranış aynıdır.

import { registerHooks, createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { D1, semaUygula } from './d1.mjs';
import { R2 } from './r2.mjs';
import { yerelAI } from './ai.mjs';

process.umask(0o077);
const SHIM = new URL('./cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b) });

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const KAYNAK = path.join(BURASI, '..', 'sunucu');
// Klasör adları ve varsayılan port ortak/kimlik.cjs'ten (bizim kurulumda ~/.cihaz-koprusu-sunucu, 8790; kendi kurulumu paketi ayrı).
const KIMLIK = createRequire(import.meta.url)('../ortak/kimlik.cjs');
const VERI = process.env.KOPRU_SUNUCU_DIZIN || KIMLIK.sunucuDizini();
const ayar = JSON.parse(fs.readFileSync(path.join(VERI, 'ayar.json'), 'utf8'));
const PORT = Number(ayar.port) || KIMLIK.durumKimligi().sunucuPort;
const KOKEN = (ayar.dis_adres || `http://127.0.0.1:${PORT}`).replace(/\/+$/, '');
const YEREL = ayar.yerel_eslesme === true;
const DINLE = YEREL && typeof ayar.dinle === 'string' && /^[0-9.]+$/.test(ayar.dinle) ? ayar.dinle : '127.0.0.1';

const { default: worker } = await import(pathToFileURL(path.join(KAYNAK, 'src', 'index.js')).href);

const gunluk = (...p) => console.log(new Date().toISOString(), ...p);

// Roller (ortak/roller.cjs): kullanıcının roller.json'u varsa rol bildirim seviyeleri ortak kurala verilir.
// Dosya yoksa hiçbir şey verilmez, bildirim davranışı birebir aynı kalır. Değişiklik yeniden başlatınca geçerli olur.
try {
  const roller = createRequire(import.meta.url)('../ortak/roller.cjs').yukle();
  if (roller.kaynak === 'kullanici') {
    const { rollerAyarla } = await import(pathToFileURL(path.join(BURASI, '..', 'ortak', 'bildirim-kural.js')).href);
    rollerAyarla(roller.ayar);
    // Ek gerekenler (telefondan gelen görevde gerekenlerTemizle) Worker'ın içe aldığı aynı isci-sec örneğine verilir.
    if (roller.ayar.gerekenler) createRequire(import.meta.url)('../mcp/isci-sec.js').gerekenlerAyarla(roller.ayar.gerekenler);
  }
} catch (e) { console.error('roller okunamadı:', e.message); }

// --- Canlı yayın (Durable Object "Yayin" yerine) ---
const baglantilar = new Set();
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, handleProtocols: p => p.has('kopru') ? 'kopru' : false });
const merkez = {
  // Worker kimliği doğruladıktan sonra buraya gelir; asıl yükseltmeyi "upgrade" olayı yapar.
  async fetch(istek) { return new Response(null, { status: 200, headers: { 'x-ws-kabul': istek.headers.get('x-kopru-kim') || 'telefon' } }); },
  // etiketler verilirse yalnız o bağlantılara (hedefli haber, yayin.js).
  async yayinla(metin, etiketler) { for (const ws of baglantilar) if (!etiketler?.length || etiketler.includes(ws.etiket)) { try { ws.send(metin); } catch {} } },
  // Süre dolumu haberi (Durable Object alarmı yerine; sunucu yeniden başlarsa düşer, yedek yoklama görür).
  async zamanla(zaman, metin, etiketler) { setTimeout(() => merkez.yayinla(metin, etiketler), Math.min(Math.max(0, zaman - Date.now()), 2 ** 31 - 1)).unref?.(); },
  async kes(etiket) { for (const ws of baglantilar) if (ws.etiket === etiket) { try { ws.close(4001, 'iptal'); } catch {} } },
};

const env = {
  DB: new D1(path.join(VERI, 'kopru.db')),
  DOSYA: new R2(path.join(VERI, 'dosya')),
  AI: yerelAI({ model: ayar.whisper_model || path.join(os.homedir(), '.cache/whisper-cpp/ggml-large-v3-turbo-q5_0.bin') }),
  YAYIN: { idFromName: () => 'genel', get: () => merkez },
  VAPID_ACIK: ayar.vapid_acik, VAPID_OZEL: ayar.vapid_ozel, VAPID_KONU: KOKEN,
};
if (YEREL) semaUygula(env.DB.db, fs.readFileSync(path.join(KAYNAK, 'sema.sql'), 'utf8'));
else env.DB.db.exec(fs.readFileSync(path.join(KAYNAK, 'sema.sql'), 'utf8'));

// Kendi sunucun: eşleşme uçları. Adresler her istekte yeniden okunur (Wi-Fi değişebilir).
let eslesme = null;
if (YEREL) {
  const { eslesmeKur } = await import('./eslesme.mjs');
  const { yerelAdresler } = createRequire(import.meta.url)('../ortak/yerel-ag.cjs');
  eslesme = await eslesmeKur({ db: env.DB, dizin: VERI, yonetim: ayar.yonetim_jetonu, ad: () => ayar.ad || os.hostname().replace(/\.local$/, ''),
    adresler: () => yerelAdresler(), port: () => PORT, disAdres: () => ayar.tunel_adresi || '',
    // Tünel adresi değişince (masaüstü bildirir): bellekte tutulur (dosyayı masaüstü yazar) ve bağlı telefonlara gider.
    tunelDegisti: adres => {
      ayar.tunel_adresi = adres || '';
      const metin = JSON.stringify({ tur: 'tunel_adresi', adres: ayar.tunel_adresi, kaynak: 'tunel' });
      for (const ws of baglantilar) if (String(ws.etiket || '').startsWith('telefon')) { try { ws.send(metin); } catch {} }
      gunluk(`tünel adresi: ${ayar.tunel_adresi || 'yok'}`);
    } });
}

// Tünelden gelen istek (cloudflared ya da tailscale serve 127.0.0.1'e bağlanır): yerel sayılmaz; deneme sınırı için
// gerçek istemci adresi tünelin eklediği başlıktan (cf-connecting-ip, x-forwarded-for'un son öğesi) alınır.
const DONGU = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
function istemciIp(req) {
  const uzak = req.socket.remoteAddress || '?';
  if (!DONGU.includes(uzak)) return uzak;
  const h = req.headers;
  const tunelden = h['cf-connecting-ip'] || h['cf-ray'] || h['x-forwarded-for'] || h['tailscale-user-login'];
  if (!tunelden) return uzak;
  const xff = String(h['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean).pop();
  const ip = String(h['cf-connecting-ip'] || xff || 'tunel').slice(0, 64);
  return DONGU.includes(ip) ? 'tunel' : ip;
}

const ctx = { waitUntil: p => Promise.resolve(p).catch(e => gunluk('arka plan hatası', e?.stack || e)), passThroughOnException() {} };

// --- Statik dosyalar (Workers Assets yerine; _headers kuralları uygulanır) ---
const ACIK = path.join(KAYNAK, 'public');
const TURLER = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const BASLIK_KURALLARI = (() => {
  const kurallar = [];
  let gecerli = null;
  for (const satir of fs.readFileSync(path.join(ACIK, '_headers'), 'utf8').split('\n')) {
    if (!satir.trim()) continue;
    if (!/^\s/.test(satir)) { gecerli = { desen: satir.trim(), basliklar: [] }; kurallar.push(gecerli); continue; }
    const i = satir.indexOf(':');
    if (gecerli && i > 0) gecerli.basliklar.push([satir.slice(0, i).trim(), satir.slice(i + 1).trim()]);
  }
  return kurallar;
})();
function statik(yol) {
  let ad;
  try { ad = yol === '/' ? '/index.html' : decodeURIComponent(yol); } catch { return null; }
  if (ad.split('/').some(p => p.startsWith('.') || p.startsWith('_'))) return null;
  const dosya = path.join(ACIK, ad);
  if (!dosya.startsWith(ACIK + path.sep) || !fs.existsSync(dosya) || !fs.statSync(dosya).isFile()) return null;
  const basliklar = { 'content-type': TURLER[path.extname(dosya)] || 'application/octet-stream' };
  for (const k of BASLIK_KURALLARI) if (k.desen === '/*' || k.desen === yol) for (const [a, d] of k.basliklar) basliklar[a.toLowerCase()] = d;
  return { dosya, basliklar };
}

// --- Node isteği ↔ Fetch API ---
function istekOlustur(req) {
  const basliklar = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) basliklar.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
  // Yerel ağda istemcinin yazdığı adres başlığına güvenilmez: Worker'ın deneme sınırı gerçek bağlantı adresini görür.
  if (YEREL) basliklar.set('cf-connecting-ip', istemciIp(req));
  const govdeli = !['GET', 'HEAD'].includes(req.method);
  return new Request(KOKEN + req.url, { method: req.method, headers: basliklar, body: govdeli ? Readable.toWeb(req) : undefined, duplex: govdeli ? 'half' : undefined });
}
async function yanitYaz(res, yanit) {
  const basliklar = {};
  yanit.headers.forEach((d, a) => { if (a !== 'x-ws-kabul') basliklar[a] = d; });
  res.writeHead(yanit.status, basliklar);
  if (!yanit.body) return res.end();
  Readable.fromWeb(yanit.body).on('error', () => res.destroy()).pipe(res);
}

const sunucu = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const s = statik(new URL(req.url, KOKEN).pathname);
      if (s) {
        res.writeHead(200, s.basliklar);
        return req.method === 'HEAD' ? res.end() : fs.createReadStream(s.dosya).pipe(res);
      }
    }
    if (eslesme && /^\/(bagla|yerel)(\/|$|\?)/.test(req.url)) {
      const y = await eslesme.isle(istekOlustur(req), istemciIp(req));
      if (y) return await yanitYaz(res, y);
    }
    await yanitYaz(res, await worker.fetch(istekOlustur(req), env, ctx));
  } catch (e) {
    gunluk('istek hatası', e?.stack || e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end('{"hata":"sunucu hatası"}');
  }
});

sunucu.on('upgrade', async (req, soket, bas) => {
  try {
    const yanit = await worker.fetch(istekOlustur(req), env, ctx);
    const kim = yanit.status === 200 && yanit.headers.get('x-ws-kabul');
    if (!kim) { soket.end(`HTTP/1.1 ${yanit.status} Hayir\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`); return; }
    wss.handleUpgrade(req, soket, bas, ws => {
      ws.etiket = kim;
      baglantilar.add(ws);
      ws.on('message', v => { if (String(v) === 'ping') ws.send('pong'); });
      ws.on('close', () => baglantilar.delete(ws));
      ws.on('error', () => baglantilar.delete(ws));
    });
  } catch { soket.destroy(); }
});

// --- Zamanlanmış işler (wrangler.toml crons, UTC): 03:17 temizlik, 17:00 günlük özet, 5 dakikada bir rutinler ---
const ZAMANLAR = [['3:17', '17 3 * * *'], ['17:0', '0 17 * * *']];
const yapilan = new Map();
setInterval(() => {
  const s = new Date(), saat = `${s.getUTCHours()}:${s.getUTCMinutes()}`, gun = s.toISOString().slice(0, 10);
  const isler = ZAMANLAR.filter(([z, cron]) => z === saat && yapilan.get(cron) !== gun).map(([, cron]) => [cron, gun]);
  const bes = Math.floor(s.getTime() / 300000);
  if (yapilan.get('*/5 * * * *') !== bes) isler.push(['*/5 * * * *', bes]);
  for (const [cron, an] of isler) {
    yapilan.set(cron, an);
    worker.scheduled({ cron, scheduledTime: Date.now() }, env, ctx).catch(e => gunluk('zamanlı iş hatası', e?.stack || e));
  }
}, 20000).unref();

// "kopru kapat": Mac yeniden başlasa bile köprü kapalıyken sunucu dinlemez; işaret kalkınca açılır.
const KAPALI = process.env.KOPRU_KAPALI_ISARETI || path.join(KIMLIK.veriKoku(), 'kapali');
let dinliyor = false;
const durumaUy = () => {
  const kapali = fs.existsSync(KAPALI);
  if (!kapali && !dinliyor) { dinliyor = true; sunucu.listen(PORT, DINLE, () => gunluk(`köprü sunucusu: ${DINLE}:${PORT} → ${KOKEN}`)); }
  if (kapali && dinliyor) {
    dinliyor = false;
    for (const ws of baglantilar) { try { ws.close(1001, 'kapalı'); } catch {} }
    sunucu.close(); sunucu.closeAllConnections();
    gunluk('köprü kapalı: sunucu dinlemiyor');
  }
};
durumaUy();
setInterval(durumaUy, 5000);
