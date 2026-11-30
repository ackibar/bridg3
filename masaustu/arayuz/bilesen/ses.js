// Deşifre metnini yazma kutusuna ekler (saf işlev, testli): imleç konumuna, gerekirse boşlukla.
// Döner: { deger, imlec }. Otomatik gönderme yok; kullanıcı düzeltip kendisi gönderir.
export function metinEkle(mevcut, yeni, imlec = String(mevcut || '').length) {
  const m = String(mevcut || ''), y = String(yeni || '').trim();
  if (!y) return { deger: m, imlec };
  const once = m.slice(0, imlec), sonra = m.slice(imlec);
  const sol = once && !/\s$/.test(once) ? ' ' : '';
  const sag = sonra && !/^\s/.test(sonra) ? ' ' : '';
  const deger = once + sol + y + sag + sonra;
  return { deger, imlec: (once + sol + y).length };
}

// Kayıt süresi: 65000 → "1:05".
export const sure = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
