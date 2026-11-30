// Çok kullanıcı denemeleri için ortak düzen (kullanici.test.mjs, onizleme.mjs): terminal-ortam.mjs'in geçici SQLite'lı
// Worker'ı, iki kullanıcı (Orhan, Sema), her birine telefon ve yakalanan bildirimler. Ağ yok: Web Push isteği fetch'te
// durdurulur ve RFC 8291 şifresi testte çözülür (hangi telefona ne gittiği görülsün). Gerçek sunucuya yazılmaz.

import crypto from 'node:crypto';
import { ortamKur } from './terminal-ortam.mjs';

const b64url = b => Buffer.from(b).toString('base64url');
const PUSH = 'https://fcm.googleapis.com/fcm/send/';

async function hkdf(tuz, girdi, bilgi, n) {
  const a = await crypto.subtle.importKey('raw', girdi, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: tuz, info: bilgi }, a, n * 8));
}

// Telefonun push aboneliği: tarayıcının ürettiği gibi ECDH anahtarı ve auth; çözücü sunucunun şifrelediğini açar.
async function abonelik(ad) {
  const cift = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const acik = new Uint8Array(await crypto.subtle.exportKey('raw', cift.publicKey)), auth = crypto.randomBytes(16);
  async function coz(govde) {
    const b = new Uint8Array(govde), tuz = b.slice(0, 16), uzun = b[20], asAcik = b.slice(21, 21 + uzun), sifreli = b.slice(21 + uzun);
    const as = await crypto.subtle.importKey('raw', asAcik, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const ortak = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: as }, cift.privateKey, 256));
    const ikm = await hkdf(auth, ortak, Buffer.concat([Buffer.from('WebPush: info\0'), acik, asAcik]), 32);
    const cek = await hkdf(tuz, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await hkdf(tuz, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
    const a = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
    const duz = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, a, sifreli));
    return JSON.parse(Buffer.from(duz.slice(0, duz.lastIndexOf(2))).toString('utf8'));
  }
  return { endpoint: PUSH + ad, keys: { p256dh: b64url(acik), auth: b64url(auth) }, coz };
}

export async function kullaniciOrtami({ sema = true } = {}) {
  const o = await ortamKur();
  const db = o.env.DB.db;
  // VAPID anahtarı (yalnız bu deneme için).
  const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  Object.assign(o.env, { VAPID_OZEL: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)), VAPID_ACIK: b64url(await crypto.subtle.exportKey('raw', vapid.publicKey)), VAPID_KONU: 'mailto:deneme@ornek' });
  if (sema) db.prepare("INSERT INTO kullanicilar (id, ad, yonetici, olusma) VALUES ('sema', 'Sema', 0, ?)").run(Date.now() + 1);

  // Yakalanan bildirimler: { kime: telefon adı, veri }.
  const bildirimler = [], abonelikler = new Map();
  const gercekFetch = globalThis.fetch;
  globalThis.fetch = async (adres, secenek = {}) => {
    const s = String(adres);
    if (!s.startsWith(PUSH)) return gercekFetch(adres, secenek);
    const a = abonelikler.get(s);
    bildirimler.push({ kime: a?.ad || s, veri: a ? await a.coz(secenek.body) : null });
    return new Response(null, { status: 201 });
  };
  const kapat = () => { globalThis.fetch = gercekFetch; };

  // Telefon: eşleşmiş, onaylı, bildirim aboneliği kayıtlı. ad aynı zamanda aboneliğin adıdır.
  async function telefon(ad, kullanici = 'yerel', secenek = {}) {
    const t = await o.telefon(ad, { kullanici, ...secenek });
    if (secenek.abone !== false) {
      const a = await abonelik(ad);
      abonelikler.set(a.endpoint, { ad, coz: a.coz });
      db.prepare('INSERT INTO abonelikler (endpoint, telefon, p256dh, auth, olusma, kullanici) VALUES (?, ?, ?, ?, ?, ?)').run(a.endpoint, t.id, a.keys.p256dh, a.keys.auth, Date.now(), kullanici);
      t.abonelik = a;
    }
    return t;
  }
  // Aynı tarayıcının tek push aboneliği: kullanıcı geçişinde /t/abone ile o kullanıcının telefon kaydına taşınır.
  async function ortakAbonelik(ad) {
    const a = await abonelik(ad);
    abonelikler.set(a.endpoint, { ad, coz: a.coz });
    return a;
  }
  const bildirimAl = () => bildirimler.splice(0);
  const ekle = (sql, ...p) => db.prepare(sql).run(...p);
  return { ...o, db, ekle, telefon, ortakAbonelik, bildirimAl, kapat };
}
