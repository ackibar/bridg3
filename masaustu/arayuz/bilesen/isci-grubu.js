// Sohbet listesindeki katlanır "İşçiler" grubu: Görevler bölümünün hemen üstünde her işçiyi tek satırda özetler.
// Veri: mevcut IPC "isciler" (u.kopru.isciler) ve isci-mantik.js (isciSatirlari). Canlı haberde ve 30 sn'de bir tazelenir.

import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { isciSatirlari } from './isci-mantik.js';
import { ocModelMetni } from './isci-kart.js';
import { ortakOnayDeposu } from './onay-mantik.js';

const YENILEME = 30 * 1000;
const DEPO = 'bridg3.isciler.acik';

function durumEtiketi(durum) {
  if (durum === 'cevrimdisi') return t('masaustu.isciler.yan.cevrimdisi');
  if (durum === 'dolu') return t('masaustu.isciler.yan.dolu');
  return t('masaustu.isciler.yan.bosta');
}

export function isciGrubu(u, yuva) {
  let veri = null;
  let yukleniyor = null;
  let acik = true;
  try { acik = window.localStorage.getItem(DEPO) !== '0'; } catch {}

  yuva.className = 'gorev-grubu isci-grubu';
  yuva.innerHTML = `<button type="button" class="gg-bas" aria-expanded="true"><span class="gg-ok" aria-hidden="true"></span><span class="gg-ad">${esc(t('masaustu.isciler.baslik'))}</span><span class="gg-onay" role="button" hidden></span><span class="gg-sayi" hidden></span></button><div class="gg-liste ig-liste" role="list"></div>`;
  const bas = yuva.querySelector('.gg-bas');
  const sayiEl = yuva.querySelector('.gg-sayi');
  const onayEl = yuva.querySelector('.gg-onay'); // bekleyen görev onayı sayısı (bilesen/onay-bolumu.js listesiyle aynı veri)
  const liste = yuva.querySelector('.gg-liste');

  function satir(s) {
    const gorevMakine = s.oturumMakine || '';
    if (s.tur === 'opencode' && s.model) s = { ...s, model: ocModelMetni(s.model) };
    const ipucu = s.calisiyor
      ? [s.ad, gorevMakine, s.tamBaslik, s.ek, s.model].filter(Boolean).join(' · ')
      : `${s.ad} · ${durumEtiketi(s.durum)}`;
    const sag = s.calisiyor
      ? `<span class="ig-baslik">${esc(s.baslik || t('masaustu.calisiyor'))}</span>${gorevMakine ? `<span class="ig-makine" data-isci-makine="${esc(gorevMakine)}">${esc(gorevMakine)}</span>` : ''}${s.ek ? `<span class="ig-ek">${esc(s.ek)}</span>` : ''}${s.model ? `<span class="ig-model">${esc(s.model)}</span>` : ''}`
      : `<span class="ig-durum">${esc(durumEtiketi(s.durum))}</span>`;
    return `<button type="button" class="ig-sat d-${esc(s.durum)}" role="listitem" data-isci-yuva="${esc(s.id)}" title="${esc(ipucu)}"><span class="nokta kucuk ${esc(s.nokta)}"></span><span class="kalin ig-ad">${esc(s.ad)}</span>${sag}</button>`;
  }

  function ciz() {
    const satirlar = veri ? isciSatirlari(veri) : [];
    const calisan = satirlar.filter(s => s.calisiyor).length;
    const takili = satirlar.some(s => s.takili);
    sayiEl.hidden = !veri;
    sayiEl.textContent = String(calisan);
    sayiEl.classList.toggle('bos', calisan === 0);
    sayiEl.classList.toggle('kirmizi', takili);
    bas.setAttribute('aria-expanded', String(acik));
    yuva.classList.toggle('acik', acik);
    liste.hidden = !acik;
    if (!acik || !veri) return;
    liste.innerHTML = satirlar.map(satir).join('');
  }

  async function yenile() {
    if (!u.kopru?.isciler) return;
    if (yukleniyor) return yukleniyor;
    yukleniyor = (async () => {
      try {
        const s = await u.kopru.isciler();
        const d = s?.veri || s;
        if (d && d.kurulu !== false) {
          veri = d;
          ciz();
        }
      } catch {} finally {
        yukleniyor = null;
      }
    })();
    return yukleniyor;
  }

  // Bekleyen onay rozeti: katlanma durumundan bağımsız görünür; tıklanınca listenin durduğu İşçiler ekranı açılır.
  if (u.kopru?.onOnaylar) {
    ortakOnayDeposu(u.kopru).abone(l => {
      onayEl.hidden = !l.length;
      onayEl.textContent = String(l.length);
      const ipucu = t('masaustu.isciler.onay.rozet', { n: l.length });
      onayEl.title = ipucu;
      onayEl.setAttribute('aria-label', ipucu);
    });
  }

  bas.onclick = e => {
    if (e?.target?.closest?.('.gg-onay')) { u.git('isciler'); return; }
    acik = !acik;
    try { window.localStorage.setItem(DEPO, acik ? '1' : '0'); } catch {}
    ciz();
  };

  liste.addEventListener('click', e => {
    const btn = e.target.closest('[data-isci-yuva]');
    if (!btn) return;
    u.git('isciler', { yuva: btn.dataset.isciYuva });
  });

  ciz();
  yenile();
  setInterval(() => { if (!document.hidden && yuva.offsetParent) yenile(); }, YENILEME);
  return { yenile, guncelle(v) { veri = v; ciz(); } };
}
