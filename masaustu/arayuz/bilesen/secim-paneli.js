// Sohbet seçim denetimi (VS Code'daki gibi tek denetim): mesaj kutusunun altında seçili değerler küçük bir not olarak
// yazar ("Hesap 1 · Opus · Yüksek · Otomatik"); tıklayınca tek panelde hedef (hesap), model, efor ve izin kipi birlikte
// değişir. Açılmış sohbetin hedefi kilitlidir (yalnız adı görünür); uzak hedefte izin kipi yoktur. Panel açıkken seçim
// yapılınca açık kalır; dışarı tıklayınca ya da Esc ile kapanır. ekranlar/sohbet.js her bölme için bir tane kurar.

import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const OK = '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3.5 5 6.5 8 3.5"/></svg>';
const KILIT = '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2.5" y="5.5" width="7" height="5" rx="1"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5"/></svg>';

// dugme: not düğmesi; pano: açılır panel. durum() → { not (html), baslik (düz metin), kilitli (hedef değişmez), gruplar: [{ alan, ad, simdiki,
// secenekler: [[deger, ad, onEk?]], kilitli?, kilitAd?, dikey? } | { alan, bilgi: { metin, dugme?, deger?, pasif?, not? } }] }; bilgi grubu
// kilitli sohbette başka sağlayıcı seçilince devir bilgisini ve düğmesini gösterir. degis(alan, deger) seçimi uygular (söz dönebilir).
export function secimDenetimi({ dugme, pano, durum, degis }) {
  let acik = false;

  function ciz() {
    const d = durum();
    // Açılmış sohbette hesap kilitli: notta küçük kilit; sağda açılır ok.
    dugme.innerHTML = `${d.kilitli ? `<span class="sp-kilit" aria-hidden="true">${KILIT}</span>` : ''}${d.not}<span class="sp-ok" aria-hidden="true">${OK}</span>`;
    dugme.title = d.baslik;
    dugme.setAttribute('aria-label', t('masaustu.sohbet.secim_ac', { secim: d.baslik }));
    dugme.setAttribute('aria-expanded', String(acik));
    pano.hidden = !acik;
    if (!acik) return;
    pano.innerHTML = d.gruplar.map(g => g.bilgi ? `<div class="sp-grup sp-devir"><p>${esc(g.bilgi.metin)}</p>${g.bilgi.dugme ? `<button type="button" data-alan="${esc(g.alan)}" data-deger="${esc(g.bilgi.deger || '')}" ${g.bilgi.pasif ? 'disabled' : ''}>${esc(g.bilgi.dugme)}</button>` : ''}${g.bilgi.not ? `<small>${esc(g.bilgi.not)}</small>` : ''}</div>`
      : `<div class="sp-grup${g.ek ? ' sp-ek' : ''}">${g.ad ? `<div class="sp-ad">${esc(g.ad)}</div>` : ''}
      ${g.kilitli ? `<div class="sp-kilitli">${KILIT}${g.kilitAd || ''}<small>${t('masaustu.sohbet.hesap_kilitli')}</small></div>`
        : `<div class="sp-secenek${g.dikey ? ' dikey' : ''}" role="radiogroup" aria-label="${esc(g.ad)}">${g.secenekler.map(([v, ad, onEk = '']) =>
          `<button type="button" role="radio" data-alan="${esc(g.alan)}" data-deger="${esc(v)}" aria-checked="${v === g.simdiki}">${onEk}${esc(ad)}</button>`).join('')}</div>`}</div>`).join('');
    pano.querySelectorAll('[data-alan]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      if (b.getAttribute('aria-checked') === 'true') return;
      await degis(b.dataset.alan, b.dataset.deger);
      ciz();
      pano.querySelector(`[data-alan="${CSS.escape(b.dataset.alan)}"][aria-checked="true"]`)?.focus();
    });
  }

  const ac = v => { acik = v; ciz(); if (v) pano.querySelector('[aria-checked="true"]')?.focus(); };
  dugme.onclick = e => { e.stopPropagation(); ac(!acik); };
  document.addEventListener('click', e => { if (acik && !pano.contains(e.target) && e.target !== dugme) ac(false); });
  pano.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); ac(false); dugme.focus(); } });

  return { ciz, ac, acikMi: () => acik };
}
