// Hesap odaklı model (belgeler/cok-kullanici-tasarim.md, aşama 1–2): sunucu yuvaların (cihaz satırları)
// makine ve hesap alanlarını doldurur, hesap listesini tutar ve seçim için ortamı kurar. Seçimin kendisi
// mcp/isci-sec.js'tedir (sec): telefon /t/sec ile sorar, MCP ve masaüstü /durum verisiyle kendisi seçer.
// Sonuç her zaman bir yuva adıdır (kime); servis, imzalar ve eski alanlar değişmez.

import { hesapListesi, hesapOzeti, makineTahmini, yuvaHesabi } from '../../mcp/isci-sec.js';
import { cihazAdi, ayarAl } from './ortak.js';
import { yetenekOku } from './yetenek.js';

const HESAP_KIMLIGI = /^[0-9a-f]{12}$/;
const CALISAN_MS = 6 * 3600 * 1000; // bundan eski "çalışıyor" oturum makinenin iş sayısına girmez (kapanışı kaçmış)
const KLASOR_SINIRI = 300;

// Servisin bildirdiği bilgisayar adı ("Ev-Mac.local" → "Ev-Mac"); geçersizse null.
export const bilgisayarAdi = s => cihazAdi(String(s || '').replace(/\.(local|lan|home|localdomain)$/i, '').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 32));

// Servis yoklamasında (GET /cihaz): yuvanın makinesi ve hesabı boşsa doldurulur, kullanıcının verdiği ad korunur.
// Makine: aynı bilgisayardaki başka yuvanın makinesi, yoksa bilgisayar adı (ilk kurulum), o da yoksa önek tahmini.
// Gemini CLI yuvası (tur=gemini, -GM) Gemini, Codex yuvası (tur=codex, -CX) Codex, OpenCode yuvası (tur=opencode, -OC) OpenCode hesabıdır. Değişen bir şey yoksa yazılmaz.
export function yuvaDoldur(env, ad, { bilgisayar, tur } = {}) {
  const b = bilgisayarAdi(bilgisayar), hesap = tur === 'gemini' || /-gm$/i.test(ad) ? 'gemini' : tur === 'codex' || /-cx$/i.test(ad) ? 'codex' : tur === 'opencode' || /-(oc|yerel)$/i.test(ad) ? 'opencode' : null;
  return env.DB.prepare(`UPDATE cihazlar SET
      bilgisayar = COALESCE(?2, bilgisayar),
      makine = COALESCE(makine, (SELECT c2.makine FROM cihazlar c2 WHERE c2.bilgisayar = ?2 AND c2.ad != cihazlar.ad AND c2.makine IS NOT NULL ORDER BY c2.ad LIMIT 1), ?3),
      hesap = COALESCE(hesap, ?4)
    WHERE ad = ?1 AND (makine IS NULL OR (hesap IS NULL AND ?4 IS NOT NULL) OR (?2 IS NOT NULL AND bilgisayar IS NOT ?2))`)
    .bind(ad, b, b || makineTahmini(ad), hesap).run();
}

// Eklentinin bildirdiği hesap kimliği (kullanim.hesap) yuvaya yazılır; ilk kez görülen Claude hesabı sıradaki
// "Hesap N" adıyla eklenir (göçteki ilk sıralama: Mac'teki hesap 1). Gemini, Codex ve OpenCode yuvalarının hesabı değişmez.
export async function hesapKaydet(env, ad, hesap) {
  if (!HESAP_KIMLIGI.test(String(hesap || ''))) return;
  await env.DB.prepare("UPDATE cihazlar SET hesap = ? WHERE ad = ? AND hesap IS NOT ? AND IFNULL(hesap, '') NOT IN ('gemini', 'codex', 'opencode')").bind(hesap, ad, hesap).run();
  if (await env.DB.prepare('SELECT 1 FROM hesaplar WHERE id = ?').bind(hesap).first()) return;
  const { results } = await env.DB.prepare('SELECT id, ad, tur, sira FROM hesaplar').all();
  const yeni = hesapListesi({ hesaplar: results, cihazlar: [{ ad, son: 0, hesap }] }).find(h => h.id === hesap);
  await env.DB.prepare('INSERT OR IGNORE INTO hesaplar (id, ad, tur, sira, olusma) VALUES (?, ?, ?, ?, ?)').bind(hesap, yeni.ad, 'claude', yeni.sira, Date.now()).run();
}

