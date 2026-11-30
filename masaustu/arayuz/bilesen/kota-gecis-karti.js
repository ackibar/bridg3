// Kota geçiş kartı: sohbette tek kart, tek düğme (saf; test/kota-gecis.test.js). Düğme data-kota-gec ile geçişi ister;
// onay olmadan hiçbir şey olmaz, görev olarak gönderilmez. e: { ad } (sıradaki sağlayıcının görünen adı).
import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

import { kotaKartiBagla } from './kota-gecis-bagla.mjs';

export const kotaKartiEkle = (g, e, d) => kotaKartiBagla(g, e, { ...d, html: kotaGecisKartiHtml });

export function kotaGecisKartiHtml(e = {}) {
  const ad = String(e.ad || '');
  if (!ad) return '';
  return `<div class="kota-gecis"><span>${esc(t('masaustu.kota_gecis.soru', { x: ad }))}</span> `
    + `<button type="button" data-kota-gec="${esc(String(e.saglayici || ''))}">${esc(t('masaustu.kota_gecis.dugme', { x: ad }))}</button></div>`;
}
