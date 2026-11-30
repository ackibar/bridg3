// Sunucu modüllerinin ortak yardımcıları.

import { baglantiKes } from './yayin.js';
import { terminalKuyrukDurdur } from './terminal.js';
import { cevirici } from '../public/dil/dil.js';

export const GUVENLIK_BASLIKLARI = { 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
export const json = (veri, kod = 200) =>
  new Response(JSON.stringify(veri), { status: kod, headers: { 'content-type': 'application/json; charset=utf-8', ...GUVENLIK_BASLIKLARI } });
// Hata: mesaj 'hata.<kod>' anahtarıysa yanıt { hata: <Türkçe metin>, kod, d } olur; telefon metni kendi dilinde
// sözlükten çevirir (public/depo.js hataMetni), makineler ve eski istemciler Türkçe "hata" alanını okur.
const trCevir = cevirici('tr');
export const hataGovdesi = (mesaj, d) => (typeof mesaj === 'string' && /^hata\.[a-z0-9_.]+$/.test(mesaj)
  ? { hata: trCevir(mesaj, d), kod: mesaj.slice(5), ...(d ? { d } : {}) } : { hata: mesaj });
export const hata = (mesaj, kod = 400, d, ek) => json({ ...hataGovdesi(mesaj, d), ...ek }, kod);
export const yeniId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
export const kisalt = (s, n) => (s == null ? null : String(s).slice(0, n));

// Veri olarak saklanan kodlu metin (komut sonucu, terminal işinin nedeni): Türkçe metin ve kodu ({ k: 'neden.*', d })
// sütunda { m, k, d } JSON'u olarak durur (göç gerekmez); okurken kodluAc ayırır, eski satırlar düz metindir.
// Telefon ve masaüstü kodu kendi dilinde gösterir; makineler ve eski istemciler Türkçe metni okur.
// d değeri metin, sayı ya da yine kodlu metin olabilir (ör. "İmza doğrulanamadı ({hata})" içinde imza hatasının kodu;
// en çok üç kat).
const NEDEN_KODU = /^neden\.[a-z_]{1,40}$/;
const kodluMu = (x, kat) => !!x && typeof x === 'object' && !Array.isArray(x) && NEDEN_KODU.test(String(x.k)) && (x.d === undefined
  || (!!x.d && typeof x.d === 'object' && !Array.isArray(x.d) && Object.keys(x.d).length <= 6
    && Object.values(x.d).every(v => (typeof v === 'string' && v.length <= 500) || Number.isFinite(v) || (kat < 3 && kodluMu(v, kat + 1)))));
export const kodluGecerli = x => kodluMu(x, 0);
// Kodun Türkçesi (iç içe kod önce çevrilir).
const trKodlu = x => trCevir(x.k, x.d && Object.fromEntries(Object.entries(x.d).map(([a, v]) => [a, typeof v?.k === 'string' ? trKodlu(v) : v])));
export const kodluSakla = (metin, kod) => (kodluGecerli(kod)
  ? JSON.stringify({ m: metin ?? trKodlu(kod), k: kod.k, ...(kod.d ? { d: kod.d } : {}) }) : metin);
// Sunucunun kendi yazdığı neden (acil durdurma, telefon iptali): sözlükten Türkçesi ve kodu.
export const sunucuNedeni = (k, d) => kodluSakla(trCevir(k, d), d ? { k, d } : { k });
export function kodluAc(v) {
  if (typeof v !== 'string' || !v.startsWith('{"m":')) return { metin: v ?? null };
  try {
    const o = JSON.parse(v), kod = { k: o.k, ...(o.d ? { d: o.d } : {}) };
    return { metin: o.m ?? null, ...(kodluGecerli(kod) ? { kod } : {}) };
  } catch { return { metin: null }; }
}
// Satırın alanını açar: { [alan]: Türkçe metin, [alan + 'Kod']: kod }.
export const alanAc = (satir, alan) => {
  if (!satir || typeof satir[alan] !== 'string') return satir;
  const { metin, kod } = kodluAc(satir[alan]);
  return { ...satir, [alan]: metin, ...(kod ? { [`${alan}Kod`]: kod } : {}) };
};

// Çok kullanıcı (belgeler/cok-kullanici-tasarim.md): kullanici sütunu boş olan her kayıt (göçten önce yazılmış,
// ya da eski istemciden gelmiş) yöneticinindir, yani Orhan'ın. Tek kullanıcıyken davranış bugünküyle aynıdır.
export const VARSAYILAN_KULLANICI = 'yerel';
export const kullaniciAl = x => x?.kullanici || VARSAYILAN_KULLANICI;
// Yeni kayda yazılan sahip (görev, rutin, dosya): boş kalırsa kayıt sessizce Orhan'ın olurdu. Boşsa yazma durur.
export const sahipZorunlu = k => {
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(String(k || ''))) throw new Error(`kayıt sahibi boş ya da geçersiz: ${k}`);
  return k;
};
// Kayıtta (kayit.kim) telefon: "yerel@telefon:<id>" (telefon.js kimlik bunu t.kim olarak da yazar).
export const telefonKim = t => t.kim || `${kullaniciAl(t)}@telefon:${t.id}`;

