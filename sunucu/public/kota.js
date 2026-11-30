// Hesap başına tek kota çubuğu (telefon Ana ve masaüstü Ana; masaüstü /ortak/kota.js ile alır). Yalnız sözlüğe bağlı.
// 5 saatlik ve haftalıktan hangisi daha doluysa çubuk odur; iki değer altta küçük yazıyla durur. Kişi başı pay (kota
// bölünmez) bu tek çubuğun içinde, seçilen pencerenin etkinliğiyle orantılı bölünür.

import { t } from './dil/dil.js';
import { kotaKalan, kotaRenk, kotaRenkSinifi } from './kota-renk.js';
export { kotaKalan, kotaRenk, kotaRenkSinifi };

// Pencerenin yüzdesi: ölçüm yoksa null, sıfırlanma geçmişse 0 (yeni pencere, henüz ölçülmedi), yoksa 0–100.
export function pencereYuzdesi(w, simdi = Date.now()) {
  if (!w || w.yuzde == null) return null;
  if (w.sifirlanma && w.sifirlanma <= simdi) return 0;
  return Math.max(0, Math.min(100, Math.round(Number(w.yuzde)) || 0));
}

// h: { bes, yedi } (hesap kartı). Döner: null (ölçüm yok) ya da { pencere: 'bes'|'yedi', ad, y, sifirlanma, bes, yedi }.
// Eşitlikte 5 saatlik (daha önce açılır).
export function tekCubuk(h, simdi = Date.now()) {
  const bes = pencereYuzdesi(h?.bes, simdi), yedi = pencereYuzdesi(h?.yedi, simdi);
  if (bes == null && yedi == null) return null;
  const pencere = (yedi ?? -1) > (bes ?? -1) ? 'yedi' : 'bes', w = h[pencere];
  return { pencere, ad: t(pencere === 'bes' ? 'kota.ad.bes' : 'kota.ad.yedi'), y: pencere === 'bes' ? bes : yedi,
    sifirlanma: w.sifirlanma > simdi ? w.sifirlanma : null, bes, yedi };
}

// Çubuğun altındaki küçük satır: "5 saatlik %62 · Haftalık %38" (ölçülmeyen pencere yazılmaz).
export const ikiDeger = c => [c.bes != null && t('kota.bes_deger', { y: c.bes }), c.yedi != null && t('kota.yedi_deger', { y: c.yedi })].filter(Boolean).join(' · ');

// Kalan yüzdesiyle küçük satır: "5 saatlik %38 kaldı · Haftalık %62 kaldı".
export const ikiDegerKalan = c => [c.bes != null && `${t('kota.ad.bes')} ${t('masaustu.kullanim.kalan', { n: kotaKalan(c.bes) })}`, c.yedi != null && `${t('kota.ad.yedi')} ${t('masaustu.kullanim.kalan', { n: kotaKalan(c.yedi) })}`].filter(Boolean).join(' · ');
