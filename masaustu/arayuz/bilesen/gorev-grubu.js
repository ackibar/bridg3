// Sohbet listesindeki katlanır "Görevler" grubu (eski Ana sayfasının görev listesi): hesaplara verilen işler; çalışan,
// bekleyen, takılan ve son biten. Başlıkta etkin iş sayısı (takılan varsa kırmızı). Açık / kapalı seçimi saklanır.
// Veri: ozet (kopru.ozet); sohbet.js her tazelemede guncelle(ozet) verir, canlı bağlantı kopukken 15 sn'de bir yoklanır.

import { esc, sure, once, durumHapi, makineRozeti, hesapRengi, gerekce } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { canliBagli } from '../canli.js';
import { gorevleriAyir } from './gorev-mantik.js';

const YENILEME = 15000;
const DEPO = 'bridg3.gorevler.acik';
const DURUMLAR = ['bekliyor', 'basladi', 'bitti', 'reddedildi', 'hata'];
const durumAdi = d => (DURUMLAR.includes(d) ? t(`masaustu.gorev.durum.${d}`) : d);

export function gorevGrubu(u, yuva, { yenile }) {
  let ozet = null;
  let acik = false;
  try { acik = window.localStorage.getItem(DEPO) === '1'; } catch {}

  yuva.className = 'gorev-grubu';
  yuva.innerHTML = `<button type="button" class="gg-bas" aria-expanded="false"><span class="gg-ok" aria-hidden="true"></span><span class="gg-ad">${esc(t('masaustu.gorevler.baslik'))}</span><span class="gg-sayi" hidden></span></button><div class="gg-liste" role="list"></div>`;
  const bas = yuva.querySelector('.gg-bas'), sayiEl = yuva.querySelector('.gg-sayi'), liste = yuva.querySelector('.gg-liste');

  const liste_ = () => ozet?.hesaplar?.liste || [];
  const etiket = (hesap, makine) => `<span class="nokta kucuk ${hesapRengi(liste_(), hesap)}"></span><span class="kalin gg-hesap">${esc(hesap)}</span>${makineRozeti(makine)}`;
  const yuvaMetni = ad => { const c = ozet?.cihazlar?.find(x => x.ad === ad); return c?.makine ? `${c.hesap} · ${c.makine}` : ad; };

  function satir(g) {
    const simdi = ozet.simdi || Date.now();
    let hap, zaman = '', alt = '', sinif = '';
    if (g.takili) { hap = durumHapi(t('masaustu.gorev.takili'), 'kirmizi'); sinif = ' takili'; }
    else if (g.durum === 'basladi') { hap = durumHapi(t('masaustu.calisiyor'), 'mavi'); zaman = sure(simdi - g.olusma); }
    else if (g.durum === 'bekliyor') {
      hap = durumHapi(t('masaustu.gorev.durum.bekliyor'), 'turuncu');
      alt = `${t('masaustu.gorev.gonderen', { kim: esc(yuvaMetni(g.kimden)), zaman: esc(once(g.olusma, simdi)) })}${g.neden ? ` · ${esc(gerekce(g))}` : ''}`;
    } else {
      hap = durumHapi(durumAdi(g.durum), g.durum === 'bitti' ? 'yesil' : 'kirmizi');
      zaman = once(g.guncel, simdi);
      sinif = ' biten';
    }
    return `<div class="gg-sat${sinif}" role="listitem"><div class="gg-ust">${etiket(g.hesap || g.kime, g.makine)}<span class="gg-sag">${hap}</span></div>
      <div class="gg-alt-satir"><span class="gg-baslik" title="${esc(g.baslik)}">${esc(g.baslik)}</span>${zaman ? `<span class="gg-zaman">${esc(zaman)}</span>` : ''}</div>${alt ? `<div class="gg-alt">${alt}</div>` : ''}</div>`;
  }

  function ciz() {
    const { etkin, biten, takili } = gorevleriAyir(ozet);
    sayiEl.hidden = !etkin.length;
    sayiEl.textContent = String(etkin.length);
    sayiEl.classList.toggle('kirmizi', takili > 0);
    bas.setAttribute('aria-expanded', String(acik));
    yuva.classList.toggle('acik', acik);
    liste.hidden = !acik;
    if (!acik) return;
    liste.innerHTML = ozet ? [...etkin, ...biten].map(satir).join('') || `<p class="gg-bos">${esc(t('masaustu.gorevler.bos'))}</p>` : '';
  }

  bas.onclick = () => {
    acik = !acik;
    try { window.localStorage.setItem(DEPO, acik ? '1' : '0'); } catch {}
    ciz();
  };
  ciz();
  setInterval(() => { if (!document.hidden && yuva.offsetParent && !canliBagli()) yenile(); }, YENILEME);
  return { guncelle(o) { ozet = o; ciz(); } };
}
