// Bağlam göstergesi ve sol oturum paneli saf mantığı: token biçimlendirme, bağlam çipi (token tasarrufu 1. aşama: sessiz ve
// renksiz; bağlam büyüklüğü "142 bin" + hesabın haftalık kota yüzdesi, ayrıntı ipucunda), önbellek noktası yardımcıları,
// panel genişlik sınırları (180..480 px, varsayılan 250 px, ≤220 px dar kip) ve ⌘\ / Ctrl+\ kısayolu.
// DOM bağımsızdır; masaustu/test/baglam-cipi.test.js ile doğrudan test edilir.

import { tumKotaSatirlari } from './kota-tum-mantik.js';

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const PANEL_MIN_GENISLIK = 180;
export const PANEL_MAX_GENISLIK = 480;
export const PANEL_VARSAYILAN_GENISLIK = 250;
export const PANEL_DAR_ESIK = 220;
export const PANEL_DEPO_ANAHTARI = 'bridg3.oturumPaneli';
export const PANEL_GENISLIK_ANAHTARI = 'bridg3.oturumPanelGenislik';

function varsayilanT(k, o) {
  if (o?.dk) return `${k} (${o.dk}dk)`;
  if (o?.adet != null) return `${o.adet} · ${o.boyut ?? '0'}`;
  return k;
}

