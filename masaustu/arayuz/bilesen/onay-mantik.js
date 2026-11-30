// Bekleyen görev başlatma onayları listesinin saf modeli (ana/onay-izleyici.js'in verdiği satırlar → ekran satırları) ve canlı durum deposu.
// DOM'a ve '/ortak' içe aktarmalarına bağlı değildir: node ile test edilir (test/onay-liste.test.js).

export const METIN_AZAMI = 300; // kart özetiyle aynı: görev metninin ilk 300 karakteri
const YOKLAMA_MS = 60 * 1000; // olay kaçarsa (kilit, pencere gizliyken) liste bu aralıkla yeniden okunur

// veri: { simdi?, liste: [{ id, kimden, kime, baslik, metin, zaman }] } (ya da doğrudan liste). Eskiden yeniye; bozuk satır atılır.
// bekleyenMs: istek kuyruğa girdiğinden beri geçen süre (saat sapması eksiye düşürmez).
export function onaySatirlari(veri, simdi = Date.now()) {
  const liste = Array.isArray(veri) ? veri : veri?.liste;
  if (!Array.isArray(liste)) return [];
  return liste
    .filter(k => k && typeof k.id === 'string' && k.id)
    .map(k => ({
      id: k.id, kimden: String(k.kimden ?? ''), kime: String(k.kime ?? ''), baslik: String(k.baslik ?? ''),
      metin: String(k.metin ?? '').slice(0, METIN_AZAMI),
      zaman: Number.isFinite(k.zaman) ? k.zaman : simdi,
      bekleyenMs: Number.isFinite(k.zaman) ? Math.max(0, simdi - k.zaman) : 0,
    }))
    .sort((a, b) => a.zaman - b.zaman);
}

export const onaySayisi = (veri, simdi) => onaySatirlari(veri, simdi).length;

// Pencere başına tek depo: ilk abonede listeyi okur, 'onaylar' olayını ve yoklamayı dinler; aboneler her değişimde (satırlar, simdi) alır.
// kopru: { onayListe(), onOnaylar(fn) → birak }. Abone yoksa dinleme durur.
export function onayDeposu(kopru, { aralik = setInterval, aralikSil = clearInterval, gorunur = () => true } = {}) {
  const aboneler = new Set();
  let satirlar = [], birak = null, zaman = null;
  const al = veri => {
    satirlar = onaySatirlari(veri, veri?.simdi);
    for (const f of [...aboneler]) { try { f(satirlar, veri?.simdi ?? Date.now()); } catch {} }
  };
  const oku = async () => { try { al(await kopru.onayListe()); } catch {} };
  return {
    son: () => satirlar,
    oku,
    abone(fn) {
      aboneler.add(fn);
      if (aboneler.size === 1) {
        birak = kopru.onOnaylar?.(al) || null;
        zaman = aralik(() => { if (gorunur()) oku(); }, YOKLAMA_MS);
        zaman?.unref?.();
        oku();
      } else fn(satirlar, Date.now());
      return () => {
        aboneler.delete(fn);
        if (aboneler.size) return;
        try { birak?.(); } catch {}
        birak = null;
        aralikSil(zaman);
        zaman = null;
      };
    },
  };
}

const depolar = new WeakMap();
// Aynı kopru için tek depo (sol paneldeki rozet ile İşçiler ekranı aynı veriyi paylaşır).
export function ortakOnayDeposu(kopru) {
  if (!depolar.has(kopru)) depolar.set(kopru, onayDeposu(kopru, { gorunur: () => typeof document === 'undefined' || !document.hidden }));
  return depolar.get(kopru);
}
