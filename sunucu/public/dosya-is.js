// Dosyalar ekranının makineyle konuşan kısmı (ekran: dosyalar.js). Her iş telefonun imza anahtarıyla imzalanır
// (niyet türleri dosya_liste, dosya_al, dosya_yaz; zaman ve nonce depo.js imzala'dan); sunucu yalnız taşır
// (src/dosyalar.js), makine kendisi doğrular (yerel/dosyalar.js).
// Parmak izi: okuma için ekran açılırken, sonra 10 dakika (terminal kalıbı; sunucu da tazeliği denetler).
// Yazma için her seferinde: Bridg3'te Android parmak izi, tarayıcıda geçiş anahtarı (sunucu yeni onay verir).

import { api, imzala, onayliFetch, ozetHex, hataMetni, UYGULAMA } from './depo.js';
import { kilitVarMi, kilitDogrula, parmakIziIste } from './kilit.js';
import { t, sayi, tarih, anahtarVarMi, kodluCevir } from './dil/dil.js';
import { degisimBekleyici } from './canli.js';

const KILIT_MS = 10 * 60 * 1000;
// İşin alınması ve sonucu canlı haberle gelir ({kaynak: 'dosya_is', id}): haber gelince hemen çekilir. Canlı
// bağlıyken yoklama yalnız yedektir (YEDEK_MS); bağlantı kopukken eski aralıkla yoklanır.
const YOKLAMA_MS = 400, YEDEK_MS = 3000;
const BEKLEME_MS = 60 * 1000;
const AKTARIM_MS = 10 * 60 * 1000;
export const AZAMI_BOYUT = 100 * 1024 * 1024;
export const YAZ_ONAYI = 'klasore-yaz';

let acildi = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) acildi = 0; });
export const kilitAcik = () => Date.now() - acildi < KILIT_MS;

export async function kilidiAc() {
  if (kilitAcik()) return;
  if (UYGULAMA) await window.bridg3Yerel.parmakIzi(t('dosyalar.parmak_neden'));
  else if (await kilitVarMi()) await kilitDogrula();
  else throw Object.assign(new Error(t('dosyalar.kilit_yok')), { kilitYok: true });
  acildi = Date.now();
}

// İmzalı iş gönderir ve bitene kadar yoklar. durumDegisti(durum): 'bekliyor' → 'alindi' arası ekranda gösterilir.
// bekleme: en çok bekleme (medya kartı, Mac büyük videonun ön izlemesini hazırlarken daha uzun bekler).
// Döner: işin son hali { durum: 'bitti' | 'hata', sonuc, neden }.
export async function isYap(alanlar, durumDegisti = () => {}, { bekleme = BEKLEME_MS } = {}) {
  const imzali = await imzala(alanlar);
  if (!imzali) throw new Error(t('terminal.imza_yok'));
  // Bekleyici gönderimden önce kurulur: makine işi yanıttan önce alırsa haberi kaçmasın (kimlik niyettedir).
  const degisim = degisimBekleyici('dosya_is', imzali.niyet.id, canli => (canli ? YEDEK_MS : YOKLAMA_MS));
  let onceki = null;
  try {
    const { id } = await api('POST', '/t/dosya-is', { imzali });
    // Makine işi almadıysa (çevrimdışı) yine bir dakikada vazgeçilir; uzun bekleme yalnız alınmış iş içindir.
    const bas = Date.now(), son = bas + Math.max(bekleme, BEKLEME_MS);
    for (;;) {
      const { is } = await api('GET', `/t/dosya-is/${id}`);
      if (is.durum !== onceki) { onceki = is.durum; durumDegisti(is.durum); }
      if (is.durum === 'bitti' || is.durum === 'hata') return is;
      if (Date.now() > (is.durum === 'bekliyor' ? bas + BEKLEME_MS : son)) throw new Error(is.durum === 'bekliyor' ? t('dosyalar.yanit_vermedi', { cihaz: alanlar.cihaz }) : t('dosyalar.is_bitmedi'));
      await degisim.bekle();
    }
  } finally { degisim.kapat(); }
}

// Alınan dosyanın içeriği (Blob, uzantıdan tür). İçerik hiçbir zaman sayfa olarak açılmaz.
export async function icerikAl(id, ad) {
  const y = await onayliFetch(`/t/dosya-is/${id}/icerik`, {}, AKTARIM_MS);
  if (!y.ok) throw new Error(hataMetni(await y.json().catch(() => ({})), y.status));
  return new Blob([await y.arrayBuffer()], { type: mimeBul(ad) });
}