export function tokenBicimlendir(token) {
  const tNum = Number(token) || 0;
  if (tNum >= 1_000_000) {
    const m = (tNum / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return `${m}m`;
  }
  if (tNum >= 1000) {
    return `${Math.round(tNum / 1000)}k`;
  }
  return String(tNum);
}

export function baglamRenk(token, esik = {}) {
  const tNum = Number(token) || 0;
  const sari = esik.sari ?? 150000;
  const kirmizi = esik.kirmizi ?? 250000;
  // Sözleşme: <75k koyu-yesil, <150k acik-yesil, <250k sari, <400k turuncu, üstü kirmizi.
  const koyuYesil = Math.round(sari / 2);
  const turuncu = Math.round(kirmizi * 1.6);
  if (tNum < koyuYesil) return 'koyu-yesil';
  if (tNum < sari) return 'acik-yesil';
  if (tNum < kirmizi) return 'sari';
  if (tNum < turuncu) return 'turuncu';
  return 'kirmizi';
}

export function onbellekSinifi(onbellek) {
  if (onbellek === 'bitti') return 'bitti ici-bos';
  if (onbellek === 'bitiyor') return 'bitiyor turuncu';
  if (onbellek === 'sicak') return 'sicak dolu';
  return '';
}

export function onbellekIpucu(onbellek, kalanDk, { t = varsayilanT } = {}) {
  if (!onbellek) return '';
  const dk = kalanDk != null && kalanDk !== '' ? Number(kalanDk) : null;
  const dkDeger = Number.isFinite(dk) ? String(dk) : '';
  if (onbellek === 'sicak') return t('masaustu.baglam.onbellek_sicak', { dk: dkDeger });
  if (onbellek === 'bitiyor') return t('masaustu.baglam.onbellek_bitiyor', { dk: dkDeger });
  if (onbellek === 'bitti') return t('masaustu.baglam.onbellek_bitti');
  return '';
}

// Token tasarrufu 1. aşama: çip menüsünde elle eylem (Özetle /compact, yönetici devri) gösterilmez; 3. aşamada açılacak.
export const ELLE_EYLEMLER_GIZLI = true;

// Bağlam büyüklüğü okunur biçimde: "850", "142 bin", "1.2 milyon" (sözlükten).
export function baglamBoyutMetni(token, { t = varsayilanT } = {}) {
  const n = Math.max(0, Number(token) || 0);
  if (n >= 1_000_000) return t('masaustu.baglam.boyut_milyon', { n: (n / 1_000_000).toFixed(1).replace(/\.0$/, '') });
  if (n >= 1000) return t('masaustu.baglam.boyut_bin', { n: Math.round(n / 1000) });
  return String(n);
}

// Ölçümün ne kadar önce alındığı ("az önce", "12 dk önce", "3 sa önce", "2 gün önce").
export function onceMetni(an, { t = varsayilanT, simdi = Date.now() } = {}) {
  const dk = Math.max(0, Math.floor((simdi - Number(an)) / 60000));
  if (dk < 1) return t('masaustu.bekci.once_simdi');
  if (dk < 60) return t('masaustu.bekci.once_dk', { n: dk });
  if (dk < 2880) return t('masaustu.bekci.once_sa', { n: Math.floor(dk / 60) });
  return t('masaustu.bekci.once_gun', { n: Math.floor(dk / 1440) });
}

// Haftalık kota (ana/baglam-kota.js: { yuzde, okunma, eski, yenilendi }) → { cip: "%13" | "", ipucu }. Yenilenmiş haftanın
// eski yüzdesi çipte gösterilmez; bayat ölçüm çipte kalır, ipucu ne zamandan kaldığını söyler. Eşik ya da renk yok.
export function kotaBilgi(kota, { t = varsayilanT, simdi = Date.now() } = {}) {
  const n = Number(kota?.yuzde);
  if (!kota || !Number.isFinite(n) || !(Number(kota.okunma) > 0)) return { cip: '', ipucu: t('masaustu.baglam.ipucu_kota_yok') };
  const once = onceMetni(kota.okunma, { t, simdi });
  if (kota.yenilendi) return { cip: '', ipucu: t('masaustu.baglam.ipucu_kota_yenilendi', { n, once }) };
  return { cip: t('masaustu.baglam.kota_cip', { n }), ipucu: t(kota.eski ? 'masaustu.baglam.ipucu_kota_eski' : 'masaustu.baglam.ipucu_kota', { n, once }) };
}

// Çipin ipucu ve menüsünün satırları: bağlam, bu hesabın haftalık kotası, önbellek, sonra tüm hesapların kotası.
export function baglamSatirlari(kayit, { t = varsayilanT, simdi = Date.now() } = {}) {
  if (!kayit || kayit.token == null) return [];
  const satirlar = [t('masaustu.baglam.ipucu_baglam', { boyut: baglamBoyutMetni(kayit.token, { t }) }), kotaBilgi(kayit.kota, { t, simdi }).ipucu];
  const ob = onbellekIpucu(kayit.onbellek, kayit.kalanDk, { t });
  if (ob) satirlar.push(ob);
  satirlar.push(...tumKotaSatirlari(kayit.tumKota, { t, simdi })); // tüm Claude hesaplarının kotası (ana/kota-tum.js)
  return satirlar;
}

export function baglamBaslikMetni(kayit, { t = varsayilanT } = {}) {
  if (!kayit || kayit.token == null) return '';
  const tokenMetin = tokenBicimlendir(kayit.token);
  const obMetin = onbellekIpucu(kayit.onbellek, kayit.kalanDk, { t });
  return obMetin ? `${tokenMetin} · ${obMetin}` : tokenMetin;
}

export function onbellekHtml(onbellek, kalanDk, { t = varsayilanT, escapeFn = esc } = {}) {
  const sinif = onbellekSinifi(onbellek);
  if (!sinif) return '';
  const dk = kalanDk != null && kalanDk !== '' ? Number(kalanDk) : null;
  const dkMetin = dk != null && Number.isFinite(dk) && (onbellek === 'sicak' || onbellek === 'bitiyor') ? `${dk}dk` : '';
  const ipucu = onbellekIpucu(onbellek, kalanDk, { t });
  const baslikAttr = ipucu ? ` title="${escapeFn(ipucu)}" aria-label="${escapeFn(ipucu)}"` : ' aria-hidden="true"';
  const dkHtml = dkMetin ? `<span class="baglam-dk">${escapeFn(dkMetin)}</span>` : '';
  return `<span class="baglam-onbellek ${sinif}"${baslikAttr}><span class="baglam-nokta ${sinif}"></span>${dkHtml}</span>`;
}

// Çip: bağlam büyüklüğüne göre renk (kayit.renk, yoksa baglamRenk) ve "142 bin"; haftalık kota yüzdesi çipte yok (kullanıcı kararı, 27 Eki), yalnız ipucunda.
export function baglamCipiHtml(kayit, { t = varsayilanT, escapeFn = esc, simdi = Date.now() } = {}) {
  if (!kayit || kayit.token == null) return '';
  const ipucu = baglamSatirlari(kayit, { t, simdi }).join('\n');
  const sayiHtml = `<span class="baglam-sayi">${escapeFn(baglamBoyutMetni(kayit.token, { t }))}</span>`;
  return `<div class="baglam-kapsayici" data-baglam-oturum="${escapeFn(kayit.oturum)}"><button type="button" class="baglam-cip ${escapeFn(kayit.renk || baglamRenk(kayit.token))}" data-baglam-ac="${escapeFn(kayit.oturum)}" data-baglam-baslik="${escapeFn(ipucu)}" title="${escapeFn(ipucu)}" aria-label="${escapeFn(ipucu)}">${sayiHtml}</button></div>`;
}

// Menü: bilgi satırları; elle eylemler ELLE_EYLEMLER_GIZLI iken yok. kayit yerine metin verilirse tek başlık satırı.
export function baglamMenuHtml(kayit, { t = varsayilanT, escapeFn = esc, simdi = Date.now(), eylemler = !ELLE_EYLEMLER_GIZLI } = {}) {
  const satirlar = typeof kayit === 'string' ? (kayit ? [kayit] : []) : baglamSatirlari(kayit, { t, simdi });
  const bilgi = satirlar.map((x, i) => `<div class="${i ? 'baglam-menu-bilgi' : 'baglam-menu-baslik'}">${escapeFn(x)}</div>`).join('');
  if (!eylemler) return bilgi;
  return `${bilgi}<button type="button" class="baglam-menu-oge" data-eylem="compact"><b>${escapeFn(t('masaustu.baglam.ozetle'))}</b><span>${escapeFn(t('masaustu.baglam.ozetle_aciklama'))}</span></button>`;
}

export function panelGenislikSinirla(genislik, { min = PANEL_MIN_GENISLIK, max = PANEL_MAX_GENISLIK, varsayilan = PANEL_VARSAYILAN_GENISLIK } = {}) {
  if (genislik === null || genislik === undefined || genislik === '') return varsayilan;
  const n = Number(genislik);
  if (!Number.isFinite(n)) return varsayilan;
  return Math.round(Math.min(max, Math.max(min, n)));
}

export function panelDarMi(genislik, darEsik = PANEL_DAR_ESIK) {
  return panelGenislikSinirla(genislik) <= darEsik;
}

export function panelKisayoluMu(olay, platform = 'darwin') {
  if (!olay || olay.altKey || olay.shiftKey) return false;
  const mod = platform === 'darwin' ? (!!olay.metaKey && !olay.ctrlKey) : (!!olay.ctrlKey && !olay.metaKey);
  if (!mod) return false;
  return olay.key === '\\' || olay.code === 'Backslash';
}

export function panelDurumOku({ ayar = {}, depo = null } = {}) {
  let hamGenislik = ayar?.oturumPanelGenislik;
  if (hamGenislik === undefined || hamGenislik === null) {
    try { hamGenislik = depo?.getItem?.(PANEL_GENISLIK_ANAHTARI); } catch {}
  }
  const genislik = panelGenislikSinirla(hamGenislik);

  let acik = typeof ayar?.oturumPanelAcik === 'boolean' ? ayar.oturumPanelAcik : null;
  if (acik === null) {
    try {
      const d = depo?.getItem?.(PANEL_DEPO_ANAHTARI);
      if (d === 'kapali') acik = false;
      else if (d === 'acik') acik = true;
    } catch {}
  }
  if (acik === null) acik = true;

  return { genislik, acik, dar: panelDarMi(genislik) };
}

export function panelDurumYaz(durum = {}, { ayar = null, ayarYaz = null, depo = null } = {}) {
  const mevcut = panelDurumOku({ ayar, depo });
  const genislik = durum.genislik !== undefined ? panelGenislikSinirla(durum.genislik) : mevcut.genislik;
  const acik = typeof durum.acik === 'boolean' ? durum.acik : mevcut.acik;

  if (ayar && typeof ayar === 'object') {
    ayar.oturumPanelGenislik = genislik;
    ayar.oturumPanelAcik = acik;
  }
  if (depo?.setItem) {
    try {
      depo.setItem(PANEL_GENISLIK_ANAHTARI, String(genislik));
      depo.setItem(PANEL_DEPO_ANAHTARI, acik ? 'acik' : 'kapali');
    } catch {}
  }
  if (typeof ayarYaz === 'function') {
    try {
      const yama = {};
      if (durum.genislik !== undefined) yama.oturumPanelGenislik = genislik;
      if (typeof durum.acik === 'boolean') yama.oturumPanelAcik = acik;
      if (Object.keys(yama).length) Promise.resolve(ayarYaz(yama)).catch(() => {});
    } catch {}
  }
  return { genislik, acik, dar: panelDarMi(genislik) };
}

export function baglamToplamBilgi(liste, { t = varsayilanT } = {}) {
  const dizi = Array.isArray(liste) ? liste : [];
  const adet = dizi.length;
  let enBuyuk = 0;
  for (const k of dizi) {
    const tNum = Number(k?.token) || 0;
    if (tNum > enBuyuk) enBuyuk = tNum;
  }
  const boyut = tokenBicimlendir(enBuyuk);
  const metin = t('masaustu.baglam.toplam', { adet, boyut });
  return { adet, enBuyuk, boyut, metin };
}

// Bekçi durum satırı: en büyük oturumun bağlam boyutu ve önbellek durumu (sıcak / bitiyor / bitti) + bekçinin son uyarısı
// (ana/bekci-durum.js; bekçinin yazdığı dosyalardan). bekci: { sonUyari: { tur, t } | null } | null.
export function bekciDurumBilgi(liste, bekci, { t = varsayilanT, simdi = Date.now() } = {}) {
  const dizi = Array.isArray(liste) ? liste : [];
  const k = dizi.reduce((en, x) => ((Number(x?.token) || 0) > (Number(en?.token) || 0) ? x : en), null);
  const parcalar = [];
  if (k) {
    parcalar.push(t('masaustu.bekci.baglam', { boyut: tokenBicimlendir(k.token) }));
    const ob = onbellekIpucu(k.onbellek, k.kalanDk, { t });
    if (ob) parcalar.push(ob);
  }
  const u = bekci?.sonUyari;
  if (u && Number.isFinite(u.t)) {
    const dk = Math.max(0, Math.floor((simdi - u.t) / 60000));
    const once = dk < 1 ? t('masaustu.bekci.once_simdi')
      : dk < 60 ? t('masaustu.bekci.once_dk', { n: dk })
        : dk < 2880 ? t('masaustu.bekci.once_sa', { n: Math.floor(dk / 60) })
          : t('masaustu.bekci.once_gun', { n: Math.floor(dk / 1440) });
    const tur = ['yazma', 'gorsel', 'sessiz', 'soguk'].includes(u.tur) ? u.tur : 'diger';
    parcalar.push(t('masaustu.bekci.son', { ne: t(`masaustu.bekci.tur_${tur}`), once }));
  } else if (bekci) {
    parcalar.push(t('masaustu.bekci.son_yok'));
  }
  return { metin: parcalar.join(' · '), bos: parcalar.length === 0 };
}

export function geriAlinabilirEylem({ oturum, eylem, hedef, baglamApi, sureMs = 3000, onBitti, onIptal }) {
  let iptalEdildi = false;
  const zamanlayici = setTimeout(async () => {
    if (!iptalEdildi && baglamApi?.eylem) {
      try {
        const sonuc = await baglamApi.eylem(hedef ? { oturum, eylem, hedef } : { oturum, eylem });
        onBitti?.({ oturum, eylem, sonuc });
      } catch (err) {
        if (typeof console !== 'undefined') console.error('baglam:eylem hata:', err);
      }
    }
  }, sureMs);

  return {
    iptal() {
      iptalEdildi = true;
      clearTimeout(zamanlayici);
      onIptal?.();
    },
  };
}

export function baglamYoneticiMantik({ baglamApi, esik, yenile, toplamGuncelle } = {}) {
  const veriHaritasi = new Map();
  let sonListe = [];

  function verileriAyarla(liste) {
    sonListe = Array.isArray(liste) ? liste : [];
    veriHaritasi.clear();
    for (const item of sonListe) {
      if (item && item.oturum) {
        veriHaritasi.set(item.oturum, item);
      }
    }
    toplamGuncelle?.(baglamToplamBilgi(sonListe));
    yenile?.();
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

  return {
    verileriAyarla,
    veriHaritasi,
    sonListe: () => sonListe,
    toplamBilgi: () => baglamToplamBilgi(sonListe),
  };
}
