// Acil çıkış (Diğer menüsündeki "Acil durdurma" öğesi ve tepsi menüsü). Acil durdurma ve (Windows'ta) tam kilit çalışır; "Cihazı at"
// yalnız telefondan yapılır (parmak izi ve telefonun imza anahtarı gerekir).
// Tam kilit: 3 saniye basılı tutma → Windows Hello → onay penceresi (kopru.js tam-kilit, makine anahtarıyla imzalı).

import { esc, simge, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const TUTMA_MS = 3000;

export function acilEkrani(kok, u) {
  kok.innerHTML = '<div class="serit"></div><div class="kaydir"><div class="sayfa acil-sayfa"></div></div>';
  const sayfa = kok.querySelector('.sayfa');
  const windows = u.kopru.platform === 'win32';
  let mesgul = false;

  async function ciz() {
    let ozet = null;
    try { ozet = await u.kopru.ozet(); } catch {}
    const cihazlar = ozet?.cihazlar || [];
    sayfa.innerHTML = `
      <div><button class="dugme metin-d kucuk" id="geri" type="button">${simge('geri', 18)}${t('masaustu.bolum.sohbet')}</button></div>
      <header><h1>${t('masaustu.bolum.acil')}</h1><p class="alt-yazi">${t('masaustu.acil.alt')}</p></header>

      <div class="kart tehlike-k">
        <h3>${t('masaustu.acil.durdur.baslik')}</h3>
        <p>${t('masaustu.acil.durdur.metin')}</p>
        ${ozet?.acil ? `<div class="serit-uyari">${simge('uyari', 18)}<span>${t('masaustu.acil.durdur.acik_serit')}</span></div>` : ''}
        <div><button class="dugme tehlike" id="acil" type="button" ${ozet?.acil ? 'disabled' : ''}>${ozet?.acil ? t('masaustu.acil.durdur.acik') : t('masaustu.acil.durdur.dugme')}</button></div>
      </div>

      <div class="kart">
        <h3>${t('masaustu.acil.at.baslik')}</h3>
        <p>${t('masaustu.acil.at.metin')}</p>
        <div class="cihazlar">${cihazlar.map(c => `<span class="cihaz"><span class="nokta kucuk ${c.cevrimici ? 'yesil' : ''}"></span>${esc(c.ad)}</span>`).join('')}</div>
        <div class="serit-bilgi">${simge('telefon', 18)}<span>${t('masaustu.acil.at.telefondan')}</span></div>
      </div>

      <div class="kart tehlike-k">
        <h3>${t('masaustu.acil.kilit.baslik')}</h3>
        <p>${t('masaustu.acil.kilit.metin')}</p>
        <div class="serit-uyari">${simge('uyari', 18)}<span>${t('masaustu.acil.kilit.geri_ac')}</span></div>
        ${windows
          ? `<div><button class="dugme basili-tut" id="tut" type="button"><i></i><b>${t('masaustu.acil.kilit.basili_tut')}</b></button></div>
             <p class="ipucu">${t('masaustu.acil.kilit.sonra')}</p>`
          : `<p class="ipucu">${t('masaustu.acil.kilit.yalniz_windows')}</p>`}
      </div>`;
    sayfa.querySelector('#geri').onclick = () => u.git('sohbet');
    sayfa.querySelector('#acil').onclick = async () => {
      try {
        const r = await u.kopru.acilDurdur();
        if (r?.iptal) return;
        bildir(t('masaustu.acil.durdur.acildi'));
        ciz();
      } catch (e) { hataBildir(e); ciz(); }
    };
    const tut = sayfa.querySelector('#tut');
    if (tut) basiliTut(tut, tamKilit);
  }

  // 3 saniye basılı tutulunca çalışır; erken bırakmak iptal eder.
  function basiliTut(b, is) {
    let zaman = null;
    const iptal = () => { clearTimeout(zaman); zaman = null; b.classList.remove('tutuluyor'); };
    const basla = e => {
      if (zaman || mesgul) return;
      e.preventDefault();
      b.classList.add('tutuluyor');
      zaman = setTimeout(() => { zaman = null; b.classList.remove('tutuluyor'); is(); }, TUTMA_MS);
    };
    b.addEventListener('pointerdown', basla);
    for (const o of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(o, iptal);
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) basla(e); });
    b.addEventListener('keyup', iptal);
  }

  async function tamKilit() {
    mesgul = true;
    try {
      const r = await u.kopru.tamKilit();
      if (!r?.iptal) bildir(t('masaustu.acil.kilit.gonderildi'));
    } catch (e) { hataBildir(e); }
    mesgul = false;
    ciz();
  }

  return { goster: ciz };
}
