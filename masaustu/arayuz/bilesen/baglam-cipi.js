// Bağlam göstergesi, menüsü ve sol oturum paneli boyutlandırma/katlama denetimi.
// Mantık: baglam-cipi-mantik.js (DOM bağımsız).

import { t } from '/ortak/dil/dil.js';
import { gizliIsciListesi, tekHesapMi } from './havuz-mantik.js';
import {
  esc,
  PANEL_MIN_GENISLIK,
  PANEL_MAX_GENISLIK,
  PANEL_VARSAYILAN_GENISLIK,
  PANEL_DAR_ESIK,
  PANEL_DEPO_ANAHTARI,
  PANEL_GENISLIK_ANAHTARI,
  tokenBicimlendir,
  baglamRenk,
  onbellekSinifi,
  onbellekIpucu as onbellekIpucuMantik,
  baglamBaslikMetni as baglamBaslikMetniMantik,
  onbellekHtml as onbellekHtmlMantik,
  baglamCipiHtml as baglamCipiHtmlMantik,
  baglamMenuHtml as baglamMenuHtmlMantik,
  baglamToplamBilgi as baglamToplamBilgiMantik,
  bekciDurumBilgi,
  ELLE_EYLEMLER_GIZLI,
  geriAlinabilirEylem as geriAlinabilirEylemYukleyici,
  panelGenislikSinirla,
  panelDarMi,
  panelKisayoluMu,
  panelDurumOku,
  panelDurumYaz,
} from './baglam-cipi-mantik.js';

export {
  esc,
  PANEL_MIN_GENISLIK,
  PANEL_MAX_GENISLIK,
  PANEL_VARSAYILAN_GENISLIK,
  PANEL_DAR_ESIK,
  PANEL_DEPO_ANAHTARI,
  PANEL_GENISLIK_ANAHTARI,
  tokenBicimlendir,
  baglamRenk,
  onbellekSinifi,
  panelGenislikSinirla,
  panelDarMi,
  panelKisayoluMu,
  panelDurumOku,
  panelDurumYaz,
};

export function onbellekIpucu(onbellek, kalanDk) {
  return onbellekIpucuMantik(onbellek, kalanDk, { t });
}

export function baglamBaslikMetni(kayit) {
  return baglamBaslikMetniMantik(kayit, { t });
}

export function onbellekHtml(onbellek, kalanDk) {
  return onbellekHtmlMantik(onbellek, kalanDk, { t, escapeFn: esc });
}

export function baglamCipiHtml(kayit) {
  return baglamCipiHtmlMantik(kayit, { t, escapeFn: esc });
}

export function baglamToplamBilgi(liste) {
  return baglamToplamBilgiMantik(liste, { t });
}

// Devir hedefleri: menü kimliği → makine adı (yerel/yonetici.js HEDEFLER ile aynı).
const DEVIR_HEDEFLERI = { ekhesap: 'Mac-2', gemini: 'Mac-GM', codex: 'Mac-CX' };

let aktifMenu = null;
export function baglamMenuKapat() {
  if (aktifMenu) {
    aktifMenu.remove();
    aktifMenu = null;
  }
}

