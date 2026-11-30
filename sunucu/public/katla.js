// Türkçe arama katlaması: "kapanis" "Kapanış"ı, "ISTANBUL" "İstanbul"u bulsun. SQLite LIKE yalnız ASCII'de
// büyük/küçük harf ayırmaz, FTS5 remove_diacritics de ı/İ'yi katlamaz; katlama burada yapılır.
// Kural: ı/İ/I → i, ş → s, ğ → g, ç → c, ö → o, ü → u, â → a, î → i, û → u, sonra küçült.
// Uzunluk korunur (her karakter tek karaktere döner): katlanmış metinde bulunan konum asıl metinde de
// aynı yeri gösterir (sunucudaki eşleşme parçası ve telefondaki vurgu buna dayanır).
// Sunucu (src/kutuphane.js), telefon (kutuphane.js) ve masaüstü (/ortak/katla.js) aynı dosyayı kullanır.

const HARITA = { ı: 'i', İ: 'i', I: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ç: 'c', Ç: 'c', ö: 'o', Ö: 'o', ü: 'u', Ü: 'u', â: 'a', Â: 'a', î: 'i', Î: 'i', û: 'u', Û: 'u' };

export function katla(metin) {
  let s = '';
  for (const c of String(metin ?? '')) {
    if (HARITA[c]) { s += HARITA[c]; continue; }
    const k = c.toLowerCase();
    s += k.length === c.length ? k : c; // uzunluğu değiştiren küçültme (nadir) yapılmaz
  }
  return s;
}

// Kütüphane kaydının aranan metni (D1 kutuphane.ara): ad önce gelir ki eşleşmenin adda olduğu konumdan anlaşılsın.
export const araMetni = k => `${katla(k.ad)}\n${katla(k.kategori)}\n${katla(k.icerik)}`;