const taban = y => String(y || '').split(/[\\/]+/).filter(Boolean).pop() || '';

// Seçim ortamı (mcp/isci-sec.js sec): yuvalar, birleşik kullanım, hesaplar, makine başına iş sayısı, acil.
// klasorler: yuva başına bilinen klasörler (eklentinin bildirdiği ve oturum açılmış olanlar); taban: yalnız klasör adı
// (makine yanıtında yol göndermemek ve küçük tutmak için; dosya puanı klasör adıyla da eşleşir).
export async function secimOrtami(env, { klasorler = false, taban: yalnizTaban = false, simdi = Date.now(), cihazSatirlari = null, eklentiSatirlari = null, ayar = null } = {}) {
  const sorgular = [
    ...(cihazSatirlari ? [] : [env.DB.prepare('SELECT ad, platform, son, tailscale, bosta, yetenek, makine, hesap FROM cihazlar ORDER BY ad')]),
    ...(eklentiSatirlari ? [] : [env.DB.prepare('SELECT cihaz, veri, guncel FROM eklenti')]),
    env.DB.prepare('SELECT id, ad, tur, sira FROM hesaplar ORDER BY sira, ad'),
    env.DB.prepare(`SELECT cihaz AS ad, COUNT(*) AS n FROM oturumlar WHERE durum IN ('calisiyor', 'onay') AND guncel > ? GROUP BY cihaz
      UNION ALL SELECT kime AS ad, COUNT(*) AS n FROM gorevler WHERE durum = 'bekliyor' AND guncel > ? GROUP BY kime`).bind(simdi - CALISAN_MS, simdi - CALISAN_MS),
  ];
  if (klasorler) sorgular.push(env.DB.prepare('SELECT DISTINCT cihaz, cwd FROM oturumlar WHERE cwd IS NOT NULL AND guncel > ?').bind(simdi - 30 * 24 * 3600 * 1000));
  const sonuclar = await env.DB.batch(sorgular);
  let idx = 0;
  const cSatir = cihazSatirlari || sonuclar[idx++].results;
  const eSatir = eklentiSatirlari || sonuclar[idx++].results;
  const h = sonuclar[idx++], i = sonuclar[idx++], o = klasorler ? sonuclar[idx++] : null;
  const kullanim = {}, kl = {};
  for (const r of eSatir) {
    let v = {};
    try { v = JSON.parse(r.veri || '{}'); } catch {}
    if (v.kullanim) kullanim[r.cihaz] = { ...v.kullanim, guncel: r.guncel };
    if (klasorler && Array.isArray(v.klasorler)) kl[r.cihaz] = v.klasorler.filter(x => typeof x === 'string');
  }
  if (o) for (const r of o.results) (kl[r.cihaz] ||= []).push(r.cwd);
  const isler = {};
  for (const r of i.results) isler[r.ad] = (isler[r.ad] || 0) + r.n;
  const acil = ayar ? ayar.acil : (await ayarAl(env)).acil;
  const ortam = {
    simdi, kullanim, isler, hesaplar: h.results, acil,
    cihazlar: cSatir.map(x => ({
      ad: x.ad, platform: x.platform, son: x.son, tailscale: x.tailscale,
      bosta: x.bosta, yetenek: yetenekOku(x.yetenek), makine: x.makine, hesap: x.hesap,
    })),
  };
  if (klasorler) ortam.klasorler = Object.fromEntries(Object.entries(kl).map(([ad, l]) => [ad, [...new Set(yalnizTaban ? l.map(taban).filter(Boolean) : l)].slice(0, KLASOR_SINIRI)]));
  return ortam;
}

// /durum yanıtlarına eklenen alanlar (eski alanlar aynen kalır): hesaplar (hesap başına tek kota) ve yuva → hesap.
export function hesapAlanlari(o) {
  return {
    hesaplar: hesapOzeti(o),
    yuvalar: Object.fromEntries(o.cihazlar.map(c => [c.ad, yuvaHesabi(c, o.kullanim) || null])),
    isler: o.isler,
  };
}

