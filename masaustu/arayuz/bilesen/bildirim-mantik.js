// Bildirim merkezi saf mantigi: filtreleme, cihaz rozeti, eylem kararlari ve sayaclar.
// DOM bagimliligi yoktur; Node testlerinden dogrudan cagirilir.

export const FILTRELER = ['hepsi', 'okunmamis', 'onay', 'gorev', 'hata', 'uyari'];

export function filtreyeUyarMi(b, filtre = 'hepsi', cihaz = 'hepsi') {
  if (!b || typeof b !== 'object') return false;
  if (cihaz && cihaz !== 'hepsi') {
    if (b.cihaz !== cihaz && b.makine !== cihaz) return false;
  }
  if (filtre === 'okunmamis') return !b.okundu;
  if (filtre === 'onay') return b.tur === 'onay' && b.durum === 'bekliyor';
  if (filtre === 'gorev') return b.tur === 'gorev' || !!b.gorevId;
  if (filtre === 'hata') return b.tur === 'hata' || b.tur === 'bekci' || b.durum === 'reddedildi' || b.durum === 'hata';
  if (filtre === 'uyari') return b.tur === 'disk' || b.tur === 'uyari' || b.tur === 'guvenlik';
  return true;
}

export function bildirimleriSuz(liste, { filtre = 'hepsi', cihaz = 'hepsi' } = {}) {
  const dizi = Array.isArray(liste) ? liste : [];
  return dizi
    .filter(b => filtreyeUyarMi(b, filtre, cihaz))
    .slice()
    .sort((a, b) => {
      const aOnay = a.tur === 'onay' && a.durum === 'bekliyor' ? 1 : 0;
      const bOnay = b.tur === 'onay' && b.durum === 'bekliyor' ? 1 : 0;
      if (aOnay !== bOnay) return bOnay - aOnay;
      return (Number(b.guncel || b.olusma) || 0) - (Number(a.guncel || a.olusma) || 0);
    });
}

export function cihazRozetiMetni(b) {
  if (!b || typeof b !== 'object') return '?';
  const cihaz = String(b.cihaz || '').trim();
  const makine = String(b.makine || '').trim();
  if (cihaz && makine && makine.toLowerCase() !== cihaz.toLowerCase() && !cihaz.toLowerCase().startsWith(makine.toLowerCase())) {
    return `${cihaz} · ${makine}`;
  }
  return cihaz || makine || '?';
}

export function cihazSecenekleri(bildirimler = [], cihazlar = []) {
  const sayac = new Map();
  const ekle = ad => {
    const k = String(ad || '').trim();
    if (!k) return null;
    if (!sayac.has(k)) sayac.set(k, { ad: k, toplam: 0, okunmamis: 0, onay: 0 });
    return sayac.get(k);
  };
  for (const c of cihazlar || []) {
    if (c?.ad) ekle(c.ad);
  }
  for (const b of bildirimler || []) {
    const kayit = ekle(b?.cihaz || b?.makine);
    if (!kayit) continue;
    kayit.toplam += 1;
    if (!b.okundu) kayit.okunmamis += 1;
    if (b.tur === 'onay' && b.durum === 'bekliyor') kayit.onay += 1;
  }
  return [...sayac.values()].sort((a, b) => (b.onay - a.onay) || (b.okunmamis - a.okunmamis) || a.ad.localeCompare(b.ad));
}

export function bildirimEylemleri(b) {
  if (!b || typeof b !== 'object') {
    return { bekleyenOnay: false, onayla: false, baslatMi: false, hepIzin: false, reddet: false, oturumaGit: false, goreveGit: false, okunduYap: false };
  }
  const bekleyenOnay = b.tur === 'onay' && b.durum === 'bekliyor';
  const onayla = bekleyenOnay && !b.erisimId;
  const baslatMi = onayla && (!!b.gorevId || !!b.yerelOnay || !!b.yerelGelen);
  const hepIzin = onayla && !!b.izinId && !b.gorevId && !b.yerelSohbet;
  const reddet = bekleyenOnay;
  const oturumaGit = !!b.oturum && !String(b.oturum).startsWith('gorev-');
  const goreveGit = !!b.gorevId;
  const okunduYap = !b.okundu;
  return { bekleyenOnay, onayla, baslatMi, hepIzin, reddet, oturumaGit, goreveGit, okunduYap };
}

export function bildirimOzeti(bildirimler = []) {
  const dizi = Array.isArray(bildirimler) ? bildirimler : [];
  let okunmamis = 0;
  let bekleyenOnay = 0;
  for (const b of dizi) {
    if (!b) continue;
    if (!b.okundu) okunmamis += 1;
    if (b.tur === 'onay' && b.durum === 'bekliyor') bekleyenOnay += 1;
  }
  return { toplam: dizi.length, okunmamis, bekleyenOnay };
}
