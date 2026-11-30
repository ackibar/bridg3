// Sohbette geçen medya (masaüstündeki medya kartlarının telefon hali; masaustu/arayuz/bilesen/medya-karti.js): Claude'un
// yanıtında geçen ses, video ve görsel yolları kart olur; kart yerinde oynar, görsel ve video tam ekran açılır
// (medya-goruntuleyici.js). Dosya Mac'ten bugünkü dosya yoluyla gelir (dosya-is.js: imzalı dosya_al, Mac doğrular;
// izinli klasörler, yasak dosyalar, saatlik sınır ve parmak izi aynen geçerli). Büyük dosya Mac'te küçültülmüş ön izleme
// olarak gelir (onizleme: true; yerel/onizleme.js); kartta asıl boyut yazar. Alınan dosya bu oturumda bellekte kalır.
// Yalnız "/…" ve "~/…" yolları (Mac); en çok 12 dosya. Klasör taranmaz (telefon Mac'in diskini göremez).

import { esc, toast } from './depo.js';
import { simge } from './simge.js';
import { t } from './dil/dil.js';
import { isYap, icerikAl, kilidiAc, nedenMetni, boyutYaz, paylasilirMi, paylas } from './dosya-is.js';
import { goruntuleyiciAc } from './medya-goruntuleyici.js';

const TURLER = {
  gorsel: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'avif', 'bmp', 'tif', 'tiff'],
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv'],
  ses: ['mp3', 'm4a', 'aac', 'wav', 'aif', 'aiff', 'flac', 'ogg', 'opus'],
};
const AZAMI = 12;
const ALMA_SURESI = 9 * 60 * 1000; // Mac büyük videoyu çevirirken bekleme
const svg = ic => `<svg class="simge" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ic}</svg>`;
export const OYNAT = svg('<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>');
export const DURAKLAT = svg('<rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/>');

export const turBul = yol => Object.keys(TURLER).find(k => TURLER[k].includes(String(yol).split('.').pop().toLowerCase())) || null;
const adi = yol => String(yol).split('/').pop();

// Metindeki medya yolları (masaustu/ana/medya.js adaylar ile aynı desen, yalnız Unix ve ~): tırnak içinde boşluklu,
// yoksa boşluğa kadar; sondaki noktalama atılır. ".." içeren yol alınmaz.
const KOK = String.raw`(?:~/|/)`;
const DESENLER = [
  new RegExp(String.raw`[\`"'“(\[](${KOK}[^\`"'”\n<>|*?]*?)[\`"'”)\]]`, 'g'),
  new RegExp(String.raw`(?:^|[\s(*])(${KOK}[^\s\`"'”<>|*?()\[\]]*)`, 'gm'),
];
export function medyaYollari(metin) {
  const l = [];
  for (const d of DESENLER) {
    for (const m of String(metin || '').matchAll(d)) {
      const y = m[1].trim().replace(/[.,;:!?]+$/, '');
      if (y.length < 4 || y.startsWith('//') || y.split('/').includes('..') || !turBul(y) || l.some(x => x.yol === y)) continue;
      l.push({ yol: y, ad: adi(y), tur: turBul(y) });
      if (l.length >= AZAMI) return l;
    }
  }
  return l;
}

// --- Alma: bir kez parmak izi (10 dk), sonra imzalı dosya_al; aynı dosya ikinci kez istenmez ---
const onbellek = new Map();
export function medyaAl(cihaz, yol, durumDegisti = () => {}) {
  const anahtar = `${cihaz}|${yol}`;
  if (!onbellek.has(anahtar)) {
    const i = yol.lastIndexOf('/');
    const p = (async () => {
      await kilidiAc();
      const is = await isYap({ tur: 'dosya_al', cihaz, kok: yol.slice(0, i) || '/', yol: yol.slice(i + 1), onizleme: true }, durumDegisti, { bekleme: ALMA_SURESI });
      if (is.durum !== 'bitti') throw new Error(nedenMetni(is) || t('medya.alinamadi'));
      const oniz = is.sonuc?.onizleme || null;
      const blob = await icerikAl(is.id, oniz?.ad || adi(yol));
      return { url: URL.createObjectURL(blob), blob, ad: adi(yol), onizleme: oniz, boyut: oniz?.asil ?? is.sonuc?.boyut, tur: oniz?.kapak ? 'kapak' : turBul(yol) };
    })();
    p.catch(() => onbellek.delete(anahtar));
    onbellek.set(anahtar, p);
  }
  return onbellek.get(anahtar);
}
const hazirMi = (cihaz, yol) => onbellek.has(`${cihaz}|${yol}`);

