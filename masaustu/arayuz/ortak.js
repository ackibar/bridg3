// Arayüzün ortak yardımcıları. Simgeler ve logo telefonla aynı dosyadan gelir (sunucu/public/simge.js).
export { simge, LOGO } from '/ortak/simge.js';
import { t, tarih, sayi, etkinDil, gerekceMetni, kodluMetin } from '/ortak/dil/dil.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// "3 dk", "2 sa", "dün", "4 gün" (etkin dilde)
export function sure(ms) {
  const dk = Math.max(0, Math.round(ms / 60000));
  if (dk < 1) return t('zaman.simdi');
  if (dk < 60) return t('zaman.dk', { n: dk });
  const sa = Math.floor(dk / 60);
  if (sa < 24) return dk % 60 && sa < 10 ? `${t('zaman.sa', { n: sa })} ${t('zaman.dk', { n: dk % 60 })}` : t('zaman.sa', { n: sa });
  return t('zaman.gun', { n: Math.round(sa / 24) });
}
export function once(an, simdi = Date.now()) {
  const fark = simdi - an;
  if (fark < 60000) return t('zaman.simdi');
  if (fark < 24 * 3600e3) return t('masaustu.zaman.once', { sure: sure(fark) });
  if (fark < 48 * 3600e3) return t('zaman.dun');
  return tarih(an, { day: 'numeric', month: 'short' });
}
export function boyut(b) {
  if (!(b >= 0)) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${Math.round(b / 1024)} KB`;
  const ondalik = x => sayi(x, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (b < 1024 ** 3) return `${ondalik(b / 1024 ** 2)} MB`;
  return `${ondalik(b / 1024 ** 3)} GB`;
}

export { MODEL_ADI, modelAdi } from '/ortak/isci-mantik.js';
// Efor ve izin kipi adları etkin dilde (çağrıldığında okunur).
const adlar = (onek, liste) => Object.fromEntries(liste.map(k => [k, t(`${onek}.${k.toLowerCase()}`)]));
export const eforAdlari = () => adlar('masaustu.efor', ['low', 'medium', 'high', 'xhigh', 'max']);
export const kipAdlari = () => adlar('masaustu.kip', ['auto', 'acceptEdits', 'default', 'plan']);

// Medya önizlemesinin adresi (ana süreç yalnız izin verdiği yolları sunar).
export const medyaAdresi = yol => `medya://dosya/${encodeURIComponent(yol)}`;

let bildirimZaman;
export function bildir(metin, { hata = false, sure: ms = 3200 } = {}) {
  document.querySelector('.bildirim')?.remove();
  const b = document.createElement('div');
  b.className = `bildirim${hata ? ' hata' : ''}`;
  b.textContent = metin;
  document.body.append(b);
  clearTimeout(bildirimZaman);
  bildirimZaman = setTimeout(() => b.remove(), ms);
}
export const hataBildir = e => bildir(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { hata: true, sure: 5000 });
// Sık gelen tetik (canlı haber) en çok ms'de bir çalışır; aradakiler sona tek çağrı olarak bırakılır.
export function seyrekle(f, ms, { zamanla = setTimeout, simdi = Date.now } = {}) {
  let son = -Infinity, zaman = null;
  const calis = () => { zaman = null; son = simdi(); f(); };
  return () => {
    if (zaman) return;
    const kalan = son + ms - simdi();
    if (kalan <= 0) calis(); else zaman = zamanla(calis, kalan);
  };
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

// Çubuk genişlikleri ve benzeri: CSP'ye takılmamak için çizimden sonra JS ile verilir.
export function genislikleriVer(kok) {
  kok.querySelectorAll('[data-y]').forEach(i => { i.style.width = `${Math.max(0, Math.min(100, Number(i.dataset.y) || 0))}%`; });
}

// İyelik: "Orhan'ın", "Ayşe'nin" (sunucu/src/kullanici.js tamlayan ile aynı kural); İngilizcede "Orhan's".
export function tamlayan(ad) {
  if (etkinDil() === 'en') return `${ad}'s`;
  const k = String(ad).toLocaleLowerCase('tr-TR'), sesliler = 'aeıioöuü', son = k.slice(-1);
  const sesli = [...k].reverse().find(c => sesliler.includes(c));
  if (!sesli || !/\p{L}/u.test(son)) return t('masaustu.tamlayan_yedek', { ad });
  return `${ad}'${sesliler.includes(son) ? 'n' : ''}${{ a: 'ın', ı: 'ın', e: 'in', i: 'in', o: 'un', u: 'un', ö: 'ün', ü: 'ün' }[sesli]}`;
}

// Hesabın rengi (nokta her yerde hesap rengidir; durum ayrı hapta): Claude hesapları sırayla mavi, turuncu; Gemini açık
// nötr (telefondaki hesap.js hesapRengi ile aynı). liste: ozet.hesaplar.liste; anahtar: hesap kimliği ya da adı.
export function hesapRengi(liste, anahtar) {
  const h = (liste || []).find(x => x.id === anahtar || (x.cihazlar || x.yuvalar || []).includes(anahtar) || x.ad === anahtar);
  if (!h) return '';
  if (h.tur === 'gemini' || h.tur === 'codex' || h.tur === 'opencode') return 'gemini'; // Codex ve OpenCode da Gemini gibi açık nötr (yedek işçi)
  return (liste || []).filter(x => x.tur !== 'gemini' && x.tur !== 'codex' && x.tur !== 'opencode').indexOf(h) % 2 ? 'turuncu' : 'mavi';
}
// Sunucunun verdiği varsayılan hesap adı ("Ek hesap") etkin dilde gösterilir; kullanıcının verdiği ad olduğu gibi kalır.
export const hesapAdi = ad => { const m = /^Hesap (\d+)$/.exec(String(ad ?? '')); return m ? t('masaustu.hesap.varsayilan', { n: m[1] }) : ad; };
// Seçim gerekçesi etkin dilde (kodu varsa; yoksa Türkçe metin).
export const gerekce = x => gerekceMetni(x, { ad: hesapAdi });
// İşçi seçilemedi (isci-sec hata ve hataKod; ana süreç veri.js secimOnizle, gorev-gonder): kodu varsa etkin dilde.
export const secimHatasi = x => kodluMetin(x?.hata, x?.hataKod, { ad: hesapAdi });
// Özetteki hesap adları (ana, sohbet, ayarlar, acil hepsi kopru.ozet'ten okur).
export function ozetAdlari(o) {
  if (!o || typeof o !== 'object') return o;
  const h = hesapAdi;
  for (const x of o.hesaplar?.liste || []) x.ad = h(x.ad);
  if (Array.isArray(o.hesaplar?.bilgisiz)) o.hesaplar.bilgisiz = o.hesaplar.bilgisiz.map(h);
  for (const x of [...(o.cihazlar || []), ...(o.gorevler || [])]) if (x.hesap) x.hesap = h(x.hesap);
  if (o.ben?.hesap) o.ben.hesap = h(o.ben.hesap);
  for (const b of o.baskalari || []) if (Array.isArray(b.hesaplar)) b.hesaplar = b.hesaplar.map(h);
  return o;
}
export const makineRozeti = m => (m ? `<span class="makine-rozet" lang="en">${esc(m)}</span>` : '');
// Durum hapı: "çalışıyor", "izin bekliyor", "bitti"… (renk: mavi, turuncu, yesil, kirmizi; boşsa nötr).
export const durumHapi = (metin, renk = '') => `<span class="durum-hap ${renk}">${esc(metin)}</span>`;
