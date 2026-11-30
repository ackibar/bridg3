// Görev listesi ve makine durumunun saf mantığı (DOM yok; test/gorev-mantik.test.js). Arayüz: gorev-grubu.js (Sohbet
// listesindeki "Görevler" grubu) ve diger-menu.js (makineler satırı). Veri: kopru.ozet() (ana/veri.js).

const BITEN_SAYISI = 4;

// ozet.gorevler → { etkin, biten, takili }. Başkasının bu makineden gönderdiği görev (gizli) listeye girmez; bu makineye
// gelen, onay bekleyen görev ayrı kartta (gelen-gorev.js). etkin: çalışan, bekleyen, takılan (bekleyen önce, sonra
// en yeni); biten: son BITEN_SAYISI kayıt.
export function gorevleriAyir(ozet) {
  const hepsi = (ozet?.gorevler || []).filter(g => !g.gizli && !(g.durum === 'bekliyor' && g.kime === ozet.cihaz));
  const etkin = hepsi.filter(g => g.durum === 'basladi' || g.durum === 'bekliyor' || g.takili)
    .sort((a, b) => (b.durum === 'bekliyor') - (a.durum === 'bekliyor') || b.guncel - a.guncel);
  const biten = hepsi.filter(g => !etkin.includes(g)).slice(0, BITEN_SAYISI);
  return { etkin, biten, takili: etkin.filter(g => g.takili).length };
}

// ozet.cihazlar → makineler: aynı makinedeki yuvalar tek kayıt (üzerinde hangi hesaplar açık).
export function makineleriTopla(cihazlar) {
  const makineler = new Map();
  for (const c of cihazlar || []) {
    const m = c.makine || c.ad, g = makineler.get(m) || { ad: m, hesaplar: [], acik: false, ben: false, son: 0, platform: c.platform };
    if (c.cevrimici && !g.hesaplar.includes(c.hesap)) g.hesaplar.push(c.hesap);
    g.acik ||= !!c.cevrimici; g.ben ||= !!c.ben; g.son = Math.max(g.son, c.son || 0);
    makineler.set(m, g);
  }
  return [...makineler.values()];
}
