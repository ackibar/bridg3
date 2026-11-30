-- İstasyon özetleri (telefon çekmecesi ve istasyon ekranı; src/istasyon.js). Yalnız ekleme var: eski kod tabloyu görmez.
-- Anahtar telefonda tutulmaz: özeti Bridg3 masaüstü (ana süreç, istasyonun Anahtar Zinciri'ndeki anahtarıyla) okur ve
-- makine anahtarıyla POST /istasyon'a yollar; telefon GET /t/istasyonlar ile son bilinen değeri ve saatini alır.
-- Sahibi yuvanın yerel kullanıcısıdır (boş olamaz). ozet: süzülmüş JSON; zaman: özetin Mac'te okunduğu an (hata varken
-- eski özet ve zamanı kalır); guncel: son rapor; oturum: istasyon sohbetinin Claude oturumu; klasor: sohbetin klasörü;
-- bildirilen: son bildirimdeki sayılar (JSON; aynı sayı için ikinci kez bildirim gitmez).
CREATE TABLE IF NOT EXISTS istasyon_ozet (
  kullanici TEXT NOT NULL,
  ad TEXT NOT NULL,
  cihaz TEXT NOT NULL,
  klasor TEXT,
  oturum TEXT,
  ozet TEXT,
  zaman INTEGER,
  hata TEXT,
  guncel INTEGER NOT NULL,
  bildirilen TEXT,
  PRIMARY KEY (kullanici, ad)
);
