// Is havuzu ekleme formu, satir listesi, iptal ve rapor goruntuleme bileseni.

import { esc, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import {
  HAVUZ_ISCILER,
  gorunenHavuzIscileri,
  HAVUZ_KADEMELER,
  dalOner,
  izinliKademeler,
  kademeSec,
  havuzFormDogrula,
  tokenBilgisi,
} from './havuz-mantik.js';
import { tokenBicimlendir } from './baglam-cipi-mantik.js';

export function hataMesaji(dogrulama) {
  if (!dogrulama || dogrulama.gecerli) return '';
  if (dogrulama.kod === 'oc_kademe_kisitli') {
    const adlar = (dogrulama.izinli || ['ucuz']).map(k => t(`masaustu.isciler.havuz.form.kademe_${k}`)).join(', ');
    return t('masaustu.isciler.havuz.hata.oc_kademe_kisitli', { isci: dogrulama.isci || 'Mac-OC', izinli: adlar });
  }
  return t(`masaustu.isciler.havuz.hata.${dogrulama.kod || 'baslik_gerekli'}`);
}

export function kademeSecenekleriHtml(kime, seciliKademe = 'normal', ocKademeler) {
  const izinli = izinliKademeler(kime, ocKademeler);
  const etkin = kademeSec(kime, seciliKademe, ocKademeler);
  return HAVUZ_KADEMELER.map(k => {
    const serbest = izinli.includes(k);
    return `<option value="${k}"${k === etkin ? ' selected' : ''}${serbest ? '' : ' disabled'}>${esc(t(`masaustu.isciler.havuz.form.kademe_${k}`))}</option>`;
  }).join('');
}

export function havuzFormHtml(durum = {}) {
  const kime = durum.kime || '';
  const kademe = kademeSec(kime, durum.kademe || 'normal', durum.ocKademeler);
  const depo = durum.depo || '~/cihaz-koprusu';
  const baslik = durum.baslik || '';
  const dal = durum.dalElle ? (durum.dal || '') : (durum.dal || dalOner(baslik));
  const kapali = durum.gonderiliyor ? ' disabled' : '';
  return `<form class="is-havuz-form" data-havuz-form novalidate>
    <div class="is-havuz-form-satir">
      <label class="is-havuz-alan"><span>${esc(t('masaustu.isciler.havuz.form.baslik'))}</span>
        <input type="text" class="girdi" name="baslik" data-havuz-alan="baslik" value="${esc(baslik)}" placeholder="${esc(t('masaustu.isciler.havuz.form.baslik_ipucu'))}"${kapali} required></label>
      <label class="is-havuz-alan"><span>${esc(t('masaustu.isciler.havuz.form.dal'))}</span>
        <input type="text" class="girdi mono" name="dal" data-havuz-alan="dal" value="${esc(dal)}" placeholder="${esc(t('masaustu.isciler.havuz.form.dal_ipucu'))}"${kapali}></label>
    </div>
    <label class="is-havuz-alan"><span>${esc(t('masaustu.isciler.havuz.form.metin'))}</span>
      <textarea class="girdi is-havuz-metin" name="metin" data-havuz-alan="metin" rows="3" placeholder="${esc(t('masaustu.isciler.havuz.form.metin_ipucu'))}"${kapali} required>${esc(durum.metin || '')}</textarea></label>
    <div class="is-havuz-form-satir is-havuz-secimler">
      <label class="is-havuz-alan"><span>${esc(t('masaustu.isciler.havuz.form.isci'))}</span>
        <select class="girdi" name="kime" data-havuz-alan="kime"${kapali}>
          <option value=""${!kime ? ' selected' : ''}>${esc(t('masaustu.isciler.havuz.form.isci_otomatik'))}</option>
          ${gorunenHavuzIscileri().map(i => `<option value="${i}"${kime === i ? ' selected' : ''}>${esc(i)}</option>`).join('')}
        </select></label>
      <label class="is-havuz-alan"><span>${esc(t('masaustu.isciler.havuz.form.kademe'))}</span>
        <select class="girdi" name="kademe" data-havuz-alan="kademe"${kapali}>
          ${kademeSecenekleriHtml(kime, kademe, durum.ocKademeler)}
        </select></label>
      <label class="is-havuz-alan"><span>${esc(t('masaustu.isciler.havuz.form.depo'))}</span>
        <select class="girdi" name="depo" data-havuz-alan="depo"${kapali}>
          <option value="~/cihaz-koprusu"${depo === '~/cihaz-koprusu' ? ' selected' : ''}>${esc(t('masaustu.isciler.havuz.form.depo_bridg3'))}</option>
          <option value="~/3d-istasyon"${depo === '~/3d-istasyon' ? ' selected' : ''}>${esc(t('masaustu.isciler.havuz.form.depo_3d'))}</option>
        </select></label>
      <div class="is-havuz-form-dugmeler">
        <button type="submit" class="dugme ana kucuk" data-havuz-gonder${kapali}>${esc(t('masaustu.isciler.havuz.form.gonder'))}</button>
        <button type="button" class="dugme bos-d kucuk" data-havuz-vazgec${kapali}>${esc(t('ortak.vazgec'))}</button>
      </div>
    </div>
    <p class="hata-satir" data-havuz-hata${durum.hata ? '' : ' hidden'}>${esc(durum.hata || '')}</p>
  </form>`;
}

const DURUM_ANAHTARI = { bekliyor: 'bekliyor', gonderildi: 'gonderildi', bitti: 'bitti', hata: 'hata', iptal: 'iptal' };

export function havuzIsSatirHtml(is, { acikRaporlar = null, mesgul = null } = {}) {
  if (!is || typeof is !== 'object') return '';
  const id = String(is.id || '');
  const durum = DURUM_ANAHTARI[is.durum] || 'bekliyor';
  const mesgulMu = Boolean(mesgul && mesgul.has(id));
  const raporAcik = Boolean(acikRaporlar && acikRaporlar.has(id));
  const kayitliRapor = raporAcik ? acikRaporlar.get(id) : null;
  const raporMetin = raporAcik
    ? (typeof kayitliRapor === 'object' && kayitliRapor !== null ? (kayitliRapor.rapor || '') : String(kayitliRapor || ''))
    : (is.rapor || '');
  const tok = tokenBilgisi((typeof kayitliRapor === 'object' && kayitliRapor !== null ? kayitliRapor.token : null) || is.token);
  const isciAd = is.isci || is.kime || t('masaustu.isciler.havuz.form.isci_otomatik');
  const kademeAd = t(`masaustu.isciler.havuz.form.kademe_${HAVUZ_KADEMELER.includes(is.kademe) ? is.kademe : 'normal'}`);
  const hamYuva = String(is.isci || is.kime || '');
  const makine = is.makine || (/^win/i.test(hamYuva) ? 'Win' : /^mac/i.test(hamYuva) ? 'Mac' : '');
  const makineHtml = makine ? `<span class="is-makine is-havuz-makine" data-havuz-makine="${esc(makine)}">${esc(makine)}</span>` : '';
  const tokenEkHtml = tok ? `<span class="is-havuz-token" data-havuz-token>· ${esc(tokenBicimlendir(tok.toplam))}</span>` : '';
  const dalHtml = is.dal ? `<code class="is-havuz-dal">${esc(is.dal)}</code>` : '';
  const raporDugme = durum === 'bitti'
    ? `<button type="button" class="dugme metin-d kucuk" data-havuz-rapor="${esc(id)}"${mesgulMu ? ' disabled' : ''}>${esc(t(raporAcik ? 'masaustu.isciler.havuz.rapor_gizle' : 'masaustu.isciler.havuz.rapor_gor'))}</button>`
    : '';
  const iptalKapali = durum === 'iptal' || durum === 'bitti' || mesgulMu ? ' disabled' : '';
  const iptalDugme = `<button type="button" class="dugme bos-d kucuk" data-havuz-iptal="${esc(id)}" data-havuz-iptal-durum="${esc(durum)}"${iptalKapali}>${esc(t('masaustu.isciler.havuz.iptal_dugme'))}</button>`;
  const tokenDokum = tok
    ? t('masaustu.isciler.havuz.token_dokum', {
        girdi: tok.girdi,
        onbellek_okuma: tok.onbellek_okuma,
        onbellek_yazma: tok.onbellek_yazma,
        cikti: tok.cikti,
        toplam: tok.toplam,
      })
    : '';
  const raporGovde = esc(raporMetin || t('masaustu.isciler.havuz.rapor_yok'));
  const raporIcerik = tokenDokum ? `<span class="is-havuz-rapor-token" data-havuz-rapor-token>${esc(tokenDokum)}</span>\n${raporGovde}` : raporGovde;
  const raporKutu = raporAcik
    ? `<pre class="is-havuz-rapor" data-havuz-rapor-kutu="${esc(id)}">${raporIcerik}</pre>`
    : '';
  const tk = is.takilma;
  const takilmaHtml = tk && tk.durum ? `<div class="is-havuz-takilma" data-havuz-takilma="${esc(tk.durum)}">${esc(t(`masaustu.isciler.havuz.takilma_${tk.durum}`, { neden: tk.neden || '', isci: tk.yeni || '' }))}</div>` : '';
  return `<div class="is-havuz-satir d-${esc(durum)}" data-havuz-is="${esc(id)}">
    <div class="is-havuz-satir-ust">
      <span class="is-havuz-etiket d-${esc(durum)}">${esc(t(`masaustu.isciler.havuz.${durum}`))}</span>
      <b class="is-havuz-is-baslik" title="${esc(is.baslik || '')}">${esc(is.baslik || '')}</b>
      ${makineHtml}
      <span class="is-havuz-meta">${esc(isciAd)} · ${esc(kademeAd)}</span>
      ${tokenEkHtml}
      ${dalHtml}
      <div class="is-havuz-eylemler">${raporDugme}${iptalDugme}</div>
    </div>
    ${takilmaHtml}
    ${raporKutu}
  </div>`;
}

export const HAVUZ_LISTE_EN_COK = 30;

// Liste en çok son 30 kaydı çizer (kayıtlar eklenme sırasıyla gelir).
export function havuzListeHtml(isler, secenek = {}) {
  if (!Array.isArray(isler) || !isler.length) return '';
  return `<div class="is-havuz-liste" data-havuz-liste>${isler.slice(0, HAVUZ_LISTE_EN_COK).map(is => havuzIsSatirHtml(is, secenek)).join('')}</div>`;
}

export function havuzDenetleyici({ sayfa, kopru, yenile, yenidenCiz }) {
  const formYuva = document.createElement('div');
  formYuva.className = 'is-havuz-form-yuva';
  formYuva.hidden = true;
  const acikRaporlar = new Map();
  const mesgul = new Set();
  const bosForm = (ocKademeler = ['ucuz']) => ({
    baslik: '', metin: '', kime: '', kademe: 'normal', depo: '~/cihaz-koprusu', dal: '', dalElle: false, ocKademeler, hata: '', gonderiliyor: false,
  });
  let formAcik = false;
  let form = bosForm();

  function formCiz() {
    formYuva.hidden = !formAcik;
    if (!formAcik) { formYuva.innerHTML = ''; return; }
    formYuva.innerHTML = havuzFormHtml(form);
  }

  formYuva.addEventListener('input', e => {
    const el = e.target;
    const alan = el?.dataset?.havuzAlan;
    if (!alan) return;
    if (alan === 'baslik') {
      form.baslik = el.value;
      if (!form.dalElle) {
        form.dal = dalOner(form.baslik);
        const dalEl = formYuva.querySelector('[data-havuz-alan="dal"]');
        if (dalEl) dalEl.value = form.dal;
      }
    } else if (alan === 'dal') {
      form.dal = el.value;
      form.dalElle = Boolean(el.value.trim());
      if (!form.dalElle) {
        form.dal = dalOner(form.baslik);
        el.value = form.dal;
      }
    } else if (alan === 'metin') {
      form.metin = el.value;
    }
    if (form.hata) {
      form.hata = '';
      const hataEl = formYuva.querySelector('[data-havuz-hata]');
      if (hataEl) { hataEl.textContent = ''; hataEl.hidden = true; }
    }
  });

  formYuva.addEventListener('change', e => {
    const el = e.target;
    const alan = el?.dataset?.havuzAlan;
    if (!alan) return;
    if (alan === 'kime') {
      form.kime = el.value;
      form.kademe = kademeSec(form.kime, form.kademe, form.ocKademeler);
      const kadEl = formYuva.querySelector('[data-havuz-alan="kademe"]');
      if (kadEl) {
        kadEl.innerHTML = kademeSecenekleriHtml(form.kime, form.kademe, form.ocKademeler);
        kadEl.value = form.kademe;
      }
    } else if (alan === 'kademe') {
      form.kademe = el.value;
    } else if (alan === 'depo') {
      form.depo = el.value;
    }
  });

  formYuva.addEventListener('click', e => {
    if (e.target.closest('[data-havuz-vazgec]')) {
      formAcik = false;
      form = bosForm(form.ocKademeler);
      formCiz();
    }
  });

  formYuva.addEventListener('submit', async e => {
    e.preventDefault();
    if (form.gonderiliyor) return;
    const dogrulama = havuzFormDogrula(form, { ocKademeler: form.ocKademeler });
    if (!dogrulama.gecerli) {
      form.hata = hataMesaji(dogrulama);
      const hataEl = formYuva.querySelector('[data-havuz-hata]');
      if (hataEl) { hataEl.textContent = form.hata; hataEl.hidden = false; }
      formYuva.querySelector(`[data-havuz-alan="${dogrulama.alan}"]`)?.focus?.();
      return;
    }
    form.gonderiliyor = true;
    formCiz();
    try {
      await kopru.havuzEkle(dogrulama.veri);
      formAcik = false;
      form = bosForm(form.ocKademeler);
      formCiz();
      await yenile();
    } catch (err) {
      form.gonderiliyor = false;
      form.hata = String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      formCiz();
    }
  });

  sayfa.addEventListener('click', async e => {
    const ekleDugme = e.target.closest('[data-havuz-ekle-ac]');
    if (ekleDugme) {
      formAcik = !formAcik;
      if (formAcik) form.hata = '';
      formCiz();
      if (formAcik) formYuva.querySelector('[data-havuz-alan="baslik"]')?.focus?.();
      return;
    }
    const iptalDugme = e.target.closest('[data-havuz-iptal]');
    if (iptalDugme && !iptalDugme.disabled) {
      const id = iptalDugme.dataset.havuzIptal;
      if (!id || mesgul.has(id)) return;
      // Çalışan (gönderilmiş) görev tek onayla durdurulur; bekleyen görev onaysız iptal edilir.
      if (['gonderildi', 'gonderiliyor'].includes(iptalDugme.dataset.havuzIptalDurum) && !confirm(t('masaustu.isciler.havuz.iptal_onay'))) return;
      mesgul.add(id);
      yenidenCiz();
      try { await kopru.havuzIptal({ id }); await yenile(); }
      catch (err) { hataBildir(err); }
      finally { mesgul.delete(id); yenidenCiz(); }
      return;
    }
    const raporDugme = e.target.closest('[data-havuz-rapor]');
    if (raporDugme && !raporDugme.disabled) {
      const id = raporDugme.dataset.havuzRapor;
      if (!id || mesgul.has(id)) return;
      if (acikRaporlar.has(id)) {
        acikRaporlar.delete(id);
        yenidenCiz();
        return;
      }
      mesgul.add(id);
      yenidenCiz();
      try {
        const r = await kopru.havuzRapor({ id });
        acikRaporlar.set(id, r?.token ? { rapor: r.rapor || '', token: r.token } : (r?.rapor || ''));
      } catch (err) {
        hataBildir(err);
      } finally {
        mesgul.delete(id);
        yenidenCiz();
      }
    }
  });

  return {
    formYuva,
    acikRaporlar,
    mesgul,
    ocKademelerGuncelle(ocKademeler) {
      if (Array.isArray(ocKademeler) && ocKademeler.length) form.ocKademeler = ocKademeler;
    },
  };
}
