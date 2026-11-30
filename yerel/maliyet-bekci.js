'use strict';
// Cloudflare maliyet bekçisi (Mac'teki yerel servis; sunucuda çalışmaz, Worker'a kod eklenmez, D1 yok).
// Günde bir kez: dünkü (UTC) D1 okuma satırları, son 24 saatin Worker istekleri ve R2 depolama değeri tek GraphQL
// isteğiyle (dönem toplamı için gerekirse ikinci istek, yalnız eşiğe yakınken) Cloudflare GraphQL Analytics'ten alınır.
// Eşik aşılırsa Mac bildirimi ve sunucu uyarısı (tür limit) gider; her tür günde en çok bir kez.
// Anahtar macOS Anahtar Zinciri'nde (bridg3-cf-analytics, yalnız okuma). Anahtar yoksa hiçbir şey yapılmaz, günde bir
// satır günlük yazılır. Anahtar ve Cloudflare yanıtının kendisi hiçbir yere yazılmaz; durum dosyası yalnız özet tutar.
// Bu sürümde Worker CPU eşiği yok: GraphQL belgesinde workersInvocationsAdaptive için toplam CPU alanı doğrulanamadı.

const fs = require('fs');
const { execFile } = require('child_process');
const { mt } = require('./dil');

const GUN = 24 * 3600 * 1000;
const ACILIS_BEKLEME = 10 * 60 * 1000;
const TEKRAR_MS = 3600 * 1000;
const ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
const ANAHTAR_SERVIS = 'bridg3-cf-analytics';
const SAKLA_GUN = 40;
const YAKIN_ORAN = 0.6; // dönem toplamı bu orana gelince kesin değer için ikinci istek

const VARSAYILAN = { d1_uyari: 3e8, d1_kritik: 8e8, istek_uyari: 3e5, r2_uyari_bayt: 8e9, aylik_d1_pay: 2.5e10, aylik_esik_oran: 0.8 };

const SORGU = `query Bekci($hesap: string!, $ws: string, $we: string, $rs: Time, $re: Time, $dun: Date) {
  viewer { accounts(filter: { accountTag: $hesap }) {
    workers: workersInvocationsAdaptive(limit: 100, filter: { datetime_geq: $ws, datetime_leq: $we }) { sum { requests } dimensions { scriptName } }
    d1: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $dun, date_leq: $dun }) { sum { rowsRead } dimensions { databaseId } }
    r2: r2StorageAdaptiveGroups(limit: 10000, filter: { datetime_geq: $rs, datetime_leq: $re }) { max { payloadSize } dimensions { datetime } }
  } } }`;
const DONEM = `query Donem($hesap: string!, $bas: Date, $son: Date) {
  viewer { accounts(filter: { accountTag: $hesap }) {
    d1: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $bas, date_leq: $son }) { sum { rowsRead } }
  } } }`;
const HESAP = 'query Hesap { viewer { accounts { accountTag } } }';

const esikler = ayar => {
  const o = ayar?.maliyet_bekci || {};
  return Object.fromEntries(Object.entries(VARSAYILAN).map(([k, v]) => [k, Number(o[k]) > 0 ? Number(o[k]) : v]));
};
const gunDizgisi = ms => new Date(ms).toISOString().slice(0, 10);
// Dönem 25'inde başlar (UTC takvimi): gün 25'ten küçükse önceki ayın 25'i.
function donemBasi(gun) {
  const [y, m, d] = gun.split('-').map(Number);
  return gunDizgisi(Date.UTC(y, d >= 25 ? m - 1 : m - 2, 25));
}

// macOS Anahtar Zinciri: yalnız okuma. Bulunamazsa ya da macOS değilse null. Anahtar hiçbir yerde saklanmaz.
function anahtarOku() {
  if (process.platform !== 'darwin') return Promise.resolve(null);
  return new Promise(r => execFile('security', ['find-generic-password', '-s', ANAHTAR_SERVIS, '-w'], { timeout: 5000 },
    (err, out) => r(err ? null : String(out).trim() || null)));
}

