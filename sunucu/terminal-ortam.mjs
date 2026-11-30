// Telefondan terminal denemeleri için ortak düzen (terminal.test.mjs, terminal-deneme.mjs): Worker kodu
// (src/index.js) geçici SQLite ile Node'da çalışır (mac-sunucu shim'leri). Ağ yok, gerçek sunucuya yazılmaz.
// Telefon public/depo.js imzala gibi WebCrypto ile imzalar; makine gerçek yerel/terminal.js'tir.

import { registerHooks, createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const SHIM = pathToFileURL(path.join(BURASI, '..', 'mac-sunucu', 'cf-shim.mjs')).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { yayinKaydi } = await import('./yayin-kayit.mjs');
const { default: worker } = await import('./src/index.js');
const { kanonik } = await import('./src/imza.js');
const require = createRequire(import.meta.url);
export const terminal = require('../yerel/terminal.js');
const imza = require('../yerel/imza.js');

// Sahte saat: "1 saat geçti" denemeleri için.
let kayma = 0;
const gercekNow = Date.now;
Date.now = () => gercekNow() + kayma;
export const zamanIlerlet = ms => { kayma += ms; };

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const b64url = b => Buffer.from(b).toString('base64url');
const TABAN = 'http://kopru.deneme';

export async function ortamKur() {
  const yayin = yayinKaydi();
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-deneme-'));
  const env = {
    DB: new D1(path.join(kok, 'kopru.db')),
    YAYIN: yayin.env,
  };
  env.DB.db.exec(fs.readFileSync(path.join(BURASI, 'sema.sql'), 'utf8'));
  let bekleyen = [];
  const ctx = { waitUntil: p => bekleyen.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {} };
  const bitir = async () => { const b = bekleyen; bekleyen = []; await Promise.all(b); };

  async function istek(yontem, yol, { anahtar, govde, basliklar = {} } = {}) {
    const y = await worker.fetch(new Request(TABAN + yol, {
      method: yontem,
      headers: { ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}), ...(govde ? { 'content-type': 'application/json' } : {}), ...basliklar },
      body: govde ? JSON.stringify(govde) : undefined,
    }), env, ctx);
    await bitir();
    return { kod: y.status, veri: await y.json().catch(() => ({})) };
  }

  // Telefon: eşleşmiş, onaylı, imza anahtarı sunucuda kayıtlı. Anahtar WebCrypto'da (telefondaki gibi).
  // kullanici verilirse telefon satırına yazılır (çok kullanıcı, goc-027) ve niyetler v2 olur (yazan kullanıcıyla).
  async function telefon(ad = 'Telefon', { kullanici, onayli = 1 } = {}) {
    const id = crypto.randomBytes(8).toString('hex'), token = crypto.randomBytes(32).toString('hex');
    const cift = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const acik = b64url(await crypto.subtle.exportKey('spki', cift.publicKey));
    if (kullanici) env.DB.db.prepare('INSERT INTO telefonlar (id, ad, ozet, olusma, son, onayli, imza_acik, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, ad, sha(token), Date.now(), Date.now(), onayli, acik, kullanici);
    else env.DB.db.prepare('INSERT INTO telefonlar (id, ad, ozet, olusma, son, onayli, imza_acik) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, ad, sha(token), Date.now(), Date.now(), onayli, acik);
    // public/depo.js imzala ile aynı: { v, id (nonce), telefon, kullanici (v2), zaman, ...alanlar }.
    // surum: { v, kullanici } ile sürüm ya da yazan kullanıcı değiştirilebilir (reddedilme denemeleri).
    const imzala = async (alanlar, surum = {}) => {
      const v = surum.v ?? (kullanici ? 2 : 1), yazan = surum.kullanici ?? kullanici;
      const niyet = { v, id: crypto.randomBytes(8).toString('hex'), telefon: id, ...(v === 2 ? { kullanici: yazan } : {}), zaman: Date.now(), ...alanlar };
      const i = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cift.privateKey, new TextEncoder().encode(`kopru-niyet-v1\n${kanonik(niyet)}`));
      return { niyet, imza: b64url(i) };
    };
    const api = (yontem, yol, govde) => istek(yontem, `/t${yol}`, { anahtar: token, govde });
    const terminalImzali = async alanlar => imzala({ tur: 'terminal', cwd: '', sure: 10 * 60 * 1000, ...alanlar });
    return { id, ad, acik, token, kullanici: kullanici || 'yerel', imzala, api, terminalImzali };
  }

  // Makine: kendi anahtarı olan köprü kimliği; köprü dizininde güvenilen telefonlar (kullanıcısıyla) ve ayar.
  function makine(ad, { guvenilen = [], ayar = {}, secenek = {} } = {}) {
    const dizin = path.join(kok, ad), anahtar = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(dizin);
    for (const t of guvenilen) imza.guvenEkle(dizin, t.id, t.ad, t.acik, t.kullanici);
    const a = { sunucu: TABAN, anahtar, cihaz: ad, ...ayar };
    env.DB.db.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?)').run(ad, sha(anahtar), Date.now());
    const acilMi = () => fs.existsSync(path.join(dizin, 'acil.kilit'));
    const t = new terminal.Terminal({ bildir: () => {}, sinirDenetle: () => null, acilMi, ...secenek });
    const gonder = async (yol, govde) => {
      const r = await istek('POST', yol, { anahtar, govde: { cihaz: ad, ...govde } });
      if (r.kod >= 300) throw new Error(r.veri.hata || `HTTP ${r.kod}`);
      return r.veri;
    };
    // Servisin bir yoklama turu (yerel/servis.js dongu): /cihaz → acil kilidi → terminal.tur.
    const yokla = async () => {
      const r = await istek('GET', `/cihaz?cihaz=${encodeURIComponent(ad)}&platform=${process.platform}`, { anahtar });
      if (r.kod !== 200) throw new Error(r.veri.hata || `HTTP ${r.kod}`);
      if (r.veri.acil && !acilMi()) fs.writeFileSync(path.join(dizin, 'acil.kilit'), '1');
      await t.tur(dizin, a, r.veri, { acil: r.veri.acil || acilMi(), gonder });
      return r.veri;
    };
    return { ad, dizin, anahtar, ayar: a, terminal: t, yokla, gonder, gunluk: () => {
      try { return fs.readFileSync(path.join(dizin, 'terminal.log'), 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s)); } catch { return []; }
    } };
  }

  // Bridg3 masaüstü (masaustu/ana/uzak-terminal.js, gerçek modül): Windows Hello yerine Node'da RSA anahtarı (kullanıcı
  // başına ayrı, hello.js terminalAnahtari gibi). Makine anahtarıyla eşleştirme kodu alır, /t/eslestir'e tur 'masaustu'
  // ile gider. Belirteç bellekte. kullanici: masaüstündeki etkin kullanıcı; gec(k) ile değişir (ana.js kullanici-gec gibi).
  function masaustu({ makine: m, ad = 'Win masaüstü', simdi = () => Date.now(), kullanici = 'yerel' }) {
    const { UzakTerminal } = require('../masaustu/ana/uzak-terminal.js');
    let etkin = kullanici;
    const anahtarlar = new Map();
    const helloIcin = k => {
      if (anahtarlar.has(k)) return anahtarlar.get(k);
      const cift = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      const acik = cift.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
      const h = {
        sor: 0, acik,
        destek: async () => ({ durum: 'var', acik }),
        olustur: async () => acik,
        async imzala(veri) { this.sor++; return { imza: crypto.sign('sha256', veri, { key: cift.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('base64url'), acik }; },
      };
      anahtarlar.set(k, h);
      return h;
    };
    const ag = {
      sunucu: () => TABAN,
      async makine(y, yol, g) { const r = await istek(y, yol, { anahtar: m.anahtar, govde: { cihaz: m.ad, ...g } }); if (r.kod >= 300) throw new Error(r.veri.hata); return r.veri; },
      telefon: (y, yol, g, belirtec) => istek(y, `/t${yol}`, { anahtar: belirtec, govde: g || undefined }),
    };
    const dizin = fs.mkdtempSync(path.join(kok, 'masaustu-'));
    const ut = new UzakTerminal({ dosya: path.join(dizin, 'uzak-terminal.json'), gecmisDosyasi: path.join(dizin, 'gecmis.json'), hello: helloIcin, ag, imza, simdi,
      kullanici: () => etkin, sifre: { var: () => true, sifrele: x => x, coz: x => x } });
    return {
      ut, ad, dizin,
      get hello() { return helloIcin(etkin); },
      get acik() { return helloIcin(etkin).acik; },
      kimlik: () => ut.kayit()?.id,
      gec(k) { etkin = k; ut.kullaniciDegisti(); },
    };
  }

  const cron = async () => { await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env, ctx); await bitir(); };
  const sql = (s, ...p) => env.DB.db.prepare(s).all(...p);
  // Gerçek HTTP (ayrı süreçte çalışan kopru.js gibi istemciler için): yalnız 127.0.0.1, rastgele kapı. Aynı Worker ve veritabanı.
  async function dinle() {
    const http = await import('node:http');
    const s = http.createServer(async (q, c) => {
      const parcalar = [];
      for await (const p of q) parcalar.push(p);
      const basliklar = Object.fromEntries(['authorization', 'content-type'].filter(b => q.headers[b]).map(b => [b, q.headers[b]]));
      const y = await worker.fetch(new Request(TABAN + q.url, { method: q.method, headers: basliklar, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(parcalar) }), env, ctx);
      await bitir();
      c.writeHead(y.status, { 'content-type': y.headers.get('content-type') || 'application/octet-stream' });
      c.end(Buffer.from(await y.arrayBuffer()));
    });
    await new Promise(r => s.listen(0, '127.0.0.1', r));
    return { adres: `http://127.0.0.1:${s.address().port}`, kapat: () => new Promise(r => s.close(r)) };
  }
  return { env, kok, istek, telefon, makine, masaustu, cron, sql, dinle, yayin };
}

