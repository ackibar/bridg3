// Saatin muzik tuslariyla (MediaSession: Oynat = onayla, Ileri = reddet) bekleyen onaylari yanitlama.
// Yalniz Android uygulamasinda (window.bridg3Yerel.saatOnay*) etkinlesir; web'de sessizce devre disidir.

import { api, imzaliApi, ozetHex, idbOku, idbYaz, toast } from './depo.js';
import { t } from './dil/dil.js';
import { enEskiOnaySec, saatOnayOturumPlani, onayKarariUygula } from './saat-onay-mantik.js';

let ayarAcik = true;
let sonDurum = null;
let sonDurumZamani = 0;
let oturumAcik = false;
let aktifId = null;
let zamanlayici = null;
let yenileFn = null;
let isleniyor = false;
const yanitlananlar = new Set();

const etkinSimdi = () => (sonDurum?.simdi || sonDurumZamani || Date.now()) + (sonDurumZamani ? Math.max(0, Date.now() - sonDurumZamani) : 0);

function suz(durum) {
  if (!durum) return null;
  return {
    ...durum,
    izinler: (durum.izinler || []).filter(i => !yanitlananlar.has(`izin:${i.id}`)),
  };
}

function bildirimMetni(onay) {
  const taban = t('saat_onay.bildirim');
  const ozet = String(onay?.ozet || '').trim();
  return ozet ? `${ozet} · ${taban}` : taban;
}

function icGuncelle(yenidenBagla = false) {
  clearTimeout(zamanlayici);
  zamanlayici = null;
  const yer = window.bridg3Yerel;
  if (!yer?.saatOnayAc) return;

  const plan = saatOnayOturumPlani(suz(sonDurum), { acik: ayarAcik, simdi: etkinSimdi() });
  if (!plan.aktif) {
    if (oturumAcik || aktifId) {
      oturumAcik = false;
      aktifId = null;
      yer.saatOnayKapat?.().catch?.(() => {});
    }
    return;
  }

  // Acilan oturum ayni anda tek onaya baglidir: yalniz oturum ilk acildiginda ya da tus/zaman asimi sonrasi yeniden baglanir.
  if (!oturumAcik || yenidenBagla || !aktifId) {
    oturumAcik = true;
    aktifId = plan.onay.id;
    yer.saatOnayAc(bildirimMetni(plan.onay), plan.sureMs, plan.onay.id).catch?.(() => {});
  }
  zamanlayici = setTimeout(() => {
    oturumAcik = false;
    aktifId = null;
    icGuncelle(true);
  }, plan.sureMs + 50);
}

async function tusKarariIsle(karar, gelenId = null) {
  if (!ayarAcik || isleniyor || (karar !== 'onay' && karar !== 'red')) return;
  isleniyor = true;
  const bagliId = gelenId || aktifId;
  try {
    if (yenileFn) {
      try { await yenileFn(); } catch {}
    }
    const durum = suz(sonDurum);
    const simdi = etkinSimdi();
    const onay = enEskiOnaySec(durum, simdi);
    if (!onay) {
      oturumAcik = false;
      aktifId = null;
      window.bridg3Yerel?.saatOnayKapat?.().catch?.(() => {});
      return;
    }
    if (!bagliId || onay.id !== bagliId) {
      icGuncelle(true);
      return;
    }
    const uygulandi = await onayKarariUygula(onay, karar, {
      api,
      imzaliApi,
      ozetHex,
      bagliId,
      durum,
      simdi,
    });
    if (!uygulandi) {
      icGuncelle(true);
      return;
    }
    yanitlananlar.add(`izin:${onay.id}`);
    icGuncelle(true);
    toast(t(karar === 'onay' ? 'ortak.onaylandi' : 'ortak.reddedildi'));
    if (yenileFn) await yenileFn();
  } catch (e) {
    toast(e?.message || String(e));
    if (yenileFn) await yenileFn();
  } finally {
    isleniyor = false;
  }
}

export async function saatOnayAcikMi() {
  const deger = await idbOku('saatOnay');
  return deger !== false;
}

export async function saatOnayAyarla(acik, u) {
  ayarAcik = acik !== false;
  await idbYaz('saatOnay', ayarAcik);
  window.bridg3Yerel?.saatOnayAyar?.(ayarAcik, t('saat_onay.bildirim'))?.catch?.(() => {});
  if (u?.ben) {
    const tercih = { ...(u.ben.bildirim || {}), saat: ayarAcik };
    try {
      await api('POST', '/t/bildirim', { tercih });
      u.ben.bildirim = tercih;
    } catch {}
  }
  if (!ayarAcik) {
    oturumAcik = false;
    aktifId = null;
    clearTimeout(zamanlayici);
    zamanlayici = null;
    window.bridg3Yerel?.saatOnayKapat?.().catch?.(() => {});
  } else {
    icGuncelle();
  }
}

export function saatOnayGuncelle(durum) {
  sonDurum = durum || null;
  sonDurumZamani = Date.now();
  icGuncelle();
}

let dinleyiciKuruldu = false;
export async function saatOnayBaslat(u) {
  yenileFn = u?.yenile || null;
  const kayitli = await idbOku('saatOnay');
  if (kayitli == null && u?.ben?.bildirim && typeof u.ben.bildirim.saat === 'boolean') {
    ayarAcik = u.ben.bildirim.saat;
    await idbYaz('saatOnay', ayarAcik);
  } else {
    ayarAcik = kayitli !== false;
  }

  const yer = window.bridg3Yerel;
  if (!yer?.saatOnayAyar) return;
  yer.saatOnayAyar(ayarAcik, t('saat_onay.bildirim')).catch?.(() => {});

  if (!dinleyiciKuruldu) {
    dinleyiciKuruldu = true;
    yer.saatOnayDinle?.((karar, id) => { tusKarariIsle(karar, id); });
    yer.saatOnayBildirimDinle?.(e => {
      if (!aktifId && e?.id) {
        oturumAcik = true;
        aktifId = e.id;
      }
      if (yenileFn) yenileFn();
    });
  }

  const bekleyen = await yer.saatOnayBekleyen?.().catch?.(() => null);
  if (bekleyen) {
    const karar = typeof bekleyen === 'string' ? bekleyen : bekleyen.karar;
    const id = typeof bekleyen === 'object' ? bekleyen.id : null;
    await tusKarariIsle(karar, id);
  }
}
