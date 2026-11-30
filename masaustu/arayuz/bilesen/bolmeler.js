// Sohbet bölmeleri düzen ve durum hesabı (saf modül, testli).
// En çok 4 bölme: 1 tam genişlik, 2 yan yana, 3 üstte iki + altta tam genişlik, 4 ise 2x2 ızgara.
// Sıra: önce yana (2), sonra alt satır (3 tam genişlik, 4 iki sütun).

export const AZAMI_BOLME = 4;
export const DEPO_ANAHTARI = 'bridg3.sohbet.bolmeler';

const DUZEN_ADI = { 1: 'tek', 2: 'yan', 3: 'uc', 4: 'dort' };

export function izgaraTanimi(adet) {
  const n = Math.max(1, Math.min(AZAMI_BOLME, Math.trunc(Number(adet) || 1)));
  const sutun = n === 1 ? 1 : 2;
  const satir = n <= 2 ? 1 : 2;
  const altTam = n === 3;
  const sablonSutun = sutun === 1 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))';
  const sablonSatir = satir === 1 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))';
  const hucreler = Array.from({ length: n }, (_, i) => ({
    satir: i < 2 ? 1 : 2,
    sutun: i % 2 === 0 ? 1 : 2,
    sutunSpan: altTam && i === 2 ? 2 : 1,
  }));
  return { adet: n, duzen: DUZEN_ADI[n], sutun, satir, altTam, sablonSutun, sablonSatir, hucreler };
}

function anahtarTemizle(x) {
  const s = typeof x === 'string' ? x.trim() : typeof x?.anahtar === 'string' ? x.anahtar.trim() : '';
  return s && s.length <= 128 ? s : null;
}

export function durumKur(girdi = {}) {
  const ham = Array.isArray(girdi?.bolmeler) && girdi.bolmeler.length ? girdi.bolmeler.slice(0, AZAMI_BOLME) : [null];
  const bolmeler = ham.map(anahtarTemizle);
  const e = Number(girdi?.etkin);
  const etkin = Number.isInteger(e) ? Math.max(0, Math.min(bolmeler.length - 1, e)) : 0;
  const { duzen } = izgaraTanimi(bolmeler.length);
  return { surum: 1, duzen, etkin, bolmeler };
}

export function bolmeEkle(durum, anahtar = null) {
  const d = durumKur(durum);
  if (d.bolmeler.length >= AZAMI_BOLME) return { ...d, eklendi: false };
  const bolmeler = [...d.bolmeler, anahtarTemizle(anahtar)];
  return { ...durumKur({ bolmeler, etkin: bolmeler.length - 1 }), eklendi: true };
}

export function bolmeKapat(durum, indeks) {
  const d = durumKur(durum);
  const i = indeks === undefined ? d.etkin : Number(indeks);
  if (!Number.isInteger(i) || i < 0 || i >= d.bolmeler.length) return d;
  if (d.bolmeler.length === 1) return durumKur({ bolmeler: [null], etkin: 0 });
  const bolmeler = d.bolmeler.filter((_, idx) => idx !== i);
  const etkin = i < d.etkin ? d.etkin - 1 : Math.min(d.etkin, bolmeler.length - 1);
  return durumKur({ bolmeler, etkin });
}

export function bolmeSec(durum, indeks) {
  const d = durumKur(durum);
  const i = Number(indeks);
  if (!Number.isInteger(i) || i < 0 || i >= d.bolmeler.length) return d;
  return durumKur({ ...d, etkin: i });
}

export function bolmeAnahtariYaz(durum, indeks, anahtar) {
  const d = durumKur(durum);
  const i = Number(indeks);
  if (!Number.isInteger(i) || i < 0 || i >= d.bolmeler.length) return d;
  const bolmeler = d.bolmeler.map((k, idx) => (idx === i ? anahtarTemizle(anahtar) : k));
  return durumKur({ ...d, bolmeler });
}

export function bolmeleriOku(depo, anahtar = DEPO_ANAHTARI) {
  try {
    const ham = depo?.getItem?.(anahtar);
    if (!ham) return durumKur();
    return durumKur(JSON.parse(ham));
  } catch {
    return durumKur();
  }
}

export function bolmeleriYaz(depo, durum, anahtar = DEPO_ANAHTARI) {
  const d = durumKur(durum);
  try {
    depo?.setItem?.(anahtar, JSON.stringify(d));
  } catch {}
  return d;
}

export function bolmeBaslikMetni(baslik, varsayilan = '') {
  const metin = String(baslik ?? varsayilan ?? '').replace(/[\r\n]+/g, ' ').trim();
  return metin || varsayilan || '';
}
