// Sohbette geçen yerel medyanın kartları (ana/medya.js bulur, medya:// akışla sunar): ses listesi (oynat/durdur,
// ilerleme çubuğu, süre), satır içi video ve görsel ızgarası (ilk 24, "daha fazla" ile devamı). Görsel ve video
// tıklanınca tam ekran görüntüleyici (medya-goruntuleyici.js). Her kartta "Finder'da göster" ve yol kopyalama.
// Aynı anda tek oynatıcı çalar: biri başlayınca öbürleri (başka bölmedekiler de) durur.

import { esc, simge, boyut, medyaAdresi, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { onizleme } from './ek.js';
import { goruntuleyiciAc } from './medya-goruntuleyici.js';

export const AZAMI_KART = 6;
export const ILK_GORSEL = 24;
const svg = (ic, boy = 16) => `<svg class="simge" width="${boy}" height="${boy}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ic}</svg>`;
export const OYNAT = svg('<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>');
export const DURAKLAT = svg('<rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/>');
const KLASOR = svg('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>', 14);
const BUYUT = simge('ekran', 14);

// Süre "m:ss" (saat varsa "s:mm:ss"); bilinmiyorsa "–". Kısa seslerde (bildirim sesi) ondalık: "0:00.4".
export function sureYaz(sn, ondalik = false) {
  if (!Number.isFinite(sn) || sn < 0) return '–';
  const s = Math.floor(sn), sa = Math.floor(s / 3600), dk = Math.floor((s % 3600) / 60), k = String(s % 60).padStart(2, '0');
  return sa ? `${sa}:${String(dk).padStart(2, '0')}:${k}` : `${dk}:${k}${ondalik ? `.${Math.floor((sn % 1) * 10)}` : ''}`;
}

const gosterAdi = () => t(window.kopru?.platform === 'win32' ? 'masaustu.medya.goster_win' : 'masaustu.medya.goster_mac');
const eylemler = yol => `<span class="mk-eylem">
  <button type="button" data-mk-goster="${esc(yol)}" title="${esc(gosterAdi())}" aria-label="${esc(gosterAdi())}">${KLASOR}</button>
  <button type="button" data-mk-kopyala="${esc(yol)}" title="${esc(t('masaustu.medya.yolu_kopyala'))}" aria-label="${esc(t('masaustu.medya.yolu_kopyala'))}">${simge('belge', 14)}</button></span>`;

function sesKarti(e, gizli = false) {
  return `<div class="mk-ses" tabindex="0" data-mk-ses title="${esc(e.yol)}"${gizli ? ' hidden' : ''}>
    <button type="button" class="mk-oynat" data-mk-oynat aria-label="${esc(t('masaustu.medya.oynat'))}">${OYNAT}</button>
    <div class="mk-govde"><div class="mk-ust"><b>${esc(e.ad)}</b><span class="mk-sure">${sureYaz(NaN)}</span></div>
      <div class="mk-cubuk" data-mk-cubuk><i></i></div></div>
    ${eylemler(e.yol)}<audio ${gizli ? 'data-src' : 'src'}="${medyaAdresi(e.yol)}" preload="metadata"></audio></div>`;
}

function videoKarti(e, gizli = false) {
  return `<div class="mk-video" data-yol="${esc(e.yol)}" data-ad="${esc(e.ad)}"${gizli ? ' hidden' : ''}>
    <video ${gizli ? 'data-src' : 'src'}="${medyaAdresi(e.yol)}" controls preload="metadata" playsinline></video>
    <div class="mk-alt"><b title="${esc(e.yol)}">${esc(e.ad)}</b><span class="mk-sure">${sureYaz(NaN)} · ${esc(boyut(e.boyut))}</span>
      <button type="button" data-mk-sessiz aria-label="${esc(t('masaustu.medya.ses_kapat'))}" title="${esc(t('masaustu.medya.ses_kapat'))}">${simge('ses', 14)}</button>
      <button type="button" data-mk-buyut aria-label="${esc(t('masaustu.medya.buyut'))}" title="${esc(t('masaustu.medya.buyut'))}">${BUYUT}</button>
      ${eylemler(e.yol)}</div></div>`;
}

// Küçük resimler: ilk 6 kart sınırı içindekiler yüklenir; kalanlar gizli ve adressiz (data-src), "+N dosya daha" ile açılır.
function izgara(l, baslangic = 0) {
  const kare = (e, i) => {
    const gizli = baslangic + i >= AZAMI_KART;
    return `<button type="button" class="mk-kare" data-mk-gorsel="${i}" data-yol="${esc(e.yol)}" data-ad="${esc(e.ad)}" title="${esc(e.ad)}"${gizli ? ' hidden' : ''}>
    <img ${gizli ? 'data-src' : 'src'}="${medyaAdresi(e.yol)}" alt="${esc(e.ad)}" loading="lazy" draggable="false"></button>`;
  };
  return `<div class="mk-izgara-k"${l.length === 1 ? ' data-tek' : ''}${baslangic >= AZAMI_KART ? ' hidden' : ''}>
    <div class="mk-izgara">${l.map(kare).join('')}</div></div>`;
}

// Bir medya olayının kartları: toplamda en çok AZAMI_KART (6) kart açık; fazlası "+N dosya daha" satırıyla katlanır.
export function medyaKartlari(ogeler) {
  const tur = x => ogeler.filter(e => e.tur === x);
  const sesler = tur('ses'), videolar = tur('video'), gorseller = tur('gorsel');
  const diger = ogeler.filter(e => !['ses', 'video', 'gorsel'].includes(e.tur));
  let sira = 0;
  const gizli = () => ++sira > AZAMI_KART;
  const sesHtml = sesler.map(e => sesKarti(e, gizli())).join('');
  const videoHtml = videolar.map(e => videoKarti(e, gizli())).join('');
  const gorselBas = sira;
  sira += gorseller.length;
  const gorselHtml = gorseller.length ? izgara(gorseller, gorselBas) : '';
  const digerHtml = diger.map(e => (gizli() ? `<div class="mk-diger" hidden>${onizleme(e)}</div>` : onizleme(e))).join('');
  const kalan = Math.max(0, ogeler.length - AZAMI_KART);
  return `<div class="mk"${sesler.length ? ` data-ses-n="${sesler.length}"` : ''}>
    ${sesler.length ? `<div class="mk-sesler">${sesler.length > 1 ? `<div class="mk-baslik">${esc(t('masaustu.medya.ses_sayisi', { n: sesler.length }))}</div>` : ''}${sesHtml}</div>` : ''}
    ${videoHtml}
    ${gorselHtml}
    ${digerHtml}
    ${kalan > 0 ? `<button type="button" class="dugme bos-d kucuk mk-daha" data-mk-daha>${esc(t('masaustu.medya.fazla_dosya', { n: kalan }))}</button>` : ''}</div>`;
}
// Görüntüleyicinin gezeceği liste kartın içinden okunur (data-yol / data-ad).
const liste = (kart, secici) => [...kart.querySelectorAll(secici)].map(n => ({ yol: n.dataset.yol, ad: n.dataset.ad }));

// --- Davranış: akış kökünde tek sefer (olaylar yakalama evresinde; medya olayları kabarmaz) ---
const oynatici = n => n.closest('.mk-ses')?.querySelector('audio');
function sesCiz(a) {
  const k = a.closest('.mk-ses');
  if (!k) return;
  const d = Number.isFinite(a.duration) ? a.duration : NaN, calar = !a.paused && !a.ended;
  k.classList.toggle('caliyor', calar);
  const o = k.querySelector('[data-mk-oynat]');
  o.innerHTML = calar ? DURAKLAT : OYNAT;
  o.setAttribute('aria-label', t(calar ? 'masaustu.medya.duraklat' : 'masaustu.medya.oynat'));
  k.querySelector('.mk-cubuk i').style.width = `${d ? Math.min(100, (a.currentTime / d) * 100) : 0}%`;
  const o10 = d < 10;
  k.querySelector('.mk-sure').textContent = a.currentTime > 0 || calar ? `${sureYaz(a.currentTime, o10)} / ${sureYaz(d, o10)}` : sureYaz(d, o10);
}
function videoCiz(v) {
  const k = v.closest('.mk-video');
  if (!k) return;
  const s = k.querySelector('.mk-sure');
  s.textContent = `${sureYaz(v.duration)} · ${s.textContent.split(' · ').pop()}`;
  const m = k.querySelector('[data-mk-sessiz]'), ad = t(v.muted ? 'masaustu.medya.ses_ac' : 'masaustu.medya.ses_kapat');
  m.classList.toggle('kapali', v.muted);
  m.setAttribute('aria-label', ad); m.title = ad;
}
const degistir = a => (a.paused || a.ended ? a.play().catch(hataBildir) : a.pause());

export function medyaDavranisi(kok, kopru) {
  // Biri çalmaya başlayınca belgedeki öbür oynatıcılar durur.
  kok.addEventListener('play', e => {
    for (const m of document.querySelectorAll('audio, video')) if (m !== e.target && !m.paused) m.pause();
  }, true);
  for (const olay of ['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'pause', 'ended', 'volumechange']) {
    kok.addEventListener(olay, e => {
      if (e.target.tagName === 'AUDIO') sesCiz(e.target);
      else if (e.target.tagName === 'VIDEO') videoCiz(e.target);
    }, true);
  }
  kok.addEventListener('click', e => {
    const d = e.target.closest('[data-mk-oynat], [data-mk-cubuk], [data-mk-goster], [data-mk-kopyala], [data-mk-gorsel], [data-mk-daha], [data-mk-buyut], [data-mk-sessiz]');
    if (!d) return;
    e.stopPropagation();
    const kart = d.closest('.mk');
    if (d.dataset.mkOynat !== undefined) degistir(oynatici(d));
    else if (d.dataset.mkCubuk !== undefined) {
      const a = oynatici(d), r = d.getBoundingClientRect();
      if (Number.isFinite(a.duration)) a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration;
    } else if (d.dataset.mkGoster) kopru.yoluGoster(d.dataset.mkGoster).catch(hataBildir);
    else if (d.dataset.mkKopyala) kopru.kopyala(d.dataset.mkKopyala).then(() => bildir(t('ortak.kopyalandi')), hataBildir);
    else if (d.dataset.mkGorsel !== undefined) goruntuleyiciAc(liste(kart, '.mk-kare'), Number(d.dataset.mkGorsel), kopru);
    else if (d.dataset.mkDaha !== undefined) dahaGoster(kart, d);
    else if (d.dataset.mkSessiz !== undefined) { const v = d.closest('.mk-video').querySelector('video'); v.muted = !v.muted; }
    else if (d.dataset.mkBuyut !== undefined) {
      const k = d.closest('.mk-video'), v = k.querySelector('video'), an = v.currentTime;
      v.pause();
      goruntuleyiciAc(liste(kart, '.mk-video').map(x => ({ ...x, tur: 'video' })), [...kart.querySelectorAll('.mk-video')].indexOf(k), kopru, { an });
    }
  });
  // Videoya çift tıklayınca da büyür.
  kok.addEventListener('dblclick', e => {
    const v = e.target.closest('.mk-video video');
    if (v) { e.preventDefault(); v.closest('.mk-video').querySelector('[data-mk-buyut]').click(); }
  });
  // Ses kartı odaktayken: boşluk oynat/durdur, ok tuşları 5 sn ileri/geri.
  kok.addEventListener('keydown', e => {
    const k = e.target.closest?.('.mk-ses');
    if (!k || (e.target !== k && e.target.tagName !== 'BUTTON') || e.metaKey || e.ctrlKey || e.altKey) return;
    const a = k.querySelector('audio');
    if (e.key === ' ') degistir(a);
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && Number.isFinite(a.duration)) a.currentTime = Math.max(0, Math.min(a.duration, a.currentTime + (e.key === 'ArrowRight' ? 5 : -5)));
    else return;
    e.preventDefault(); e.stopPropagation();
  });
}

export function dahaGoster(kart, d) {
  for (const n of kart.querySelectorAll('[hidden]')) { n.hidden = false; n.removeAttribute?.('hidden'); }
  for (const m of kart.querySelectorAll('[data-src]')) { m.src = m.dataset.src; delete m.dataset.src; m.removeAttribute?.('data-src'); }
  d.remove();
}
