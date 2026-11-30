// Kaldığın işler listesinin saf mantığı (kaldigin-isler.js; testte doğrudan): hangi kayıt görünür, satırın durum etiketi,
// devam yanıtının ne yapılacağı ve arka plan yenilemesinin ne zaman duracağı. t: sözlük işlevi (dışarıdan verilir).

// Görünürken 5 dakikada bir tazelenir; sekme/pencere gizliyken hiç istek atılmaz.
export const YENILEME_MS = 5 * 60 * 1000;
export const CANLI_ESIK_MS = 30 * 1000;

export const gizliMi = belge => belge?.hidden === true;

// Gizliyken ya da canlı olay çok yeniyse ağ/disk turu yapılmaz.
export function yenilenmeliMi({ belge, sonCanli = 0, simdi = Date.now(), canliEsikMs = CANLI_ESIK_MS } = {}) {
  return !gizliMi(belge) && simdi - sonCanli >= canliEsikMs;
}

// Bu cihazdan yazılmış ve bu cihazda hâlâ açık olan kayıt listede gösterilmez (burada zaten oturum listesinde).
export const gorunurKayitlar = (liste = [], sinir = 6) => (Array.isArray(liste) ? liste : []).filter(k => k && k.oturum && !k.buCihazda).slice(0, sinir);

// Satırın durum etiketi: { metin, tur } ya da null. Öncelik: disk takılı değil > başka cihazda açık > Drive eşitleniyor.
export function durumEtiketi(k, t) {
  if (k?.disk?.etiket && k.diskTakili === false) return { metin: t('masaustu.kaldigin.disk_yok', { etiket: k.disk.etiket }), tur: 'uyari' };
  if (k?.baskaCihazda) return { metin: t('masaustu.kaldigin.baska_cihazda', { makine: k.baskaCihazda }), tur: 'bilgi' };
  if (k?.esitleniyor) return { metin: t('masaustu.kaldigin.esitleniyor'), tur: 'bilgi' };
  return null;
}

// kaldigin-is-devam yanıtına göre eylem: 'oturum-ac' | 'notla-baslat' | 'klasor-sor' | 'disk-bekle' | 'yok'.
export function devamEylemi(r) {
  if (r?.tur === 'tam') return 'oturum-ac';
  if (r?.tur === 'not') return 'notla-baslat';
  if (r?.durum === 'esleme-yok') return 'klasor-sor';
  if (r?.durum === 'disk-yok') return 'disk-bekle';
  return 'yok';
}

const klasorAdi = c => (c ? String(c).split(/[\\/]/).filter(Boolean).pop() : '');
export const altSatir = (k, once) => [k.makine || k.cihaz, klasorAdi(k.cwd), k.zaman ? once(k.zaman) : ''].filter(Boolean).join(' · ');
