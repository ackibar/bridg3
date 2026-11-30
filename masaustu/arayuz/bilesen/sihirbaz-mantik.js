// İlk kurulum sihirbazının saf mantığı (bilesen/sihirbaz.js çizer; testler doğrudan içe aktarır, bağımlılık yok).

export const ADIMLAR = Object.freeze(['basla', 'depolama', 'modeller', 'roller', 'telefon', 'bilgi']);
export const SABLONLAR = Object.freeze(['tek-claude', 'claude-ucretsiz']);
const UCRETSIZ = ['opencode', 'openrouter'];

export const sonraki = adim => ADIMLAR[Math.min(ADIMLAR.length - 1, ADIMLAR.indexOf(adim) + 1)] || ADIMLAR[0];
export const onceki = adim => ADIMLAR[Math.max(0, ADIMLAR.indexOf(adim) - 1)] || ADIMLAR[0];
// Üstteki "Adım 2 / 5" sayacı: Başla adımı sayılmaz.
export const adimNo = adim => Math.max(0, ADIMLAR.indexOf(adim));
export const ADIM_SAYISI = ADIMLAR.length - 1;

// Depolama: önceden seçilmiş varsa o, yoksa bulunanların ilki, hiçbiri yoksa null (kullanıcı klasör seçer).
export function varsayilanDepolama(liste) {
  const s = liste?.secili;
  if (s?.tur) return { tur: s.tur, kok: s.yol || null };
  const b = (liste?.bulunan || [])[0];
  return b ? { tur: b.tur, kok: b.kok || null } : null;
}

// Modeller: bulunanlar işaretli gelir.
export const varsayilanSecim = modeller => (modeller || []).filter(m => m.bulundu).map(m => m.saglayici);

export function sablonOner(secili = []) {
  const s = new Set(secili);
  return s.has('claude') && UCRETSIZ.some(x => s.has(x)) ? 'claude-ucretsiz' : 'tek-claude';
}

// Adımda "Devam" açık mı. d: { depolama, secili }.
export function devamOlurMu(adim, d = {}) {
  if (adim === 'depolama') return !!d.depolama?.tur;
  if (adim === 'modeller') return (d.secili || []).includes('claude');
  return true;
}

// Model satırının alt yazısı için sözlük anahtarı (masaustu.sihirbaz.model.*).
export function modelDurumAnahtari(m) {
  if (!m?.bulundu) return 'masaustu.sihirbaz.model.yok';
  if (m.giris === false) return 'masaustu.sihirbaz.model.giris_gerek';
  if (m.ucretsiz) return 'masaustu.sihirbaz.model.ucretsiz';
  return m.giris === true ? 'masaustu.sihirbaz.model.hazir' : 'masaustu.sihirbaz.model.bulundu';
}