// Telefon ekranının yaptığı gibi: iş bitene kadar çıktıyı yoklar. her(cevap) her yoklamada çağrılır.
export async function izle(tel, id, { aralik = 150, sure = 30000, her = () => {} } = {}) {
  let sonra = 0, cikti = '';
  const parcalar = [];
  const son = Date.now() + sure;
  for (;;) {
    const r = await tel.api('GET', `/terminal/${id}?sonra=${sonra}`);
    if (r.kod !== 200) throw new Error(r.veri.hata || `HTTP ${r.kod}`);
    for (const p of r.veri.parcalar) { parcalar.push(p); cikti += p.veri; sonra = p.sira; }
    if ((await her(r.veri, cikti)) === false) return { is: r.veri.is, cikti, parcalar };
    if (['bitti', 'hata', 'durduruldu', 'zaman_asimi'].includes(r.veri.is.durum) && !r.veri.parcalar.length) return { is: r.veri.is, cikti, parcalar };
    if (Date.now() > son) throw new Error(`iş bitmedi: ${r.veri.is.durum}`);
    await new Promise(c => setTimeout(c, aralik));
  }
}

// Platformun kabuğunda satır satır, yavaş çıktı veren komut.
export const yavasKomut = (n, msAra = 100) => (process.platform === 'win32'
  ? `1..${n} | ForEach-Object { "satir $_"; Start-Sleep -Milliseconds ${msAra} }`
  : `for i in $(seq 1 ${n}); do echo "satir $i"; sleep ${msAra / 1000}; done`);
