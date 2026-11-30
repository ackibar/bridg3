// İstasyon çekmecesi: sol üstteki düğme soldan bir çekmece açar; istasyonlar (Yayın Merkezi, Tezgâh, ileride
// başkaları) alt alta, her satırda tek satırlık özet ("2 kargolanacak", "₺0 bugün"). Alttaki dört sekme olduğu gibi kalır.
// Özetler sunucudan (GET /t/istasyonlar): telefonda anahtar tutulmaz, değeri Mac okur ve yollar (src/istasyon.js). Mac
// kapalıysa son bilinen değer ve saati görünür. Canlı haber (kaynak 'istasyon') gelince yeniden çekilir.

import { api, esc, once } from './depo.js';
import { simge, LOGO } from './simge.js';
import { t, sayi, saat } from './dil/dil.js';
import { olayDinle } from './canli.js';

export const ISTASYON_SIRA = ['yayin', 'tezgah'];
// Ek bölümler (modül bayrakları): masaüstü etkin değerleri kullanıcı ayarına (tercihler.moduller) yazar; alan yoksa hepsi açık sayılır
// (bizim kurulum). İstasyon kimliği → modül adı. Bayrak: false = gizli.
const ISTASYON_MODUL = { yayin: 'yayin_merkezi', tezgah: 'tezgah' };
let moduller = null, modulIstek = null;
export const istasyonAcik = (ad, m = moduller) => m?.[ISTASYON_MODUL[ad] || ad] !== false;
export const gorunurIstasyonlar = (m = moduller) => ISTASYON_SIRA.filter(ad => istasyonAcik(ad, m));
export function modulleriYukle() {
  modulIstek ??= api('GET', '/kullanici/ayar').then(v => { moduller = v?.tercihler?.moduller && typeof v.tercihler.moduller === 'object' ? v.tercihler.moduller : null; return moduller; }).catch(() => null);
  return modulIstek;
}
// Mac'in son raporu bundan eskiyse (5 dk'da bir yollar) değer bayat sayılır: saati yazılır.
const BAYAT_MS = 12 * 60 * 1000;

let liste = null, istek = null, adresler = {};
const dinleyiciler = new Set();
const yay = () => { for (const f of [...dinleyiciler]) { try { f(liste); } catch {} } };

// Son bilinen istasyonlar (hiç gelmediyse null). zorla: önbellek olsa da yeniden çeker.
export function istasyonlariYukle(zorla = false) {
  if (liste && !zorla) return Promise.resolve(liste);
  istek ??= api('GET', '/t/istasyonlar').then(v => { liste = v.istasyonlar || []; adresler = v.adresler && typeof v.adresler === 'object' ? v.adresler : {}; yay(); return liste; }).finally(() => { istek = null; });
  return istek;
}
export const istasyonlar = () => liste;
// İstasyon sitelerinin adresi sunucudan gelir (GET /t/istasyonlar, adresler); gelmediyse boş.
export const istasyonAdresiSunucu = ad => (typeof adresler[ad] === 'string' ? adresler[ad] : '');
export const istasyonBul = ad => (liste || []).find(i => i.ad === ad) || null;
export function istasyonDinle(f) { dinleyiciler.add(f); return () => dinleyiciler.delete(f); }
olayDinle(o => { if (o?.kaynak === 'istasyon' || !o?.kaynak) istasyonlariYukle(true).catch(() => {}); });

// Para: kuruşsuz (₺0, ₺812); birim yoksa düz sayı.
export function para(tutar, birim, basamak = 0) {
  try { return sayi(tutar, birim ? { style: 'currency', currency: birim, minimumFractionDigits: basamak, maximumFractionDigits: basamak } : { maximumFractionDigits: basamak }); }
  catch { return `${sayi(tutar)} ${birim || ''}`.trim(); }
}

// Mac'in durumu: çevrimiçi mi (cihazlar listesinden) ve değer bayat mı.
export function macDurumu(d, ist) {
  const c = (d?.cihazlar || []).find(x => x.ad === ist?.cihaz);
  const cevrimici = !!c?.cevrimici;
  return { cevrimici, bayat: !cevrimici || !ist?.guncel || Date.now() - ist.guncel > BAYAT_MS };
}

// Tek satırlık özet: { metin, dikkat } (dikkat: kullanıcının bir şey yapması gerekiyor; turuncu).
export function ozetSatiri(ist) {
  const o = ist?.ozet;
  if (!o) return { metin: t(ist?.hata ? `istasyon.hata.${ist.hata}` : 'istasyon.bekleniyor'), dikkat: false };
  if (ist.ad === 'tezgah') {
    const p = o.siparis || {};
    if (p.kargoBekliyor) return { metin: t('masaustu.tezgah.kargolanacak', { n: p.kargoBekliyor }), dikkat: true };
    if (p.iade) return { metin: t('masaustu.tezgah.iade', { n: p.iade }), dikkat: true };
    if (p.odeme) return { metin: t('masaustu.tezgah.odeme', { n: p.odeme }), dikkat: false };
    return { metin: t('istasyon.ozet.bu_ay', { satis: t('masaustu.tezgah.satis', { n: o.buAy?.satis || 0 }) }), dikkat: false };
  }
  if (ist.ad === 'yayin') {
    if (o.onay) return { metin: t('istasyon.ozet.onay', { n: o.onay }), dikkat: true };
    const yenilenmeli = (o.markalar || []).flatMap(m => m.kanallar).filter(k => k.durum === 'yenilenmeli').length;
    if (yenilenmeli) return { metin: t('istasyon.ozet.yenilenmeli', { n: yenilenmeli }), dikkat: true };
    const h = (o.harcama || []).find(x => x.bugun != null);
    if (h) return { metin: t('istasyon.ozet.bugun', { tutar: para(h.bugun, h.para) }), dikkat: false };
    return { metin: t('istasyon.ozet.kanal', { n: (o.markalar || []).flatMap(m => m.kanallar).filter(k => k.durum === 'bagli').length }), dikkat: false };
  }
  return { metin: '', dikkat: false };
}

