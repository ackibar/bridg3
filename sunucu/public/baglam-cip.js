// Oturum satırındaki bağlam çipinin telefon arayüzü: dokununca "Özetle (/compact)" açılır, dokununca 3 sn geri al
// şeridi çıkar, geri alınmazsa /compact oturuma imzalı mesajla gider. Mantık baglam-mantik.js'dedir.

import { esc, toast, imzaliApi } from './depo.js';
import { t } from './dil/dil.js';
import { cipHtml, ozetleHtml, cipVarMi, compactGonder, compactBaslat, cipDurumu, cipYazisi } from './baglam-mantik.js';

let acikOturum = null; // "Özetle" düğmesi açık oturum (satırlar yeniden çizilince korunur)

export const baglamCipi = o => cipHtml(o, { esc, t, acik: acikOturum === o.id });
export const baglamEylemi = o => (cipVarMi(o) && acikOturum === o.id ? ozetleHtml(o, { esc, t }) : '');

function geriAlSeridi(id) {
  document.getElementById('baglamGeriAl')?.remove();
  const serit = document.createElement('div');
  serit.id = 'baglamGeriAl';
  serit.className = 'baglam-geri-al';
  serit.innerHTML = `<span>${esc(t('baglam.gonderiliyor'))}</span><button type="button" class="dugme kucuk">${esc(t('baglam.geri_al'))}</button>`;
  document.body.appendChild(serit);
  const is = compactBaslat(id, {
    gonder: i => compactGonder(i, imzaliApi),
    bitti: hata => { serit.remove(); toast(hata ? hata.message : t('baglam.gonderildi')); },
  });
  serit.querySelector('button').onclick = () => { if (is.geriAl()) { serit.remove(); toast(t('baglam.geri_alindi')); } };
}

// Satır tıklaması (oturumu açar) çipe takılmasın diye çip ve düğme olayı burada keser. yenile: listeyi yeniden çizer.
export function baglamBagla(kok, yenile) {
  kok.querySelectorAll('[data-baglam]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    acikOturum = acikOturum === b.dataset.baglam ? null : b.dataset.baglam;
    yenile();
  });
  kok.querySelectorAll('[data-baglam-ozetle]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    acikOturum = null;
    yenile();
    geriAlSeridi(b.dataset.baglamOzetle);
  });
}

// Yenileme gelmese de kalan dakika akar: açık çiplerin yazısı dakikada bir bitiş zamanından yeniden kurulur.
setInterval(() => {
  document.querySelectorAll('.baglam-cip[data-bitis]').forEach(b => {
    const d = cipDurumu({ baglam_token: 0, baglam_bitis: b.dataset.bitis ? Number(b.dataset.bitis) : null });
    const yazi = cipYazisi({ metin: b.dataset.token, kalan: d.kalan }, t);
    if (b.textContent !== yazi) b.textContent = yazi;
  });
}, 30000);
