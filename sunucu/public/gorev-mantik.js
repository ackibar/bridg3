// Görev listesi için DOM'suz sınıflandırma; sohbet ekranı ve birim testi kullanır.
export function gorevleriAyir(durum) {
  const cihazlar = new Set((durum?.cihazlar || []).map(c => c.ad));
  const gorevler = (durum?.gorevler || []).filter(g => !g.gizli);
  const gelen = gorevler.filter(g => g.durum === 'bekliyor' && cihazlar.has(g.kime));
  const takilan = gorevler.filter(g => g.takili && !gelen.includes(g));
  const giden = gorevler.filter(g => !gelen.includes(g) && !takilan.includes(g));
  const yeni = (a, b) => (b.guncel || 0) - (a.guncel || 0);
  return { giden: giden.sort(yeni), takilan: takilan.sort(yeni), gelen: gelen.sort(yeni) };
}

const ISCI_KAYNAKLARI = new Set(['havuz', 'rutin', 'isci', 'gorev']);
export function oturumIsciMi(o) {
  if (o?.kaynak === 'devir') return false;
  if (['ana', 'telefon', 'gecmis'].includes(o?.kaynak)) return false;
  if (ISCI_KAYNAKLARI.has(o?.kaynak)) return true;
  const metin = `${o?.baslik || ''} ${o?.son_mesaj || ''}`;
  return /\/cihaz-koprusu-wt\//.test(String(o?.cwd || '').replace(/\\/g, '/')) || /Bu bir git worktree'si|\u00c7ALI\u015eMA KLAS\u00d6R\u00dc|Bridg3 \/ Cihaz K\u00f6pr\u00fcs\u00fc g\u00f6revi/i.test(metin);
}
