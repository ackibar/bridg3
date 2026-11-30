// Tam ekran medya görüntüleyici: görseller (yakınlaştırma, sürükleyerek kaydırma) ve büyütülen video.
// Klavye: ← → gezinir, Esc kapatır, + / - yakınlaştırır, 0 sığdırır. Tekerlek yakınlaştırır, çift tık 1x ↔ 2x.
// Öğe: { yol, ad, tur?: 'gorsel' | 'video' }. Aynı anda tek görüntüleyici açık olur.

import { esc, simge, medyaAdresi, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const AZ = 1, COK = 8;
let acik = null;

export function goruntuleyiciAc(ogeler, baslangic = 0, kopru, { an = 0 } = {}) {
  if (!ogeler?.length) return;
  acik?.kapat();
  const onceki = document.activeElement;
  let i = Math.max(0, Math.min(ogeler.length - 1, baslangic)), olcek = 1, x = 0, y = 0, surukle = null;
  const dugme = (ad, ic, baslik) => `<button type="button" data-mg="${ad}" title="${esc(baslik)}" aria-label="${esc(baslik)}">${ic}</button>`;
  const kok = document.createElement('div');
  kok.className = 'mg';
  kok.tabIndex = -1;
  kok.setAttribute('role', 'dialog');
  kok.setAttribute('aria-modal', 'true');
  kok.setAttribute('aria-label', t('masaustu.medya.goruntuleyici'));
  kok.innerHTML = `<div class="mg-ust"><b class="mg-ad"></b><span class="mg-sayac"></span><span class="bosluk"></span>
      <span class="mg-olcek-d">${dugme('uzak', '−', t('masaustu.medya.uzaklastir'))}<span class="mg-olcek"></span>${dugme('yakin', '+', t('masaustu.medya.yakinlastir'))}${dugme('sigdir', simge('kucult', 16), t('masaustu.medya.sigdir'))}</span>
      ${dugme('goster', simge('dosya', 16), t(window.kopru?.platform === 'win32' ? 'masaustu.medya.goster_win' : 'masaustu.medya.goster_mac'))}
      ${dugme('kopyala', simge('belge', 16), t('masaustu.medya.yolu_kopyala'))}${dugme('kapat', simge('kapat', 18), t('ortak.kapat'))}</div>
    <div class="mg-sahne"></div>
    ${ogeler.length > 1 ? `${dugme('onceki', simge('geri', 22), t('masaustu.medya.onceki'))}${dugme('sonraki', simge('ileri', 22), t('masaustu.medya.sonraki'))}` : ''}`;
  const $ = s => kok.querySelector(s), sahne = $('.mg-sahne');

  function donustur() {
    const m = sahne.firstElementChild;
    if (m?.tagName === 'IMG') m.style.transform = `translate(${x}px, ${y}px) scale(${olcek})`;
    sahne.classList.toggle('yakin', olcek > 1);
    $('.mg-olcek').textContent = new Intl.NumberFormat(document.documentElement.lang || undefined, { style: 'percent' }).format(olcek); // tr: %195
  }
  function yakinlastir(yeni) {
    olcek = Math.max(AZ, Math.min(COK, yeni));
    if (olcek === 1) { x = 0; y = 0; }
    donustur();
  }
  function ciz() {
    const e = ogeler[i], video = e.tur === 'video';
    olcek = 1; x = 0; y = 0;
    sahne.innerHTML = video ? `<video src="${medyaAdresi(e.yol)}" controls autoplay playsinline></video>`
      : `<img src="${medyaAdresi(e.yol)}" alt="${esc(e.ad)}" draggable="false">`;
    if (video && an) { sahne.firstElementChild.currentTime = an; an = 0; }
    $('.mg-ad').textContent = e.ad;
    $('.mg-ad').title = e.yol;
    $('.mg-sayac').textContent = ogeler.length > 1 ? `${i + 1} / ${ogeler.length}` : '';
    $('.mg-olcek-d').hidden = video;
    donustur();
  }
  const git = d => { if (ogeler.length > 1) { i = (i + d + ogeler.length) % ogeler.length; ciz(); } };

  function kapat() {
    window.removeEventListener('keydown', tus, true);
    sahne.querySelector('video')?.pause();
    kok.remove();
    acik = null;
    onceki?.focus?.();
  }
  function tus(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const video = ogeler[i].tur === 'video';
    if (e.key === 'Escape') kapat();
    else if (e.key === 'ArrowLeft' && !video) git(-1);
    else if (e.key === 'ArrowRight' && !video) git(1);
    else if ((e.key === '+' || e.key === '=') && !video) yakinlastir(olcek * 1.25);
    else if (e.key === '-' && !video) yakinlastir(olcek / 1.25);
    else if (e.key === '0' && !video) yakinlastir(1);
    else if (e.key === ' ' && video && e.target.tagName !== 'VIDEO') { const v = sahne.querySelector('video'); v.paused ? v.play() : v.pause(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  }

  kok.addEventListener('click', e => {
    const d = e.target.closest('[data-mg]');
    if (!d) { if (e.target === sahne) kapat(); return; } // görselin dışındaki boşluğa tık kapatır
    const yol = ogeler[i].yol;
    ({
      onceki: () => git(-1), sonraki: () => git(1), kapat,
      yakin: () => yakinlastir(olcek * 1.25), uzak: () => yakinlastir(olcek / 1.25), sigdir: () => yakinlastir(1),
      goster: () => kopru.yoluGoster(yol).catch(hataBildir),
      kopyala: () => kopru.kopyala(yol).then(() => bildir(t('ortak.kopyalandi')), hataBildir),
    })[d.dataset.mg]?.();
  });
  sahne.addEventListener('dblclick', e => { if (e.target.tagName === 'IMG') yakinlastir(olcek > 1 ? 1 : 2); });
  sahne.addEventListener('wheel', e => {
    if (e.target.tagName !== 'IMG') return;
    e.preventDefault();
    yakinlastir(olcek * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });
  sahne.addEventListener('pointerdown', e => {
    if (e.target.tagName !== 'IMG' || olcek === 1) return;
    surukle = { px: e.clientX - x, py: e.clientY - y };
    e.target.setPointerCapture(e.pointerId);
  });
  sahne.addEventListener('pointermove', e => { if (surukle) { x = e.clientX - surukle.px; y = e.clientY - surukle.py; donustur(); } });
  sahne.addEventListener('pointerup', () => { surukle = null; });

  window.addEventListener('keydown', tus, true);
  document.body.appendChild(kok);
  ciz();
  kok.focus();
  acik = { kapat };
  return acik;
}