const gorunenAd = s => { const t = String(s || '').trim().replace(/\s+/g, ' '); return t && t.length <= 32 && /^[\p{L}\p{N} _.'-]+$/u.test(t) ? t : null; };

// Ayarlar → Hesaplar: hesabın görünen adı. Ad benzersizdir (kime: "Ek hesap" bir hesaba çözülsün). Hata: sözlük anahtarı (hata(h)).
export async function hesapAdlandir(env, id, ad) {
  const yeni = gorunenAd(ad);
  if (!yeni) return 'hata.ad_kurali';
  if (yeni.toLocaleLowerCase('tr') === 'otomatik') return 'hata.ad_otomatik';
  const { results } = await env.DB.prepare('SELECT id, ad FROM hesaplar').all();
  if (!results.some(h => h.id === id)) return 'hata.hesap_yok';
  if (results.some(h => h.id !== id && h.ad.toLocaleLowerCase('tr') === yeni.toLocaleLowerCase('tr'))) return 'hata.ad_baska_hesapta';
  if (await env.DB.prepare('SELECT 1 FROM cihazlar WHERE ad = ?').bind(yeni).first()) return 'hata.ad_yuva';
  await env.DB.prepare('UPDATE hesaplar SET ad = ? WHERE id = ?').bind(yeni, id).run();
  return null;
}

// Ayarlar → Makineler: makinenin görünen adı; o makinedeki bütün yuvalar birlikte değişir.
export async function makineAdlandir(env, eski, ad) {
  const yeni = gorunenAd(ad);
  if (!yeni) return 'hata.ad_kurali';
  const r = await env.DB.prepare('UPDATE cihazlar SET makine = ? WHERE makine = ?').bind(yeni, String(eski || '')).run();
  return r.meta?.changes ? null : 'hata.makine_yok';
}

// Seçim gerekçesinin kodu (isci-sec nedenler: [{ k: 'secim.neden.*', d }]; d değeri metin, sayı ya da yine kodlu
// gerekçe dizisi). Geçmezse null; telefon ve masaüstü kodu kendi dilinde gösterir, Türkçe metin eski alan olarak kalır.
const NEDEN_KODU = /^secim\.neden\.[a-z_]{1,40}$/;
function kodluMu(x, derin = 0) {
  if (!x || typeof x !== 'object' || !NEDEN_KODU.test(String(x.k))) return false;
  if (x.d === undefined) return true;
  if (!x.d || typeof x.d !== 'object' || Array.isArray(x.d) || Object.keys(x.d).length > 6) return false;
  return Object.values(x.d).every(v => (typeof v === 'string' && v.length <= 120) || Number.isFinite(v)
    || (derin < 1 && Array.isArray(v) && v.length <= 12 && v.every(y => kodluMu(y, derin + 1))));
}
export const nedenlerTemizle = l => (Array.isArray(l) && l.length && l.length <= 10 && l.every(x => kodluMu(x)) ? l : null);
// Saklama: kod varsa gerekçe { m: Türkçe metin, k: kodlar } JSON'u olarak neden sütununda durur (göç gerekmez);
// okurken nedenAc ayırır. Eski satırlar düz metindir.
const NEDEN_JSON = '{"m":';
export function nedenAc(g) {
  if (typeof g?.neden !== 'string' || !g.neden.startsWith(NEDEN_JSON)) return g;
  try { const { m, k } = JSON.parse(g.neden); return { ...g, neden: m || null, nedenler: nedenlerTemizle(k) || undefined }; } catch { return { ...g, neden: null }; }
}

// Görevin hesap, makine, sabit ve neden alanları (gösterim için; imzaya girmez). Hesap ve makine hedef yuvanındır
// (gönderenin söylediği yalnız yuva bilinmiyorsa); sabit ve neden (ve kodu, nedenler) gönderenin seçiminden.
export async function gorevYeri(env, kime, g = {}) {
  const c = await env.DB.prepare('SELECT ad, makine, hesap FROM cihazlar WHERE ad = ?').bind(kime).first();
  const istenen = typeof g.hesap === 'string' && /^([0-9a-f]{12}|gemini|codex|opencode)$/.test(g.hesap) ? g.hesap : null;
  const metin = typeof g.neden === 'string' && g.neden.trim() ? g.neden.trim().slice(0, 200) : null;
  const kodlar = metin ? nedenlerTemizle(g.nedenler) : null;
  const paket = kodlar ? JSON.stringify({ m: metin, k: kodlar }) : null;
  return {
    hesap: c?.hesap || istenen, makine: c ? c.makine || makineTahmini(c.ad) : gorunenAd(g.makine),
    sabit: g.sabit ? 1 : 0, neden: paket && paket.length <= 4000 ? paket : metin,
  };
}
