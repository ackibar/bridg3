// Yerel hesaplar (ana/hesaplar.js; u.ayar.hesaplar): bu makinedeki Claude hesapları tek uygulamada (Hesap 1: Mac,
// Ek hesap: Mac-2). Tek hesapta seçim de rozet de görünmez. Ad sunucunun yuva bilgisinden ("Ek hesap · Mac"), yoksa
// "Ek hesap · Mac-2". Sohbet (yeni sohbetin hesabı, listedeki rozet), gelen görev kartı ve Ayarlar kullanır.

import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
export { yerelHesapNo, yerelHesapHedef } from './hesap-secim.js';

export const yerelHesaplar = u => u.ayar.hesaplar || [];
export const cokHesap = u => yerelHesaplar(u).length > 1;
export const yerelHesap = (u, no) => yerelHesaplar(u).find(h => h.no === Number(no)) || null;


// cihazlar: kopru.ozet().cihazlar ({ ad, hesap, makine }); verilmezse yalnız yerel bilgi.
export function yerelHesapAdi(u, no, cihazlar = []) {
  const h = yerelHesap(u, no);
  const c = h?.cihaz ? cihazlar.find(x => x.ad === h.cihaz) : null;
  if (c?.hesap) return `${c.hesap} · ${c.makine || c.ad}`;
  return [t('masaustu.profil.hesap', { no: no || 1 }), h?.cihaz].filter(Boolean).join(' · ');
}

// Kısa rozet (hesap no; üstüne gelince cihaz adı). Tek hesapta boş.
export const hesapRozeti = (u, no) => {
  if (!cokHesap(u) || !no) return '';
  const ad = yerelHesap(u, no)?.cihaz || t('masaustu.profil.hesap', { no });
  return `<span class="hesap-rozet h${esc(no)}" title="${esc(ad)}" aria-label="${esc(t('masaustu.hesap_rozet', { ad }))}">${esc(no)}</span>`;
};

// Yeni sohbetin varsayılanı: son seçilen hesap (hâlâ varsa), yoksa Hesap 1.
export const sonHesap = u => (yerelHesap(u, u.ayar.hesap) ? Number(u.ayar.hesap) : 1);
