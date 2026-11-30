// Sol simge menüsünde Ayarlar'ın üstündeki "Diğer" (⋯): seyrek kullanılanların küçük açılır menüsü. Kullanım simgesi gibi
// üstüne gelince (ya da odaklanınca / tıklayınca) açılır, fare simgeden ve menüden çekilince kapanır.
// İçinde: gelen klasörü, makinelerin açık / kapalı durumu (eski Ana sayfasından), acil durdurma ekranı (köprü bu makinede
// kurulu değilse Ayarlar'a götüren uyarı); Mac dışında "Mac ekranına bağlan" (RustDesk). Mac kendi ekranına bağlanmaz: bu
// makine Mac'se (ana sürecin platformu, onyukle.js) düğme hiç çizilmez. Erişim isteği telefondan onaylanana dek öğede
// "onay bekleniyor" yazar; menü kapanıp açılsa da durum korunur (veri.js erisimIste → kopru.js erisim-iste).
// Çok kullanıcıda en üstte etkin kullanıcının rozeti ("Kullanıcı değiştir": kilit ekranına döner) ve "Kilitle" (bilesen/kilit.js).

import { esc, simge, bildir, hataBildir, once } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { makineleriTopla } from './gorev-mantik.js';

const ACMA_MS = 120, KAPAMA_MS = 220;
const ERISIM = { ekran: { ad: 'RustDesk', sim: 'ekran' } };

// Mac'te ekran öğeleri yok (Mac ev sahibidir, erişim isteği Windows'tan Mac'e gider).
export const ekranOgeleriVar = platform => platform !== 'darwin';

