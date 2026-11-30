// Kendi sunucun (sunucu_modu: 'yerel'): telefonun ve ikinci bilgisayarın 6 rakamlı kodla / QR ile eşleşmesi.
// Yalnız masaüstü uygulamasının başlattığı yerel sunucuda (ayar.yerel_eslesme) yüklenir; Cloudflare Worker'da yoktur.
//
// Akış: masaüstü "Cihaz ekle" → POST /yerel/kod (yönetim jetonu, yalnız 127.0.0.1) → 6 rakam, 10 dk, tek kullanım.
// Yeni cihaz POST /bagla { kod, tur, ad, meydan } → kod silinir (tek adım), "bekleyen istek" açılır, cihaza yalnız
// istek kimliği + bekleme sırrı döner. Masaüstü onaylayana kadar cihazın hiçbir anahtarı yoktur: anahtar onaydan sonra
// POST /bagla/durum ile bir kez verilir (telefon: telefonlar tablosu, bilgisayar: makineler tablosu; ikisinde de yalnız karması).
// Deneme sınırı: IP başına 10 dk'da 5, toplamda 100 hatalı deneme; bir koda 20 hatalı deneme gelirse kod iptal olur.
// Sunucu kimliği: ECDSA P-256 anahtarı (kimlik.json). QR'daki parmak izi = SHA-256(SPKI), base64url. /bagla yanıtı cihazın
// meydan sözcüğünü imzalar; QR'la gelen cihaz parmak izini, kodla gelen cihaz ilk gördüğünü saklar.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const SURE_MS = 10 * 60 * 1000;
export const IP_SINIRI = 5;
export const TOPLAM_SINIR = 100;
export const KOD_SINIRI = 20;
export const QR_SURUM = 1;
const UYGULAMA_KOKENI = 'https://localhost';
const TURLER = ['telefon', 'bilgisayar'];
const TUNEL_ADRES = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;

const SEMA = `
CREATE TABLE IF NOT EXISTS yerel_kodlar (ozet TEXT PRIMARY KEY, bitis INTEGER NOT NULL, hata INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS yerel_hatalar (ip TEXT NOT NULL, zaman INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS yerel_hata_zaman ON yerel_hatalar(zaman);
CREATE TABLE IF NOT EXISTS yerel_istekler (
  id TEXT PRIMARY KEY, sir TEXT NOT NULL, tur TEXT NOT NULL, ad TEXT NOT NULL, ip TEXT, olusma INTEGER NOT NULL,
  durum TEXT NOT NULL, kimlik TEXT, dis_adres TEXT
);`;

const hex = n => crypto.randomBytes(n).toString('hex');
const ozet = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const esit = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const yerelIpMi = ip => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(ip || ''));

// 6 rakam: boşluk ve tire atılır ("482 913" de olur).
export const kodTemizle = k => { const s = String(k ?? '').replace(/[\s-]/g, ''); return /^\d{6}$/.test(s) ? s : null; };

// Cihaz adı (sunucu/src/ortak.js cihazAdi ile aynı kural); geçersizse varsayılan.
export function adTemizle(ad, varsayilan) {
  const s = String(ad ?? '').trim().slice(0, 32);
  return /^[\p{L}\p{N} _.'-]{1,32}$/u.test(s) && /[\p{L}\p{N}]/u.test(s) ? s : varsayilan;
}

// QR içeriği: bridg3://bagla?v=1&c=<kod>&y=<ip:port,...>&p=<parmak izi>&a=<ana cihaz adı>[&d=<dış adres>]
// d: dışarıdan bağlanma (tünel, https) adresi; tünel kapalıyken yok (bkz. masaustu/ana/tunel.js).
export function qrMetni({ kod, adresler = [], port, parmak, ad, dis }) {
  const q = new URLSearchParams({ v: String(QR_SURUM), c: kod, y: adresler.map(a => `${a}:${port}`).join(','), p: parmak });
  if (ad) q.set('a', ad);
  if (dis) q.set('d', dis);
  return `bridg3://bagla?${q}`;
}

// Sunucunun imza anahtarı: ilk açılışta üretilir, kimlik.json (0600) içinde kalır.
export function kimlikYukle(dizin) {
  const dosya = path.join(dizin, 'kimlik.json');
  let k = null;
  try { k = JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch {}
  if (!k?.ozel || !k?.gizli) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    k = { ozel: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), gizli: hex(32) };
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    fs.writeFileSync(dosya, JSON.stringify(k), { mode: 0o600 });
  }
  const ozel = crypto.createPrivateKey({ key: Buffer.from(k.ozel, 'base64'), format: 'der', type: 'pkcs8' });
  const spki = crypto.createPublicKey(ozel).export({ type: 'spki', format: 'der' });
  return {
    acik: spki.toString('base64url'),
    parmak: crypto.createHash('sha256').update(spki).digest('base64url'),
    // WebCrypto ile doğrulanabilsin diye ham (r||s) imza.
    imzala: metin => crypto.sign('sha256', Buffer.from(metin), { key: ozel, dsaEncoding: 'ieee-p1363' }).toString('base64url'),
    kodOzeti: kod => crypto.createHmac('sha256', k.gizli).update(kod).digest('hex'),
  };
}

