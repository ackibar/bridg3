// Ayarlar → "Google Drive": Drive klasörü (bulunan ya da elle seçilen), kendiliğinden devam notu, .md yedeği, proje aynası
// ve klasör eşlemeleri (öbür cihazdaki klasör → bu cihazdaki). Veri Drive'ım/Bridg3/Ortak/ altında (drive-esitle.js).

import { esc, once, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

export function driveAyari(kok, u) {
  if (!kok || !u.kopru.driveDurum) return;
  let durum = null;
  let dep = null; // { secili, bulunan, turler }

  const secim = (alan, deger, varsayilanAcik = true) => {
    const acik = varsayilanAcik ? deger !== false : deger === true;
    return `<span class="secim" role="radiogroup">${[true, false].map(v =>
      `<button type="button" role="radio" aria-checked="${acik === v}" data-drive-alan="${alan}" data-deger="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`).join('')}</span>`;
  };

  function ciz() {
    const a = u.ayar || {};
    const eslemeler = Array.isArray(a.yolEslemeleri) ? a.yolEslemeleri : [];
    const klasor = !durum ? `<small>${esc(t('ortak.yukleniyor'))}</small>`
      : durum.ok ? `<small class="mono">${esc(durum.kullaniciDizini || durum.kok)}</small>`
        : `<small style="color:var(--kirmizi, #e5484d)">${esc(durum.hata || t('masaustu.drive.hata_yok'))}</small>`;
    const md = durum?.md?.zaman ? t('masaustu.drive.md_son', { once: once(durum.md.zaman), adet: durum.md.kopyalanan ?? 0 }) : t('masaustu.drive.md_alt');
    const secili = dep?.secili?.tur || 'google-drive';
    const bulundu = tur => (dep?.bulunan || []).some(b => b.tur === tur);
    const depSatir = dep ? `<div class="ayar-satir"><span>${esc(t('masaustu.depolama.baslik'))}<small>${esc(t('masaustu.depolama.alt'))}</small></span>
        <select class="girdi" data-depolama aria-label="${esc(t('masaustu.depolama.baslik'))}">${dep.turler.map(tur =>
          `<option value="${tur}"${tur === secili ? ' selected' : ''}>${esc(t(`masaustu.depolama.ad.${tur.replace('-', '_')}`))}${tur !== 'klasor' && !bulundu(tur) && tur !== secili ? ` (${esc(t('masaustu.depolama.bulunamadi'))})` : ''}</option>`).join('')}</select></div>` : '';
    kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.drive.ipucu'))}</p>
      ${depSatir}
      <div class="ayar-satir"><span>${esc(t('masaustu.drive.klasor'))}${klasor}</span>
        <span class="satir"><button class="dugme kucuk" type="button" data-drive-sec>${esc(t('masaustu.drive.klasor_sec'))}</button>
        ${a.driveKok ? `<button class="dugme kucuk" type="button" data-drive-sifirla>${esc(t('masaustu.drive.kendisi_bulsun'))}</button>` : ''}</span></div>
      <div class="ayar-satir"><span>${esc(t('masaustu.drive.oto_not'))}<small>${esc(t('masaustu.drive.oto_not_alt'))}</small></span>${secim('driveOtoNot', a.driveOtoNot)}</div>
      <div class="ayar-satir"><span>${esc(t('masaustu.drive.md'))}<small>${esc(md)}</small></span>
        <span class="satir">${secim('driveMdYedek', a.driveMdYedek)}<button class="dugme kucuk" type="button" data-drive-md>${esc(t('masaustu.drive.md_simdi'))}</button></span></div>
      <div class="ayar-satir"><span>${esc(t('masaustu.drive.proje'))}<small>${esc(t('masaustu.drive.proje_alt'))}</small></span>${secim('driveProjeAyna', a.driveProjeAyna)}</div>
      <div class="ayar-satir" style="border-top:1px solid var(--cizgi, rgba(255,255,255,0.08));padding-top:10px;margin-top:4px">
        <span><b>${esc(t('masaustu.drive.eslemeler'))}</b><small>${esc(t('masaustu.drive.eslemeler_alt'))}</small></span></div>
      ${eslemeler.length ? eslemeler.map(e => `<div class="ayar-satir"><span class="mono" style="min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(e.kaynak)} → ${esc(e.hedef)}</span>
        <button class="dugme kucuk" type="button" data-drive-esleme-sil="${esc(e.kaynak)}">${esc(t('ortak.sil'))}</button></div>`).join('')
        : `<p class="ipucu">${esc(t('masaustu.drive.esleme_yok'))}</p>`}`;

    const dsec = kok.querySelector('[data-depolama]');
    if (dsec) dsec.onchange = async () => {
      try {
        const r = await u.kopru.depolamaSec(dsec.value);
        if (r) durum = { ...durum, ...r };
        u.ayar = await u.kopru.ayarAl(); dep = await u.kopru.depolamaListe(); ciz();
      } catch (e) { hataBildir(e); }
    };
    kok.querySelectorAll('[data-drive-alan]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      try { u.ayar = await u.kopru.ayarYaz({ [b.dataset.driveAlan]: b.dataset.deger === 'true' }); ciz(); } catch (e) { hataBildir(e); }
    });
    kok.querySelector('[data-drive-sec]').onclick = async () => {
      try { const r = await u.kopru.driveKlasorSec(); if (r) { durum = { ...durum, ...r }; u.ayar = await u.kopru.ayarAl(); ciz(); } } catch (e) { hataBildir(e); }
    };
    const sf = kok.querySelector('[data-drive-sifirla]');
    if (sf) sf.onclick = async () => { try { durum = await u.kopru.driveKlasorSifirla(); u.ayar = await u.kopru.ayarAl(); ciz(); } catch (e) { hataBildir(e); } };
    kok.querySelector('[data-drive-md]').onclick = async () => {
      try {
        bildir(t('masaustu.drive.md_basladi'));
        const r = await u.kopru.mdYedekle();
        if (r) { durum = { ...durum, md: r }; bildir(t('masaustu.drive.md_bitti', { adet: r.kopyalanan })); ciz(); }
      } catch (e) { hataBildir(e); }
    };
    kok.querySelectorAll('[data-drive-esleme-sil]').forEach(b => b.onclick = async () => {
      try { await u.kopru.yolEslemeSil(b.dataset.driveEslemeSil); u.ayar = await u.kopru.ayarAl(); ciz(); } catch (e) { hataBildir(e); }
    });
  }

  ciz();
  u.kopru.depolamaListe?.().then(d => { dep = d; ciz(); }).catch(() => {});
  u.kopru.driveDurum().then(d => { durum = d; ciz(); }).catch(() => { durum = { ok: false }; ciz(); });
}
