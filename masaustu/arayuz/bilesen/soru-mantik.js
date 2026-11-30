// Soru kartının saf mantığı (DOM yok; test/soru.test.js). Arayüz: soru-karti.js.

// Saf: seçimlerden cevaplar. secimler[i]: { secilen: [etiket], diger: '' }. Döner { cevaplar } ya da { eksik: soru }.
export function cevaplariTopla(sorular, secimler) {
  const cevaplar = {};
  for (let i = 0; i < sorular.length; i++) {
    const q = sorular[i], s = secimler[i] || {};
    const l = [...(s.secilen || [])];
    const diger = String(s.diger || '').trim();
    if (diger) l.push(diger);
    if (!l.length) return { eksik: q };
    cevaplar[q.question] = (q.multiSelect ? l : l.slice(-1)).join(', ');
  }
  return { cevaplar };
}