// --- Kartlar ---
const kimlik = (cihaz, l) => `${cihaz}|${l.map(x => x.yol).join('|')}`.replace(/[^\w|/.~-]/g, '_').slice(0, 300);
const ortak = (e, cihaz) => `data-mk-yol="${esc(e.yol)}" data-mk-cihaz="${esc(cihaz)}" data-mk-ad="${esc(e.ad)}" data-mk-tur="${e.tur}"`;
const sesKarti = (e, c) => `<div class="mk-ses" ${ortak(e, c)}>
    <button class="mk-oynat" type="button" data-mk-oynat aria-label="${esc(t('medya.oynat'))}">${OYNAT}</button>
    <div class="mk-govde"><b>${esc(e.ad)}</b><div class="mk-cubuk" data-mk-cubuk><i></i></div><small class="mk-bilgi" data-mk-bilgi>${esc(t('medya.mac_te'))}</small></div></div>`;
const videoKarti = (e, c) => `<div class="mk-video" ${ortak(e, c)}>
    <div class="mk-sahne" data-mk-sahne><button class="mk-buyuk-oynat" type="button" data-mk-oynat aria-label="${esc(t('medya.oynat'))}">${OYNAT}</button></div>
    <div class="mk-alt"><b>${esc(e.ad)}</b><small class="mk-bilgi" data-mk-bilgi>${esc(t('medya.mac_te'))}</small>
      <button class="mk-tam" type="button" data-mk-tam aria-label="${esc(t('medya.tam_ekran'))}">${simge('tamEkran', 20)}</button></div></div>`;
const gorselKare = (e, c) => `<button class="mk-kare" type="button" ${ortak(e, c)} data-mk-gorsel aria-label="${esc(t('medya.goster', { ad: e.ad }))}">
    <span class="mk-yer">${simge('resim', 26)}<small>${esc(e.ad)}</small></span></button>`;

// Bir yanıtın medya kartları; cihaz: dosyanın alınacağı yuva (oturumun cihazı).
export function medyaKartlari(l, cihaz) {
  if (!l.length || !cihaz) return '';
  const g = l.filter(e => e.tur === 'gorsel');
  return `<div class="mk" data-mk-id="${esc(kimlik(cihaz, l))}">
    ${l.filter(e => e.tur === 'ses').map(e => sesKarti(e, cihaz)).join('')}
    ${l.filter(e => e.tur === 'video').map(e => videoKarti(e, cihaz)).join('')}
    ${g.length ? `<div class="mk-izgara${g.length === 1 ? ' tek' : ''}">${g.map(e => gorselKare(e, cihaz)).join('')}</div>` : ''}
    <button class="mk-paylas" type="button" data-mk-paylas hidden>${simge('ek', 16)}<span>${esc(t('medya.paylas'))}</span></button></div>`;
}

// Kartı yüklenmiş haliyle doldurur (ilk dokunuşta ya da önbellekte varsa yeniden çizimde).
function doldur(n, v) {
  n.dataset.yuklu = '1';
  const bilgi = n.querySelector('[data-mk-bilgi]');
  if (bilgi) bilgi.textContent = [v.boyut != null && boyutYaz(v.boyut), v.onizleme && t(v.onizleme.kapak ? 'medya.kapak' : 'medya.onizleme')].filter(Boolean).join(' · ');
  if (n.dataset.mkTur === 'gorsel') n.innerHTML = `<img src="${v.url}" alt="${esc(v.ad)}" draggable="false">${v.onizleme ? `<small class="mk-etiket">${esc(t('medya.onizleme'))}</small>` : ''}`;
  else if (n.dataset.mkTur === 'video' && !n.querySelector('video, img')) {
    n.querySelector('[data-mk-sahne]').innerHTML = v.tur === 'kapak' ? `<img src="${v.url}" alt="${esc(v.ad)}">` : `<video src="${v.url}" controls playsinline preload="metadata"></video>`;
  } else if (n.dataset.mkTur === 'ses' && !n.querySelector('audio')) n.insertAdjacentHTML('beforeend', `<audio src="${v.url}" preload="metadata"></audio>`);
  const kart = n.closest('.mk');
  if (kart && paylasilirMi(v.blob)) kart.querySelector('[data-mk-paylas]').hidden = false;
}

