// İşçiler: kim çalışıyor, hangi model, kota ne durumda, hangi vites. Üstte özet şerit (çalışan oturum, boştaki işçi, kip),
// altında tek ızgarada yönetici (Mac, Hesap 1; ilk sırada, rozetli) ve işçi kartları. Veri: kopru.isciler() (ana/isciler.js; kota önbellekli); kartlara çevirme
// bilesen/isci-mantik.js'te, çizim bilesen/isci-kart.js'te. Kip ayarları ana süreç üzerinden köprü ayarına yazılır.
// Ekran görünürken 30 sn'de bir ve görev / makine haberinde (canli.js) tazelenir.

import { esc, hataBildir, seyrekle } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { isciKartlari, yoneticiMetni, dalOner, havuzFormDogrula, izinliKademeler, kademeSec } from '../bilesen/isci-mantik.js';
import { apiKartHtml, gaKartHtml } from '../bilesen/api-gorunum.js';
import { kartHtml, havuzSatirHtml, havuzFormHtml, havuzIsSatirHtml, havuzListeHtml, konumlariVer } from '../bilesen/isci-kart.js';
import { havuzDenetleyici } from '../bilesen/havuz-bolumu.js';
import { onayBolumu } from '../bilesen/onay-bolumu.js';
import { baglamToplamBilgi } from '../bilesen/baglam-cipi.js';

export { havuzSatirHtml, havuzFormHtml, havuzIsSatirHtml, havuzListeHtml, dalOner, havuzFormDogrula, izinliKademeler, kademeSec };

const YOKLAMA_MS = 30 * 1000;
const KIPLER = ['otomatik', 'sakin', 'tam'];

const ozetHtml = (ad, n, vurgu = '') => `<div class="is-ozet-kutu ${vurgu}"><b>${n}</b><span>${esc(t(`masaustu.isciler.ozet.${ad}`))}</span></div>`;

// Tek satır: "Yönetici: Ek hesap · 20.10.2026 14:32" (yonetici.json); hiç devir yoksa satır yok (metin: isci-mantik.js).
export function yoneticiSatiri(k) {
  const metin = yoneticiMetni(k, t);
  return metin ? `<div class="is-yonetici-kim" title="${esc(metin)}"><span>${esc(metin)}</span></div>` : '';
}

