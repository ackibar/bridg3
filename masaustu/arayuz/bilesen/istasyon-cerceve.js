// İstasyon çerçevesi: bütün istasyonların ortak iskeleti. Üstte durum şeridi (simge + ad, istasyonun kendi alanları,
// yenile, tarayıcıda aç), ortada istasyonun canlı arayüzü (webview: sunucular frame-ancestors 'none' gönderebildiği için
// iframe değil; adres ve oturum ana süreçte de zorlanır, ana/istasyon.js).
// İstasyon ekranı (ekranlar/istasyon-*.js) yalnız şerit içeriğini ve kendine özel uyarı şeritlerini verir.

import { esc, simge, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

// ad: 'yayin' | 'tezgah' (ana süreçteki istasyon adı); dil: sözlük öneki ('masaustu.ym'); bolum: webview oturumu;
// sol / sag: şeridin ortası ve sağı (HTML); uyarilar: webview'ın üstündeki istasyona özel şeritler (HTML);
// ilkYol: webview'ın ilk açılan yolu; seritCiz(v): şerit verisini çizer; domHazir(wv): sayfa her yüklendiğinde.
export function istasyonCercevesi(kok, u, { ad, simgeAd, bolum, sol = '', sag = '', uyarilar = '', ilkYol = '/', seritCiz, domHazir }) {
  kok.classList.add('istasyon', `istasyon-${ad}`);
  kok.innerHTML = `
    <header class="ist-serit">
      <div class="ist-ad">${simge(simgeAd, 18)}<b>${esc(t(`masaustu.bolum.${ad}`))}</b></div>
      ${sol}
      <span class="bosluk"></span>
      ${sag}
      <button type="button" class="dugme simge-d kucuk" data-yenile title="${esc(t('masaustu.istasyon.yenile'))}" aria-label="${esc(t('masaustu.istasyon.yenile'))}">${simge('yenile', 16)}</button>
      <button type="button" class="dugme simge-d kucuk" data-dis title="${esc(t('masaustu.istasyon.tarayicida'))}" aria-label="${esc(t('masaustu.istasyon.tarayicida'))}">${simge('ok', 16)}</button>
    </header>
    <div class="ist-govde">
      <div class="ist-gorunum">
        ${uyarilar}
        <div class="ist-uyari hata" data-hata hidden><span data-hata-m></span><span class="bosluk"></span>
          <button type="button" class="dugme bos-d kucuk" data-tekrar>${esc(t('masaustu.istasyon.tekrar'))}</button></div>
        <div class="ist-cerceve" data-cerceve></div>
      </div>
    </div>`;
  const $ = s => kok.querySelector(s);

  // Gömülü görünüm: ilk gösterimde kurulur (pencere açılışını yavaşlatmasın).
  let wv = null;
  async function gorunumKur() {
    if (wv) return;
    wv = document.createElement('webview');
    wv.setAttribute('partition', bolum);
    wv.setAttribute('src', `${await u.kopru.istasyonAdres(ad)}${ilkYol}`);
    wv.className = 'ist-webview';
    if (domHazir) wv.addEventListener('dom-ready', () => domHazir(wv));
    wv.addEventListener('did-fail-load', e => {
      if (e.errorCode === -3 || !e.isMainFrame) return; // -3: iptal (yönlendirme)
      $('[data-hata-m]').textContent = t('masaustu.istasyon.yuklenemedi', { ad: t(`masaustu.bolum.${ad}`), hata: e.errorDescription || e.errorCode });
      $('[data-hata]').hidden = false;
    });
    wv.addEventListener('did-start-loading', () => { $('[data-hata]').hidden = true; });
    $('[data-cerceve]').append(wv);
  }
  $('[data-tekrar]').onclick = () => wv?.reload();
  $('[data-dis]').onclick = () => u.kopru.disAc(ad).catch(hataBildir);

  let yukleniyor = false;
  async function seritYenile() {
    if (yukleniyor) return;
    yukleniyor = true;
    $('[data-yenile]').disabled = true;
    try { seritCiz(await u.kopru.istasyonSerit(ad)); } catch (x) { seritCiz({ hata: String(x.message || x) }); }
    finally { yukleniyor = false; $('[data-yenile]').disabled = false; }
  }
  $('[data-yenile]').onclick = () => { seritYenile(); wv?.reload(); };
  // Görünürken dakikada bir şerit tazelenir.
  setInterval(() => { if (!kok.hidden && !document.hidden) seritYenile(); }, 60e3);

  return {
    $,
    $$: s => [...kok.querySelectorAll(s)],
    webview: () => wv,
    goster() { gorunumKur(); seritYenile(); },
  };
}
