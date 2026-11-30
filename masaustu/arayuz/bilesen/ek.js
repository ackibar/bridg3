// Ek çipleri (yazma kutusunda) ve önizleme kartları (mesajda ve yanıtta geçen yerel medya).
// Ek nesnesi ana süreçten gelir: { yol, ad, boyut, tur: gorsel|video|ses|pdf|diger, etiket, hata? }.

import { esc, simge, boyut, medyaAdresi } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const TURLER = ['gorsel', 'video', 'ses', 'pdf'];
const turAdi = (tur, etiket) => (TURLER.includes(tur) ? t(`masaustu.ek.tur.${tur}`) : etiket);

export function ekCipi(e, i) {
  if (e.hata) return `<span class="ek hata" title="${esc(e.yol)}">${simge('uyari', 14)}<span>${esc(e.hata)}</span><button type="button" data-ek-sil="${i}" aria-label="${esc(t('masaustu.ek.kaldir'))}">${simge('kapat', 14)}</button></span>`;
  return `<span class="ek" title="${esc(e.yol)}">${simge(e.tur === 'gorsel' ? 'ekran' : e.tur === 'ses' ? 'ses' : 'belge', 14)}<span>${esc(e.ad)}</span>
    <em>${esc(boyut(e.boyut))} · ${esc(turAdi(e.tur, e.etiket))}</em><button type="button" data-ek-sil="${i}" aria-label="${esc(t('masaustu.ek.kaldir'))}">${simge('kapat', 14)}</button></span>`;
}

// Tam önizleme kartı. Görsel ve video tıklanınca sistemdeki uygulamada açılır (ad satırı).
export function onizleme(e) {
  const adr = medyaAdresi(e.yol);
  const ad = `<div class="ad"><b data-ac="${esc(e.yol)}" title="${esc(e.yol)}">${esc(e.ad)}</b><span>${esc(boyut(e.boyut))}${e.tur === 'diger' ? ` · ${esc(e.etiket)}` : ''}</span></div>`;
  if (e.tur === 'gorsel') return `<div class="medya"><img src="${adr}" alt="${esc(e.ad)}" loading="lazy">${ad}</div>`;
  if (e.tur === 'video') return `<div class="medya"><video src="${adr}" controls preload="metadata"></video>${ad}</div>`;
  if (e.tur === 'ses') return `<div class="medya ses-k"><audio src="${adr}" controls preload="metadata"></audio>${ad}</div>`;
  if (e.tur === 'pdf') return `<div class="medya"><iframe src="${adr}#toolbar=0&view=FitH" title="${esc(e.ad)}"></iframe>${ad}</div>`;
  return `<div class="medya dosya-k">${ad}</div>`;
}

// Gönderilen mesajın üstündeki küçük önizlemeler: görseller kare, öbürleri çip.
export function mesajEkleri(ekler) {
  const gorseller = ekler.filter(e => e.tur === 'gorsel'), diger = ekler.filter(e => e.tur !== 'gorsel');
  return `${gorseller.length ? `<div class="ek-onizleme">${gorseller.map(e => `<img src="${medyaAdresi(e.yol)}" alt="${esc(e.ad)}" title="${esc(e.ad)}">`).join('')}</div>` : ''}
    ${diger.map(e => (e.tur === 'video' || e.tur === 'ses' || e.tur === 'pdf' ? onizleme(e) : `<span class="ek"><span>${esc(e.ad)}</span><em>${esc(boyut(e.boyut))} · ${esc(e.etiket)}</em></span>`)).join('')}`;
}
