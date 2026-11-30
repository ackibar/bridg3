// Açık sekmelerin saf mantığı (DOM yok; test/sekme-mantik.test.js). Sekme bir sohbetin kayıt anahtarıdır (claude oturum
// uuid'i, oturumu henüz yoksa süreç anahtarı "s3" ya da "gorev:<id>"); b: son bilinen başlık (sohbet listede yokken de
// sekmede ad görünsün). Sabit sekmeler hep baştadır; kapat / diğerlerini / sağdakileri kapat sabitlere dokunmaz.
// Durum: { sekmeler: [{ k, b, sabit }] }. Kayıt localStorage'da, kullanıcı başına (bolmeler.js deseni).

export const SEKME_ANAHTARI = 'bridg3.sekmeler';
export const AZAMI_SEKME = 40;
const AZAMI_UZUNLUK = 200;

const gecerli = k => typeof k === 'string' && k.length > 0 && k.length <= AZAMI_UZUNLUK;
const bul = (d, k) => d.sekmeler.findIndex(s => s.k === k);

// Tekrarsız, geçerli, sabitler önde (kendi aralarındaki sıra korunur), en çok AZAMI_SEKME (fazlası sondan, sabit olmayandan).
export function duzelt(d) {
  const gorulen = new Set(), l = [];
  for (const s of Array.isArray(d?.sekmeler) ? d.sekmeler : []) {
    if (!gecerli(s?.k) || gorulen.has(s.k)) continue;
    gorulen.add(s.k);
    l.push({ k: s.k, b: typeof s.b === 'string' ? s.b.slice(0, 120) : '', sabit: !!s.sabit });
  }
  const sekmeler = [...l.filter(s => s.sabit), ...l.filter(s => !s.sabit)];
  while (sekmeler.length > AZAMI_SEKME) {
    const j = sekmeler.findLastIndex(s => !s.sabit);
    sekmeler.splice(j >= 0 ? j : sekmeler.length - 1, 1);
  }
  return { sekmeler };
}

// Sekme ekler (varsa yerinde kalır, başlığı tazelenir). yanina: bu sekmenin sağına (VS Code'daki gibi etkin sekmenin yanı).
export function ekle(d, k, { b = '', yanina = null } = {}) {
  if (!gecerli(k)) return d;
  const i = bul(d, k);
  if (i >= 0) return b && d.sekmeler[i].b !== b ? duzelt({ sekmeler: d.sekmeler.map(s => (s.k === k ? { ...s, b } : s)) }) : d;
  const l = [...d.sekmeler];
  const j = yanina ? bul(d, yanina) : -1;
  l.splice(j >= 0 ? j + 1 : l.length, 0, { k, b, sabit: false });
  return duzelt({ sekmeler: l });
}

export const kapat = (d, k) => duzelt({ sekmeler: d.sekmeler.filter(s => s.k !== k) });
export const digerleriniKapat = (d, k) => duzelt({ sekmeler: d.sekmeler.filter(s => s.k === k || s.sabit) });
export function sagdakileriKapat(d, k) {
  const i = bul(d, k);
  return i < 0 ? d : duzelt({ sekmeler: d.sekmeler.filter((s, j) => j <= i || s.sabit) });
}
// Sabitlenen sekme sabitlerin sonuna, sabitlemesi kalkan sabit olmayanların başına geçer.
export function sabitle(d, k, acik) {
  const s = d.sekmeler.find(x => x.k === k);
  if (!s || s.sabit === !!acik) return d;
  const kalan = d.sekmeler.filter(x => x.k !== k), yeni = { ...s, sabit: !!acik };
  const sabitler = kalan.filter(x => x.sabit), digerleri = kalan.filter(x => !x.sabit);
  return duzelt({ sekmeler: [...sabitler, yeni, ...digerleri] }); // ikisi de sabit bölgenin sınırı
}
// Sürükle-bırak: k, hedefin önüne (sonra: arkasına). Sabit bölgeyi aşamaz (duzelt yeniden dizer).
export function tasi(d, k, hedef, sonra = false) {
  if (k === hedef) return d;
  const s = d.sekmeler.find(x => x.k === k);
  if (!s || bul(d, hedef) < 0) return d;
  const l = d.sekmeler.filter(x => x.k !== k);
  l.splice(l.findIndex(x => x.k === hedef) + (sonra ? 1 : 0), 0, s);
  return duzelt({ sekmeler: l });
}
// Anahtar değişti (yeni sohbet "s3" iken oturum kimliği geldi): yeri ve sabitliği korunur; yeni anahtar zaten varsa eskisi düşer.
export function yenidenAdlandir(d, eski, yeni) {
  if (eski === yeni || bul(d, eski) < 0 || !gecerli(yeni)) return d;
  if (bul(d, yeni) >= 0) return kapat(d, eski);
  return duzelt({ sekmeler: d.sekmeler.map(s => (s.k === eski ? { ...s, k: yeni } : s)) });
}
// Kapanan sekmenin yerine gösterilecek komşu: önce sağdaki, yoksa soldaki; haric (başka bölmelerde gösterilenler) atlanır.
export function komsu(d, k, haric = new Set()) {
  const i = bul(d, k);
  if (i < 0) return null;
  const uygun = j => d.sekmeler[j] && d.sekmeler[j].k !== k && !haric.has(d.sekmeler[j].k);
  for (let j = i + 1; j < d.sekmeler.length; j++) if (uygun(j)) return d.sekmeler[j].k;
  for (let j = i - 1; j >= 0; j--) if (uygun(j)) return d.sekmeler[j].k;
  return null;
}

export function sekmeleriOku(depo, anahtar = SEKME_ANAHTARI) {
  try { return duzelt(JSON.parse(depo.getItem(anahtar) || 'null')); } catch { return { sekmeler: [] }; }
}
export function sekmeleriYaz(depo, d, anahtar = SEKME_ANAHTARI) {
  const v = duzelt(d);
  try { depo.setItem(anahtar, JSON.stringify(v)); } catch {}
  return v;
}
