// Kota göstergeleri için ortak kalan yüzdesi dönüşümü ve 5 kademeli renk ölçeği (koyu yeşil → kırmızı).
// Ölçek kalan kotaya göredir: > %80 koyu yeşil, %60–80 açık yeşil, %40–60 sarı, %20–40 turuncu, < %20 kırmızı.

export function kotaKalan(yuzde) {
  const kullanilan = Math.max(0, Math.min(100, Math.round(Number(yuzde) || 0)));
  return 100 - kullanilan;
}

export function kotaRenk(kalan) {
  const k = Number(kalan);
  if (k > 80) return 'koyu-yesil';
  if (k >= 60) return 'acik-yesil';
  if (k >= 40) return 'sari';
  if (k >= 20) return 'turuncu';
  return 'kirmizi';
}

export const kotaRenkSinifi = kotaRenk;