async function yukle(n, { oynat = false } = {}) {
  if (n.dataset.yukleniyor) return null;
  n.dataset.yukleniyor = '1';
  n.classList.add('yukleniyor');
  const bilgi = n.querySelector('[data-mk-bilgi]');
  const yaz = d => { if (bilgi) bilgi.textContent = t(d === 'bekliyor' ? 'medya.mac_bekleniyor' : 'medya.aliniyor'); };
  try {
    yaz('aliniyor');
    const v = await medyaAl(n.dataset.mkCihaz, n.dataset.mkYol, yaz);
    doldur(n, v);
    if (oynat) n.querySelector('audio, video')?.play().catch(() => {});
    return v;
  } catch (e) {
    if (bilgi) bilgi.textContent = e.message;
    toast(e.message);
    return null;
  } finally { delete n.dataset.yukleniyor; n.classList.remove('yukleniyor'); }
}

// Yeniden çizimden sonra önbellekteki dosyalar kartlara geri konur; oynayan medya varken akış yeniden çizilmez
// (öğe DOM'dan çıkınca durur). Döner: çizildi mi.
export function yerindeCiz(kok, html) {
  if ([...kok.querySelectorAll('audio, video')].some(m => !m.paused && !m.ended)) return false;
  kok.innerHTML = html;
  for (const n of kok.querySelectorAll('[data-mk-yol]')) {
    if (hazirMi(n.dataset.mkCihaz, n.dataset.mkYol)) medyaAl(n.dataset.mkCihaz, n.dataset.mkYol).then(v => doldur(n, v), () => {});
  }
  return true;
}

const ses = n => n.closest('.mk-ses');
function sesCiz(a) {
  const k = ses(a);
  if (!k) return;
  const calar = !a.paused && !a.ended, d = Number.isFinite(a.duration) ? a.duration : 0;
  k.classList.toggle('caliyor', calar);
  k.querySelector('[data-mk-oynat]').innerHTML = calar ? DURAKLAT : OYNAT;
  k.querySelector('.mk-cubuk i').style.width = `${d ? Math.min(100, (a.currentTime / d) * 100) : 0}%`;
  const sure = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (d) k.querySelector('[data-mk-bilgi]').textContent = `${sure(a.currentTime)} / ${sure(d)}`;
}

// Davranış: akış kökünde bir kez. Aynı anda tek oynatıcı çalar.
export function medyaBagla(kok) {
  if (kok.dataset.mkBagli) return;
  kok.dataset.mkBagli = '1';
  kok.addEventListener('play', e => { for (const m of document.querySelectorAll('audio, video')) if (m !== e.target && !m.paused) m.pause(); }, true);
  for (const o of ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata']) kok.addEventListener(o, e => { if (e.target.tagName === 'AUDIO') sesCiz(e.target); }, true);
  kok.addEventListener('click', async e => {
    const d = e.target.closest('[data-mk-oynat], [data-mk-cubuk], [data-mk-gorsel], [data-mk-tam], [data-mk-paylas]');
    if (!d) return;
    e.stopPropagation();
    const kart = d.closest('.mk'), n = d.closest('[data-mk-yol]');
    if (d.dataset.mkPaylas !== undefined) {
      const ilk = kart.querySelector('[data-yuklu]');
      if (ilk) medyaAl(ilk.dataset.mkCihaz, ilk.dataset.mkYol).then(v => paylas(v.blob, v.ad)).catch(x => x?.name !== 'AbortError' && toast(x.message));
      return;
    }
    if (d.dataset.mkCubuk !== undefined) {
      const a = n.querySelector('audio'), r = d.getBoundingClientRect();
      if (a && Number.isFinite(a.duration)) a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * a.duration;
      return;
    }
    if (d.dataset.mkOynat !== undefined) {
      const m = n.querySelector('audio, video');
      if (m) return m.paused || m.ended ? m.play().catch(x => toast(x.message)) : m.pause();
      return yukle(n, { oynat: true });
    }
    // Görsel ve video tam ekran: kartın bütün görselleri (videoda yalnız o) gezilebilir; önce alınır.
    const liste = d.dataset.mkTam !== undefined ? [n] : [...kart.querySelectorAll('[data-mk-gorsel]')];
    const v = await yukle(n);
    if (!v) return;
    const an = n.querySelector('video')?.currentTime || 0;
    n.querySelector('video')?.pause();
    goruntuleyiciAc(liste.map(x => ({ yol: x.dataset.mkYol, ad: x.dataset.mkAd, tur: x.dataset.mkTur, al: () => yukle(x) })), liste.indexOf(n), { an });
  });
}
