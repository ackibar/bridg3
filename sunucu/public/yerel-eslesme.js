// Kendi sunucun: yeni cihazın (telefon ya da ikinci bilgisayar) yerel sunucuya bağlanma mantığı.
// Tarayıcıda (telefon arayüzü, android/www) ve Node'da (masaustu/ana/ilk-kurulum.js) aynı kod çalışır; DOM'a dokunmaz.
// Sunucu tarafı: mac-sunucu/eslesme.mjs.
//
// Bulma (6 rakamla, QR yokken): önce bilinen adresler, sonra yerel ağda sabit tercih edilen port (47321) taranır.
// Gerekçe: telefondaki web görünümü mDNS ya da UDP kullanamaz (yeni yerel eklenti gerekir); bilgisayar kendi alt ağını
// bildiği için /24 taraması yeter, telefon kendi adresini bilemediği için en yaygın ev ağları taranır. Sunucu portu boşsa
// 47321'dir; doluysa başka port seçilir ve o zaman yalnız QR ya da elle adres çalışır (ekranda adres yazılıdır).
//
// Telefon uygulaması https://localhost içinde açılır: tarayıcı fetch'i yerel http adrese gidemez (karışık içerik). Bu yüzden
// http://<yerel ip> istekleri telefonda yerel katmandan (window.bridg3Yerel.yerelHttp, CapacitorHttp) gider (varsayilanFetch);
// asıl kullanım adresi tüneldir (https, masaustu/ana/tunel.js). Telefon önce tüneli dener; bağlantı koparsa aynı Wi-Fi'de
// bilgisayarı bulup güncel tünel adresini sorar (adresKurtar, POST /bagla/adres; yanıt sunucu anahtarıyla imzalı).

export const TERCIH_PORT = 47321;
export const QR_SURUM = 1;
// Telefon kendi alt ağını bilmez: en yaygın ev/ofis ağları (modem varsayılanları).
export const YAYGIN_AGLAR = ['192.168.1', '192.168.0', '10.0.0', '192.168.2', '192.168.178'];

export class EslesmeHatasi extends Error {
  constructor(kod) { super(kod); this.kod = kod; }
}

export const kodTemizle = k => { const s = String(k ?? '').replace(/[\s-]/g, ''); return /^\d{6}$/.test(s) ? s : null; };

const ADRES = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/;
const tabanYap = a => `http://${a}`;

// "bridg3://bagla?v=1&c=482913&y=192.168.1.20:47321,10.0.0.4:47321&p=<parmak>&a=<ad>[&d=https://...]" → nesne ya da null.
export function qrCoz(metin) {
  const m = /^bridg3:\/\/bagla\?(.*)$/.exec(String(metin || '').trim());
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const v = Number(q.get('v'));
  const kod = kodTemizle(q.get('c'));
  const adresler = String(q.get('y') || '').split(',').map(s => s.trim()).filter(s => ADRES.test(s));
  const parmak = q.get('p') || '';
  const dis = q.get('d') || '';
  if (v !== QR_SURUM || !kod || !/^[A-Za-z0-9_-]{43}$/.test(parmak) || (!adresler.length && !dis)) return null;
  if (dis && !/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(dis)) return null;
  return { v, kod, adresler, parmak, ad: (q.get('a') || '').slice(0, 40), dis: dis.replace(/\/+$/, '') };
}

