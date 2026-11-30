// İşçiler ekranındaki "Bekleyen onaylar" bölümü: servisin kuyruğundaki her görev başlatma isteği için kimden → kime, başlık,
// bekleme süresi, metnin ilk 300 karakteri ve Başlat / Reddet / Kartı göster. Liste ana süreçten canlı gelir (ortakOnayDeposu);
// boşken bölüm gizlidir. Cevap ana süreçte istek dosyasının yanına yazılır (ilk cevap geçer: telefon da cevaplamış olabilir).

import { bildir, esc, hataBildir, sure } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { ortakOnayDeposu } from './onay-mantik.js';

const SURE_YENILE_MS = 30 * 1000; // "3 dk" gibi bekleme yazıları bu aralıkla tazelenir

export function onayBolumu(yuva, u) {
  const depo = ortakOnayDeposu(u.kopru);
  const mesgul = new Set(); // cevap giden istekler (düğmeler kapalı)
  let satirlar = [];

  const satirHtml = (k, simdi) => {
    const kapali = mesgul.has(k.id) ? ' disabled' : '';
    return `<article class="onay-satir" data-onay="${esc(k.id)}">
      <div class="onay-ust"><span class="onay-yol">${esc(k.kimden)} → ${esc(k.kime)}</span><span class="onay-bekleme">${esc(t('masaustu.isciler.onay.bekliyor', { sure: sure(Math.max(0, simdi - k.zaman)) }))}</span></div>
      <h3 class="onay-baslik">${esc(k.baslik)}</h3>
      ${k.metin ? `<p class="onay-metin">${esc(k.metin)}</p>` : ''}
      <div class="satir"><button class="dugme turuncu kucuk" type="button" data-onay-basla${kapali}>${esc(t('masaustu.acilir.baslat'))}</button>
        <button class="dugme bos-d kucuk" type="button" data-onay-reddet${kapali}>${esc(t('ortak.reddet'))}</button>
        <button class="dugme metin-d kucuk" type="button" data-onay-kart${kapali}>${esc(t('masaustu.isciler.onay.karti_goster'))}</button></div>
    </article>`;
  };

  function ciz(simdi = Date.now()) {
    yuva.hidden = !satirlar.length;
    if (!satirlar.length) { yuva.innerHTML = ''; return; }
    yuva.innerHTML = `<h2>${esc(t('masaustu.isciler.onay.baslik'))} <span class="onay-sayi">${satirlar.length}</span></h2>
      <div class="onay-liste">${satirlar.map(k => satirHtml(k, simdi)).join('')}</div>`;
  }

  async function islem(id, cagri, olmadi) {
    mesgul.add(id);
    ciz();
    try { if ((await cagri()) === false && olmadi) bildir(olmadi); } catch (e) { hataBildir(e); } finally { mesgul.delete(id); }
    await depo.oku(); // cevap başka yerden gelmişse (false) ya da olay gecikirse liste yine de güncellenir
    ciz();
  }

  yuva.className = 'bolumcuk is-onay';
  yuva.hidden = true;
  yuva.addEventListener('click', e => {
    const dugme = e.target.closest('button');
    const id = dugme?.closest('[data-onay]')?.dataset.onay;
    if (!id || dugme.disabled) return;
    const cevaplandi = t('masaustu.isciler.onay.zaten_cevaplandi'); // false: istek telefondan / başka yerden zaten cevaplanmış
    if (dugme.hasAttribute('data-onay-basla')) islem(id, () => u.kopru.onayCevapla(id, 'basla'), cevaplandi);
    else if (dugme.hasAttribute('data-onay-reddet')) islem(id, () => u.kopru.onayCevapla(id, 'reddet'), cevaplandi);
    else if (dugme.hasAttribute('data-onay-kart')) islem(id, () => u.kopru.onayKartGoster(id), t('masaustu.isciler.onay.kart_cikmadi'));
  });

  depo.abone((l, simdi) => { satirlar = l; ciz(simdi); });
  setInterval(() => { if (!yuva.hidden && yuva.offsetParent && !document.hidden) ciz(); }, SURE_YENILE_MS);
  return { ciz };
}
