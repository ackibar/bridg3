// Telefondan dosyalar denemeleri için ortak düzen (dosyalar.test.mjs, dosya-deneme.mjs): Worker kodu (src/index.js)
// geçici SQLite ve diskteki R2 ile Node'da çalışır (mac-sunucu shim'leri). Ağ yok, gerçek sunucuya yazılmaz.
// Makinenin ev dizini geçici klasördür (HOME); makine gerçek yerel/dosyalar.js'tir. Telefon WebCrypto ile imzalar.

import { registerHooks, createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const KOK = fs.mkdtempSync(path.join(os.tmpdir(), 'dosya-deneme-'));
// Makinenin ev dizini: yerel modüller os.homedir()'i her çağrıda okur.
export const EV = path.join(KOK, 'ev');
fs.mkdirSync(EV);
process.env.HOME = EV;
process.env.USERPROFILE = EV;

const SHIM = pathToFileURL(path.join(BURASI, '..', 'mac-sunucu', 'cf-shim.mjs')).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { R2 } = await import('../mac-sunucu/r2.mjs');
const { yayinKaydi } = await import('./yayin-kayit.mjs');
const { default: worker } = await import('./src/index.js');
const { kanonik } = await import('./src/imza.js');
const require = createRequire(import.meta.url);
export const dosyalar = require('../yerel/dosyalar.js');
const imza = require('../yerel/imza.js');
const yerelKullanici = require('../yerel/yerel-kullanici.js');

let kayma = 0;
const gercekNow = Date.now;
Date.now = () => gercekNow() + kayma;
export const zamanIlerlet = ms => { kayma += ms; };
export { kanonik };

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const b64url = b => Buffer.from(b).toString('base64url');
const TABAN = 'http://kopru.deneme';

export async function ortamKur() {
  const yayin = yayinKaydi();
  const ad = crypto.randomBytes(4).toString('hex');
  const env = {
    DB: new D1(path.join(KOK, `kopru-${ad}.db`)),
    DOSYA: new R2(path.join(KOK, `r2-${ad}`)),
    YAYIN: yayin.env,
  };
  env.DB.db.exec(fs.readFileSync(path.join(BURASI, 'sema.sql'), 'utf8'));
  let bekleyen = [];
  const ctx = { waitUntil: p => bekleyen.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {} };
  const bitir = async () => { const b = bekleyen; bekleyen = []; await Promise.all(b); };

  // govde: JSON; ham: Buffer (content-length ile). Yanıt: { kod, veri (JSON ise), y (ham yanıt) }.
  async function istek(yontem, yol, { anahtar, govde, ham, basliklar = {} } = {}) {
    const y = await worker.fetch(new Request(TABAN + yol, {
      method: yontem,
      headers: { ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}), ...(govde ? { 'content-type': 'application/json' } : {}),
        ...(ham ? { 'content-type': 'application/octet-stream', 'content-length': String(ham.length) } : {}), ...basliklar },
      body: govde ? JSON.stringify(govde) : ham,
    }), env, ctx);
    await bitir();
    const json = (y.headers.get('content-type') || '').startsWith('application/json');
    return { kod: y.status, veri: json ? await y.json() : null, y };
  }

  // Kullanıcı ekleme (makineden "kopru kullanici ekle" gibi; Orhan göçle hazır, yönetici).

  // Telefon: eşleşmiş, onaylı, imza anahtarı sunucuda kayıtlı. kilit: sunucuda parmak izi kilidi var (web).
  // kullanici: telefon satırındaki sahibi (yoksa Orhan); niyet v2'dir ve kullanici taşır (ekranın depo.js imzala'sı gibi).
  // v: 1 eski telefon (niyette kullanici yok); niyetKullanici: v2 niyete başka ad yazmak (sahtecilik denemesi).
  async function telefon(ad = 'Telefon', { kilit = false, kullanici = null, v = kullanici ? 2 : 1, niyetKullanici = kullanici } = {}) {
    const id = crypto.randomBytes(8).toString('hex'), token = crypto.randomBytes(32).toString('hex');
    const cift = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const acik = b64url(await crypto.subtle.exportKey('spki', cift.publicKey));
    env.DB.db.prepare('INSERT INTO telefonlar (id, ad, ozet, olusma, son, onayli, imza_acik, kullanici) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(id, ad, sha(token), Date.now(), Date.now(), acik, kullanici);
    // Parmak izi kilidi: sunucunun onay başlığı (x-onay) ve onay_bas (parmak izinin zamanı) burada elle konur.
    const onay = crypto.randomBytes(32).toString('base64url');
    const parmakIzi = (zaman = Date.now()) => env.DB.db.prepare('UPDATE telefonlar SET kilit_id = ?, onay_ozet = ?, onay_bas = ?, onay_son = ? WHERE id = ?').run('kilit-anahtari', sha(onay), zaman, Date.now(), id);
    if (kilit) parmakIzi();
    const basliklar = () => (kilit ? { 'x-onay': onay } : {});
    const imzala = async (alanlar, anahtar = cift.privateKey) => {
      const niyet = { v, id: crypto.randomBytes(8).toString('hex'), telefon: id, ...(v === 2 ? { kullanici: niyetKullanici } : {}), zaman: Date.now(), ...alanlar };
      const i = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, anahtar, new TextEncoder().encode(`kopru-niyet-v1\n${kanonik(niyet)}`));
      return { niyet, imza: b64url(i) };
    };
    const api = (yontem, yol, govde) => istek(yontem, `/t${yol}`, { anahtar: token, govde, basliklar: basliklar() });
    const ham = (yontem, yol, veri) => istek(yontem, `/t${yol}`, { anahtar: token, ham: veri, basliklar: basliklar() });
    // Ekranın yaptığı gibi: imzala → /t/dosya-is → iş bitene kadar yokla.
    const is = async alanlar => api('POST', '/dosya-is', { imzali: await imzala(alanlar) });
    // Gönderme: önce içerik yüklenir, sonra imzalı dosya_yaz (yükleme id'si, boyut, SHA-256).
    const gonder = async (veri, alanlar) => {
      const y = await ham('POST', '/dosya-yukle', veri);
      if (y.kod !== 200) return y;
      return is({ tur: 'dosya_yaz', ad: 'adsiz', boyut: veri.length, ozet: sha(veri), yukleme: y.veri.yukleme, ...alanlar });
    };
    return { id, ad, acik, token, kullanici: kullanici || 'yerel', imzala, api, ham, is, gonder, parmakIzi };
  }

  // Makine: kendi anahtarı olan köprü kimliği; köprü dizininde güvenilen telefonlar (kullanıcısıyla) ve ayar.
  // yerel: makinenin yerel kullanıcısı (<köprü dizini>/yerel.json; sunucuda da ilk yoklamadan sonra cihazlar.yerel).
  function makine(ad, { guvenilen = [], ayar = {}, secenek = {}, yerel = null } = {}) {
    const dizin = path.join(KOK, `kopru-${ad}-${crypto.randomBytes(3).toString('hex')}`), anahtar = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(dizin);
    for (const t of guvenilen) imza.guvenEkle(dizin, t.id, t.ad, t.acik, t.kullanici);
    if (yerel) yerelKullanici.yaz(dizin, { kullanici: yerel });
    let yerelSunucuda = !yerel;
    const a = { sunucu: TABAN, anahtar, cihaz: ad, gelen: path.join(EV, 'Kopru-Gelen'), ...ayar };
    env.DB.db.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?)').run(ad, sha(anahtar), Date.now());
    const acilMi = () => fs.existsSync(path.join(dizin, 'acil.kilit'));
    const bildirimler = [];
    const d = new dosyalar.Dosyalar({ bildir: (b, m) => bildirimler.push([b, m]), acilMi, ...secenek });
    const gonder = async (yol, govde) => {
      const r = await istek('POST', yol, { anahtar, govde: { cihaz: ad, ...govde } });
      if (r.kod >= 300) throw new Error(r.veri?.hata || `HTTP ${r.kod}`);
      return r.veri;
    };
    const ham = async (yontem, yol, veri) => {
      const r = await istek(yontem, yol, { anahtar, ham: veri });
      if (r.kod >= 300) throw new Error(r.veri?.hata || `HTTP ${r.kod}`);
      return r.y;
    };
    // Servisin bir yoklama turu (yerel/servis.js dongu): /cihaz → acil kilidi → dosyalar.tur; işler bitene kadar beklenir.
    const yokla = async () => {
      const r = await istek('GET', `/cihaz?cihaz=${encodeURIComponent(ad)}&platform=${process.platform}`, { anahtar });
      if (r.kod !== 200) throw new Error(r.veri?.hata || `HTTP ${r.kod}`);
      // Masaüstündeki kullanıcı geçişinin yaptığı gibi: yuvanın yerel kullanıcısı sunucuya bildirilir.
      if (!yerelSunucuda) { await gonder('/cihaz/yerel', { kullanici: yerel }); yerelSunucuda = true; }
      if (r.veri.acil && !acilMi()) fs.writeFileSync(path.join(dizin, 'acil.kilit'), '1');
      await d.tur(dizin, a, r.veri, { acil: r.veri.acil || acilMi(), gonder, ham });
      await d.bekle();
      return r.veri;
    };
    const gunluk = () => { try { return fs.readFileSync(path.join(dizin, 'dosya.log'), 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s)); } catch { return []; } };
    return { ad, dizin, anahtar, ayar: a, dosyalar: d, yokla, gonder, bildirimler, gunluk };
  }

  const cron = async () => { await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env, ctx); await bitir(); };
  const sql = (s, ...p) => env.DB.db.prepare(s).all(...p);
  return { env, kok: KOK, istek, telefon, makine, cron, sql, yayin };
}