export function iscilerEkrani(kok, u) {
  kok.innerHTML = '<div class="serit"></div><div class="kaydir"><div class="sayfa isciler"></div></div>';
  const sayfa = kok.querySelector('.sayfa');
  let son = null, istek = 0, zaman = null, vurguYuva = null, vurguZaman = null;
  let baglamListesi = [];
  const baglamApi = u?.kopru?.baglam || (typeof window !== 'undefined' ? window.baglam : null);
  if (baglamApi?.liste) { try { baglamApi.liste().then(l => { baglamListesi = l || []; ciz(); }).catch(() => {}); } catch {} }
  if (baglamApi?.dinle) { try { baglamApi.dinle(l => { baglamListesi = l || []; ciz(); }); } catch {} }
  // Bekleyen görev onayları: sayfa her çizimde yeniden kurulur, bölüm öğesi kalıcıdır (üst bilginin altına yeniden konur); boşken gizli.
  const onayYuva = document.createElement('section');
  onayBolumu(onayYuva, u);
  const havuzDenetim = havuzDenetleyici({ sayfa, kopru: u.kopru, yenile, yenidenCiz: ciz });

  function yuvaOdakla(kaydir = false) {
    if (!vurguYuva) return;
    const secici = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(vurguYuva) : vurguYuva;
    const el = sayfa.querySelector(`[data-yuva="${secici}"], [data-yuvalar~="${secici}"]`);
    if (!el) return;
    el.classList.add('vurgu');
    if (kaydir) el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  let sonHtml = null; // son çizilen işaretleme: değişmediyse DOM'a dokunulmaz (açık form, kaydırma, odak korunur)
  function ciz() {
    if (!son) return;
    if (son.kurulu === false) { sonHtml = null; sayfa.innerHTML = `<header><h1>${esc(t('masaustu.isciler.baslik'))}</h1></header><p class="ipucu">${esc(t('masaustu.isciler.kurulu_degil'))}</p>`; return; }
    havuzDenetim.ocKademelerGuncelle(son.ocKademeler);
    const { ozet, havuz, yonetici, isciler } = isciKartlari(son);
    const gosterilenHavuz = havuz || { toplam: 0, durumlar: { bekliyor: 0, gonderildi: 0, bitti: 0, hata: 0 }, isciler: {}, enEskiBekleyen: null, isler: [] };
    const simdi = son.simdi || Date.now();
    const baglamOzet = baglamListesi.length ? baglamToplamBilgi(baglamListesi) : null;
    const baglamHtml = baglamOzet ? `<div class="is-baglam-toplam" title="${esc(baglamOzet.metin)}"><span>${esc(baglamOzet.metin)}</span></div>` : '';
    const html = `<header class="is-ust"><h1>${esc(t('masaustu.isciler.baslik'))}</h1>
        <div class="is-serit">
          ${ozetHtml('calisan', ozet.calisan, ozet.calisan ? 'canli' : '')}${ozetHtml('bosta', ozet.bosta)}${ozetHtml('cevrimdisi', ozet.cevrimdisi)}
          <div class="is-kip"><span class="is-kip-ad">${esc(t('masaustu.isciler.kip.etiket'))}</span>
            <span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.isciler.kip.etiket'))}">${KIPLER.map(k => `<button type="button" role="radio" data-kip="${k}" aria-checked="${k === (son.vitesKip || 'otomatik')}">${esc(t(`masaustu.isciler.kip.${k}`))}</button>`).join('')}</span></div>
        </div>
        ${baglamHtml}${yoneticiSatiri(son.yoneticiKim)}
        ${havuzSatirHtml(gosterilenHavuz, { acikRaporlar: havuzDenetim.acikRaporlar, mesgul: havuzDenetim.mesgul })}</header>
      <section class="bolumcuk"><h2>${esc(t('masaustu.isciler.isciler'))}</h2><div class="is-izgara">${[yonetici, ...isciler].filter(Boolean).map(k => kartHtml(k, simdi)).join('')}${apiKartHtml(son.apiOzet)}${gaKartHtml(son.gaOzet)}</div></section>`;
    if (html === sonHtml) return;
    sonHtml = html;
    sayfa.innerHTML = html;
    sayfa.querySelector('.is-havuz')?.after(havuzDenetim.formYuva);
    sayfa.querySelector('header')?.after(onayYuva);
    konumlariVer(sayfa);
    yuvaOdakla(true);
    sayfa.querySelectorAll('[data-kip]').forEach(b => { b.onclick = async () => {
      sayfa.querySelectorAll('[data-kip]').forEach(x => { x.disabled = true; });
      try { await u.kopru.isciKipYaz({ kip: b.dataset.kip }); await yenile(); } catch (e) { hataBildir(e); ciz(); }
    }; });
    sayfa.querySelectorAll('[data-hesap-kip]').forEach(s => { s.onchange = async () => {
      s.disabled = true;
      try { await u.kopru.isciKipYaz({ hesap: s.dataset.hesapKip, kip: s.value }); await yenile(); } catch (e) { hataBildir(e); ciz(); }
    }; });
    sayfa.querySelectorAll('[data-isci-havuz]').forEach(b => { b.onclick = async () => {
      b.disabled = true;
      const acik = b.dataset.havuzAcik !== 'true';
      try { await u.kopru.isciHavuzYaz({ isci: b.dataset.isciHavuz, acik }); await yenile(); } catch (e) { hataBildir(e); ciz(); }
    }; });
  }

  async function yenile() {
    const n = ++istek;
    try {
      const v = await u.kopru.isciler();
      if (n !== istek) return;
      son = v;
      ciz();
    } catch (e) {
      if (n !== istek) return;
      if (son) hataBildir(e);
      else { sonHtml = null; sayfa.innerHTML = `<header><h1>${esc(t('masaustu.isciler.baslik'))}</h1></header><p class="ipucu">${esc(t('masaustu.isciler.alinamadi', { hata: String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))}</p>`; }
    }
  }

  // Ekran gizliyken (başka bölümde ya da pencere arkadayken) yoklanmaz.
  const etkinMi = () => !kok.hidden && !document.hidden;
  document.addEventListener('visibilitychange', () => { if (etkinMi()) yenile(); });
  sayfa.innerHTML = `<header><h1>${esc(t('masaustu.isciler.baslik'))}</h1></header><p class="ipucu">${esc(t('masaustu.isciler.yukleniyor'))}</p>`;

  return {
    goster(arg) {
      const yuva = typeof arg === 'string' ? arg : arg?.yuva;
      if (yuva) {
        vurguYuva = yuva;
        clearTimeout(vurguZaman);
        vurguZaman = setTimeout(() => {
          vurguYuva = null;
          sayfa.querySelectorAll('.is-kart.vurgu').forEach(el => el.classList.remove('vurgu'));
        }, 1800);
        yuvaOdakla(true);
      }
      yenile();
      zaman ||= setInterval(() => { if (etkinMi()) yenile(); }, YOKLAMA_MS);
    },
    canli: seyrekle(() => { if (etkinMi()) yenile(); }, 3000),
  };
}
