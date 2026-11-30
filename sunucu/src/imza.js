// Uçtan uca imza. Telefon her eylemi (komut, mesaj, izin kararı) kendi imza anahtarıyla imzalar;
// sunucu yalnız taşır. Asıl doğrulamayı Mac yapar (yerel/imza.js): anahtarı kullanıcının
// "kopru telefon-guven" ile onayladığı telefonlardan gelmeyen hiçbir iş çalışmaz. Sunucu da imzayı
// denetler ki bozuk istek kuyruğa girmesin.
//
// İmzalanan bayt dizisi: "kopru-niyet-v1\n" + kanonik(niyet). Kanonik: anahtarlar sıralı JSON.
// Niyet sürümü (v): 1 eski telefon; 2 niyette ayrıca kullanici ("bu iş Orhan'ın") yazar ve telefon satırındaki
// kullanıcıyla aynı olmalıdır. Kullanıcıya asıl karar veren Mac'tir (güven kaydından, yerel/imza.js).
// Masaüstü (telefonlar.tur = 'masaustu'): kayıtlı anahtar Windows Hello'nun RSA anahtarıdır; yalnız terminal
// niyeti imzalar ve bunu Hello'nun en çok 10 dakikalık oturum anahtarıyla (ECDSA P-256) yapar. Oturum belgesi
// niyetin içindedir (niyet.oturum), biçimi yerel/imza.js'teki gibi. Masaüstü yalnız v2 niyet imzalar (kullanici:
// masaüstündeki etkin kullanıcı; kayıt satırındaki kullanıcıyla aynı olmalı).

import { hata, kullaniciAl } from './ortak.js';

export const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
  : JSON.stringify(v);

const b64urlCoz = s => Uint8Array.from(atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const NIYET_TURLERI = ['yeni', 'surdur', 'mesaj', 'eklenti', 'ekran', 'durdur', 'ad', 'gecmis', 'model', 'izin', 'erisim', 'rutin', 'terminal', 'cihaz_at', 'tam_kilit', 'dosya_liste', 'dosya_al', 'dosya_yaz'];
const MASAUSTU_TURLERI = ['terminal'];
const OTURUM_AZAMI = 10 * 60 * 1000, OTURUM_PAYI = 60 * 1000;
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const EC = { name: 'ECDSA', namedCurve: 'P-256' };

export const masaustuMu = t => t?.tur === 'masaustu';

// Telefon: ECDSA P-256. Masaüstü: en az 2048 bit RSA (Windows Hello).
export async function acikAnahtarGecerliMi(acik, tur = 'telefon') {
  try {
    if (tur !== 'masaustu') { await crypto.subtle.importKey('spki', b64urlCoz(acik), EC, false, ['verify']); return true; }
    const k = await crypto.subtle.importKey('spki', b64urlCoz(acik), RSA, false, ['verify']);
    return k.algorithm.modulusLength >= 2048;
  } catch { return false; }
}

// Masaüstü niyetinin oturum belgesi Hello anahtarıyla doğrulanır; döner: oturum anahtarı ya da null.
async function oturumAnahtari(t, n) {
  const o = n.oturum;
  if (!o || typeof o !== 'object' || o.v !== 1 || typeof o.acik !== 'string' || o.acik.length > 400) return null;
  const bas = Number(o.bas), bitis = Number(o.bitis), z = Number(n.zaman);
  if (!Number.isSafeInteger(bas) || !Number.isSafeInteger(bitis) || !(bitis > bas) || bitis - bas > OTURUM_AZAMI || !(z >= bas - OTURUM_PAYI && z <= bitis)) return null;
  try {
    const uzun = await crypto.subtle.importKey('spki', b64urlCoz(t.imza_acik), RSA, false, ['verify']);
    const belge = new TextEncoder().encode(`kopru-oturum-v1\n${kanonik({ v: 1, telefon: n.telefon, acik: o.acik, bas, bitis })}`);
    if (!(await crypto.subtle.verify(RSA, uzun, b64urlCoz(o.imza), belge))) return null;
    return await crypto.subtle.importKey('spki', b64urlCoz(o.acik), EC, false, ['verify']);
  } catch { return null; }
}

// İstekteki { niyet, imza } doğrulanır. Döner: [imzali | null, hata yanıtı | null].
// Telefonun imza anahtarı yoksa imzasız istek geçer (Mac güven listesi boşsa zaten imza aramaz).
export async function imzaDenetle(env, t, govde, beklenenTur) {
  const g = govde?.imzali;
  if (!t.imza_acik) return [null, null];
  if (!g || typeof g.niyet !== 'object' || typeof g.imza !== 'string') return [null, hata('hata.imza_gerekli', 400)];
  const n = g.niyet;
  if (![1, 2].includes(n.v) || !NIYET_TURLERI.includes(n.tur) || (beklenenTur && ![].concat(beklenenTur).includes(n.tur))) return [null, hata('hata.niyet_turu')];
  if (masaustuMu(t) && !MASAUSTU_TURLERI.includes(n.tur)) return [null, hata('hata.masaustu_niyet_turu', 403)];
  if (masaustuMu(t) && n.v !== 2) return [null, hata('hata.masaustu_niyet_v2', 400)];
  if (n.telefon !== t.id || !/^[0-9a-f]{16,32}$/.test(String(n.id)) || Math.abs(Date.now() - Number(n.zaman)) > 10 * 60 * 1000) return [null, hata('hata.niyet_gecersiz')];
  if (n.v === 2 && n.kullanici !== kullaniciAl(t)) return [null, hata('hata.niyet_baska_kullanici', 403)];
  const ham = kanonik(n);
  if (ham.length > 60000) return [null, hata('hata.niyet_buyuk', 413)];
  const anahtar = masaustuMu(t)
    ? await oturumAnahtari(t, n)
    : await crypto.subtle.importKey('spki', b64urlCoz(t.imza_acik), EC, false, ['verify']);
  if (!anahtar) return [null, hata('hata.masaustu_oturum_gecersiz', 403)];
  const tamam = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, anahtar, b64urlCoz(g.imza), new TextEncoder().encode(`kopru-niyet-v1\n${ham}`)).catch(() => false);
  if (!tamam) return [null, hata('hata.imza_gecersiz', 403)];
  return [{ niyet: n, ham, imza: g.imza }, null];
}

// Sunucuda doğrudan tüketilen imzalı niyet (Mac'e gitmeden iş gören: cihazı at, rutin): aynı niyet bir kez geçer.
// Mac'e giden niyetleri Mac kendisi tekrar denetler (yerel/imza.js); terminal ve dosya işleri kendi tablolarında
// niyet kimliğiyle tekildir. Döner: null (ilk kullanım) ya da hata yanıtı. Göç 032 uygulanmadıysa (tablo yok) eski
// davranış sürer (iş durmasın; günlükte görünür).
export async function niyetTuket(env, imzali) {
  const n = imzali.niyet;
  try {
    const r = await env.DB.prepare('INSERT INTO tuketilen_niyetler (id, telefon, tur, zaman) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
      .bind(String(n.id), String(n.telefon), String(n.tur), Date.now()).run();
    return r.meta?.changes ? null : hata('hata.niyet_kullanildi', 409);
  } catch (e) {
    if (/no such table/i.test(String(e.message))) { console.log('tuketilen_niyetler tablosu yok (göç 032 uygulanmadı)'); return null; }
    throw e;
  }
}