// Taranacak adresler (tekrarsız, sırayla): bilinen ("ip:port" ya da "http://..."), sonra alt ağlar × tercih edilen port.
// yerel: bu cihazın kendi IPv4 adresleri (bilgisayarda bilinir); boşsa yaygın ağlar taranır.
export function aramaAdaylari({ bilinen = [], yerel = [], port = TERCIH_PORT, aglar = YAYGIN_AGLAR } = {}) {
  const liste = bilinen.map(b => (/^https?:\/\//.test(b) ? b.replace(/\/+$/, '') : ADRES.test(b) ? tabanYap(b) : null)).filter(Boolean);
  const altAglar = yerel.length ? yerel.map(ip => ip.split('.').slice(0, 3).join('.')) : aglar;
  for (const ag of [...new Set(altAglar)]) for (let i = 1; i < 255; i++) liste.push(tabanYap(`${ag}.${i}:${port}`));
  return [...new Set(liste)];
}

// Yerel http için yerel katman; https ve Node için normal fetch. Dönen nesne Response gibi (ok, status, json()).
export function yerelFetchYap(yerel = globalThis.window?.bridg3Yerel, normal = globalThis.fetch) {
  if (!yerel?.yerelHttp) return normal;
  return async (url, secenek = {}) => {
    if (!/^http:\/\//.test(url)) return normal(url, secenek);
    let data;
    try { data = secenek.body ? JSON.parse(secenek.body) : undefined; } catch { data = undefined; }
    const r = await yerel.yerelHttp({ url, method: secenek.method || 'GET', headers: secenek.headers || {}, data, zaman: secenek.zaman || 1500 });
    const govde = typeof r.data === 'string' ? (() => { try { return JSON.parse(r.data); } catch { return {}; } })() : (r.data || {});
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => govde };
  };
}
const varsayilanFetch = (...a) => yerelFetchYap()(...a);

async function zamanli(fetchFn, url, secenek, ms) {
  const ab = new AbortController();
  const z = setTimeout(() => ab.abort(), ms);
  try { return await fetchFn(url, { ...secenek, signal: ab.signal }); } finally { clearTimeout(z); }
}

// Adaylarda Bridg3 sunucusu arar (GET /bagla/kimlik). ilkte: ilk bulunanda durur. Döner: [{ taban, ad, parmak }].
export async function sunucuAra({ adaylar, fetch: f = varsayilanFetch, zaman = 1200, paralel = 48, ilkte = true }) {
  const bulunan = [];
  let i = 0;
  const isci = async () => {
    while (i < adaylar.length && !(ilkte && bulunan.length)) {
      const taban = adaylar[i++];
      try {
        const y = await zamanli(f, `${taban}/bagla/kimlik`, { zaman }, zaman);
        const d = y.ok ? await y.json() : null;
        if (d?.bridg3 === true && typeof d.parmak === 'string') bulunan.push({ taban, ad: String(d.ad || ''), parmak: d.parmak });
      } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(paralel, adaylar.length) }, isci));
  return bulunan;
}

const b64url = baytlar => btoa(String.fromCharCode(...new Uint8Array(baytlar))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64Coz = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

export async function parmakIzi(acik) { return b64url(await crypto.subtle.digest('SHA-256', b64Coz(acik))); }

export async function imzaDogrula({ acik, imza, meydan, id }) {
  try {
    const k = await crypto.subtle.importKey('spki', b64Coz(acik), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, b64Coz(imza), new TextEncoder().encode(`bridg3-bagla:${meydan}:${id}`));
  } catch { return false; }
}

const uyu = ms => new Promise(r => setTimeout(r, ms));

// Tek sunucuya bağlanır: kodu verir, sunucunun kimliğini doğrular, bilgisayardaki onayı bekler.
// parmak: QR'daki parmak izi (varsa eşleşmeli). durum(ad): 'bekliyor' gibi ara durumlar. Döner: sunucunun 'tamam' yanıtı + sunucu.
export async function baglan({ taban, kod, tur, ad, parmak = null, fetch: f = varsayilanFetch, aralik = 2000, sure = 10 * 60 * 1000, bekle = uyu, durum = () => {} }) {
  const temiz = kodTemizle(kod);
  if (!temiz) throw new EslesmeHatasi('kod_gecersiz');
  const meydan = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const json = async (yol, govde) => {
    const y = await f(`${taban}${yol}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
    return { y, d: await y.json().catch(() => ({})) };
  };
  const { y, d } = await json('/bagla', { kod: temiz, tur, ad, meydan });
  if (y.status === 429) throw new EslesmeHatasi('cok_deneme');
  if (y.status !== 202 || !d.id || !d.sir || !d.sunucu) throw new EslesmeHatasi('kod_gecersiz');
  const s = d.sunucu;
  if (await parmakIzi(s.acik) !== s.parmak || (parmak && s.parmak !== parmak) || !(await imzaDogrula({ acik: s.acik, imza: s.imza || '', meydan, id: d.id }))) {
    throw new EslesmeHatasi('kimlik_tutmadi');
  }
  durum('bekliyor');
  const bitis = Date.now() + sure;
  while (Date.now() < bitis) {
    await bekle(aralik);
    let r;
    try { r = await json('/bagla/durum', { id: d.id, sir: d.sir }); } catch { continue; }
    if (r.d.durum === 'tamam') return { ...r.d, sunucu: { ad: s.ad, parmak: s.parmak } };
    if (r.d.durum === 'ret') throw new EslesmeHatasi('reddedildi');
    if (r.y.status >= 400) throw new EslesmeHatasi(r.d.durum === 'sure' ? 'sure_doldu' : 'kod_gecersiz');
  }
  throw new EslesmeHatasi('sure_doldu');
}

// QR'dan: önce tünel (d, https), sonra yerel adresler (ilk yanıt veren). Kod: yerel ağda aranır, bulunan her sunucuda denenir.
// Dönen dis: sunucunun eşleşme anındaki tünel adresi (yoksa QR'daki).
export async function qrIleBaglan({ qr, tur, ad, fetch: f = varsayilanFetch, ...ek }) {
  const adaylar = [...(qr.dis ? [qr.dis] : []), ...qr.adresler.map(tabanYap)];
  // Az aday var, tünel yavaş olabilir: süre uzun.
  const bulunan = await sunucuAra({ adaylar, fetch: f, ilkte: false, zaman: 4000 });
  // Yanıt verenlerden adaylar sırasında ilki (tünel önce).
  const hedef = bulunan.filter(b => b.parmak === qr.parmak).sort((x, y) => adaylar.indexOf(x.taban) - adaylar.indexOf(y.taban))[0];
  if (!hedef) throw new EslesmeHatasi(bulunan.length ? 'kimlik_tutmadi' : 'bulunamadi');
  const r = await baglan({ taban: hedef.taban, kod: qr.kod, tur, ad, parmak: qr.parmak, fetch: f, ...ek });
  return { ...r, taban: hedef.taban, adresler: qr.adresler, dis: r.tunel_adresi || qr.dis || '' };
}

export async function koddanBaglan({ kod, tur, ad, bilinen = [], yerel = [], aglar, fetch: f = varsayilanFetch, ara = sunucuAra, ...ek }) {
  if (!kodTemizle(kod)) throw new EslesmeHatasi('kod_gecersiz');
  const bulunan = await ara({ adaylar: aramaAdaylari({ bilinen, yerel, aglar }), fetch: f, ilkte: false });
  if (!bulunan.length) throw new EslesmeHatasi('bulunamadi');
  let son = null;
  for (const b of bulunan) {
    try {
      const r = await baglan({ taban: b.taban, kod, tur, ad, fetch: f, ...ek });
      return { ...r, taban: b.taban, adresler: [b.taban.replace(/^http:\/\//, '')], dis: r.tunel_adresi || '' };
    } catch (e) { son = e; if (e.kod !== 'kod_gecersiz') throw e; }
  }
  throw son;
}

// Eşleşmeden sonra telefonun kullanacağı bağlantı: tünel varsa o (https), yoksa yerel adres (uygulamada çalışmaz, bkz. üst not).
export function baglantiKaydi(r) {
  const dis = TUNEL.test(r.dis || '') ? r.dis.replace(/\/+$/, '') : '';
  return { taban: dis || r.taban, parmak: r.sunucu.parmak, adresler: r.adresler || [], dis, yerel: r.taban };
}
const TUNEL = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?\/?$/i;

// Tek sunucuya güncel tünel adresini sorar; imza ve parmak izi tutmazsa null. Döner: { taban, dis } (dis '' olabilir).
export async function adresSor({ taban, parmak, fetch: f = varsayilanFetch, zaman = 1500 }) {
  const meydan = b64url(crypto.getRandomValues(new Uint8Array(24)));
  try {
    const y = await zamanli(f, `${taban}/bagla/adres`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ meydan }), zaman }, zaman);
    const d = y.ok ? await y.json() : null;
    if (d?.bridg3 !== true || d.parmak !== parmak || typeof d.acik !== 'string' || typeof d.imza !== 'string') return null;
    if (await parmakIzi(d.acik) !== parmak) return null;
    const dis = String(d.dis || '');
    if (dis && !TUNEL.test(dis)) return null;
    if (!(await imzaDogrulaMetin({ acik: d.acik, imza: d.imza, metin: `bridg3-adres:${meydan}:${dis}` }))) return null;
    return { taban, dis: dis.replace(/\/+$/, '') };
  } catch { return null; }
}

async function imzaDogrulaMetin({ acik, imza, metin }) {
  try {
    const k = await crypto.subtle.importKey('spki', b64Coz(acik), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, b64Coz(imza), new TextEncoder().encode(metin));
  } catch { return false; }
}

// Bağlantı koptu: yerel ağda (önce bilinen adresler, sonra yaygın ev ağları × 47321) eşleştiğimiz bilgisayarı arar ve güncel
// tünel adresini alır. Yalnız parmak izi tutan, imzası doğru yanıt kabul edilir; cihaz anahtarı ağa gönderilmez.
// Döner: { taban: 'http://ip:port', dis } ya da null.
export async function adresKurtar({ baglanti, fetch: f = varsayilanFetch, aglar = YAYGIN_AGLAR, paralel = 32, zaman = 1200 }) {
  if (!baglanti?.parmak) return null;
  const bilinen = [...(baglanti.yerel ? [baglanti.yerel] : []), ...(baglanti.adresler || [])];
  const adaylar = aramaAdaylari({ bilinen, aglar }).filter(a => a.startsWith('http://'));
  let bulunan = null, i = 0;
  const isci = async () => {
    while (i < adaylar.length && !bulunan) {
      const r = await adresSor({ taban: adaylar[i++], parmak: baglanti.parmak, fetch: f, zaman });
      if (r && !bulunan) bulunan = r;
    }
  };
  await Promise.all(Array.from({ length: Math.min(paralel, adaylar.length) }, isci));
  return bulunan;
}
