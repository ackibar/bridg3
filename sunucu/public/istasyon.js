// İstasyon ekranı (#istasyon/<ad>): masaüstünün kopyası değil, dokunmatiğe uyarlanmış hali. Üstte katlanabilen özet kartı
// (son bilinen değer ve saati; Mac kapalıysa da), altında büyük eylem kutuları: istasyonun sitesi uygulama içinde açılır
// (Bridg3'te Android'in uygulama içi tarayıcısı, Custom Tabs: giriş çerezi orada kalır, dosya alanı kamerayı açar).
// Veriler cekmece.js'ten (GET /t/istasyonlar); anahtar telefonda yok.

import { esc, toast, once, UYGULAMA, baglantiAl } from './depo.js';
import { simge } from './simge.js';
import { t, sayi } from './dil/dil.js';
import { istasyonlariYukle, istasyonAdresiSunucu, istasyonBul, istasyonDinle, macDurumu, ozetSatiri, para, zamanEki } from './cekmece.js';

// İstasyonların canlı adresleri sunucudan gelir (cekmece.js, GET /t/istasyonlar). Kendi sunucun bağlantısında
// (bağlantıda sunucu parmak izi var) ya da sunucu adres göndermediyse adres boş döner, site açılmaz.
export const istasyonAdresi = (ad, baglanti = baglantiAl()) => (baglanti?.parmak ? '' : istasyonAdresiSunucu(ad));

// Siteyi uygulama içinde açar: Bridg3'te uygulama içi tarayıcı (android/yerel/giris.js siteAc), tarayıcıda yeni sekme.
export function siteAc(ad, yol = '/') {
  const kok = istasyonAdresi(ad);
  if (!kok) return;
  const adres = `${kok}${yol}`;
  if (window.bridg3Yerel?.siteAc) return window.bridg3Yerel.siteAc(adres).catch(e => toast(e.message));
  window.open(adres, '_blank', 'noopener');
}

const katliMi = ad => { try { return localStorage.getItem(`istasyon-katli:${ad}`) === '1'; } catch { return false; } };
const katliYaz = (ad, v) => { try { localStorage.setItem(`istasyon-katli:${ad}`, v ? '1' : '0'); } catch {} };
const tl = n => para(n, 'TRY', 2);
const olcu = (ad, deger, alt = '') => `<div class="io-olcu"><span>${esc(ad)}</span><b>${deger}</b>${alt ? `<small>${alt}</small>` : ''}</div>`;
const cip = (renk, metin) => `<span class="io-cip ${renk}"><i class="nokta ${renk}"></i>${esc(metin)}</span>`;

function tezgahAyrinti(o) {
  const p = o.siparis || {};
  const cipler = [p.kargoBekliyor && cip('turuncu', t('masaustu.tezgah.kargolanacak', { n: p.kargoBekliyor })), p.kargoda && cip('mavi', t('masaustu.tezgah.kargoda', { n: p.kargoda })),
    p.teslim && cip('gri', t('masaustu.tezgah.teslim', { n: p.teslim })), p.odeme && cip('yesil', t('masaustu.tezgah.odeme', { n: p.odeme })), p.iade && cip('kirmizi', t('masaustu.tezgah.iade', { n: p.iade }))].filter(Boolean);
  return `<div class="io-olculer">
      ${olcu(t('masaustu.tezgah.stok'), esc(sayi(o.stok.toplam)), esc(`${t('masaustu.tezgah.satista', { n: o.stok.satista })} · ${t('masaustu.tezgah.tezgahta', { n: o.stok.tezgahta })}`))}
      ${olcu(t('masaustu.tezgah.bu_ay'), esc(t('masaustu.tezgah.satis', { n: o.buAy.satis })), esc(`${tl(o.buAy.yatan)} ${t('masaustu.tezgah.yatan')}`))}
    </div>
    <div class="io-alt-baslik">${esc(t('masaustu.tezgah.siparis'))}</div>
    <div class="io-cipler">${cipler.join('') || `<span class="ipucu">${esc(t('masaustu.tezgah.siparis_yok'))}</span>`}</div>`;
}

const KANAL_RENK = { bagli: 'yesil', incelemede: 'mavi', yenilenmeli: 'turuncu' };
const kanalAdi = tur => t(`masaustu.ym.kanal.${tur}`);
function yayinAyrinti(o) {
  const h = (o.harcama || [])[0];
  return `<div class="io-olculer">
      ${olcu(t('istasyon.yayin.onay'), esc(o.onay == null ? '–' : sayi(o.onay)), esc(t('istasyon.yayin.onay_alt')))}
      ${h ? olcu(t('masaustu.ym.reklam'), esc(h.bugun == null ? '–' : para(h.bugun, h.para)), esc(`${t('masaustu.ym.harcama_bugun').toLocaleLowerCase()} · ${t('masaustu.ym.harcama_30g')} ${para(h.otuz, h.para)}`)) : ''}
    </div>
    ${(o.markalar || []).filter(m => m.kanallar.length).map(m => `<div class="io-alt-baslik">${esc(m.ad)}</div>
      <div class="io-cipler">${m.kanallar.map(k => cip(KANAL_RENK[k.durum], k.durum === 'bagli' ? kanalAdi(k.tur) : `${kanalAdi(k.tur)} · ${t(`masaustu.ym.durum.${k.durum}`)}`)).join('')}</div>`).join('')
      || `<p class="ipucu">${esc(t('masaustu.ym.kanal_yok'))}</p>`}`;
}

