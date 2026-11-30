import { fcmGonder } from './fcm.js';
import { cevirici } from '../public/dil/dil.js';
import { bildirimKarari, bildirimOnemi, cihazaGider } from './bildirim-kural.js';

// Web Push (RFC 8291 aes128gcm şifreleme + RFC 8292 VAPID), bağımlılıksız WebCrypto ile.
// VAPID_OZEL: özel anahtarın JWK'si (gizli), VAPID_ACIK: ham açık anahtar, base64url.

const kodla = new TextEncoder();

function b64url(baytlar) {
  let s = '';
  for (const b of new Uint8Array(baytlar)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlCoz(metin) {
  const s = atob(metin.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((metin.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}

function birlestir(...parcalar) {
  const sonuc = new Uint8Array(parcalar.reduce((t, p) => t + p.length, 0));
  let i = 0;
  for (const p of parcalar) { sonuc.set(p, i); i += p.length; }
  return sonuc;
}

async function hkdf(tuz, girdi, bilgi, uzunluk) {
  const anahtar = await crypto.subtle.importKey('raw', girdi, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: tuz, info: bilgi }, anahtar, uzunluk * 8));
}

async function sifrele(abonelik, metin) {
  const uaAcik = b64urlCoz(abonelik.p256dh);
  const yetki = b64urlCoz(abonelik.auth);
  const ua = await crypto.subtle.importKey('raw', uaAcik, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const gecici = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asAcik = new Uint8Array(await crypto.subtle.exportKey('raw', gecici.publicKey));
  const ortak = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: ua }, gecici.privateKey, 256));

  const ikm = await hkdf(yetki, ortak, birlestir(kodla.encode('WebPush: info\0'), uaAcik, asAcik), 32);
  const tuz = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(tuz, ikm, kodla.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(tuz, ikm, kodla.encode('Content-Encoding: nonce\0'), 12);

  const anahtar = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const duz = birlestir(kodla.encode(metin), new Uint8Array([2])); // son kayıt ayracı
  const sifreli = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, anahtar, duz));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return birlestir(tuz, rs, new Uint8Array([asAcik.length]), asAcik, sifreli);
}

async function vapidBasligi(env, endpoint) {
  const jwk = JSON.parse(env.VAPID_OZEL);
  const anahtar = await crypto.subtle.importKey('jwk', { ...jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const bas = b64url(kodla.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const yuk = b64url(kodla.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: env.VAPID_KONU,
  })));
  const imza = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, anahtar, kodla.encode(`${bas}.${yuk}`));
  return `vapid t=${bas}.${yuk}.${b64url(imza)}, k=${env.VAPID_ACIK}`;
}

// Tek aboneliğe gönderir; abonelik artık geçersizse false döner.
async function gonder(env, abonelik, veri) {
  const y = await fetch(abonelik.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidBasligi(env, abonelik.endpoint),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '86400',
      urgency: veri.acil ? 'high' : 'normal',
    },
    body: await sifrele(abonelik, JSON.stringify(veri)),
  });
  if (y.status === 404 || y.status === 410) return false;
  if (!y.ok) console.log('push hatası', y.status, await y.text());
  return true;
}

// Eski kayıtlarda aynı telefon iki satırla bağlı olabilir: ikinci satırın uç noktası
// "<uç>#t:<telefon>" anahtarıyla durur (telefon.js abone); gönderirken ek atılır, bildirim bir kez gider.
export const ORTAK_EK = '#t:';
export const gercekUc = e => { const i = String(e).indexOf(ORTAK_EK); return i < 0 ? String(e) : String(e).slice(0, i); };

// Eşleşmiş ve iptal edilmemiş tüm telefonlara gönderir, ölü abonelikleri siler. Telefon başına "Bildirimler: Mac / Windows /
// İkisi" seçimi (telefonlar.bildirim JSON'unda "cihaz") sunucuda süzülür: veri.cihaz (bildirimin kaynağı) Mac ailesindeyse
// yalnız Mac ya da İkisi seçili telefona gider; güvenlik (acil durdurma dahil), arıza (hata), kapat ve test her zaman gider
// (bildirim-kural.js cihazaGider). Bridg3 uygulamasının abonelikleri "fcm:<jeton>" uç noktasıyla durur (bkz. telefon.js /abone/fcm).
export function herkeseBildir(env, veri) {
  return bildir(env, veri);
}

// Telefona yalnız temel durumlar gider (KESİN kural: izin, ana oturum bitişi/yanıt, arıza/güvenlik).
// İşçi/havuz/görev/rutin/devir işi bitti, görev başladı/bitti, ara mesaj, önbellek, özet push üretmez.
export function telefonaPushIzinli(veri) {
  if (!veri || typeof veri !== 'object') return false;
  return bildirimKarari(veri, 'onemli') !== 'yok';
}

// Bildirim metni telefonun dilinde (telefonlar.dil, boşsa Türkçe): baslik ve govde düz metin ya da { k: 'push.…', d }
// anahtarıdır. d'nin değerleri de anahtar olabilir ya da dile göre değer: { tr, en } (Türkçe ek alan adlar gibi).
// Kullanıcı ve Claude içeriği (oturum mesajı, görev başlığı, komut) düz metin gelir, çevrilmez.
export function metinCoz(dil, x) {
  if (Array.isArray(x)) return x.map(v => metinCoz(dil, v)).join('');
  if (!x || typeof x !== 'object') return x;
  if (typeof x.k === 'string') {
    const d = x.d && Object.fromEntries(Object.entries(x.d).map(([a, v]) => [a, metinCoz(dil, v)]));
    return cevirici(dil)(x.k, d);
  }
  if ('tr' in x) return x[dil] ?? x.tr;
  return x;
}
const dilAl = d => (d === 'en' ? 'en' : 'tr');