const yanit = (veri, kod = 200, koken) => new Response(JSON.stringify(veri), { status: kod, headers: {
  'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  ...(koken === UYGULAMA_KOKENI ? { 'access-control-allow-origin': UYGULAMA_KOKENI, vary: 'origin' } : {}),
} });

// db: D1 uyumlu (mac-sunucu/d1.mjs). ad(): bu bilgisayarın görünen adı; adresler(): yerel IPv4 listesi; port(): dinlenen port;
// disAdres(): tünel adresi (yoksa ''); yonetim: masaüstünün yönetim jetonu (ayar.json yonetim_jetonu).
// tunelDegisti(adres): masaüstü yeni tünel adresini bildirince (POST /yerel/tunel); sunucu.mjs saklar ve bağlı telefonlara yayınlar.
export async function eslesmeKur({ db, dizin, yonetim, ad = () => '', adresler = () => [], port = () => 0, disAdres = () => '', tunelDegisti = () => {}, simdi = () => Date.now(), kodUret }) {
  for (const s of SEMA.split(';').map(x => x.trim()).filter(Boolean)) await db.exec(s);
  const kimlik = kimlikYukle(dizin);
  const yeniKod = kodUret || (() => String(crypto.randomInt(0, 1e6)).padStart(6, '0'));

  async function hataYaz(ip) {
    await db.prepare('INSERT INTO yerel_hatalar (ip, zaman) VALUES (?, ?)').bind(ip, simdi()).run();
  }

  // --- Cihazın uçları (kimliksiz; deneme sınırlı) ---
  async function bagla(govde, ip, koken) {
    const s = simdi();
    await db.prepare('DELETE FROM yerel_hatalar WHERE zaman < ?').bind(s - SURE_MS).run();
    const ipH = await db.prepare('SELECT COUNT(*) AS n FROM yerel_hatalar WHERE ip = ?').bind(ip).first('n');
    const tumH = await db.prepare('SELECT COUNT(*) AS n FROM yerel_hatalar').first('n');
    if (ipH >= IP_SINIRI || tumH >= TOPLAM_SINIR) return yanit({ hata: 'cok_deneme' }, 429, koken);
    const kod = kodTemizle(govde.kod);
    const tur = TURLER.includes(govde.tur) ? govde.tur : null;
    if (!kod || !tur) { await hataYaz(ip); return yanit({ hata: 'kod_gecersiz' }, 403, koken); }
    // Okuma ile silme tek adımda: aynı kodla gelen iki istekten yalnız biri kazanır.
    const k = await db.prepare('DELETE FROM yerel_kodlar WHERE ozet = ? AND bitis > ? RETURNING ozet').bind(kimlik.kodOzeti(kod), s).first();
    if (!k) {
      await hataYaz(ip);
      // Geçerli koda hatalı deneme sayılır; sınırı aşan kod iptal olur.
      await db.prepare('UPDATE yerel_kodlar SET hata = hata + 1 WHERE bitis > ?').bind(s).run();
      await db.prepare('DELETE FROM yerel_kodlar WHERE hata >= ?').bind(KOD_SINIRI).run();
      return yanit({ hata: 'kod_gecersiz' }, 403, koken);
    }
    const id = hex(8), sir = hex(32);
    const cihazAd = adTemizle(govde.ad, tur === 'telefon' ? 'Telefon' : 'Bilgisayar');
    await db.prepare("INSERT INTO yerel_istekler (id, sir, tur, ad, ip, olusma, durum, dis_adres) VALUES (?, ?, ?, ?, ?, ?, 'bekliyor', ?)")
      .bind(id, ozet(sir), tur, cihazAd, String(ip).slice(0, 64), s, disAdres() || null).run();
    const meydan = typeof govde.meydan === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(govde.meydan) ? govde.meydan : null;
    return yanit({
      id, sir, durum: 'bekliyor',
      sunucu: { ad: ad(), parmak: kimlik.parmak, acik: kimlik.acik, ...(meydan ? { imza: kimlik.imzala(`bridg3-bagla:${meydan}:${id}`) } : {}) },
    }, 202, koken);
  }

  // Bilgisayar adı makinelerde ya da cihazlarda varsa sonuna sayı eklenir.
  async function bosAd(taban) {
    for (let i = 1; i < 100; i++) {
      const aday = i === 1 ? taban : `${taban.slice(0, 29)} ${i}`;
      const var_ = await db.prepare('SELECT 1 AS v FROM makineler WHERE cihaz = ? UNION SELECT 1 FROM cihazlar WHERE ad = ?').bind(aday, aday).first();
      if (!var_) return aday;
    }
    return `${taban.slice(0, 20)} ${hex(3)}`;
  }

  async function durum(govde, koken) {
    const id = String(govde.id || ''), sir = String(govde.sir || '');
    const r = /^[0-9a-f]{16}$/.test(id) ? await db.prepare('SELECT * FROM yerel_istekler WHERE id = ?').bind(id).first() : null;
    if (!r || !esit(r.sir, ozet(sir))) return yanit({ hata: 'istek_yok' }, 404, koken);
    if (r.durum === 'bekliyor' && simdi() - r.olusma > SURE_MS) {
      await db.prepare("UPDATE yerel_istekler SET durum = 'sure' WHERE id = ? AND durum = 'bekliyor'").bind(id).run();
      return yanit({ durum: 'sure' }, 410, koken);
    }
    if (r.durum === 'bekliyor') return yanit({ durum: 'bekliyor' }, 200, koken);
    if (r.durum === 'ret') return yanit({ durum: 'ret' }, 403, koken);
    if (r.durum !== 'izin') return yanit({ durum: r.durum }, 410, koken);
    // Anahtar yalnız bir kez verilir: izin → alindi tek adımda.
    const al = await db.prepare("UPDATE yerel_istekler SET durum = 'alindi' WHERE id = ? AND durum = 'izin' RETURNING id").bind(id).first();
    if (!al) return yanit({ durum: 'alindi' }, 410, koken);
    const s = simdi();
    if (r.tur === 'telefon') {
      const tid = hex(8), token = hex(32);
      await db.prepare("INSERT INTO telefonlar (id, ad, ozet, olusma, son, onayli, kullanici) VALUES (?, ?, ?, ?, ?, 1, 'yerel')").bind(tid, r.ad, ozet(token), s, s).run();
      await db.prepare('UPDATE yerel_istekler SET kimlik = ? WHERE id = ?').bind(tid, id).run();
      return yanit({ durum: 'tamam', tur: 'telefon', id: tid, ad: r.ad, token, tunel_adresi: disAdres() || '' }, 200, koken);
    }
    const cihaz = await bosAd(r.ad), anahtar = hex(32);
    await db.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?)').bind(cihaz, ozet(anahtar), s).run();
    await db.prepare('UPDATE yerel_istekler SET kimlik = ? WHERE id = ?').bind(cihaz, id).run();
    return yanit({ durum: 'tamam', tur: 'bilgisayar', cihaz, anahtar, tunel_adresi: disAdres() || '' }, 200, koken);
  }

  // --- Masaüstünün uçları (yalnız 127.0.0.1 + yönetim jetonu) ---
  async function kodOlustur() {
    const kod = yeniKod(), bitis = simdi() + SURE_MS;
    // Aynı anda tek geçerli kod: yenisi eskisini siler.
    await db.batch([db.prepare('DELETE FROM yerel_kodlar'), db.prepare('INSERT INTO yerel_kodlar (ozet, bitis) VALUES (?, ?)').bind(kimlik.kodOzeti(kod), bitis)]);
    const a = adresler(), p = port(), dis = disAdres() || '';
    return { kod, bitis, adresler: a, port: p, parmak: kimlik.parmak, dis_adres: dis, qr: qrMetni({ kod, adresler: a, port: p, parmak: kimlik.parmak, ad: ad(), dis }) };
  }
  async function bekleyenler() {
    const { results } = await db.prepare("SELECT id, tur, ad, ip, olusma FROM yerel_istekler WHERE durum = 'bekliyor' AND olusma > ? ORDER BY olusma").bind(simdi() - SURE_MS).all();
    return results;
  }
  async function karar(govde) {
    const id = String(govde.id || '');
    const r = await db.prepare(`UPDATE yerel_istekler SET durum = ? WHERE id = ? AND durum = 'bekliyor' AND olusma > ? RETURNING id`)
      .bind(govde.izin === true ? 'izin' : 'ret', id, simdi() - SURE_MS).first();
    return r ? { ok: true } : null;
  }
  async function cihazlar() {
    const kayit = new Map();
    for (const r of (await db.prepare("SELECT tur, kimlik, ip, dis_adres, olusma FROM yerel_istekler WHERE durum = 'alindi' AND kimlik IS NOT NULL").all()).results) kayit.set(`${r.tur}:${r.kimlik}`, r);
    const ek = (tur, k) => { const r = kayit.get(`${tur}:${k}`); return { ip: r?.ip || null, dis_adres: r?.dis_adres || null, tunel_adresi: r?.dis_adres || null }; };
    const m = (await db.prepare('SELECT m.cihaz, m.olusma, m.son, c.platform, c.son AS gorulme FROM makineler m LEFT JOIN cihazlar c ON c.ad = m.cihaz ORDER BY m.olusma').all()).results;
    const t = (await db.prepare("SELECT id, ad, olusma, son FROM telefonlar WHERE iptal = 0 AND onayli = 1 AND COALESCE(tur, 'telefon') = 'telefon' ORDER BY olusma").all()).results;
    return {
      bilgisayarlar: m.map(x => ({ id: x.cihaz, ad: x.cihaz, platform: x.platform || null, son: Math.max(x.son || 0, x.gorulme || 0) || null, olusma: x.olusma, bu: x.cihaz === ad(), ...ek('bilgisayar', x.cihaz) })),
      telefonlar: t.map(x => ({ id: x.id, ad: x.ad, son: x.son || null, olusma: x.olusma, ...ek('telefon', x.id) })),
    };
  }
  async function kaldir(govde) {
    const id = String(govde.id || '');
    if (govde.tur === 'telefon') {
      const r = await db.prepare('UPDATE telefonlar SET iptal = 1 WHERE id = ? AND iptal = 0 RETURNING id').bind(id).first();
      if (r) await db.prepare('DELETE FROM abonelikler WHERE telefon = ?').bind(id).run();
      return r ? { ok: true } : null;
    }
    if (govde.tur === 'bilgisayar') {
      if (id === ad()) return { hata: 'kendisi' };
      const r = await db.prepare('DELETE FROM makineler WHERE cihaz = ? RETURNING cihaz').bind(id).first();
      return r ? { ok: true } : null;
    }
    return null;
  }
  // Bu bilgisayarın kendi köprü anahtarı (masaüstü ilk açılışta alır; varsa yenilenir).
  async function kendim() {
    const cihaz = adTemizle(ad(), null);
    if (!cihaz) return null;
    const anahtar = hex(32);
    await db.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?) ON CONFLICT(cihaz) DO UPDATE SET ozet = excluded.ozet')
      .bind(cihaz, ozet(anahtar), simdi()).run();
    return { cihaz, anahtar };
  }

  // Tünel adresi değişti: eşleşmiş cihaz kayıtları güncellenir (cihazlar() tunel_adresi), sonra yayın (tunelDegisti).
  async function tunelYaz(govde) {
    const a = String(govde.adres || '');
    if (a && !TUNEL_ADRES.test(a)) return { hata: 'adres_gecersiz' };
    await db.prepare("UPDATE yerel_istekler SET dis_adres = ? WHERE durum = 'alindi'").bind(a || null).run();
    await tunelDegisti(a);
    return { ok: true, adres: a };
  }

  // Telefon bağlantıyı kaybedince yerel ağda bilgisayarı bulup güncel tünel adresini sorar. Kimliksiz (anahtar ağa
  // gönderilmez); yanıt sunucu anahtarıyla imzalıdır, telefon eşleşmede sakladığı parmak iziyle doğrular.
  function adresVer(govde, koken) {
    const meydan = typeof govde.meydan === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(govde.meydan) ? govde.meydan : null;
    if (!meydan) return yanit({ hata: 'meydan_gerekli' }, 400, koken);
    const dis = disAdres() || '';
    return yanit({ bridg3: true, parmak: kimlik.parmak, acik: kimlik.acik, dis, imza: kimlik.imzala(`bridg3-adres:${meydan}:${dis}`) }, 200, koken);
  }

  async function govdeAl(istek) { try { const g = await istek.json(); return g && typeof g === 'object' ? g : {}; } catch { return {}; } }

  // Döner: Response (bu modülün ucuysa) ya da null (Worker'a geçer).
  async function isle(istek, ip) {
    const url = new URL(istek.url), y = url.pathname, koken = istek.headers.get('origin');
    if (y === '/bagla' || y.startsWith('/bagla/')) {
      if (istek.method === 'OPTIONS') return new Response(null, { status: 204, headers: koken === UYGULAMA_KOKENI ? { 'access-control-allow-origin': UYGULAMA_KOKENI, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin' } : {} });
      if (y === '/bagla/kimlik' && istek.method === 'GET') return yanit({ bridg3: true, v: QR_SURUM, ad: ad(), parmak: kimlik.parmak }, 200, koken);
      if (istek.method !== 'POST') return yanit({ hata: 'yok' }, 404, koken);
      if (!/^application\/json\b/.test(istek.headers.get('content-type') || '')) return yanit({ hata: 'json_gerekli' }, 415, koken);
      if (y === '/bagla') return bagla(await govdeAl(istek), ip, koken);
      if (y === '/bagla/durum') return durum(await govdeAl(istek), koken);
      if (y === '/bagla/adres') return adresVer(await govdeAl(istek), koken);
      return yanit({ hata: 'yok' }, 404, koken);
    }
    if (y.startsWith('/yerel/')) {
      const m = /^Bearer (\S+)$/.exec(istek.headers.get('authorization') || '');
      if (!yerelIpMi(ip) || !yonetim || !m || !esit(m[1], yonetim)) return yanit({ hata: 'yok' }, 404);
      const g = istek.method === 'POST' ? await govdeAl(istek) : {};
      const sonuc = y === '/yerel/kod' && istek.method === 'POST' ? await kodOlustur()
        : y === '/yerel/bekleyen' ? await bekleyenler()
        : y === '/yerel/karar' && istek.method === 'POST' ? await karar(g)
        : y === '/yerel/cihazlar' ? await cihazlar()
        : y === '/yerel/kaldir' && istek.method === 'POST' ? await kaldir(g)
        : y === '/yerel/kendim' && istek.method === 'POST' ? await kendim()
        : y === '/yerel/tunel' && istek.method === 'POST' ? await tunelYaz(g)
        : y === '/yerel/kimlik' ? { ad: ad(), parmak: kimlik.parmak, adresler: adresler(), port: port(), dis_adres: disAdres() || '' }
        : undefined;
      if (sonuc === undefined) return yanit({ hata: 'yok' }, 404);
      if (sonuc === null) return yanit({ hata: 'bulunamadi' }, 404);
      if (sonuc?.hata) return yanit(sonuc, 409);
      return yanit(sonuc);
    }
    return null;
  }

  return { isle, kimlik, kodOlustur, bekleyenler, karar, cihazlar, kaldir, tunelYaz };
}