// Büyük eylem kutuları: [eylem, simge, başlık, alt yazı, birincil mi].
function eylemler(ad, o) {
  if (ad === 'tezgah') return [
    ['kamera', 'kamera', t('istasyon.tezgah.pazardan'), t('istasyon.tezgah.pazardan_alt'), true],
    ['site', 'tezgah', t('istasyon.site_ac'), t('istasyon.tezgah.site_alt')],
  ];
  return [
    ['onay', 'tamam', t('istasyon.yayin.onaylar'), o?.onay ? t('istasyon.ozet.onay', { n: o.onay }) : t('istasyon.yayin.onaylar_alt'), !!o?.onay],
    ['takvim', 'rutin', t('istasyon.yayin.takvim'), t('istasyon.yayin.takvim_alt')],
  ];
}

export function istasyonEkrani(kok, u, ad) {
  function ciz() {
    const ist = istasyonBul(ad) || { ad }, d = u.durum, o = ist.ozet, mac = macDurumu(d, ist);
    const ozet = ozetSatiri(ist), katli = katliMi(ad), z = zamanEki(d, ist);
    const durum = !ist.cihaz ? t('istasyon.bekleniyor')
      : mac.cevrimici ? t('istasyon.durum.canli', { cihaz: ist.cihaz, zaman: once(ist.zaman || ist.guncel) })
        : t('istasyon.durum.kapali', { cihaz: ist.cihaz, zaman: z || once(ist.zaman || ist.guncel) });
    kok.innerHTML = `
      <div class="ust istasyon-ust"><span class="io-simge ${esc(ad)}">${simge(ad, 20)}</span><h1>${esc(t(`masaustu.bolum.${ad}`))}</h1>
        <button class="dugme simge" id="yenile" type="button" aria-label="${esc(t('ortak.yenile'))}" title="${esc(t('ortak.yenile'))}">${simge('yenile')}</button></div>
      <div class="durum-satiri"><span class="nokta ${mac.cevrimici && !mac.bayat ? 'acik' : ''}"></span><span class="durum-metin">${esc(durum)}</span></div>
      ${ist.hata && ist.ozet ? `<div class="serit sari">${esc(t(`istasyon.hata.${ist.hata}`))}</div>` : ''}
      <section class="io-kart${katli ? ' katli' : ''}">
        <button class="io-kart-bas" type="button" id="katla" aria-expanded="${!katli}">
          <span class="io-kart-ad">${esc(t('istasyon.ozet_baslik'))}</span>
          <span class="io-kart-ozet ${ozet.dikkat ? 'dikkat' : ''}">${esc(ozet.metin)}</span>${simge('asagi', 18)}</button>
        <div class="io-kart-govde">${o ? (ad === 'tezgah' ? tezgahAyrinti(o) : yayinAyrinti(o)) : `<p class="ipucu">${esc(t('istasyon.bos_not'))}</p>`}</div>
      </section>
      <div class="io-eylemler">${eylemler(ad, o).map(([e, s, b, a, ana]) => `<button class="io-eylem${ana ? ' ana' : ''}" type="button" data-eylem="${e}">
        <span class="io-eylem-simge">${simge(s, 26)}</span><span class="io-eylem-yazi"><b>${esc(b)}</b><small>${esc(a)}</small></span></button>`).join('')}</div>
      ${!UYGULAMA ? `<p class="ipucu io-not">${esc(t('istasyon.tarayici_notu'))}</p>` : ''}`;
    kok.querySelector('#katla').onclick = () => { katliYaz(ad, !katliMi(ad)); ciz(); };
    kok.querySelector('#yenile').onclick = () => istasyonlariYukle(true).then(ciz, e => toast(e.message));
    kok.querySelectorAll('[data-eylem]').forEach(b => b.onclick = () => ({
      kamera: () => siteAc('tezgah', '/#al'), site: () => siteAc('tezgah', '/'),
      onay: () => siteAc('yayin', '/#onay'), takvim: () => siteAc('yayin', '/#takvim'),
    })[b.dataset.eylem]());
  }
  const birak = istasyonDinle(() => { if (!kok.isConnected || !document.body.contains(kok)) return birak(); ciz(); });
  ciz();
  istasyonlariYukle().then(ciz, e => toast(e.message));
  return {
    durumGeldi() { ciz(); },
    kapat() { birak(); },
  };
}
