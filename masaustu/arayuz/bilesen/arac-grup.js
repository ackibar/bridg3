// Araç grubu özeti (saf işlev, testli): [{ ad, durum: 'bekliyor'|'bitti'|'hata' }] →
// { adim: 8, sayim: "Bash 4, Edit 4", suren, hata }. Metni sohbet.js sözlükle kurar ("8 adım · Bash 4, Edit 4").
export function grupOzeti(adimlar) {
  const say = new Map();
  for (const a of adimlar) say.set(a.ad, (say.get(a.ad) || 0) + 1);
  return {
    adim: adimlar.length,
    sayim: [...say].map(([ad, s]) => `${ad} ${s}`).join(', '),
    suren: adimlar.some(a => a.durum === 'bekliyor'),
    hata: adimlar.filter(a => a.durum === 'hata').length,
  };
}
