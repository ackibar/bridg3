// Telefonda oturum satırının bağlam çipi: token biçimi, renk eşlemesi, önbellek durumu ve /compact eylemi.
// DOM'suz saf mantık (sunucu/baglam-cip.test.mjs). Renk adları kota-renk.js ile aynı beş kademedir; sunucudan gelen renk
// geçersizse token'dan masaüstüyle aynı eşiklerle bulunur. Alanlar oturum satırından: baglam_token, baglam_renk, baglam_bitis.

import { kotaRenk } from './kota-renk.js';

export const BAGLAM_RENKLERI = [100, 70, 50, 30, 0].map(kotaRenk); // koyu-yesil … kirmizi
export const GERI_AL_MS = 3000;
export const COMPACT_METNI = '/compact';

export function tokenMetni(token) {
  const n = Number(token) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}m`;
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

// Sözleşme (yerel/baglam.js durumu): < 75k koyu-yesil, < 150k acik-yesil, < 250k sari, < 400k turuncu, üstü kirmizi.
export function renkBul(token, renk) {
  if (BAGLAM_RENKLERI.includes(renk)) return renk;
  const n = Number(token) || 0;
  return BAGLAM_RENKLERI[n < 75000 ? 0 : n < 150000 ? 1 : n < 250000 ? 2 : n < 400000 ? 3 : 4];
}

// Önbellek bitti: bitiş zamanı biliniyorsa ve geçtiyse (bitis 0: Mac "bitti" bildirdi).
export const onbellekBitti = (o, simdi = Date.now()) => o?.baglam_bitis != null && Number(o.baglam_bitis) <= simdi;

// Önbellek "bitiyor" penceresi (yerel/baglam.js durumu ile aynı 10 dk): bitişe kalan dakika (yukarı yuvarlı), pencere dışında null.
export const BITIYOR_DK = 10;
export function kalanDakika(o, simdi = Date.now()) {
  const b = Number(o?.baglam_bitis);
  if (o?.baglam_bitis == null || !(b > simdi)) return null;
  const dk = Math.ceil((b - simdi) / 60000);
  return dk <= BITIYOR_DK ? dk : null;
}

// Çip yalnız ölçüm gelmiş ve kapanmamış oturumda gösterilir.
export const cipVarMi = o => !!o && o.baglam_token != null && o.durum !== 'kapandi';

export function cipDurumu(o, simdi = Date.now()) {
  if (!cipVarMi(o)) return null;
  const dk = kalanDakika(o, simdi);
  return { metin: tokenMetni(o.baglam_token), kalan: dk, renk: renkBul(o.baglam_token, o.baglam_renk), soguk: onbellekBitti(o, simdi) };
}

// Çipteki yazı: "182k", önbellek bitiyorsa "182k · 6 dk".
export const cipYazisi = (d, t) => (d.kalan != null ? `${d.metin} · ${t('baglam.kalan_dk', { dk: d.kalan })}` : d.metin);

// o: oturum satırı; esc/t: arayüzün kaçışı ve çevirisi; acik: bu oturumun "Özetle" düğmesi açık mı.
export function cipHtml(o, { esc, t, simdi = Date.now(), acik = false }) {
  const d = cipDurumu(o, simdi);
  if (!d) return '';
  const id = esc(o.id);
  return `<span class="baglam-kutu"><button type="button" class="baglam-cip ${d.renk}" data-baglam="${id}" data-bitis="${Number(o.baglam_bitis) || ''}" data-token="${esc(d.metin)}" aria-expanded="${acik}" title="${esc(t('baglam.cip_baslik', { k: d.metin }))}">${esc(cipYazisi(d, t))}</button>${d.soguk ? `<span class="baglam-soguk" title="${esc(t('baglam.soguk'))}" aria-label="${esc(t('baglam.soguk'))}"></span>` : ''}</span>`;
}

export const ozetleHtml = (o, { esc, t }) => `<button type="button" class="dugme kucuk baglam-ozetle" data-baglam-ozetle="${esc(o.id)}">${esc(t('baglam.ozetle'))}</button>`;

// "/compact" mevcut telefon → oturum mesaj yoluyla (oturum ekranındaki gönderimle aynı imzalı niyet) gider.
export function compactGonder(id, imzaliApi) {
  return imzaliApi(`/t/oturum/${id}/mesaj`, { metin: COMPACT_METNI, ekler: [] }, { tur: 'mesaj', oturum: id, metin: COMPACT_METNI, ekler: [] });
}

// Onay sorusu yok: GERI_AL_MS içinde geri alınmazsa gönderir. Döner { geriAl() }; zamanlayıcı testte sahte verilir.
export function compactBaslat(id, { gonder, bitti = () => {}, sure = GERI_AL_MS, zamanla = setTimeout, iptalEt = clearTimeout }) {
  let bekliyor = true;
  const z = zamanla(async () => {
    bekliyor = false;
    try { await gonder(id); bitti(null); } catch (e) { bitti(e); }
  }, sure);
  return { geriAl() { if (!bekliyor) return false; bekliyor = false; iptalEt(z); return true; } };
}