// Değerin saati: bayatsa "· 14:32" (bugün değilse "· 3 gün önce").
export function zamanEki(d, ist) {
  if (!ist?.zaman || !macDurumu(d, ist).bayat) return '';
  return Date.now() - ist.zaman < 20 * 3600 * 1000 ? saat(ist.zaman) : once(ist.zaman);
}

const satirHtml = (d, ist, secili) => {
  const s = ozetSatiri(ist), z = zamanEki(d, ist);
  return `<button class="ck-satir${secili ? ' secili' : ''}" type="button" data-ck-istasyon="${esc(ist.ad)}"${secili ? ' aria-current="page"' : ''}>
    <span class="ck-simge ${esc(ist.ad)}">${simge(ist.ad, 22)}</span>
    <span class="ck-yazi"><b>${esc(t(`masaustu.bolum.${ist.ad}`))}</b><small class="${s.dikkat ? 'dikkat' : ''}">${s.dikkat ? '<i class="nokta turuncu"></i>' : ''}${esc(s.metin)}${z ? ` <span class="ck-zaman">· ${esc(z)}</span>` : ''}</small></span>
    ${simge('ileri', 18)}</button>`;
};

// Çekmece bir kez kurulur (index.html'deki düğme ve kök). u: uygulama durumu (git, durum).
export function cekmeceKur(u) {
  const dugme = document.getElementById('cekmeceAc'), kok = document.getElementById('cekmece');
  dugme.innerHTML = simge('menu', 22);
  dugme.setAttribute('aria-label', t('cekmece.ac'));
  dugme.title = t('cekmece.ac');
  let acik = false, onceki = null;
  function ciz() {
    const d = u.durum, secili = /^#istasyon\/(\w+)/.exec(location.hash)?.[1];
    // Mac henüz bildirmediyse de istasyonlar görünür (satırda "Mac'ten bilgi bekleniyor").
    const l = gorunurIstasyonlar().map(ad => istasyonBul(ad) || { ad });
    kok.querySelector('[data-ck-liste]').innerHTML = l.map(i => satirHtml(d, i, i.ad === secili)).join('');
  }
  kok.innerHTML = `<div class="ck-perde" data-ck-kapat></div>
    <nav class="ck-panel" aria-label="${esc(t('cekmece.baslik'))}">
      <div class="ck-bas">${LOGO}<b>Bridg3</b><span class="bosluk"></span>
        <button class="dugme simge" type="button" data-ck-kapat aria-label="${esc(t('ortak.kapat'))}">${simge('kapat', 20)}</button></div>
      <h2>${esc(t('cekmece.istasyonlar'))}</h2>
      <div class="ck-liste" data-ck-liste></div>
      <p class="ipucu ck-not">${esc(t('cekmece.not'))}</p>
    </nav>`;
  function ac() {
    if (acik) return;
    acik = true; onceki = document.activeElement;
    ciz();
    kok.hidden = false;
    requestAnimationFrame(() => kok.classList.add('acik'));
    dugme.setAttribute('aria-expanded', 'true');
    document.body.classList.add('cekmece-acik');
    modulleriYukle().then(ciz);
    istasyonlariYukle(true).then(ciz, () => {});
    kok.querySelector('.ck-satir')?.focus();
  }
  function kapat() {
    if (!acik) return;
    acik = false;
    kok.classList.remove('acik');
    dugme.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('cekmece-acik');
    setTimeout(() => { if (!acik) kok.hidden = true; }, 220);
    onceki?.focus?.();
  }
  dugme.onclick = () => (acik ? kapat() : ac());
  kok.addEventListener('click', e => {
    if (e.target.closest('[data-ck-kapat]')) return kapat();
    const s = e.target.closest('[data-ck-istasyon]');
    if (s) { kapat(); u.git(`#istasyon/${s.dataset.ckIstasyon}`); }
  });
  document.addEventListener('keydown', e => { if (acik && e.key === 'Escape') kapat(); });
  // Sola kaydırınca kapanır.
  let x0 = null;
  kok.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  kok.addEventListener('touchend', e => { if (x0 != null && x0 - e.changedTouches[0].clientX > 60) kapat(); x0 = null; }, { passive: true });
  istasyonDinle(() => { if (acik) ciz(); });
  modulleriYukle().then(() => { if (acik) ciz(); });
  return { ac, kapat, acikMi: () => acik };
}
