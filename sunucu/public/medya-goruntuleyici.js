// Tam ekran medya (masaustu/arayuz/bilesen/medya-goruntuleyici.js'in dokunmatik hali): görseller iki parmakla ya da çift
// dokunuşla yakınlaşır, yakınken sürüklenir; yakın değilken sağa-sola kaydırınca sonraki/önceki, aşağı kaydırınca kapanır.
// Video kendi denetimleriyle oynar (kaldığı yerden). Öğe: { yol, ad, tur, al() → Promise<{ url, onizleme }> } (medya.js).
// Geri tuşu (Android) ve Esc kapatır. Aynı anda tek görüntüleyici.

import { esc } from './depo.js';
import { simge } from './simge.js';
import { t } from './dil/dil.js';

const AZ = 1, COK = 6;
let acik = null;

export function goruntuleyiciAc(ogeler, baslangic = 0, { an = 0 } = {}) {
  if (!ogeler?.length) return;
  acik?.kapat();
  let i = Math.max(0, Math.min(ogeler.length - 1, baslangic)), olcek = 1, x = 0, y = 0;
  const kok = document.createElement('div');
  kok.className = 'mg';
  kok.setAttribute('role', 'dialog');
  kok.setAttribute('aria-modal', 'true');
  kok.setAttribute('aria-label', t('medya.goruntuleyici'));
  const dugme = (ad, ic, baslik) => `<button type="button" class="mg-d" data-mg="${ad}" aria-label="${esc(baslik)}" title="${esc(baslik)}">${ic}</button>`;
  kok.innerHTML = `<div class="mg-ust">${dugme('kapat', simge('kapat', 22), t('ortak.kapat'))}<div class="mg-ad"><b></b><small></small></div></div>
    <div class="mg-sahne" data-mg-sahne></div>
    ${ogeler.length > 1 ? `<div class="mg-alt">${dugme('onceki', simge('geri', 24), t('medya.onceki'))}<span class="mg-sayac"></span>${dugme('sonraki', simge('ileri', 24), t('medya.sonraki'))}</div>` : ''}`;
  const sahne = kok.querySelector('[data-mg-sahne]');
  const resim = () => sahne.querySelector('img');
  function donustur(gecis = false) {
    const r = resim();
    if (!r) return;
    r.style.transition = gecis ? 'transform .18s ease-out' : 'none';
    r.style.transform = `translate(${x}px, ${y}px) scale(${olcek})`;
  }
  function yakinlastir(yeni, gecis = true) {
    olcek = Math.max(AZ, Math.min(COK, yeni));
    if (olcek === 1) { x = 0; y = 0; }
    donustur(gecis);
  }
  async function ciz() {
    const e = ogeler[i], sira = i;
    olcek = 1; x = 0; y = 0;
    kok.querySelector('.mg-ad b').textContent = e.ad;
    kok.querySelector('.mg-ad small').textContent = '';
    const sayac = kok.querySelector('.mg-sayac');
    if (sayac) sayac.textContent = `${i + 1} / ${ogeler.length}`;
    sahne.innerHTML = `<div class="mg-bekle">${esc(t('medya.aliniyor'))}</div>`;
    const v = await e.al();
    if (sira !== i || !kok.isConnected) return;
    if (!v) { sahne.innerHTML = `<div class="mg-bekle">${esc(t('medya.alinamadi'))}</div>`; return; }
    kok.querySelector('.mg-ad small').textContent = v.onizleme ? t(v.onizleme.kapak ? 'medya.kapak' : 'medya.onizleme') : '';
    sahne.innerHTML = e.tur === 'video' && v.tur !== 'kapak'
      ? `<video src="${v.url}" controls autoplay playsinline></video>` : `<img src="${v.url}" alt="${esc(e.ad)}" draggable="false">`;
    const vid = sahne.querySelector('video');
    if (vid && an) { vid.currentTime = an; an = 0; }
  }
  const git = d => { if (ogeler.length > 1) { i = (i + d + ogeler.length) % ogeler.length; ciz(); } };

  function kapat() {
    if (acik !== api) return;
    acik = null;
    sahne.querySelector('video')?.pause();
    window.removeEventListener('keydown', tus, true);
    window.removeEventListener('popstate', geri);
    kok.remove();
    if (history.state?.mg) history.back();
  }
  const tus = e => {
    if (e.key === 'Escape') kapat();
    else if (e.key === 'ArrowLeft') git(-1);
    else if (e.key === 'ArrowRight') git(1);
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  // Android geri tuşu: görüntüleyici geçmişe bir adım ekler, geri gelince kapanır (sayfa değişmez).
  const geri = () => { if (acik === api) { history.replaceState(null, ''); kapat(); } };

  kok.addEventListener('click', e => {
    const d = e.target.closest('[data-mg]');
    if (d) ({ kapat, onceki: () => git(-1), sonraki: () => git(1) })[d.dataset.mg]?.();
  });

  // Dokunma: iki parmak yakınlaştırır; tek parmak yakınken kaydırır, değilken kaydırma hareketi gezinir ya da kapatır.
  const parmaklar = new Map();
  let bas = null, son = 0;
  sahne.addEventListener('pointerdown', e => {
    if (!resim()) return;
    parmaklar.set(e.pointerId, { x: e.clientX, y: e.clientY });
    sahne.setPointerCapture(e.pointerId);
    const l = [...parmaklar.values()];
    bas = l.length === 2 ? { mesafe: Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y), olcek } : { x: e.clientX, y: e.clientY, ox: x, oy: y, zaman: Date.now() };
  });
  sahne.addEventListener('pointermove', e => {
    if (!parmaklar.has(e.pointerId) || !bas) return;
    parmaklar.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const l = [...parmaklar.values()];
    if (l.length === 2 && bas.mesafe) { olcek = Math.max(AZ, Math.min(COK, bas.olcek * Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) / bas.mesafe)); donustur(); }
    else if (l.length === 1 && bas.x != null) {
      const dx = e.clientX - bas.x, dy = e.clientY - bas.y;
      if (olcek > 1) { x = bas.ox + dx; y = bas.oy + dy; } else { x = dx; y = Math.max(0, dy); }
      donustur();
    }
  });
  const birak = e => {
    if (!parmaklar.has(e.pointerId)) return;
    parmaklar.delete(e.pointerId);
    if (parmaklar.size || !bas) return;
    const dx = e.clientX - (bas.x ?? e.clientX), dy = e.clientY - (bas.y ?? e.clientY), kisa = Date.now() - (bas.zaman || 0) < 300;
    bas = null;
    if (olcek > 1) return donustur();
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) { x = 0; donustur(); return git(dx < 0 ? 1 : -1); }
    if (dy > 110) return kapat();
    if (kisa && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      if (Date.now() - son < 300) { son = 0; return yakinlastir(olcek > 1 ? 1 : 2.5); }
      son = Date.now();
    }
    x = 0; y = 0; donustur(true);
  };
  sahne.addEventListener('pointerup', birak);
  sahne.addEventListener('pointercancel', birak);

  const api = { kapat };
  acik = api;
  window.addEventListener('keydown', tus, true);
  history.pushState({ mg: 1 }, '');
  window.addEventListener('popstate', geri);
  document.body.appendChild(kok);
  ciz();
  return api;
}
