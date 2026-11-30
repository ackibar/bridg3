// Mac-API (Claude API) harcama görünümü: "Bu ay: 12,40 $ / 100 $", ince çubuk ve son görevler.
// Hem Ayarlar'daki "Claude API" bölümünde hem İşçiler'deki Mac-API kartında kullanılır. Çubuk genişliği data-y ile verilir (konumlariVer).

import { esc } from '../ortak.js';
import { t, etkinDil } from '/ortak/dil/dil.js';

export const usdMetni = n => `${Number(n || 0).toLocaleString(etkinDil() === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const sinirMetni = n => `${Number(n || 0).toLocaleString(etkinDil() === 'tr' ? 'tr-TR' : 'en-US', { maximumFractionDigits: 2 })} $`;

// o: ana/isciler.js apiOzet ya da api-anahtar durum().harcama ({ kullanilan, sinir, yuzde, doldu, uyari, bilinmeyen, son[] }).
export function harcamaHtml(o) {
  if (!o) return '';
  const renk = o.doldu ? 'dolu' : o.uyari ? 'az' : 'iyi';
  const son = (o.son || []).map(s => `<li><span class="ad">${esc(s.baslik || s.model || '-')}</span><span class="deger">${esc(s.bilinmiyor ? t('masaustu.api.tutar_bilinmiyor') : usdMetni(s.usd))}</span></li>`).join('');
  return `<div class="is-cubuk"><div class="is-cubuk-ust"><span class="is-cubuk-ad">${esc(t('masaustu.api.bu_ay', { tutar: usdMetni(o.kullanilan), sinir: sinirMetni(o.sinir) }))}</span>${o.doldu ? `<span class="is-deger dolu">${esc(t('masaustu.api.sinir_doldu'))}</span>` : ''}</div>
    <div class="is-iz"><i class="is-dolgu ${renk}" data-y="${Math.min(100, Number(o.yuzde) || 0)}"></i></div></div>
    ${son ? `<ul class="api-son">${son}</ul>` : `<p class="ipucu">${esc(t('masaustu.api.gorev_yok'))}</p>`}
    ${o.bilinmeyen ? `<p class="ipucu">${esc(t('masaustu.api.bilinmeyen_not', { n: o.bilinmeyen }))}</p>` : ''}`;
}

// İşçiler ızgarasındaki kart: kapalıyken de görünür (nasıl açılacağı Ayarlar'da yazar).
export function apiKartHtml(o) {
  if (!o) return '';
  const durum = !o.acik ? t('masaustu.api.kapali_durum') : o.doldu ? t('masaustu.api.sinir_doldu') : t('masaustu.api.acik_durum');
  return `<article class="is-kart"><header><h3>Mac-API</h3><span class="is-rozet">${esc(durum)}</span></header>
    <p class="ipucu">${esc(t('masaustu.api.kart_alt'))}</p>${harcamaHtml(o)}</article>`;
}

// İşçiler ızgarasındaki Mac-GA (Gemini API) kartı: Mac-API kalıbıyla aynı.
export function gaKartHtml(o) {
  if (!o) return '';
  const durum = !o.acik ? t('masaustu.api.kapali_durum') : o.doldu ? t('masaustu.api.sinir_doldu') : t('masaustu.api.acik_durum');
  return `<article class="is-kart"><header><h3>Mac-GA</h3><span class="is-rozet">${esc(durum)}</span></header>
    <p class="ipucu">${esc(t('masaustu.ga.kart_alt'))}</p>${harcamaHtml(o)}</article>`;
}
