// Ayarlar → "Oturum arşivi": eski oturumları nota çevirip silme (oturumArsivAcik, varsayılan açık), kaç günden eskisi
// (oturumArsivGun, varsayılan 7) ve devirde eski oturumu devir notuyla arşivleme (oturumDevirArsivAcik, varsayılan açık).
// "Oturum özetleri" (oturumDiziniAcik): oturum-dizini.js konuşma metnini başlık/özet için ücretsiz dış modellere yollar; kendi
// paketinde varsayılan kapalı, bizim kurulumda açık. Alt satır metnin nereye gittiğini açıkça söyler.
// Ana süreç (ana/oturum-arsiv.js, oturum-dizini.js) ayarı her turda okur; yeniden başlatma gerekmez.

import { esc, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const GUNLER = [3, 7, 14, 30, 90];

export function arsivAyari(kok, u) {
  const a = u.ayar || {};
  const gun = GUNLER.includes(Number(a.oturumArsivGun)) ? Number(a.oturumArsivGun) : 7;
  const acKapa = (alan, ad, alt, deger) => `<div class="ayar-satir"><span>${esc(t(ad))}<small>${esc(t(alt))}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t(ad))}">${[true, false].map(v =>
    `<button type="button" role="radio" aria-checked="${deger === v}" data-arsiv-alan="${alan}" data-deger="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`).join('')}</span></div>`;
  kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.arsiv.ayar_ipucu'))}</p>
    ${acKapa('oturumDiziniAcik', 'masaustu.arsiv.ayar_dizin', 'masaustu.arsiv.ayar_dizin_alt', a.oturumDiziniAcik !== false)}
    ${acKapa('oturumArsivAcik', 'masaustu.arsiv.ayar_acik', 'masaustu.arsiv.ayar_acik_alt', a.oturumArsivAcik !== false)}
    <div class="ayar-satir"><span>${esc(t('masaustu.arsiv.ayar_gun'))}<small>${esc(t('masaustu.arsiv.ayar_gun_alt'))}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.arsiv.ayar_gun'))}">${GUNLER.map(g =>
      `<button type="button" role="radio" aria-checked="${gun === g}" data-arsiv-gun="${g}">${esc(t('masaustu.arsiv.gun_n', { n: g }))}</button>`).join('')}</span></div>
    ${acKapa('oturumDevirArsivAcik', 'masaustu.arsiv.ayar_devir', 'masaustu.arsiv.ayar_devir_alt', a.oturumDevirArsivAcik !== false)}`;
  const yaz = async degisiklik => {
    try { u.ayar = await u.kopru.ayarYaz(degisiklik); arsivAyari(kok, u); } catch (e) { hataBildir(e); }
  };
  kok.querySelectorAll('[data-arsiv-alan]').forEach(b => b.onclick = () => yaz({ [b.dataset.arsivAlan]: b.dataset.deger === 'true' }));
  kok.querySelectorAll('[data-arsiv-gun]').forEach(b => b.onclick = () => yaz({ oturumArsivGun: Number(b.dataset.arsivGun) }));
}
