// Kullanıcının cihazlar arası eşitlenen verileri: oturum düzeni (gruplama, etiketler, sabitler, gizliler),
// masaüstü tercihleri ve başka makinelerdeki oturumlarını masaüstünden görme / izleme / sürdürme uçları.
// Makineye özgü ayarlar (yollar, SSH, yerel servis) makinede kalır; kullanıcıya bağlı ayarlar kullanici_ayar
// tablosunda tutulur.

import { json, hata, yeniId, kisalt, cihazAdi, oturumId, VARSAYILAN_KULLANICI } from './ortak.js';
import { olayli } from './yayin.js';
import { adYaz } from './makine.js';

const AZAMI_JSON = 200000;

// Tek kullanıcı: ayar tek satırda (kullanici_ayar 'yerel'), oturumlar ortak liste.
const etkinBaglam = (url, g = {}) => ({ cihaz: cihazAdi(url.searchParams.get('cihaz') || g.cihaz), ben: VARSAYILAN_KULLANICI });

function jsonAlani(deger) {
  if (deger == null) return null;
  const s = typeof deger === 'string' ? deger : JSON.stringify(deger);
  if (s.length > AZAMI_JSON) return undefined;
  try {
    const n = JSON.parse(s);
    return n && typeof n === 'object' && !Array.isArray(n) ? JSON.stringify(n) : undefined;
  } catch { return undefined; }
}

function jsonCoz(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

async function ayarOku(env, url) {
  const { ben } = etkinBaglam(url);
  try {
    const r = await env.DB.prepare('SELECT duzen, tercihler, guncel FROM kullanici_ayar WHERE kullanici = ?').bind(ben).first();
    return json({ kullanici: ben, duzen: jsonCoz(r?.duzen), tercihler: jsonCoz(r?.tercihler), guncel: r?.guncel || 0 });
  } catch {
    return json({ kullanici: ben, duzen: null, tercihler: null, guncel: 0 });
  }
}

async function ayarYaz(env, url, g) {
  const { ben } = etkinBaglam(url, g);
  const duzen = g.duzen !== undefined ? jsonAlani(g.duzen) : null;
  const tercihler = g.tercihler !== undefined ? jsonAlani(g.tercihler) : null;
  if (duzen === undefined || tercihler === undefined) return hata('ayar verisi geçersiz');
  const simdi = Date.now();
  await env.DB.prepare(`INSERT INTO kullanici_ayar (kullanici, duzen, tercihler, guncel) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(kullanici) DO UPDATE SET
      duzen = COALESCE(?2, kullanici_ayar.duzen),
      tercihler = COALESCE(?3, kullanici_ayar.tercihler),
      guncel = ?4`).bind(ben, duzen, tercihler, simdi).run();
  return olayli(json({ ok: true, kullanici: ben, guncel: simdi }), { kaynak: 'ayar', id: ben });
}

// Tüm makinelerdeki oturumlar (tek ortak liste).
async function oturumListesi(env) {
  const { results } = await env.DB.prepare(
    `SELECT o.*, c.makine, COALESCE(o.hesap, c.hesap) AS hesap
     FROM oturumlar o LEFT JOIN cihazlar c ON c.ad = o.cihaz
     ORDER BY o.guncel DESC LIMIT 200`
  ).all();
  return json({ oturumlar: results });
}

async function oturumErisim(env, url, g, id) {
  const oid = oturumId(id);
  if (!oid) return [null, null, hata('oturum geçersiz')];
  const o = await env.DB.prepare(
    'SELECT o.*, c.makine, COALESCE(o.hesap, c.hesap) AS hesap FROM oturumlar o LEFT JOIN cihazlar c ON c.ad = o.cihaz WHERE o.id = ?'
  ).bind(oid).first();
  if (!o) return [null, null, hata('hata.oturum_yok', 404)];
  return [o, etkinBaglam(url, g), null];
}

function uyariAc(e) {
  if (e.tur !== 'uyari' || typeof e.metin !== 'string' || !e.metin.startsWith('{"m":')) return e;
  try {
    const { m, s, k, d } = JSON.parse(e.metin);
    return { ...e, metin: m ?? '', ...(typeof k === 'string' ? { metinKod: d ? { k, d } : { k }, simge: s || '' } : {}) };
  } catch { return { ...e, metin: '' }; }
}

async function oturumDetay(env, url, id) {
  const [o, , h] = await oturumErisim(env, url, {}, id);
  if (h) return h;
  const sonra = Number(url.searchParams.get('sonra')) || 0;
  const [olaylar, izinler, komutlar] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM olaylar WHERE oturum = ? AND id > ? ORDER BY id DESC LIMIT 400').bind(o.id, sonra),
    env.DB.prepare("SELECT * FROM izinler WHERE oturum = ? AND durum = 'bekliyor' ORDER BY olusma").bind(o.id),
    env.DB.prepare("SELECT id, tur, durum, sonuc, olusma, guncel FROM komutlar WHERE oturum = ? AND durum IN ('bekliyor', 'alindi', 'calisiyor') ORDER BY olusma DESC LIMIT 5").bind(o.id),
  ]);
  return json({ oturum: o, olaylar: olaylar.results.reverse().map(uyariAc), izinler: izinler.results, komutlar: komutlar.results });
}