export function baglamMenusuAc({ hedefEl, oturum, kayit, baslik, onEylem, devirYok = false }) {
  baglamMenuKapat();
  const menu = document.createElement('div');
  menu.className = 'baglam-menu';
  const icerik = kayit || baslik || hedefEl?.dataset?.baglamBaslik || hedefEl?.getAttribute?.('title') || '';
  // Token tasarrufu 1. aşama: elle eylemler (Özetle, yönetici devri) gizli (ELLE_EYLEMLER_GIZLI); menü yalnız bilgi gösterir.
  menu.innerHTML = baglamMenuHtmlMantik(icerik, { t, escapeFn: esc }) + (devirYok || ELLE_EYLEMLER_GIZLI ? "" : `<button type="button" class="baglam-menu-oge" data-alt="yonetici" aria-haspopup="true"><b>${esc(t("masaustu.devir.menu"))}</b><span>${esc(t("masaustu.devir.menu_aciklama"))}</span></button>`);

  const rect = hedefEl.getBoundingClientRect();
  const ust = rect.bottom + 4;
  const sol = Math.max(10, Math.min(window.innerWidth - 270, rect.left));
  menu.style.top = `${ust}px`;
  menu.style.left = `${sol}px`;

  // "Yöneticiliği devret…": aynı menünün içinde hesap listesine döner (tek tık hesap seçer).
  const altDugme = menu.querySelector('[data-alt]');
  if (altDugme) altDugme.onclick = e => {
    e.stopPropagation();
    menu.innerHTML = Object.keys(DEVIR_HEDEFLERI).filter(h => !gizliIsciListesi().includes(DEVIR_HEDEFLERI[h]) && !(h === 'ekhesap' && tekHesapMi())).map(h => `<button type="button" class="baglam-menu-oge" data-hedef="${h}"><b>${esc(t(`masaustu.devir.hesap.${h}`))}</b><span>${esc(DEVIR_HEDEFLERI[h])}</span></button>`).join('');
    menu.querySelectorAll('[data-hedef]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        baglamMenuKapat();
        onEylem?.(oturum, 'yonetici', b.dataset.hedef);
      };
    });
  };

  menu.querySelectorAll('[data-eylem]').forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      const eylem = b.dataset.eylem;
      baglamMenuKapat();
      onEylem?.(oturum, eylem);
    };
  });

  document.body.append(menu);
  aktifMenu = menu;

  const disariTikla = e => {
    if (!menu.contains(e.target) && !hedefEl.contains(e.target)) {
      baglamMenuKapat();
      temizle();
    }
  };
  const tusBas = e => {
    if (e.key === 'Escape') {
      baglamMenuKapat();
      temizle();
    }
  };
  function temizle() {
    window.removeEventListener('click', disariTikla, true);
    window.removeEventListener('keydown', tusBas, true);
  }
  setTimeout(() => {
    window.addEventListener('click', disariTikla, true);
    window.addEventListener('keydown', tusBas, true);
  }, 0);
}

let aktifGeriAlZamanlayici = null;
let aktifBildirimEl = null;

export function geriAlinabilirEylem({ oturum, eylem, hedef, baglamApi, sureMs = 3000, kok = document.body, onBitti, onIptal }) {
  if (aktifGeriAlZamanlayici) {
    aktifGeriAlZamanlayici.iptal();
    aktifGeriAlZamanlayici = null;
  }
  if (aktifBildirimEl) {
    aktifBildirimEl.remove();
    aktifBildirimEl = null;
  }

  const bildirim = document.createElement('div');
  bildirim.className = 'baglam-bildirim';
  const mesajAnahtar = `masaustu.baglam.eylem_baslatiliyor_${eylem}`;
  let kalanSn = Math.ceil(sureMs / 1000);

  bildirim.innerHTML = `<span class="baglam-bildirim-metin">${esc(t(mesajAnahtar))}</span><button type="button" class="baglam-geri-al">${esc(t('masaustu.baglam.geri_al'))} (<span class="baglam-sayac">${kalanSn}</span>)</button>`;
  kok.append(bildirim);
  aktifBildirimEl = bildirim;

  const sayacEl = bildirim.querySelector('.baglam-sayac');
  const aralik = setInterval(() => {
    kalanSn -= 1;
    if (sayacEl && kalanSn > 0) sayacEl.textContent = String(kalanSn);
  }, 1000);

  const temizle = () => {
    clearInterval(aralik);
    if (aktifBildirimEl === bildirim) {
      bildirim.remove();
      aktifBildirimEl = null;
    }
    aktifGeriAlZamanlayici = null;
  };

  const mantik = geriAlinabilirEylemYukleyici({
    oturum,
    eylem,
    hedef,
    baglamApi,
    sureMs,
    onBitti: arg => {
      temizle();
      if (arg?.sonuc?.ok === false && arg.sonuc.neden) {
        const hata = document.createElement('div');
        hata.className = 'baglam-bildirim';
        hata.textContent = arg.sonuc.neden;
        kok.append(hata);
        setTimeout(() => hata.remove(), 5000);
      }
      onBitti?.(arg);
    },
    onIptal: () => {
      temizle();
      onIptal?.();
    },
  });

  aktifGeriAlZamanlayici = mantik;

  bildirim.querySelector('.baglam-geri-al').onclick = e => {
    e.stopPropagation();
    mantik.iptal();
  };

  return mantik;
}

