// Gelen görev kartları: bu makinenin yuvasına gelen, onay bekleyen görevler (ana/gorev-alici.js). Sohbet'te
// oturum listesinin üstünde (ekran yuvasını yuva(ad, el) ile verir; kartlar sayfayı örtmez): Başlat (sohbet açılır, görev istemi gönderilir), Oku (metin kartın içinde),
// Reddet (isteğe bağlı neden, sonra onay). Sistem bildiriminden gelinince ilgili kart öne çıkar.
// Bu makinede iki yerel hesap varsa kart hangi hesaba (Mac / Mac-2) geldiğini gösterir; Başlat sohbeti o hesapta açar.

import { esc, once, bildir, hataBildir, durumHapi } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { cokHesap, yerelHesapAdi, hesapRozeti } from './hesap.js';

const EKRANLAR = ['sohbet'];

export function gelenGorevler(u) {
  const kok = document.createElement('div');
  kok.className = 'gelen-yigin';
  kok.setAttribute('role', 'region');
  kok.setAttribute('aria-label', t('masaustu.gelen.baslik'));
  kok.hidden = true;
  const yuvalar = {}; // ekran → kartların konduğu öğe
  let liste = [], sonJson = '', bolum = null, vurgu = null;
  const acik = new Map(); // id → 'oku' | 'reddet'
  const nedenler = new Map();
  const isleniyor = new Set();

  function kartHtml(g) {
    const ne = acik.get(g.id), mesgul = isleniyor.has(g.id);
    const kim = g.rutin ? t('masaustu.gelen.rutin') : g.kimden;
    return `<div class="kart dikkat gelen${vurgu === g.id ? ' vurgu' : ''}" data-id="${esc(g.id)}">
      <div class="satir"><span class="kart-baslik">${t('masaustu.gelen.baslik')}</span><span class="sag">${durumHapi(t('masaustu.gorev.durum.bekliyor'), 'turuncu')}</span></div>
      <div class="kalin">${esc(g.baslik)}</div>
      ${cokHesap(u) ? `<div class="gelen-hesap">${hesapRozeti(u, g.hesap)}${esc(t('masaustu.gelen.hesaba', { yer: yerelHesapAdi(u, g.hesap) }))}</div>` : ''}
      <div class="ipucu">${t('masaustu.gelen.kimden', { kim: esc(kim), zaman: esc(once(g.olusma)) })}${g.proje ? ` · ${esc(g.proje)}` : ''}</div>
      ${ne === 'oku' ? `<div class="gelen-metin">${esc(g.metin)}</div>` : ''}
      ${ne === 'reddet' ? `<textarea class="gelen-neden" data-neden rows="2" maxlength="2000" placeholder="${esc(t('masaustu.gelen.neden'))}" aria-label="${esc(t('masaustu.gelen.neden'))}">${esc(nedenler.get(g.id) || '')}</textarea>
        <div class="satir"><button class="dugme tehlike kucuk" type="button" data-red-onay${mesgul ? ' disabled' : ''}>${t('ortak.reddet')}</button>
          <button class="dugme bos-d kucuk" type="button" data-red-vazgec>${t('ortak.vazgec')}</button></div>`
        : `<div class="satir"><button class="dugme turuncu kucuk" type="button" data-baslat${mesgul ? ' disabled' : ''}>${t('masaustu.gelen.baslat')}</button>
          <button class="dugme bos-d kucuk" type="button" data-oku aria-expanded="${ne === 'oku'}">${t(ne === 'oku' ? 'masaustu.gelen.gizle' : 'masaustu.gelen.oku')}</button>
          <button class="dugme bos-d kucuk" type="button" data-reddet${mesgul ? ' disabled' : ''}>${t('ortak.reddet')}</button></div>`}
    </div>`;
  }

  function ciz() {
    const yuva = EKRANLAR.includes(bolum) ? yuvalar[bolum] : null;
    if (yuva && kok.parentNode !== yuva) yuva.append(kok);
    kok.hidden = !liste.length || !yuva;
    if (kok.hidden) return;
    // Neden yazılırken yeniden çizilirse imleç kutuda kalır.
    const yazilan = document.activeElement?.matches?.('[data-neden]') ? document.activeElement.closest('.kart')?.dataset.id : null;
    kok.innerHTML = liste.map(kartHtml).join('');
    kok.querySelectorAll('.kart[data-id]').forEach(k => bagla(k, k.dataset.id));
    if (yazilan) { const a = kok.querySelector(`.kart[data-id="${CSS.escape(yazilan)}"] [data-neden]`); if (a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); } }
  }

  function bagla(k, id) {
    const $ = s => k.querySelector(s);
    if ($('[data-baslat]')) $('[data-baslat]').onclick = () => baslat(id);
    if ($('[data-oku]')) $('[data-oku]').onclick = () => { acik.get(id) === 'oku' ? acik.delete(id) : acik.set(id, 'oku'); ciz(); };
    if ($('[data-reddet]')) $('[data-reddet]').onclick = () => { acik.set(id, 'reddet'); ciz(); kok.querySelector(`.kart[data-id="${CSS.escape(id)}"] [data-neden]`)?.focus(); };
    if ($('[data-neden]')) $('[data-neden]').oninput = e => nedenler.set(id, e.target.value);
    if ($('[data-red-vazgec]')) $('[data-red-vazgec]').onclick = () => { acik.delete(id); ciz(); };
    if ($('[data-red-onay]')) $('[data-red-onay]').onclick = () => reddet(id);
  }

  async function baslat(id) {
    isleniyor.add(id); ciz();
    try { await u.kopru.gelenGorevBaslat(id); } catch (e) { hataBildir(e); }
    finally { isleniyor.delete(id); ciz(); }
  }

  async function reddet(id) {
    isleniyor.add(id); ciz();
    try { await u.kopru.gelenGorevReddet(id, nedenler.get(id) || ''); acik.delete(id); nedenler.delete(id); bildir(t('masaustu.gelen.reddedildi')); }
    catch (e) { hataBildir(e); }
    finally { isleniyor.delete(id); ciz(); }
  }

  function guncelle(l) {
    const j = JSON.stringify(l || []);
    if (j === sonJson) return;
    sonJson = j;
    liste = l || [];
    for (const id of [...acik.keys()]) if (!liste.some(g => g.id === id)) { acik.delete(id); nedenler.delete(id); }
    ciz();
  }

  u.kopru.onGelenGorevler(guncelle);
  u.kopru.onGelenGorevHata(h => hataBildir(h?.mesaj || ''));
  // Başlayan görevin sohbeti: Başlat'a basıldıysa Sohbet'te açılır; kendiliğinden başladıysa yalnız listeye girer.
  u.kopru.onGelenGorevBasladi(b => {
    if (b?.elle) u.git('sohbet', { anahtar: b.anahtar, istem: b.istem });
    else document.dispatchEvent(new CustomEvent('bridg3:gorev-sohbet', { detail: b }));
  });
  // Sistem bildiriminden: kart öne çıkar (Oku / Reddet açık gelir).
  u.kopru.onGelenGorevOdak(({ id, ne } = {}) => {
    if (!EKRANLAR.includes(bolum)) u.git('sohbet');
    if (ne === 'oku' || ne === 'reddet') acik.set(id, ne);
    vurgu = id;
    ciz();
    kok.querySelector(`.kart[data-id="${CSS.escape(String(id))}"]`)?.scrollIntoView({ block: 'nearest' });
    setTimeout(() => { if (vurgu === id) { vurgu = null; ciz(); } }, 4000);
  });
  u.kopru.gelenGorevler().then(guncelle, () => {});

  return {
    bolum(ad) { bolum = ad; ciz(); },
    // Ekran yeniden çizilince yeni yuvasını verir.
    yuva(ad, el) { yuvalar[ad] = el; if (ad === bolum) ciz(); },
  };
}
