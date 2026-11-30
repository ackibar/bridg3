// Yayın Merkezi istasyonu: ortak istasyon çerçevesinde (bilesen/istasyon-cerceve.js) şeritte kanallar (bağlı / incelemede /
// yenilenmeli) ve reklam harcaması, webview'ın üstünde bu pencerenin eşleşme şeridi; sohbet ym araçlı Claude oturumu.
// Veriler ana süreçten (ana/istasyon-ym.js); anahtar arayüze gelmez.

import { esc, simge, hataBildir, once } from '../ortak.js';
import { t, sayi } from '/ortak/dil/dil.js';
import { istasyonCercevesi } from '../bilesen/istasyon-cerceve.js';

const RENK = { bagli: 'yesil', incelemede: 'mavi', yenilenmeli: 'turuncu' };

const kanalAdi = tur => t(`masaustu.ym.kanal.${['instagram', 'facebook', 'youtube', 'tiktok', 'x', 'meta_reklam'].includes(tur) ? tur : 'diger'}`);
function para(tutar, birim) {
  try { return sayi(tutar, birim ? { style: 'currency', currency: birim, maximumFractionDigits: 0 } : { maximumFractionDigits: 0 }); }
  catch { return `${sayi(tutar)} ${birim || ''}`.trim(); }
}

export function istasyonYmEkrani(kok, u) {
  // Canlı arayüz cihaz token'ını kendi localStorage'ında tutar (api.js 'ym-cihaz'); yoksa eşleşme şeridi çıkar.
  // Eşleşme bağlantısı açılınca token sayfa yüklendikten sonra yazılır (dom-ready'den sonra): birkaç kez yeniden bakılır.
  let denetimZaman;
  async function eslesmeDenetle(wv, kalan = 4) {
    clearTimeout(denetimZaman);
    let var_ = true;
    try { var_ = await wv.executeJavaScript("!!localStorage.getItem('ym-cihaz')"); } catch {}
    c.$('[data-esles]').hidden = var_;
    if (!var_ && kalan > 0) denetimZaman = setTimeout(() => eslesmeDenetle(wv, kalan - 1), 1500);
  }

  function seritCiz(v) {
    const kanallar = c.$('[data-kanallar]'), harcama = c.$('[data-harcama]');
    if (v.hata) { kanallar.innerHTML = `<span class="ist-kanal hata" title="${esc(v.hata)}">${simge('uyari', 14)}${esc(v.hata)}</span>`; harcama.hidden = true; return; }
    const dolu = v.markalar.filter(m => m.kanallar.length);
    kanallar.innerHTML = dolu.map(m => `<div class="ist-marka">${dolu.length > 1 ? `<span class="ist-marka-ad">${esc(m.ad)}</span>` : ''}
      ${m.kanallar.map(k => `<span class="ist-kanal ${k.durum}" title="${esc(`${k.ad} · ${t(`masaustu.ym.durum.${k.durum}`)}`)}">
        <span class="nokta kucuk ${RENK[k.durum]}"></span>${esc(kanalAdi(k.tur))}${k.durum !== 'bagli' ? `<small>${esc(t(`masaustu.ym.durum.${k.durum}`))}</small>` : ''}</span>`).join('')}</div>`).join('')
      || `<span class="ipucu">${esc(t('masaustu.ym.kanal_yok'))}</span>`;
    const h = (v.harcama || []).filter(x => !x.hata);
    harcama.hidden = !h.length;
    harcama.innerHTML = h.map(x => `<div class="ist-harcama-k" title="${esc(x.hesap)}">
      <span class="ist-harcama-ad">${esc(t('masaustu.ym.reklam'))}</span>
      ${x.bugun != null ? `<span class="ist-bugun"><small>${esc(t('masaustu.ym.harcama_bugun'))}</small><b>${esc(para(x.bugun, x.para))}</b><small class="ist-ayrac">·</small></span>` : ''}
      <small>${esc(t('masaustu.ym.harcama_30g'))}</small><b>${esc(para(x.otuz, x.para))}</b>
      <small class="ist-ayrac">·</small><small>${esc(t('masaustu.ym.aktif_kampanya', { n: x.aktif }))}</small></div>`).join('');
    harcama.title = t('masaustu.istasyon.guncel', { zaman: once(v.zaman) });
  }

  const c = istasyonCercevesi(kok, u, {
    ad: 'yayin', dil: 'masaustu.ym', simgeAd: 'yayin', bolum: 'persist:yayin-merkezi', ilkYol: '/#takvim',
    sol: `<div class="ist-kanallar" data-kanallar><span class="ipucu">${esc(t('masaustu.ym.yukleniyor'))}</span></div>`,
    sag: '<div class="ist-harcama" data-harcama hidden></div>',
    uyarilar: `<div class="ist-uyari" data-esles hidden><span class="nokta turuncu kucuk"></span><span title="${esc(`${t('masaustu.ym.eslesmemis')} ${t('masaustu.ym.yetki_notu')}`)}">${esc(t('masaustu.ym.eslesmemis'))} <span class="soluk-m">${esc(t('masaustu.ym.yetki_notu'))}</span></span>
      <span class="bosluk"></span><button type="button" class="dugme ana kucuk" data-esles-d>${esc(t('masaustu.ym.esles'))}</button></div>`,
    seritCiz, domHazir: wv => eslesmeDenetle(wv),
  });

  c.$('[data-esles-d]').onclick = async e => {
    e.currentTarget.disabled = true;
    try { const { baglanti } = await u.kopru.ymEsles(); c.webview()?.loadURL(baglanti); }
    catch (x) { hataBildir(x); }
    finally { e.currentTarget.disabled = false; }
  };

  return { goster: c.goster };
}
