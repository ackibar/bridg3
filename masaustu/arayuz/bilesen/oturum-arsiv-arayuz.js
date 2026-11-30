// Oturum arşivi arayüzü (geçmiş listesine eklenen küçük parçalar): sağ tık menüsünde "Özetle ve sil" ile "Sil" (menu()), listenin üstünde "N günden eskileri temizle",
// arşivlenmiş satırda "arşiv" etiketi (tıklayınca not görünümü + "bu notla devam et"), notu zayıf oturumda "not zayıf" işareti.
// Mantık ana süreçte (ana/oturum-arsiv-bagla.js; onay penceresi de orada), burası yalnız window.kopru üzerinden çağırır.
// Devret düğmesine ve sol panel gruplamasına dokunmaz: yalnız satıra düğme/etiket ekler (sohbet.js listeCiz → uygula()).

import { esc, simge, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { basitMenu } from './oturum-gruplari.js';
import { notlarPenceresiAc } from './oturum-not-kategori-arayuz.js';

const SONUCLAR = ['arsiv', 'silindi', 'degersiz', 'zayif', 'acik', 'yeni', 'yok', 'devredildi'];

// bilgi(anahtar) → { oturum, arsiv?, notZayif?, acik?, uzak? }; yenile(): listeyi sunucudan yeniler; notlaBaslat(r): notla yeni sohbet açar.
export function oturumArsivi(u, { liste, bilgi, yenile, notlaBaslat }) {
  const acik = () => u.ayar?.oturumArsivAcik !== false;
  const gun = () => { const g = Number(u.ayar?.oturumArsivGun); return g >= 1 && g <= 365 ? Math.floor(g) : 7; };

  // --- Listenin üstü: N günden eskileri temizle + Notlar ---
  const ust = document.createElement('div');
  ust.className = 'oa-ust';
  liste.before(ust);
  const notlarAc = () => notlarPenceresiAc(u, { notGoster });
  let sonUstHtml = null;
  function ustCiz() {
    ust.hidden = false;
    const html = `${acik() ? `<button type="button" data-oa-temizle title="${esc(t('masaustu.arsiv.temizle_ipucu'))}">${esc(t('masaustu.arsiv.temizle_baslik', { gun: gun() }))}</button>` : ''}
      <button type="button" class="oa-notlar-dugme" data-oa-notlar title="${esc(t('masaustu.arsiv.notlar_ipucu'))}">${simge('belge', 12)}<span>${esc(t('masaustu.arsiv.notlar_dugme'))}</span></button>`;
    if (sonUstHtml === html) return;
    sonUstHtml = html;
    ust.innerHTML = html;
    const tDugme = ust.querySelector('[data-oa-temizle]');
    if (tDugme) tDugme.onclick = temizle;
    ust.querySelector('[data-oa-notlar]').onclick = notlarAc;
  }
  async function temizle() {
    try {
      const r = await u.kopru.oturumTemizle(gun());
      if (!r || r.durum === 'vazgecildi') return;
      bildir(r.durum === 'mesgul' ? t('masaustu.arsiv.mesgul') : t('masaustu.arsiv.temizle_sonuc', { arsiv: r.arsiv || 0, zayif: (r.zayif || 0) + (r.uretilemedi || 0), kalan: r.kalan || 0 }));
      await yenile();
    } catch (e) { hataBildir(e); }
  }

  // --- Denemeleri temizle: grup başlığı menüsünde tek eylem (silinecekler ana süreçte bir kez listelenip onaylanır) ---
  async function denemeTemizle() {
    try {
      const r = await u.kopru.oturumDenemeTemizle();
      if (!r || r.durum === 'vazgecildi') return;
      bildir(t(r.durum === 'yok' ? 'masaustu.arsiv.deneme_yok' : 'masaustu.arsiv.deneme_sonuc', { adet: r.silinen || 0 }));
      await yenile();
    } catch (e) { hataBildir(e); }
  }
  // Kullanıcı grubu başlığının kendi menüsü (oturum-gruplari.js) olayla tetikler; diğer başlıklar için menü burada.
  liste.addEventListener('oa-deneme-temizle', () => { if (acik()) denemeTemizle(); });
  liste.addEventListener('contextmenu', e => {
    if (!acik() || !e.target.closest?.('.od-baslik')) return;
    e.preventDefault();
    basitMenu(e.clientX, e.clientY, [{ ad: t('masaustu.arsiv.deneme_baslik'), yap: denemeTemizle }], t('masaustu.arsiv.deneme_baslik'));
  });

  // --- Sil (sağ tık menüsünden): notUret true "Özetle ve sil" (önce nota çevirir; not kalite kapısından geçmezse silinmez),
  // false "Sil" (notsuz). Onay penceresi ana süreçte, tek adım; seçim yeniden sorulmaz. Çalışan oturum silinemez.
  async function sil(oturum, notUret, once = null) {
    try {
      if (once) await once();
      const r = await u.kopru.oturumSil(oturum, { notUret: !!notUret });
      if (!r || r.durum === 'vazgecildi') return;
      bildir(t(`masaustu.arsiv.sonuc_${SONUCLAR.includes(r.durum) ? r.durum : 'diger'}`));
      await yenile();
    } catch (e) { hataBildir(e); }
  }

  // Sağ tık menüsünün silme bölümü: [{ ad, yap }]. Arşiv satırında, uzak oturumda ve çalışan (açık) sohbette yok; satırda çarpı yok.
  function menu(anahtar) {
    const b = bilgi(anahtar);
    if (!acik() || !b.oturum || b.acik || b.uzak || b.arsiv) return [];
    return [
      { ad: t('masaustu.arsiv.ozetle_sil'), yap: () => sil(b.oturum, true, b.once) },
      { ad: t('masaustu.arsiv.sil_dugme'), yap: () => sil(b.oturum, false, b.once) },
    ];
  }

  // listeCiz'den sonra, düzen.uygula()'dan önce çağrılır.
  function uygula() {
    ustCiz();
    for (const sat of liste.querySelectorAll(':scope > .o-sat')) {
      const dugme = sat.querySelector('[data-ac]');
      if (!dugme || sat.querySelector('.oa-etiket')) continue;
      const b = bilgi(dugme.dataset.ac);
      if (!b.oturum || b.acik || b.uzak) continue;
      const baslik = dugme.querySelector('.o-ad');
      if (b.arsiv) baslik?.insertAdjacentHTML('afterend', `<span class="oa-etiket" title="${esc(t('masaustu.arsiv.etiket_ipucu'))}">${esc(t('masaustu.arsiv.etiket'))}</span>`);
      else if (b.notZayif) baslik?.insertAdjacentHTML('afterend', `<span class="oa-etiket zayif" title="${esc(t('masaustu.arsiv.zayif_ipucu'))}">${esc(t('masaustu.arsiv.zayif'))}</span>`);
    }
  }

  // --- Arşiv satırına tıklayınca not görünümü (oturum açılmaz; kayıt silinmiş, not kalmıştır) ---
  liste.addEventListener('click', e => {
    const dugme = e.target.closest?.('[data-ac]');
    if (!dugme) return;
    const b = bilgi(dugme.dataset.ac);
    if (!b.arsiv) return;
    e.preventDefault(); e.stopImmediatePropagation();
    notGoster(b.oturum, b.baslik);
  }, true);

  async function notGoster(oturum, baslik) {
    let n = null;
    try { n = await u.kopru.oturumArsivNot(oturum); } catch (e) { hataBildir(e); return; }
    if (!n) { bildir(t('masaustu.arsiv.not_yok'), { hata: true }); return; }
    const arka = document.createElement('div');
    arka.className = 'oa-arka';
    const zayif = n.durum === 'zayif';
    arka.innerHTML = `<div class="oa-kutu" role="dialog" aria-modal="true" aria-label="${esc(t('masaustu.arsiv.not_baslik'))}">
      <h3><span>${esc(n.baslik || baslik || oturum)}</span>${zayif ? `<span class="oa-etiket zayif">${esc(t('masaustu.arsiv.zayif'))}</span>` : ''}</h3>
      ${n.cwd ? `<small>${esc(n.cwd)}</small>` : ''}
      <pre class="oa-metin">${esc(n.metin)}</pre>
      <div class="oa-alt"><button type="button" class="dugme kucuk" data-oa-kapat>${esc(t('ortak.kapat'))}</button><button type="button" class="dugme kucuk ana" data-oa-devam>${esc(t('masaustu.arsiv.notla_devam'))}</button></div></div>`;
    const kapat = () => { document.removeEventListener('keydown', tus, true); arka.remove(); };
    const tus = e => { if (e.key === 'Escape') { e.stopPropagation(); kapat(); } };
    document.addEventListener('keydown', tus, true);
    arka.addEventListener('mousedown', e => { if (e.target === arka) kapat(); });
    arka.querySelector('[data-oa-kapat]').onclick = kapat;
    arka.querySelector('[data-oa-devam]').onclick = async () => {
      try {
        const r = await u.kopru.arsivNotuylaYeni(oturum);
        if (!r) { bildir(t('masaustu.arsiv.not_yok'), { hata: true }); return; }
        kapat();
        document.querySelector('.onk-arka')?.dispatchEvent(new CustomEvent('onk-kapat'));
        await notlaBaslat(r);
      } catch (e) { hataBildir(e); }
    };
    document.body.append(arka);
    arka.querySelector('[data-oa-devam]').focus();
  }

  ustCiz();
  return { uygula, ustCiz, menu, sil, denemeTemizle, notGoster, notlarAc };
}