// Uzak makinedeki oturumun geçmiş dökümünü isteme: kaynak makinenin servisine 'gecmis' komutu bırakır.
async function oturumGecmisIste(env, url, id, g) {
  const [o, baglam, h] = await oturumErisim(env, url, g, id);
  if (h) return h;
  const bekleyen = await env.DB.prepare(
    "SELECT id FROM komutlar WHERE cihaz = ? AND oturum = ? AND tur = 'gecmis' AND durum IN ('bekliyor', 'alindi', 'calisiyor') AND guncel > ? LIMIT 1"
  ).bind(o.cihaz, o.id, Date.now() - 30000).first();
  if (bekleyen) return json({ ok: true, komut: bekleyen.id, zaten: true });
  const kid = (g.niyet && g.imza && oturumId(g.id)) || yeniId(), simdi = Date.now();
  await env.DB.prepare(
    "INSERT INTO komutlar (id, cihaz, tur, oturum, durum, olusma, guncel, niyet, imza, kullanici) VALUES (?, ?, 'gecmis', ?, 'bekliyor', ?, ?, ?, ?, ?)"
  ).bind(kid, o.cihaz, o.id, simdi, simdi, g.niyet ? String(g.niyet).slice(0, 25000) : null, g.imza ? String(g.imza).slice(0, 200) : null, baglam.ben).run();
  return olayli(json({ ok: true, komut: kid }), { kaynak: 'komut', id: kid, cihaz: o.cihaz });
}

// Masaüstünden oturum yeniden adlandırma: sunucudaki oturumlar.baslik güncellenir; oturum başka makinedeyse
// ve imzalı niyet verilmişse kaynak makineye 'ad' komutu da bırakılır.
async function oturumAdDegistir(env, url, id, g) {
  const oid = oturumId(id);
  const ad = kisalt(String(g.ad || '').trim(), 120);
  if (!oid || !ad) return hata('hata.ad_bos');
  const mevcut = await env.DB.prepare('SELECT id FROM oturumlar WHERE id = ?').bind(oid).first();
  if (!mevcut) {
    const baglam = etkinBaglam(url, g);
    if (!baglam.cihaz) return hata('hata.oturum_yok', 404);
    await adYaz(env, oid, baglam.cihaz, ad, 'ozel');
    return olayli(json({ ok: true }), { kaynak: 'oturum', id: oid, cihaz: baglam.cihaz });
  }
  const [o, baglam, h] = await oturumErisim(env, url, g, oid);
  if (h) return h;
  await adYaz(env, o.id, o.cihaz, ad, 'ozel');
  if (o.cihaz && o.cihaz !== baglam.cihaz && g.niyet && g.imza) {
    const kid = oturumId(g.id) || yeniId(), simdi = Date.now();
    await env.DB.prepare(
      "INSERT INTO komutlar (id, cihaz, tur, oturum, metin, durum, olusma, guncel, niyet, imza, kullanici) VALUES (?, ?, 'ad', ?, ?, 'bekliyor', ?, ?, ?, ?, ?)"
    ).bind(kid, o.cihaz, o.id, ad, simdi, simdi, String(g.niyet).slice(0, 25000), String(g.imza).slice(0, 200), baglam.ben).run();
  }
  return olayli(json({ ok: true }), { kaynak: 'oturum', id: o.id, cihaz: o.cihaz });
}

// Uzak makinedeki oturuma masaüstünden mesaj gönderme / sürdürme.
async function oturumSurdur(env, url, id, g) {
  const [o, baglam, h] = await oturumErisim(env, url, g, id);
  if (h) return h;
  const metin = String(g.metin || '').trim().slice(0, 20000);
  if (!metin) return hata('hata.mesaj_bos');
  if (/^\s*!/.test(metin)) return hata('hata.kabuk_komutu');
  const kid = (g.niyet && g.imza && oturumId(g.id)) || yeniId(), simdi = Date.now();
  const yer = g.yer === 'masaustu' ? 'masaustu' : 'arka';
  const model = typeof g.model === 'string' && /^[\w.\-[\]]{1,64}$/.test(g.model) ? g.model : null;
  const efor = ['low', 'medium', 'high', 'xhigh', 'max'].includes(g.efor) ? g.efor : null;
  await env.DB.prepare(
    "INSERT INTO komutlar (id, cihaz, tur, cwd, oturum, metin, yer, chrome, model, efor, durum, olusma, guncel, niyet, imza, kullanici) VALUES (?, ?, 'surdur', ?, ?, ?, ?, ?, ?, ?, 'bekliyor', ?, ?, ?, ?, ?)"
  ).bind(kid, o.cihaz, o.cwd || null, o.id, metin, yer, g.chrome ? 1 : null, model, efor, simdi, simdi,
    g.niyet ? String(g.niyet).slice(0, 25000) : null, g.imza ? String(g.imza).slice(0, 200) : null, baglam.ben).run();
  return olayli(json({ ok: true, id: kid }), { kaynak: 'komut', id: kid, cihaz: o.cihaz });
}

export async function kullaniciEsitlemeMakine(env, y, parca, url, govde) {
  if (parca[0] === 'kullanici' && parca[1] === 'ayar' && parca.length === 2) {
    if (y === 'GET') return ayarOku(env, url);
    if (y === 'POST') return ayarYaz(env, url, await govde());
  }
  if (parca[0] === 'oturumlar' && parca.length === 1 && y === 'GET') return oturumListesi(env);
  if (parca[0] === 'oturum' && parca.length === 2 && y === 'GET') return oturumDetay(env, url, parca[1]);
  if (parca[0] === 'oturum' && parca.length === 3 && y === 'POST') {
    if (parca[2] === 'gecmis') return oturumGecmisIste(env, url, parca[1], await govde());
    if (parca[2] === 'ad') return oturumAdDegistir(env, url, parca[1], await govde());
    if (parca[2] === 'surdur') return oturumSurdur(env, url, parca[1], await govde());
  }
  return null;
}
