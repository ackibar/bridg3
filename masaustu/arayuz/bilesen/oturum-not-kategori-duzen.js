// Oturum notlari kategori penceresinin saf mantigi (DOM yok): arama suzgeci, kategori sayilari,
// alt konuya gore gruplama (tarihe gore yeniden eskiye) ve tembel cizim dilimlemesi.

import { katla, kelimeler, eslesir } from './oturum-listesi-duzen.js';

export const ILK_PARCA = 40;
export const EK_PARCA = 40;

const KAT_DIL = {
  'bridg3 / altyapi': 'masaustu.notlar.kat.bridg3',
  'video kurgu': 'masaustu.notlar.kat.video',
  'musteri ve icerik projeleri': 'masaustu.notlar.kat.musteri',
  'mobil/masaustu uygulamalar': 'masaustu.notlar.kat.uygulama',
  diger: 'masaustu.notlar.kat.diger',
};

// Ana ürün kategorisi ("<ürün> / site") ürün adı yazılmadan eşlenir: kendi kurulumu paketine ürün adı girmez.
export const kategoriDilAnahtari = kat => {
  const k = katla(kat);
  return KAT_DIL[k] || (/^[a-z0-9]+ \/ site$/.test(k) ? 'masaustu.notlar.kat.urun' : '');
};

export function notlariSuz(notlar = [], sorgu = '', icerik = new Map()) {
  const k = kelimeler(sorgu);
  if (!k.length) return notlar.map(n => ({ ...n, parca: '' }));
  const sonuc = [];
  for (const n of notlar) {
    const baslikta = eslesir(`${n.baslik || ''} ${n.alt_konu || ''} ${n.kategori || ''} ${n.cwd || ''}`, k);
    const ic = icerik.get(n.id);
    if (baslikta || ic) sonuc.push({ ...n, parca: !baslikta && ic?.parca ? ic.parca : '' });
  }
  return sonuc;
}

export function kategoriSayilari(kategoriler = [], notlar = []) {
  const sayilar = new Map(kategoriler.map(k => [k, 0]));
  for (const n of notlar) sayilar.set(n.kategori, (sayilar.get(n.kategori) || 0) + 1);
  return sayilar;
}

export function notlariGrupla(notlar = [], kategori = '') {
  const harita = new Map();
  for (const n of notlar) {
    if (n.kategori !== kategori) continue;
    const alt = n.alt_konu || '';
    if (!harita.has(alt)) harita.set(alt, []);
    harita.get(alt).push(n);
  }
  const gruplar = [];
  for (const [alt_konu, l] of harita.entries()) {
    l.sort((a, b) => (Number(b.guncel) || 0) - (Number(a.guncel) || 0) || String(a.baslik || '').localeCompare(String(b.baslik || '')));
    gruplar.push({ alt_konu, toplam: l.length, enYeni: Number(l[0]?.guncel) || 0, notlar: l });
  }
  return gruplar.sort((a, b) => b.enYeni - a.enYeni || b.toplam - a.toplam);
}

export function dilimliGruplar(gruplar = [], sinir = ILK_PARCA) {
  const tavan = Math.max(1, Number(sinir) || ILK_PARCA);
  let kalan = tavan, toplam = 0, gosterilen = 0;
  const kesilen = [];
  for (const g of gruplar) {
    toplam += g.notlar.length;
    if (kalan <= 0) continue;
    const parca = g.notlar.slice(0, kalan);
    kesilen.push({ ...g, notlar: parca });
    gosterilen += parca.length;
    kalan -= parca.length;
  }
  return { gruplar: kesilen, gosterilen, toplam };
}

export function altKonuSecenekleri(altKonular = {}, notlar = [], kategori = '') {
  const gorulen = new Set(), liste = [];
  const ekle = s => { const v = String(s || '').trim(); if (v && !gorulen.has(v)) { gorulen.add(v); liste.push(v); } };
  for (const s of altKonular?.[kategori] || []) ekle(s);
  for (const n of notlar) if (n.kategori === kategori) ekle(n.alt_konu);
  return liste;
}