export function digerMenu(u, menu, onune) {
  const d = document.createElement('button');
  d.type = 'button';
  d.className = 'dm-dugme alt';
  d.setAttribute('aria-label', t('masaustu.menu.diger'));
  d.title = t('masaustu.menu.diger');
  d.setAttribute('aria-haspopup', 'menu');
  d.setAttribute('aria-expanded', 'false');
  d.innerHTML = SIMGE;
  menu.insertBefore(d, onune || null);
  const pano = document.createElement('div');
  pano.className = 'dm-pano';
  pano.setAttribute('role', 'menu');
  pano.setAttribute('aria-label', t('masaustu.menu.diger'));
  pano.hidden = true;
  document.body.append(pano);

  const erisimde = {};
  let ozet = null, kurulum = null; // pano her açılışta tazelenir (kopru.ozet, kopru.kurulumDurumu)
  const oge = (veri, sim, ad, alt, bekliyor = false) => `<button type="button" role="menuitem" class="dm-oge${bekliyor ? ' bekliyor' : ''}" ${veri}>
    <span class="dm-kutu">${simge(sim, 18)}</span><span class="dm-ic"><b>${ad}</b><small>${alt}</small></span></button>`;
  // Makineler: aynı makinedeki yuvalar tek satır; açıksa üzerinde açık hesaplar, kapalıysa en son ne zaman görüldüğü.
  function makinelerHtml() {
    const l = makineleriTopla(ozet?.cihazlar);
    if (!l.length) return '';
    const simdi = ozet.simdi || Date.now();
    return `<div class="dm-ayrac" role="separator"></div><div class="dm-makineler" role="group" aria-label="${esc(t('masaustu.makineler'))}">
      <div class="dm-bas">${t('masaustu.makineler')} · ${t('masaustu.menu.makine_cevrimici', { n: l.filter(m => m.acik).length, toplam: l.length })}</div>
      ${l.map(m => `<div class="dm-makine" title="${esc(m.hesaplar.join(', ') || m.platform || '')}"><span class="nokta kucuk ${m.acik ? 'yesil' : ''}"></span><b>${esc(m.ad)}</b>
        <small>${esc(m.acik ? m.hesaplar.join(', ') : once(m.son, simdi))}</small></div>`).join('')}</div>`;
  }
  // Kilitle düğmesi: uygulamayı hemen kilitler (ana/kilit.js).
  const kilitHtml = () => oge('data-dm="kilitle"', 'kilit', t('masaustu.kilit.kilitle'), t('masaustu.kilit.kilitle_alt'))
    + '<div class="dm-ayrac" role="separator"></div>';
  function ciz() {
    const ekran = ekranOgeleriVar(u.kopru.platform);
    const kurulumEksik = kurulum && !kurulum.kurulu;
    pano.innerHTML = kilitHtml() + oge('data-dm="gelen"', 'asagi', t('masaustu.ana.kisayol.gelenler'), t('masaustu.ana.gelen_klasoru'))
      + makinelerHtml()
      + (ekran ? `<div class="dm-ayrac" role="separator"></div>${Object.entries(ERISIM).map(([ne, e]) => oge(`data-erisim="${ne}"`, e.sim, t(`masaustu.ana.${ne}.ad`),
        erisimde[ne] ? t('masaustu.ana.onay_bekleniyor') : t(`masaustu.ana.${ne}.alt`), !!erisimde[ne])).join('')}` : '')
      + `<div class="dm-ayrac" role="separator"></div>`
      + oge('data-dm="acil"', 'kalkan', t('masaustu.bolum.acil'), ozet?.acil ? t('masaustu.menu.acil_acik') : t('masaustu.menu.acil_alt'), !!ozet?.acil)
      + (kurulumEksik ? oge('data-dm="kurulum"', 'uyari', t('masaustu.menu.kurulum_eksik'), t(kurulum.katilmis ? 'masaustu.kurulum.ana_eksik' : 'masaustu.kurulum.ana_katilmamis'), true) : '');
    pano.querySelector('[data-dm="gelen"]').onclick = () => { goster(false); u.kopru.gelenKlasoruAc().catch(hataBildir); };
    pano.querySelector('[data-dm="acil"]').onclick = () => { goster(false); u.git('acil'); };
    const kk = pano.querySelector('[data-dm="kilitle"]');
    if (kk) kk.onclick = () => { goster(false); u.kopru.kilitle().catch(hataBildir); };
    const kg = pano.querySelector('[data-dm="kurulum"]');
    if (kg) kg.onclick = () => { goster(false); u.git('ayarlar', { kurulum: true }); };
    pano.querySelectorAll('[data-erisim]').forEach(b => b.onclick = async () => {
      const ne = b.dataset.erisim;
      if (erisimde[ne]) return;
      erisimde[ne] = true; ciz();
      bildir(t('masaustu.ana.erisim_istendi'));
      try { await u.kopru.erisimIste(ne); bildir(t('masaustu.ana.aciliyor', { ad: ERISIM[ne].ad })); }
      catch (e) { hataBildir(e); }
      finally { erisimde[ne] = false; ciz(); }
    });
  }

  let zaman = null, acilma = 0;
  function goster(acik) {
    clearTimeout(zaman);
    if (acik === !pano.hidden) return;
    if (acik) { ciz(); acilma = Date.now(); }
    pano.hidden = !acik;
    d.setAttribute('aria-expanded', String(acik));
    d.classList.toggle('acik', acik);
    if (!acik) return;
    konumla();
    yukle();
  }
  // Şeridin sağında, simgenin hizasında açılır; pencerenin altına taşacaksa yukarı kayar.
  function konumla() {
    const r = d.getBoundingClientRect();
    pano.style.left = `${menu.getBoundingClientRect().right + 8}px`;
    pano.style.top = `${Math.max(8, Math.min(r.top, innerHeight - pano.offsetHeight - 8))}px`;
  }
  // Makineler ve acil durumu sunucudan gelir; pano önce eldeki veriyle açılır, veri gelince yeniden çizilir.
  async function yukle() {
    try { ozet = await u.kopru.ozet(); } catch { return; }
    try { kurulum = await u.kopru.kurulumDurumu(); } catch { kurulum = null; }
    if (!pano.hidden && !pano.contains(document.activeElement)) { ciz(); konumla(); }
  }
  const ac = () => { clearTimeout(zaman); zaman = setTimeout(() => goster(true), ACMA_MS); };
  const kapat = () => { clearTimeout(zaman); zaman = setTimeout(() => goster(false), KAPAMA_MS); };
  // Klavyeyle menünün içindeyken fare çekilince kapanmaz; odak dışarı çıkınca kapanır.
  for (const el of [d, pano]) {
    el.addEventListener('mouseenter', ac);
    el.addEventListener('mouseleave', () => { if (!pano.contains(document.activeElement)) kapat(); });
    el.addEventListener('focusout', e => { if (!(e.relatedTarget === d || pano.contains(e.relatedTarget))) kapat(); });
  }
  pano.addEventListener('focusin', () => clearTimeout(zaman));
  d.addEventListener('focus', () => goster(true));
  // Üstüne gelince az önce açıldıysa tıklama kapatmaz (açmak için tıklayan kişi menüyü hemen kaybetmesin).
  d.addEventListener('click', () => goster(pano.hidden || Date.now() - acilma < 600));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pano.hidden) goster(false); });
  return { goster };
}

const SIMGE = '<svg class="simge" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>';
