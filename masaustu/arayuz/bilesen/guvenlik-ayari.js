// "Bilmen gerekenler" listesi (tek kaynak: /ortak/guvenlik-maddeleri.js) ve Ayarlar > Güvenlik bölümü.
// İlk kurulum sihirbazının son adımı guvenlikListesi() ile aynı listeyi çizer; Ayarlar'da üstüne şu anki durum gelir
// (tünel türü, eşleşmiş cihaz sayısı, uzak terminal). Durum ana süreçten: guvenlik-durum (ana/sihirbaz.js).

import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { GUVENLIK_MADDELERI } from '/ortak/guvenlik-maddeleri.js';

export function guvenlikListesi() {
  return `<ol class="guvenlik-liste">${GUVENLIK_MADDELERI.map(m => `<li class="guvenlik-madde">
      <p class="guvenlik-risk">${esc(t(m.risk))}</p>
      <p><span class="guvenlik-etiket">${esc(t('masaustu.guvenlik.biz_etiket'))}</span> ${esc(t(m.biz))}</p>
      <p><span class="guvenlik-etiket">${esc(t('masaustu.guvenlik.sen_etiket'))}</span> ${esc(t(m.sen))}</p>
    </li>`).join('')}</ol>`;
}

const TUNEL_TURLERI = ['hizli', 'kalici', 'tailscale', 'kapali'];

function durumSatirlari(d) {
  const tur = TUNEL_TURLERI.includes(d.tunelTur) ? d.tunelTur : 'kapali';
  const satir = (ad, deger) => `<div class="ayar-satir"><span>${esc(ad)}</span><b>${esc(deger)}</b></div>`;
  return satir(t('masaustu.guvenlik.durum.tunel'), t(`masaustu.guvenlik.tunel_tur.${tur}`))
    + satir(t('masaustu.guvenlik.durum.cihaz'), t('masaustu.guvenlik.durum.cihaz_sayi', { telefon: d.telefon || 0, bilgisayar: d.bilgisayar || 0 }))
    + satir(t('masaustu.guvenlik.durum.uzak_terminal'), t(d.uzakTerminal ? 'masaustu.guvenlik.durum.acik' : 'masaustu.guvenlik.durum.kapali'))
    + (typeof d.disModel === 'boolean' ? satir(t('masaustu.guvenlik.durum.dis_model'), t(d.disModel ? 'masaustu.guvenlik.durum.acik' : 'masaustu.guvenlik.durum.kapali')) : '');
}

// Ayarlar > Güvenlik. kok: bölüm kartı; u.kopru.guvenlikDurum yoksa (eski ana süreç) yalnız liste.
export function guvenlikAyari(kok, u) {
  if (!kok) return;
  kok.innerHTML = `<div data-guvenlik-durum></div><p class="ipucu">${esc(t('masaustu.guvenlik.alt'))}</p>${guvenlikListesi()}`;
  const durumKok = kok.querySelector('[data-guvenlik-durum]');
  if (!u.kopru.guvenlikDurum) return;
  u.kopru.guvenlikDurum().then(d => { durumKok.innerHTML = durumSatirlari(d || {}); }, () => { durumKok.innerHTML = ''; });
}