// Telefonun bir işi: gönder → makine yoklar → sonucu oku.
export async function calistir(o, tel, mac, alanlar) {
  const r = await tel.is({ cihaz: mac.ad, ...alanlar });
  if (r.kod !== 200) return { kod: r.kod, hata: r.veri?.hata, veri: r.veri };
  await mac.yokla();
  const s = await tel.api('GET', `/dosya-is/${r.veri.id}`);
  return { kod: 200, id: r.veri.id, is: s.veri.is };
}

// Sahte proje ağacı: kök, alt klasör, gizli ve yasak dosyalar, kök dışını gösteren bağlantılar.
export function agacKur() {
  const p = path.join(EV, 'Projeler', 'kurgu');
  const yaz = (rel, icerik = rel) => { const f = path.join(p, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, icerik); return f; };
  yaz('README.md', '# Kurgu\nmerhaba\n');
  yaz('sahne/plan.txt', 'sahne planı');
  yaz('sahne/kare.png', Buffer.from('89504e470d0a1a0a', 'hex'));
  yaz('.env', 'GIZLI=1');
  yaz('.env.local', 'GIZLI=2');
  yaz('anahtar.pem', '-----BEGIN-----');
  yaz('sunucu.KEY', 'x');
  yaz('ayar.json', '{"anahtar":"x"}');
  yaz('.claude/settings.json', '{}');
  yaz('.git/config', '[core]');
  yaz('notlar/.gizli-not.txt', 'gizli ama yasak değil');
  // Kök dışı: ev dizinindeki gizli SSH anahtarı ve başka bir proje.
  fs.mkdirSync(path.join(EV, '.ssh'), { recursive: true });
  fs.writeFileSync(path.join(EV, '.ssh', 'id_ed25519'), 'OZEL ANAHTAR');
  fs.mkdirSync(path.join(EV, 'Projeler', 'baska'), { recursive: true });
  fs.writeFileSync(path.join(EV, 'Projeler', 'baska', 'sir.txt'), 'başka proje');
  fs.symlinkSync(path.join(EV, '.ssh'), path.join(p, 'ssh-baglanti'));
  fs.symlinkSync(path.join(EV, '.ssh', 'id_ed25519'), path.join(p, 'anahtar-baglanti'));
  fs.symlinkSync(path.join(EV, 'Projeler', 'baska'), path.join(p, 'baska-baglanti'));
  fs.symlinkSync(path.join(p, 'anahtar.pem'), path.join(p, 'masum.txt')); // kök içinde ama yasak dosyayı gösteriyor
  fs.symlinkSync(path.join(p, 'sahne'), path.join(p, 'sahne-kisayol')); // kök içi bağlantı: izinli
  return p;
}