// Saat ekranı için tek satırlık, kısa metin. Android ve Web Push aynı sınırları kullanır.
export function saatMetni(veri = {}, dil = 'tr') {
  const temizle = x => String(x || '').replace(/```[\s\S]*?```|```[\s\S]*$/g, ' ')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, ' ').replace(/(?:~|\.{0,2}\/|[A-Za-z]:\\|\/)[^\s]+/g, ' ')
    .replace(/[#*_`>\[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
  const parcalar = String(veri.baslik || '').split(' · ').map(temizle).filter(Boolean);
  const sahipVar = parcalar.length > 2 || (parcalar.length === 2 && !!veri.kullanici) || (parcalar.length === 2 && /^\p{Extended_Pictographic}/u.test(parcalar[1]) && !/^\p{Extended_Pictographic}/u.test(parcalar[0]));
  const sahip = sahipVar ? parcalar.shift() : '';
  const kalan = parcalar.join(' · ');
  const emoji = kalan.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u)?.[1] || '';
  const proje = temizle(kalan.replace(/^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*\s*/u, '').split(' · ')[0]) || 'Bridg3';
  const o = sahip ? `${sahip} · ${emoji ? `${emoji} ` : ''}` : (emoji ? `${emoji} ` : '');
  const kalanUzunluk = Math.max(1, 40 - o.length);
  const projeKisa = proje.length > kalanUzunluk ? `${proje.slice(0, kalanUzunluk - 1).trimEnd()}…` : proje;
  const baslik = `${o}${projeKisa}`.slice(0, 40).replace(/\s+$/g, '');
  const tur = {
    izin: ['İzin', 'Permission'], yazi: ['Çalışıyor', 'Working'],
    bitti: ['Bitti', 'Done'], hata: ['Hata', 'Error'], basladi: ['Başladı', 'Started'], kapandi: ['Kapandı', 'Closed'],
  }[veri.tur];
  let ayrinti = temizle(veri.govde);
  if (veri.tur === 'bitti' || veri.tur === 'basladi' || veri.tur === 'kapandi') ayrinti = '';
  if (veri.tur === 'yanit' && /^(Yanıtını bekliyor|Waiting for you)$/i.test(ayrinti)) return { baslik, govde: '' };
  const govde = `${tur ? `${tur[dil === 'en' ? 1 : 0]}${ayrinti ? ': ' : ''}` : ''}${ayrinti}`.slice(0, 90).trim() || 'Bridg3';
  return { baslik, govde };
}

// goc-031 uygulanmadan çalışan sunucuda dil sütunu yoktur: bildirimler kesilmesin, Türkçe gider.
const ABONE_SQL = dil => `SELECT a.*, t.bildirim, ${dil ? 't.dil' : 'NULL AS dil'} FROM abonelikler a JOIN telefonlar t ON t.id = a.telefon WHERE t.iptal = 0 AND t.onayli = 1 ORDER BY a.olusma`;

async function bildir(env, veri) {
  if (!telefonaPushIzinli(veri)) return;
  const { results } = await env.DB.prepare(ABONE_SQL(true)).all()
    .catch(e => { if (/no such column/i.test(e.message)) return env.DB.prepare(ABONE_SQL(false)).all(); throw e; });
  // Telefonun bildirim tercihleri: tür kapatılmışsa gönderilmez (varsayılan hepsi açık); seviyesi (bildirim-kural.js)
  // gereksiz sayıyorsa da. Ses kararı abonelik başına (a.karar). Her uç noktaya bir kez.
  const gonderilen = new Set(), onem = bildirimOnemi(veri);
  const istenen = results.filter(a => {
    let tercih = {};
    try { tercih = JSON.parse(a.bildirim || '{}') || {}; } catch {}
    a.karar = bildirimKarari(veri, tercih.seviye);
    a.saatOnay = tercih.saat !== false;
    if (a.karar === 'yok' || !cihazaGider(veri, tercih.cihaz)) return false;
    if (!['kapat', 'test', 'guvenlik'].includes(veri.tur) && tercih[veri.tur] === false) return false; // güvenlik uyarıları kapatılamaz
    const u = gercekUc(a.endpoint);
    if (gonderilen.has(u)) return false;
    gonderilen.add(u);
    return true;
  });
  await Promise.all(istenen.map(async a => {
    try {
      const uc = gercekUc(a.endpoint), fcm = uc.startsWith('fcm:');
      if (fcm ? !env.FCM_HESAP : !env.VAPID_OZEL) return;
      const dil = dilAl(a.dil), cozulmus = { ...veri, onem, sessiz: a.karar === 'sessiz', saatOnay: a.saatOnay };
      for (const alan of ['baslik', 'govde']) if (veri[alan] != null) cozulmus[alan] = metinCoz(dil, veri[alan]);
      const v0 = cozulmus;
      const v = ['izin', 'yanit', 'yazi', 'bitti', 'hata', 'basladi', 'kapandi'].includes(v0.tur) ? { ...v0, ...saatMetni(v0, dil), saatKisa: true } : v0;
      if (!(await (fcm ? fcmGonder(env, uc.slice(4), v) : gonder(env, { ...a, endpoint: uc }, v)))) {
        await env.DB.prepare("DELETE FROM abonelikler WHERE endpoint = ?1 OR substr(endpoint, 1, length(?1) + 3) = ?1 || '#t:'").bind(uc).run();
      }
    } catch (e) {
      console.log('push hatası', e.message);
    }
  }));
}
