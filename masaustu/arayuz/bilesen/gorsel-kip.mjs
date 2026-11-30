// Görsel istemini uygun Gemini hedefine çevirir; boş metin ya da kapalı kip normal sohbette kalır.
export function gorselGorevi(acik, metin, hesaplar = []) {
  if (!acik || !metin?.trim()) return null;
  const gemini = hesaplar.find(h => h.tur === 'gemini' && h.acik !== false);
  if (!gemini) return null;
  return { kime: gemini.id, metin: `[GÖRSEL] ${metin.trim()}` };
}

export function gorselKipDurumu(acik, olay) {
  if (olay === 'toggle') return !acik;
  if (olay === 'escape' || olay === 'sohbet') return false;
  return !!acik;
}
