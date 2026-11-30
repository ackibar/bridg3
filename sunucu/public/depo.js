// Telefon anahtarının saklanması ve API çağrıları. Anahtar IndexedDB'de durur ki
// service worker bildirim düğmelerinden (İzin ver / Reddet) de kullanabilsin.

import { t, tarih, anahtarVarMi } from './dil/dil.js';

function idb() {
  return new Promise((coz, red) => {
    const r = indexedDB.open('kopru', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('ayar');
    r.onsuccess = () => coz(r.result);
    r.onerror = () => red(r.error);
  });
}

export async function idbOku(anahtar) {
  try {
    const db = await idb();
    return await new Promise(coz => {
      const r = db.transaction('ayar').objectStore('ayar').get(anahtar);
      r.onsuccess = () => coz(r.result ?? null);
      r.onerror = () => coz(null);
    });
  } catch { return null; }
}

export async function idbYaz(anahtar, deger) {
  try {
    const db = await idb();
    await new Promise(coz => {
      const tx = db.transaction('ayar', 'readwrite');
      if (deger == null) tx.objectStore('ayar').delete(anahtar); else tx.objectStore('ayar').put(deger, anahtar);
      tx.oncomplete = tx.onerror = () => coz();
    });
  } catch {}
}

// Bridg3 Android uygulamasında sayfa telefonun içinden (https://localhost) açılır: API adresi ve
// Worker kapı anahtarı QR eşleştirmesinden gelir ve IndexedDB'de durur. Web sürümünde ikisi de boş.
export const UYGULAMA = !!window.Capacitor?.isNativePlatform?.();
let baglanti = null; // { taban, kapiId, kapi }
export const baglantiAl = () => baglanti;
export async function baglantiYaz(b) { baglanti = b; await idbYaz('baglanti', b); }
// Kendi sunucun (bağlantıda parmak var): tünel adresi değişebilir. Canlı kanaldan gelen yeni adres (tunel_adresi haberi) ya da
// bağlantı kopunca yerel ağda bilgisayardan alınan adres (yerel-eslesme.js adresKurtar) buraya yazılır.
const TUNEL = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;
export async function tunelAdresiYaz(adres) {
  const a = String(adres || '').replace(/\/+$/, '');
  if (!baglanti?.parmak || !TUNEL.test(a) || a === baglanti.taban) return false;
  await baglantiYaz({ ...baglanti, taban: a, dis: a });
  return true;
}
let kurtarZamani = 0, kurtariliyor = null;
export function adresKurtarTetikle({ simdi = Date.now(), aralik = 60e3 } = {}) {
  if (!UYGULAMA || !baglanti?.parmak || kurtariliyor || simdi - kurtarZamani < aralik) return kurtariliyor;
  kurtarZamani = simdi;
  kurtariliyor = import('./yerel-eslesme.js')
    .then(m => m.adresKurtar({ baglanti }))
    .then(r => (r?.dis ? tunelAdresiYaz(r.dis) : false))
    .catch(() => false)
    .finally(() => { kurtariliyor = null; });
  return kurtariliyor;
}
const adres = yol => (baglanti?.taban && yol.startsWith('/') ? baglanti.taban + yol : yol);
const kapiBasliklari = () => (baglanti?.kapiId ? { 'x-kopru-kapi-id': baglanti.kapiId, 'x-kopru-kapi': baglanti.kapi } : {});

let token = null;
export async function tokenYukle() { [token, baglanti] = await Promise.all([idbOku('token'), idbOku('baglanti')]); return token; }
export async function tokenYaz(t) { token = t; await idbYaz('token', t); }
export const tokenAl = () => token;

export class YetkiHatasi extends Error {}
// Mac'e ulaşılamadı (telefonda Tailscale kapalı ya da Mac uykuda): istek asılı kalmaz, bu hata döner.
export class BaglantiHatasi extends Error {}
const SURE = 12000, IKILI_SURE = 120000;
async function zamanliFetch(yol, secenek, sure) {
  try { return await fetch(adres(yol), { ...secenek, signal: AbortSignal.timeout(sure) }); } catch (e) {
    adresKurtarTetikle();
    throw new BaglantiHatasi(t(UYGULAMA ? 'baglanti.kopru_yok' : 'baglanti.mac_yok'));
  }
}

// Parmak izi onayı (bkz. kilit.js): yalnız bellekte durur, depoya yazılmaz. Sunucu onay isterse
// kilit ekranı açılır, doğrulanınca istek bir kez yeniden denenir.
let onay = null, onayIste = null;
export const onayYaz = o => { onay = o; };
export const onayIsteyiciAyarla = f => { onayIste = f; };
const basliklar = ek => ({ ...kapiBasliklari(), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(onay ? { 'x-onay': onay } : {}), ...ek });

export async function onayliFetch(yol, secenek = {}, sure = SURE) {
  let y = await zamanliFetch(yol, { ...secenek, headers: basliklar(secenek.headers) }, sure);
  if (y.status === 403 && onayIste) {
    const v = await y.clone().json().catch(() => ({}));
    if (v.onayGerekli) { onay = null; await onayIste(); y = await zamanliFetch(yol, { ...secenek, headers: basliklar(secenek.headers) }, sure); }
  }
  return y;
}

// Sunucu hata kodu döndüyse (src/ortak.js hata: { hata, kod, d }) metin telefonun dilinde sözlükten; yoksa sunucunun metni.
export const hataMetni = (veri, durum) => (veri?.kod && anahtarVarMi(`hata.${veri.kod}`) ? t(`hata.${veri.kod}`, veri.d) : veri?.hata || `HTTP ${durum}`);

export async function api(yontem, yol, govde) {
  const y = await onayliFetch(yol, {
    method: yontem,
    headers: govde ? { 'content-type': 'application/json' } : {},
    body: govde ? JSON.stringify(govde) : undefined,
  });
  const veri = await y.json().catch(() => ({}));
  if (y.status === 401) throw new YetkiHatasi(hataMetni(veri, 401));
  if (!y.ok) throw Object.assign(new Error(hataMetni(veri, y.status)), { veri });
  return veri;
}

// Ham dosya gövdesiyle POST (ek yükleme, ses deşifresi).
export async function apiIkili(yol, blob) {
  const y = await onayliFetch(yol, {
    method: 'POST',
    headers: { 'content-type': blob.type || 'application/octet-stream' },
    body: blob,
  }, IKILI_SURE);
  const veri = await y.json().catch(() => ({}));
  if (y.status === 401) throw new YetkiHatasi(hataMetni(veri, 401));
  if (!y.ok) throw new Error(hataMetni(veri, y.status));
  return veri;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const proje = cwd => (cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : '?');

export function once(zaman, simdi = Date.now()) {
  const fark = Math.max(0, simdi - zaman) / 1000;
  if (fark < 45) return t('zaman.simdi');
  if (fark < 3600) return t('zaman.dk', { n: Math.round(fark / 60) });
  if (fark < 86400) return t('zaman.sa', { n: Math.round(fark / 3600) });
  if (fark < 2 * 86400) return t('zaman.dun');
  return tarih(zaman, { day: 'numeric', month: 'short' });
}

// Oturum durumları; DURUM[d] eski kullanımlar için (metin etkin dilde).
const DURUMLAR = ['calisiyor', 'onay', 'yanit', 'bosta', 'bitti', 'hata', 'kapandi'];
export const durumMetni = d => (DURUMLAR.includes(d) ? t(`durum.${d}`) : d);
export const DURUM = new Proxy({}, { get: (_h, d) => (DURUMLAR.includes(d) ? t(`durum.${d}`) : undefined) });
export const rozet = d => `<span class="rozet ${esc(d)}">${esc(durumMetni(d))}</span>`;

let toastZaman;
export function toast(metin) {
  const t = document.getElementById('bildirim');
  t.textContent = metin;
  t.hidden = false;
  clearTimeout(toastZaman);
  toastZaman = setTimeout(() => { t.hidden = true; }, 3500);
}

// Hazır mesajlar (şablonlar): oturum ekranında tek dokunuşla gönderilir; ilki "Yanıtını bekliyor"
// bildiriminin düğmesidir. Telefonda (IndexedDB) saklanır ki service worker da okuyabilsin.
// Varsayılanlar telefonun dilinde (Claude'a giden metin); kullanıcı düzenleyince kendi yazdığı saklanır.
export const sablonVarsayilan = () => [1, 2, 3, 4].map(n => t(`sablon.varsayilan_${n}`));
export async function sablonlariAl() {
  const s = await idbOku('sablonlar');
  return Array.isArray(s) && s.length ? s : sablonVarsayilan();
}
export const sablonlariYaz = liste => idbYaz('sablonlar', liste.map(s => String(s).trim()).filter(Boolean).slice(0, 12));

// --- Uçtan uca imza (bkz. src/imza.js, yerel/imza.js) ---
// Telefon kendi ECDSA P-256 anahtarını üretir; gizli kısmı dışarı aktarılamaz (IndexedDB'de CryptoKey).
// Mac'te iş doğuran her eylem bir "niyet" olarak imzalanır; Mac imzayı kendisi doğrular.
export const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
  : JSON.stringify(v);
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const yeniNiyetId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
export async function ozetHex(veri) {
  const b = typeof veri === 'string' ? new TextEncoder().encode(veri) : veri instanceof Blob ? await veri.arrayBuffer() : veri;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
}

// Anahtar yoksa üretir; açık kısmını döner (base64url SPKI).
export async function imzaAnahtari() {
  let a = await idbOku('imza');
  if (!a) {
    const cift = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    a = { cift, acik: b64url(await crypto.subtle.exportKey('spki', cift.publicKey)) };
    await idbYaz('imza', a);
  }
  return a.acik;
}

// Güvenlik kodu: açık anahtarın SHA-256 özetinin ilk 8 hanesi (Mac'te "kopru telefon-guven" aynısını gösterir).
export async function guvenlikKodu(acik) {
  const b = Uint8Array.from(atob(acik.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const h = (await ozetHex(b)).slice(0, 8).toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4)}`;
}

// Niyeti imzalar: { niyet, imza }. Anahtar ya da telefon kimliği yoksa null (eski kurulum).
// Tek kullanıcı: niyet her zaman v1 (kullanici alanı yok).
export async function imzala(alanlar) {
  const [a, telefon] = await Promise.all([idbOku('imza'), idbOku('telefonId')]);
  if (!a || !telefon) return null;
  const niyet = { v: 1, id: yeniNiyetId(), telefon, zaman: Date.now(), ...alanlar };
  const imza = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, a.cift.privateKey, new TextEncoder().encode(`kopru-niyet-v1\n${kanonik(niyet)}`));
  return { niyet, imza: b64url(imza) };
}

// İmzalı istek: gövdeye { imzali } eklenir.
export async function imzaliApi(yol, govde, alanlar) {
  const imzali = await imzala(alanlar);
  return api('POST', yol, { ...govde, ...(imzali ? { imzali } : {}) });
}
