// Takılı görev hesabı (bağımlılıksız: node --test yerel/gorev-oturum.test.js de yükler).
// "basladi" görevin işçisi 15 dakikadır görev için nabız (/gorev/:id/nabiz ya da güncelleme) göndermediyse takılı sayılır.
export const GOREV_TAKILI_MS = 15 * 60 * 1000;
export const takiliMi = (g, simdi = Date.now()) => g.durum === 'basladi' && simdi - (g.guncel || 0) > GOREV_TAKILI_MS;
export const takiliEkle = (g, simdi = Date.now()) => ({ ...g, takili: takiliMi(g, simdi) });
