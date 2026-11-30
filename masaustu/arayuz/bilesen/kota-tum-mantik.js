// Bağlam çipinin ipucu ve menüsündeki "tüm hesaplar" kota satırları (ana/kota-tum.js verisi). DOM bağımsız, saf.
// Satır başına bir hesap: haftalık yüzde, varsa 5 saatlik yüzde, sıfırlanma ve ölçümün yaşı. Bayat ölçüm (30 dk'dan eski)
// açıkça "eski" diye yazılır; haftası bitmiş ölçümün yüzdesi geçerli sayılmaz. Renk, eşik, uyarı yok.

export const KOTA_ESKI_MS = 30 * 60 * 1000;

const varsayilanT = (k, o) => (o ? `${k} ${JSON.stringify(o)}` : k);

// "12 dk", "3 sa", "4 gün" (zaman.* sözlük anahtarları).
export function kisaSure(ms, { t = varsayilanT } = {}) {
  const dk = Math.max(0, Math.round(ms / 60000));
  if (dk < 60) return t('zaman.dk', { n: Math.max(1, dk) });
  const sa = Math.floor(dk / 60);
  if (sa < 24) return t('zaman.sa', { n: sa });
  return t('zaman.gun', { n: Math.round(sa / 24) });
}

const gecerli = w => w && Number.isFinite(Number(w.yuzde)) && Number(w.zaman) > 0;

// Tek hesap satırı. s: { ad, yedi, bes, dolu } (pencere { yuzde, sifirlanma, zaman }).
export function kotaHesapSatiri(s, { t = varsayilanT, simdi = Date.now(), eskiMs = KOTA_ESKI_MS } = {}) {
  const ad = String(s?.ad || '');
  const w = s?.yedi;
  if (!gecerli(w)) return t('masaustu.baglam.tum_kota_yok', { ad });
  const once = kisaSure(simdi - Number(w.zaman), { t });
  if (w.sifirlanma && w.sifirlanma <= simdi) return t('masaustu.baglam.tum_kota_yenilendi', { ad, once });
  const n = Math.max(0, Math.min(100, Math.round(Number(w.yuzde))));
  const parcalar = [];
  const b = s.bes;
  if (gecerli(b) && simdi - Number(b.zaman) <= eskiMs && !(b.sifirlanma && b.sifirlanma <= simdi)) {
    parcalar.push(t('masaustu.baglam.tum_kota_bes', { n: Math.max(0, Math.min(100, Math.round(Number(b.yuzde)))) }));
  }
  if (w.sifirlanma > simdi) parcalar.push(t('masaustu.baglam.tum_kota_sifirlanir', { sure: kisaSure(w.sifirlanma - simdi, { t }) }));
  parcalar.push(t(simdi - Number(w.zaman) > eskiMs ? 'masaustu.baglam.tum_kota_eski' : 'masaustu.baglam.tum_kota_olculdu', { once }));
  return [t('masaustu.baglam.tum_kota_satir', { ad, n }), ...parcalar].join(' · ');
}

// Başlık + hesap satırları; hesap yoksa boş dizi.
export function tumKotaSatirlari(liste, { t = varsayilanT, simdi = Date.now() } = {}) {
  const l = Array.isArray(liste) ? liste.filter(s => s && s.ad) : [];
  if (!l.length) return [];
  return [t('masaustu.baglam.tum_kota_baslik'), ...l.map(s => kotaHesapSatiri(s, { t, simdi }))];
}