export function baglamYonetici(u, { toplamEl, isciToplamEl, bekciEl, yenile } = {}) {
  const baglamApi = u?.kopru?.baglam || (typeof window !== 'undefined' ? window.baglam : null);
  const veriHaritasi = new Map();
  let sonListe = [];
  let bekciVeri = null;

  // Bekçi durum satırı: bağlam boyutu · önbellek · son bekçi uyarısı (yalnız bekçi dosyası okunabildiyse).
  let sonBekciHtml = null, sonToplamHtml = null, sonIsciToplamHtml = null;
  function bekciCiz() {
    if (!bekciEl) return;
    const b = bekciDurumBilgi(sonListe, bekciVeri, { t });
    const html = b.bos ? '' : `<div class="bekci-durum" title="${esc(b.metin)}"><span>${esc(b.metin)}</span></div>`;
    if (sonBekciHtml !== html) { bekciEl.innerHTML = html; sonBekciHtml = html; }
  }
  function bekciYenile() {
    const api = u?.kopru?.bekciDurum;
    if (!bekciEl || !api) return;
    try { Promise.resolve(api()).then(d => { bekciVeri = d || null; bekciCiz(); }).catch(() => {}); } catch {}
  }
  if (bekciEl && u?.kopru?.bekciDurum) {
    bekciYenile();
    const sayac = setInterval(() => {
      if (!bekciEl.isConnected) clearInterval(sayac);
      else if (!globalThis.document?.hidden && !bekciEl.closest?.('[hidden]')) bekciYenile();
    }, 30000);
  }

  function verileriAyarla(liste) {
    sonListe = Array.isArray(liste) ? liste : [];
    veriHaritasi.clear();
    for (const item of sonListe) {
      if (item && item.oturum) {
        veriHaritasi.set(item.oturum, item);
      }
    }
    toplamCiz();
    bekciCiz();
    yenile?.();
  }

  function toplamCiz() {
    if (!sonListe.length) {
      if (toplamEl && sonToplamHtml !== '') { toplamEl.innerHTML = ''; sonToplamHtml = ''; }
      if (isciToplamEl && sonIsciToplamHtml !== '') { isciToplamEl.innerHTML = ''; sonIsciToplamHtml = ''; }
      return;
    }
    const info = baglamToplamBilgi(sonListe);
    const html = `<div class="baglam-toplam" title="${esc(info.metin)}"><span>${esc(info.metin)}</span></div>`;
    if (toplamEl && sonToplamHtml !== html) { toplamEl.innerHTML = html; sonToplamHtml = html; }
    const isciHtml = `<div class="is-baglam-toplam" title="${esc(info.metin)}"><span>${esc(info.metin)}</span></div>`;
    if (isciToplamEl && sonIsciToplamHtml !== isciHtml) { isciToplamEl.innerHTML = isciHtml; sonIsciToplamHtml = isciHtml; }
  }

  if (baglamApi?.liste) {
    try {
      const res = baglamApi.liste();
      if (res && typeof res.then === 'function') {
        res.then(verileriAyarla).catch(() => {});
      }
    } catch {}
  }
  if (baglamApi?.dinle) {
    try {
      baglamApi.dinle(verileriAyarla);
    } catch {}
  }

  function oturumBul(satir) {
    if (!satir) return null;
    if (satir.dataset.oturum) return satir.dataset.oturum;
    const ac = satir.querySelector('[data-ac]')?.dataset.ac;
    if (ac) return ac.startsWith('g:') ? ac.slice(2) : ac;
    if (satir.dataset.odSabit) return satir.dataset.odSabit;
    return null;
  }

  function uygula(kokEl) {
    if (!kokEl) return;
    const satirlar = kokEl.querySelectorAll('.o-sat');

    satirlar.forEach(satir => {
      const oturum = oturumBul(satir);
      if (!oturum) return;

      const kayit = veriHaritasi.get(oturum);
      const eskiCip = satir.querySelector('.baglam-kapsayici');

      if (!kayit) {
        eskiCip?.remove();
        satir.classList.remove('baglamli');
        return;
      }

      satir.classList.add('baglamli');
      const yeniHtml = baglamCipiHtml(kayit);
      if (eskiCip) {
        if (eskiCip.outerHTML === yeniHtml) return;
        eskiCip.outerHTML = yeniHtml;
      } else {
        // Satırın en sağına
        satir.insertAdjacentHTML('beforeend', yeniHtml);
      }

      const kapsayici = satir.querySelector(`.baglam-kapsayici[data-baglam-oturum="${CSS.escape(oturum)}"]`);
      if (kapsayici) {
        const cipDugme = kapsayici.querySelector('[data-baglam-ac]');
        if (cipDugme) {
          cipDugme.onclick = e => {
            e.stopPropagation();
            baglamMenusuAc({
              hedefEl: cipDugme,
              oturum,
              kayit,
              devirYok: !!veriHaritasi.get(oturum)?.devirYok,
              onEylem: (ot, ey, hedef) => {
                geriAlinabilirEylem({ oturum: ot, eylem: ey, hedef, baglamApi });
              },
            });
          };
        }
      }
    });
  }

  return {
    verileriAyarla,
    uygula,
    toplamCiz,
    veriHaritasi,
    sonListe: () => sonListe,
  };
}