export function esitMi(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let fark = 0;
  for (let i = 0; i < x.length; i++) fark |= x[i] ^ y[i];
  return fark === 0;
}

export function cihazAdi(ad) {
  const s = String(ad || '').trim();
  // En az bir harf/rakam: "." ve ".." gibi adlar (dosya yolunda kullanılıyor) reddedilir.
  return /^[\p{L}\p{N} _.-]{1,32}$/u.test(s) && /[\p{L}\p{N}]/u.test(s) ? s : null;
}

export function oturumId(id) {
  const s = String(id || '');
  return /^[\w-]{1,64}$/.test(s) ? s : null;
}

export async function sha256(metin) {
  const ozet = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(metin));
  return [...new Uint8Array(ozet)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function ayarAl(env) {
  const { results } = await env.DB.prepare('SELECT anahtar, deger FROM ayarlar').all();
  const a = Object.fromEntries(results.map(r => [r.anahtar, r.deger]));
  // uzakta kipi: 'oto' (varsayılan: Mac boştaysa dışarıda), '1' hep, '0' hiç.
  const uzaktaKip = ['oto', '1', '0'].includes(a.uzakta) ? a.uzakta : 'oto';
  // otomatik: kendi makinelerinden gelen (ekip imzalı) görevler onaysız başlar; varsayılan açık.
  // tamKilit: saklı tam kilit isteğinin özeti (imzası yalnız Mac'in yoklamasında gider, bkz. makine.js).
  let tamKilit = null;
  try { const k = a.tam_kilit && JSON.parse(a.tam_kilit); if (k) tamKilit = { zaman: k.zaman, kaynak: k.kaynak, kim: k.cihaz || k.telefon || null }; } catch {}
  return { uzaktaKip, uzakta: uzaktaKip === '1', acil: a.acil === '1', otomatik: a.otomatik !== '0', tamKilit };
}

export function ayarYaz(env, anahtar, acik) {
  return env.DB.prepare('INSERT INTO ayarlar (anahtar, deger) VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger = excluded.deger')
    .bind(anahtar, acik ? '1' : '0').run();
}

// Telefondan yapılan her yazma işlemi ve makine tarafındaki yetki değişiklikleri kayda geçer.
export function kaydet(env, kim, islem, ayrinti) {
  return env.DB.prepare('INSERT INTO kayit (zaman, kim, islem, ayrinti) VALUES (?, ?, ?, ?)')
    .bind(Date.now(), kim, islem, ayrinti == null ? null : kisalt(typeof ayrinti === 'string' ? ayrinti : JSON.stringify(ayrinti), 2000)).run();
}

// Acil durdurma açılınca kuyrukta bekleyen her şey iptal edilir; kalkınca birden çalışmasın.
// Koruyucu "cihaz_at" komutu iptal edilmez (acil açıkken de teslim edilir). Terminal işleri de durdurulur.
// SSH'ye ve authorized_keys'e dokunmaz: o yalnız tam kilidin (erisim.js tamKilitYaz) işidir.
export async function acilKuyrukBosalt(env) {
  await env.DB.batch([
    env.DB.prepare("UPDATE komutlar SET durum = 'hata', sonuc = ?, guncel = ? WHERE durum = 'bekliyor' AND tur != 'cihaz_at'").bind(sunucuNedeni('neden.acil_iptal'), Date.now()),
    env.DB.prepare("UPDATE mesajlar SET durum = 'iptal', guncel = ? WHERE durum = 'bekliyor'").bind(Date.now()),
  ]);
  await terminalKuyrukDurdur(env, sunucuNedeni('neden.acil_iptal'));
}

// Telefon iptal edilince (Mac'ten, kendisi çıkınca, reddedilince, süresi dolunca) kuyruğa koyduğu
// işler de iptal olur ve canlı bağlantısı kesilir.
export async function telefonKuyrugunuTemizle(env, id) {
  await env.DB.batch([
    env.DB.prepare("UPDATE komutlar SET durum = 'hata', sonuc = ?, guncel = ? WHERE telefon = ? AND durum = 'bekliyor'").bind(sunucuNedeni('neden.telefon_iptal'), Date.now(), id),
    env.DB.prepare("UPDATE mesajlar SET durum = 'iptal', guncel = ? WHERE telefon = ? AND durum = 'bekliyor'").bind(Date.now(), id),
  ]);
  await terminalKuyrukDurdur(env, sunucuNedeni('neden.telefon_iptal'), id);
  await baglantiKes(env, `telefon:${id}`);
}

export const govdeOku = async istek => (await istek.json().catch(() => ({}))) || {};
