// İstasyon özetinin saf kısmı (D1'siz, Worker'sız; istasyon.test.mjs doğrudan dener): Mac'ten gelen özetin süzgeci ve
// bildirim farkı. Uçlar ve kayıt: istasyon.js.

const kisalt = (s, n) => (s == null ? null : String(s).slice(0, n));

export const ISTASYONLAR = ['yayin', 'tezgah'];
export const HATALAR = ['anahtar', 'yetki', 'uc_yok', 'zaman', 'sunucu'];
const KANAL_TURLERI = ['instagram', 'facebook', 'youtube', 'tiktok', 'x', 'meta_reklam', 'diger'];
const KANAL_DURUMLARI = ['bagli', 'incelemede', 'yenilenmeli'];

const sayi = v => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  const r = Math.round(n * 100) / 100;
  return Number.isFinite(r) ? r : n;
};
const tamSayi = v => Math.min(1e7, Math.floor(sayi(v)));
const nesne = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// Tezgâh: stok, bu ayın satışı ve açık siparişler (masaustu/ana/istasyon-tezgah.js ozetSerit ile aynı alanlar).
function tezgahOzeti(o) {
  const s = nesne(o.stok), b = nesne(o.buAy), p = nesne(o.siparis);
  return {
    ay: /^\d{4}-\d{2}$/.test(o.ay) ? o.ay : null,
    stok: { toplam: tamSayi(s.toplam), satista: tamSayi(s.satista), tezgahta: tamSayi(s.tezgahta) },
    buAy: { satis: tamSayi(b.satis), yatan: sayi(b.yatan), kdvHaric: sayi(b.kdvHaric) },
    siparis: Object.fromEntries(['kargoBekliyor', 'kargoda', 'teslim', 'odeme', 'iade'].map(k => [k, tamSayi(p[k])])),
  };
}

// Yayın Merkezi: marka başına kanallar, reklam harcaması (bugün ve 30 gün) ve onay bekleyen gönderi sayısı.
function yayinOzeti(o) {
  const markalar = (Array.isArray(o.markalar) ? o.markalar : []).slice(0, 8).map(m => ({
    ad: kisalt(String(nesne(m).ad || ''), 40) || '?',
    kanallar: (Array.isArray(m?.kanallar) ? m.kanallar : []).slice(0, 10).map(k => ({
      tur: KANAL_TURLERI.includes(k?.tur) ? k.tur : 'diger',
      durum: KANAL_DURUMLARI.includes(k?.durum) ? k.durum : 'yenilenmeli',
    })),
  }));
  const harcama = (Array.isArray(o.harcama) ? o.harcama : []).slice(0, 4).filter(h => h && !h.hata).map(h => ({
    bugun: h.bugun == null ? null : sayi(h.bugun), otuz: sayi(h.otuz), aktif: tamSayi(h.aktif),
    para: /^[A-Z]{3}$/.test(h.para) ? h.para : null,
  }));
  return { markalar, harcama, onay: o.onay == null ? null : tamSayi(o.onay) };
}

// Saf: istasyonun gelen özeti süzülmüş haliyle; bilinmeyen istasyon ya da boş özet null.
export function ozetTemizle(ad, o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (ad === 'tezgah') return tezgahOzeti(o);
  if (ad === 'yayin') return yayinOzeti(o);
  return null;
}

// Saf: bildirilecek sayılar (önceki bildirime göre artış). Döner { bildir: [{ k, n }], bildirilen }.
export function bildirimFarki(ad, ozet, onceki = {}) {
  if (ad !== 'tezgah' || !ozet) return { bildir: [], bildirilen: onceki };
  const n = ozet.siparis?.kargoBekliyor;
  const eskiKargo = Math.max(0, Number(onceki?.kargo) || 0);
  return { bildir: n > eskiKargo ? [{ k: 'kargo', n }] : [], bildirilen: { kargo: n } };
}