async function graphql(fetchFn, anahtar, sorgu, degiskenler) {
  const yanit = await fetchFn(ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${anahtar}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: sorgu, variables: degiskenler }),
    signal: AbortSignal.timeout(15000),
  });
  if (!yanit.ok) throw new Error(`Cloudflare HTTP ${yanit.status}`);
  const j = await yanit.json();
  if (j.errors?.length) throw new Error(`GraphQL: ${String(j.errors[0].message).slice(0, 160)}`);
  const acc = j.data?.viewer?.accounts?.[0];
  if (!acc) throw new Error('GraphQL: hesap yanıtı boş');
  return acc;
}

const topla = (liste, f) => (liste || []).reduce((t, g) => t + (Number(f(g)) || 0), 0);

// Yanıtı özet değerlere indirger: dünkü D1 okuma, son 24 saat istek (en çok istek alan betik), R2 en son depolama.
function ozetle(acc, dun) {
  const workers = acc.workers || [];
  const enCok = workers.reduce((en, g) => (!en || Number(g.sum?.requests) > Number(en.sum?.requests) ? g : en), null);
  const r2 = (acc.r2 || []).reduce((en, g) => (!en || String(g.dimensions?.datetime) > String(en.dimensions?.datetime) ? g : en), null);
  return {
    gun: dun,
    d1: topla(acc.d1, g => g.sum?.rowsRead),
    istek: topla(workers, g => g.sum?.requests),
    enCokAd: enCok?.dimensions?.scriptName || '-',
    r2: Number(r2?.max?.payloadSize) || 0,
  };
}

// Eşik aşımları: [anahtar, değişkenler] (metin dil dosyasından, makine dilinde).
function uyarilar(v, donem, e, loc) {
  const f = n => Math.round(n).toLocaleString(loc);
  const gb = n => `${(n / 1e9).toLocaleString(loc, { maximumFractionDigits: 1 })} GB`;
  const out = [];
  if (v.d1 >= e.d1_kritik) out.push(['d1_kritik', { n: f(v.d1), esik: f(e.d1_kritik) }]);
  else if (v.d1 >= e.d1_uyari) out.push(['d1_uyari', { n: f(v.d1), esik: f(e.d1_uyari) }]);
  if (v.istek > e.istek_uyari) out.push(['istek_uyari', { n: f(v.istek), esik: f(e.istek_uyari), ad: v.enCokAd }]);
  if (v.r2 > e.r2_uyari_bayt) out.push(['r2_uyari', { n: gb(v.r2), esik: gb(e.r2_uyari_bayt) }]);
  if (donem >= e.aylik_esik_oran * e.aylik_d1_pay) out.push(['aylik_uyari', { n: f(donem), oran: Math.round(100 * donem / e.aylik_d1_pay) }]);
  return out;
}

async function donemToplami(d, gun, e, deps, hesap) {
  const bas = donemBasi(gun);
  const gecmis = Object.entries(d.gunluk || {}).filter(([g]) => g >= bas && g <= gun).reduce((t, [, n]) => t + n, 0);
  if (gecmis < YAKIN_ORAN * e.aylik_d1_pay) return gecmis;
  const acc = await graphql(deps.fetch, deps.anahtar, DONEM, { hesap, bas, son: gun });
  return Math.max(gecmis, topla(acc.d1, g => g.sum?.rowsRead));
}

function durumOku(dosya) {
  try { return JSON.parse(fs.readFileSync(dosya, 'utf8')) || {}; } catch { return {}; }
}
function durumYaz(dosya, v) {
  const g = `${dosya}.${process.pid}.tmp`;
  fs.writeFileSync(g, JSON.stringify(v, null, 1), { mode: 0o600 });
  fs.renameSync(g, dosya);
}