// Gönderme: parmak izi (her seferinde) → içerik yüklenir → imzalı dosya_yaz (yükleme id'si, boyut, SHA-256).
// hedef: { hedef: 'gelen' } | { hedef: 'klasor', kok, yol, onay: YAZ_ONAYI }.
export async function gonder(cihaz, dosya, hedef, durumDegisti = () => {}) {
  if (dosya.size > AZAMI_BOYUT) throw new Error(t('dosyalar.buyuk_gonderilemez'));
  durumDegisti('parmak');
  await parmakIziIste(t('dosyalar.parmak_gonder'));
  durumDegisti('yukleniyor');
  const [ozet, y] = await Promise.all([ozetHex(dosya), onayliFetch('/t/dosya-yukle', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: dosya }, AKTARIM_MS)]);
  const v = await y.json().catch(() => ({}));
  if (!y.ok) throw new Error(hataMetni(v, y.status));
  return isYap({ tur: 'dosya_yaz', cihaz, ad: dosya.name, boyut: dosya.size, ozet, yukleme: v.yukleme, ...hedef }, durumDegisti);
}

// --- Türler ve önizleme ---

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac',
  pdf: 'application/pdf', zip: 'application/zip',
};
const METIN = new Set(['txt', 'md', 'markdown', 'json', 'jsonl', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'html', 'htm', 'xml', 'yml', 'yaml', 'toml', 'ini', 'csv', 'tsv',
  'log', 'sh', 'zsh', 'bash', 'ps1', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'sql', 'srt', 'vtt', 'gitignore']);
const uzanti = ad => { const m = /\.([^.]+)$/.exec(String(ad)); return m ? m[1].toLowerCase() : ''; };
// Metin her zaman düz metin olarak gösterilir (HTML de); türü text/plain.
export const mimeBul = ad => (METIN.has(uzanti(ad)) ? 'text/plain;charset=utf-8' : MIME[uzanti(ad)] || 'application/octet-stream');
export function turBul(ad) {
  const m = mimeBul(ad);
  return m.startsWith('image/') && m !== 'image/heic' ? 'gorsel' : m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'ses'
    : m === 'application/pdf' ? 'pdf' : m.startsWith('text/') ? 'metin' : 'diger';
}
// Dokununca kendiliğinden alınanlar (önizlenebilir); diğerleri "Telefona al" ile.
export const onizlenirMi = ad => turBul(ad) !== 'diger';

// İndir: tarayıcıda dosya olarak kaydedilir.
export function indir(blob, ad) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = ad; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Paylaş / Aç: Bridg3'te Android paylaş menüsü (window.bridg3Yerel.paylas varsa); tarayıcıda Web Share.
export const paylasilirMi = blob => !!window.bridg3Yerel?.paylas || !!navigator.canShare?.({ files: [new File([blob], 'x', { type: blob.type })] });
export async function paylas(blob, ad) {
  if (window.bridg3Yerel?.paylas) return window.bridg3Yerel.paylas({ ad, tur: blob.type, veri: blob });
  return navigator.share({ files: [new File([blob], ad, { type: blob.type })], title: ad });
}

// Boyut Finder gibi ondalık (1 MB = 1000 KB); ondalık ayırıcı etkin dilde.
const ondalik = (n, basamak) => sayi(n, { minimumFractionDigits: basamak, maximumFractionDigits: basamak });
export const boyutYaz = b => (b == null ? '' : b < 1000 ? `${b} B` : b < 1e6 ? `${Math.round(b / 1000)} KB`
  : b < 1e9 ? `${ondalik(b / 1e6, b < 1e7 ? 1 : 0)} MB` : `${ondalik(b / 1e9, 1)} GB`);
export const tarihYaz = z => (z ? tarih(z, { day: 'numeric', month: 'short', year: new Date(z).getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// Makinenin ret nedeni: kodla geldiyse (sonuc.nedenKod, yerel/dosyalar.js; değişkeni yine kodlu olabilir) telefonun
// dilinde; yoksa makinenin metni.
export const nedenMetni = is => (is?.sonuc?.nedenKod && anahtarVarMi(`neden.${is.sonuc.nedenKod}`) ? kodluCevir({ k: `neden.${is.sonuc.nedenKod}`, d: is.sonuc.nedenD }) : null) ?? is?.neden ?? '';
