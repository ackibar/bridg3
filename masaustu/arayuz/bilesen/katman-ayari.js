// Ayarlar → "Üst katman" (ana/katman.js): genel kısayol, bağlamın varsayılanı, uygulama profilleri ve hızlı eylem listesi (ana/katman-eylem.js).
// Seçili profilde eylem ekle/sil/sırala (ad, istem, ek: yok/pano/ekran, tür: sohbet/görev); "Varsayılana dön" genel listeyi ve profilleri sıfırlar.

import { esc, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const VARSAYILAN_KISAYOL = { darwin: 'Alt+Space', win32: 'Ctrl+Alt+Space' };
const VARSAYILAN_GENEL = [
  { anahtar: 'ozetle', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'cevir', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'ne_yapmali', ek: 'ekran', tur: 'sohbet' },
  { anahtar: 'gorev', ek: null, tur: 'gorev' },
];
const TARAYICI = [
  { anahtar: 'tarayici_ozetle', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'tarayici_cevir', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'tarayici_gorev', ek: null, tur: 'gorev' },
];
const CODE = [{ anahtar: 'code_hata', ek: 'pano', tur: 'sohbet' }];
const VARSAYILAN_PROFILLER = {
  'Adobe Premiere Pro': [
    { anahtar: 'premiere_sahne', ek: 'ekran', tur: 'sohbet' },
    { anahtar: 'premiere_kesim', ek: 'ekran', tur: 'sohbet' },
    { anahtar: 'premiere_altyazi', ek: 'pano', tur: 'sohbet' },
  ],
  'Google Chrome': TARAYICI,
  'Safari': TARAYICI,
  'Finder': [{ anahtar: 'finder_gorev', ek: 'pano', tur: 'gorev' }],
  'Code': CODE,
  'Visual Studio Code': CODE,
};
const BILINEN = new Map([...VARSAYILAN_GENEL, ...Object.values(VARSAYILAN_PROFILLER).flat()].map(v => [v.anahtar, v]));
const norm = s => String(s ?? '').trim().replace(/\s+/g, ' ').replace(/\u0130/g, 'i').replace(/I/g, 'i').replace(/\u0131/g, 'i').toLowerCase();

const eylemCoz = o => {
  const v = BILINEN.get(o?.anahtar);
  return {
    ...(v ? { anahtar: v.anahtar } : {}),
    ad: o?.ad || (v ? t(`masaustu.katman.eylem.${v.anahtar}.ad`) : ''),
    istem: o?.istem || (v ? t(`masaustu.katman.eylem.${v.anahtar}.istem`) : ''),
    ek: o?.ek !== undefined ? o.ek : (v?.ek ?? null),
    tur: o?.tur || v?.tur || 'sohbet',
  };
};

// kok: kart; u: uygulama (u.ayar, u.kopru).
export function katmanAyari(kok, u) {
  const a = u.ayar || {};
  const varsayilan = VARSAYILAN_KISAYOL[a.platform] || 'Ctrl+Alt+Space';
  let genel = (Array.isArray(a.katmanEylemler) ? a.katmanEylemler : VARSAYILAN_GENEL).map(eylemCoz);
  const kaynakProfiller = a.katmanProfiller && typeof a.katmanProfiller === 'object' && !Array.isArray(a.katmanProfiller) ? a.katmanProfiller : VARSAYILAN_PROFILLER;
  let profiller = Object.fromEntries(Object.entries(kaynakProfiller).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.map(eylemCoz)]));
  let genelDegisti = Array.isArray(a.katmanEylemler);
  let profillerDegisti = !!(a.katmanProfiller && typeof a.katmanProfiller === 'object' && !Array.isArray(a.katmanProfiller));
  let secili = '';
  let acikUygulamalar = [];

  const satir = e => `<div class="satir katman-eylem-satir" data-eylem${e.anahtar ? ` data-anahtar="${esc(e.anahtar)}"` : ''}>
    <input class="girdi" data-alan="ad" maxlength="60" placeholder="${esc(t('masaustu.ayarlar.katman.eylem_ad'))}" value="${esc(e.ad || '')}">
    <input class="girdi" data-alan="istem" maxlength="2000" placeholder="${esc(t('masaustu.ayarlar.katman.eylem_istem'))}" value="${esc(e.istem || '')}">
    <select class="girdi" data-alan="ek" aria-label="${esc(t('masaustu.ayarlar.katman.ek_yok'))}">
      <option value=""${!e.ek ? ' selected' : ''}>${t('masaustu.ayarlar.katman.ek_yok')}</option>
      <option value="pano"${e.ek === 'pano' ? ' selected' : ''}>${t('masaustu.ayarlar.katman.ek_pano')}</option>
      <option value="ekran"${e.ek === 'ekran' ? ' selected' : ''}>${t('masaustu.ayarlar.katman.ek_ekran')}</option>
    </select>
    <select class="girdi" data-alan="tur" aria-label="${esc(t('masaustu.ayarlar.katman.tur_sohbet'))}">
      <option value="sohbet"${e.tur !== 'gorev' ? ' selected' : ''}>${t('masaustu.ayarlar.katman.tur_sohbet')}</option>
      <option value="gorev"${e.tur === 'gorev' ? ' selected' : ''}>${t('masaustu.ayarlar.katman.tur_gorev')}</option>
    </select>
    <button class="dugme kucuk" type="button" data-yukari title="${esc(t('masaustu.ayarlar.katman.yukari'))}">↑</button>
    <button class="dugme kucuk" type="button" data-asagi title="${esc(t('masaustu.ayarlar.katman.asagi'))}">↓</button>
    <button class="dugme kucuk" type="button" data-sil>${t('ortak.sil')}</button></div>`;

  const yaz = async yama => { try { u.ayar = await u.kopru.ayarYaz(yama); return true; } catch (e) { hataBildir(e); return false; } };

  function satirlariOku() {
    const kapsayici = kok.querySelector('#katmanEylemler');
    if (!kapsayici) return null;
    return [...kapsayici.querySelectorAll('[data-eylem]')].map(s => ({
      ...(s.dataset.anahtar ? { anahtar: s.dataset.anahtar } : {}),
      ad: s.querySelector('[data-alan=ad]').value.trim(),
      istem: s.querySelector('[data-alan=istem]').value.trim(),
      ek: s.querySelector('[data-alan=ek]').value || null,
      tur: s.querySelector('[data-alan=tur]').value || 'sohbet',
    }));
  }

  function taslakSakla() {
    const l = satirlariOku();
    if (!l) return;
    if (secili) profiller[secili] = l;
    else genel = l;
  }

  function ciz() {
    const etkinListe = secili ? (profiller[secili] || []) : genel;
    const mevcutNorm = new Set(Object.keys(profiller).map(norm));
    const secenekler = acikUygulamalar.filter(ad => !mevcutNorm.has(norm(ad)));
    kok.innerHTML = `<p class="ipucu" style="margin:0">${t('masaustu.ayarlar.katman.ipucu')}</p>
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.katman.kisayol')}<small>${t('masaustu.ayarlar.katman.kisayol_alt', { varsayilan })}</small></span>
        <span class="satir"><input class="girdi" id="katmanKisayol" value="${esc(u.ayar?.katmanKisayol || '')}" placeholder="${esc(varsayilan)}"><button class="dugme kucuk" type="button" id="katmanKisayolKaydet">${t('masaustu.ayarlar.katman.kaydet')}</button></span></div>
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.katman.baglam')}<small>${t('masaustu.ayarlar.katman.baglam_alt')}</small></span>
        <span class="secim" role="radiogroup">${[true, false].map(v => `<button type="button" role="radio" aria-checked="${(u.ayar?.katmanBaglam === true) === v}" data-katman-baglam="${v}">${t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali')}</button>`).join('')}</span></div>
      <!-- Soğuk önbellek eşiği kaldırıldı (26 Eki: mesaj bekletilmez) -->
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.katman.profiller')}<small>${t('masaustu.ayarlar.katman.profiller_alt')}</small></span></div>
      <div class="sp-secenek" id="katmanProfiller" role="tablist">
        <button type="button" role="tab" aria-checked="${secili === ''}" data-profil="">${t('masaustu.ayarlar.katman.profil_genel')}</button>
        ${Object.keys(profiller).map(ad => `<button type="button" role="tab" aria-checked="${secili === ad}" data-profil="${esc(ad)}">${esc(ad)}</button>`).join('')}
      </div>
      <div class="satir">
        <select class="girdi" id="katmanAcikUygulama" aria-label="${esc(t('masaustu.ayarlar.katman.profil_sec'))}">
          <option value="">${t('masaustu.ayarlar.katman.profil_sec')}</option>
          ${secenekler.map(ad => `<option value="${esc(ad)}">${esc(ad)}</option>`).join('')}
        </select>
        <input class="girdi" id="katmanYeniProfil" maxlength="80" placeholder="${esc(t('masaustu.ayarlar.katman.profil_ad'))}">
        <button class="dugme kucuk" type="button" id="katmanProfilEkle">${t('masaustu.ayarlar.katman.profil_ekle')}</button>
        ${secili ? `<button class="dugme kucuk" type="button" id="katmanProfilSil">${t('masaustu.ayarlar.katman.profil_sil')}</button>` : ''}
      </div>
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.katman.eylemler')}<small>${t('masaustu.ayarlar.katman.eylemler_alt')}</small></span></div>
      <div id="katmanEylemler">${etkinListe.map(satir).join('')}</div>
      <div class="satir"><button class="dugme kucuk" type="button" id="katmanEylemEkle">${t('masaustu.ayarlar.katman.eylem_ekle')}</button>
        <button class="dugme kucuk ana" type="button" id="katmanEylemKaydet">${t('masaustu.ayarlar.katman.kaydet')}</button>
        <button class="dugme kucuk" type="button" id="katmanEylemSifirla">${t('masaustu.ayarlar.katman.eylem_varsayilan')}</button></div>`;

    kok.querySelector('#katmanKisayolKaydet').onclick = async () => {
      const v = kok.querySelector('#katmanKisayol').value.trim();
      const yeni = await yaz({ katmanKisayol: v });
      if (yeni && (u.ayar.katmanKisayol || '') !== v) bildir(t('masaustu.ayarlar.katman.kisayol_gecersiz'));
      else if (yeni) bildir(t('masaustu.ayarlar.katman.kaydet'));
    };
    kok.querySelectorAll('[data-katman-baglam]').forEach(b => b.onclick = async () => {
      taslakSakla();
      if (await yaz({ katmanBaglam: b.dataset.katmanBaglam === 'true' })) ciz();
    });
    kok.querySelector('#katmanProfiller').onclick = e => {
      const b = e.target.closest('[data-profil]');
      if (!b || b.dataset.profil === secili) return;
      taslakSakla();
      secili = b.dataset.profil;
      ciz();
    };
    const acikSec = kok.querySelector('#katmanAcikUygulama');
    const yeniGirdi = kok.querySelector('#katmanYeniProfil');
    acikSec.onchange = () => { if (acikSec.value) yeniGirdi.value = acikSec.value; };
    kok.querySelector('#katmanProfilEkle').onclick = () => {
      const ad = (yeniGirdi.value.trim() || acikSec.value.trim()).slice(0, 80);
      if (!ad) return;
      taslakSakla();
      const varOlan = Object.keys(profiller).find(k => norm(k) === norm(ad));
      if (varOlan) { secili = varOlan; ciz(); return; }
      profiller[ad] = [{ ad: '', istem: '', ek: null, tur: 'sohbet' }];
      profillerDegisti = true;
      secili = ad;
      ciz();
    };
    const silDugme = kok.querySelector('#katmanProfilSil');
    if (silDugme) silDugme.onclick = async () => {
      delete profiller[secili];
      profillerDegisti = true;
      secili = '';
      await yaz({ katmanProfiller: profiller });
      ciz();
    };
    const kapsayici = kok.querySelector('#katmanEylemler');
    kapsayici.onclick = e => {
      const s = e.target.closest('[data-eylem]');
      if (!s) return;
      if (e.target.closest('[data-sil]')) s.remove();
      else if (e.target.closest('[data-yukari]') && s.previousElementSibling) s.parentNode.insertBefore(s, s.previousElementSibling);
      else if (e.target.closest('[data-asagi]') && s.nextElementSibling) s.parentNode.insertBefore(s.nextElementSibling, s);
    };
    kok.querySelector('#katmanEylemEkle').onclick = () => kapsayici.insertAdjacentHTML('beforeend', satir({ ek: null, tur: 'sohbet' }));
    kok.querySelector('#katmanEylemKaydet').onclick = async () => {
      taslakSakla();
      if (secili) profillerDegisti = true; else genelDegisti = true;
      const yama = {
        ...(genelDegisti ? { katmanEylemler: genel } : {}),
        ...(profillerDegisti ? { katmanProfiller: profiller } : {}),
      };
      if (await yaz(yama)) bildir(t('masaustu.ayarlar.katman.kaydet'));
    };
    kok.querySelector('#katmanEylemSifirla').onclick = async () => {
      if (await yaz({ katmanEylemler: null, katmanProfiller: null })) katmanAyari(kok, u);
    };
  }

  ciz();
  u.kopru.katmanUygulamalar?.().then(l => {
    if (Array.isArray(l) && l.length) { acikUygulamalar = l; taslakSakla(); ciz(); }
  }).catch(() => {});
}