// Bir tur: ayar (ayar.json), o = { dosya, acilis, simdi, gunluk(metin), bildir(baslik, metin), uyariGonder(metin) → Promise,
// anahtar() → Promise<string|null>, fetch }. Ayrıntısı testte; servis yalnız bu çağrıyı yapar.
async function tur(ayar, o) {
  if (!o?.dosya || ayar?.maliyet_bekci?.acik === false) return null;
  const e = o.simdi ?? Date.now();
  const gunluk = o.gunluk || (() => {});
  const d = durumOku(o.dosya);
  if (e - (o.acilis || 0) < ACILIS_BEKLEME) return null;
  if (e < (d.siradaki ?? (d.son_kontrol || 0) + GUN)) return null;

  const dun = gunDizgisi(Date.parse(gunDizgisi(e)) - GUN);
  const anahtar = await (o.anahtar || anahtarOku)();
  if (!anahtar) {
    gunluk('maliyet bekçisi: analitik anahtarı yok (bridg3-cf-analytics), kontrol atlandı');
    durumYaz(o.dosya, { ...d, son_kontrol: e, siradaki: undefined, tekrar: 0 });
    return { durum: 'anahtar_yok' };
  }
  const deps = { fetch: o.fetch || fetch, anahtar };
  try {
    const hesap = ayar?.maliyet_bekci?.hesap_kimligi || d.hesap || (await graphql(deps.fetch, anahtar, HESAP, {})).accountTag;
    const iso = new Date(e).toISOString(), once = new Date(e - GUN).toISOString();
    const acc = await graphql(deps.fetch, anahtar, SORGU, { hesap, ws: once, we: iso, rs: once, re: iso, dun });
    const v = ozetle(acc, dun);
    const gunlukYeni = Object.fromEntries(Object.entries({ ...(d.gunluk || {}), [dun]: v.d1 }).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-SAKLA_GUN));
    const esik = esikler(ayar);
    const donem = await donemToplami({ ...d, gunluk: gunlukYeni }, dun, esik, deps, hesap);
    const loc = ayar?.dil === 'en' ? 'en-US' : 'tr-TR';
    const son = { ...(d.son_uyari_gunu || {}) };
    const gonderilen = [];
    for (const [anahtarAd, deger] of uyarilar(v, donem, esik, loc)) {
      const kategori = anahtarAd.replace(/_(uyari|kritik)$/, '');
      if (son[kategori] === dun) continue;
      son[kategori] = dun;
      const metin = mt(ayar, `makine.maliyet.${anahtarAd}`, deger);
      gonderilen.push(metin);
      try { o.bildir?.(mt(ayar, 'makine.maliyet.baslik'), metin); } catch {}
      if (o.uyariGonder) await Promise.resolve(o.uyariGonder(metin)).catch(() => {});
    }
    gunluk(`maliyet bekçisi: dün D1 okuma ${v.d1} satır, son 24 saat istek ${v.istek}, R2 ${v.r2} bayt, uyarı ${gonderilen.length}`);
    durumYaz(o.dosya, { son_kontrol: e, son_degerler: { ...v, donem }, gunluk: gunlukYeni, son_uyari_gunu: son, hesap, tekrar: 0 });
    return { durum: 'ok', uyarilar: gonderilen };
  } catch (err) {
    // Ağ ya da yanıt hatası: bir kez 1 saat sonra; o da olmazsa bir sonraki güne bırakılır.
    const ilk = (d.tekrar || 0) < 1;
    gunluk(`maliyet bekçisi kontrol edilemedi: ${String(err.message).slice(0, 200)} (${ilk ? '1 saat sonra' : 'yarın'})`);
    durumYaz(o.dosya, ilk ? { ...d, siradaki: e + TEKRAR_MS, tekrar: 1 } : { ...d, son_kontrol: e, siradaki: undefined, tekrar: 0 });
    return { durum: 'hata' };
  }
}

module.exports = { tur, ozetle, uyarilar, donemBasi, esikler, SORGU, DONEM, HESAP, ENDPOINT, ANAHTAR_SERVIS, GUN, ACILIS_BEKLEME, TEKRAR_MS };
