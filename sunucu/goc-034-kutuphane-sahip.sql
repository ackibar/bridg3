-- Kişi başı kütüphane (belgeler/cok-kullanici-tasarim.md §3 Kütüphane): her kaydın sahibi (kullanici) vardır ve
-- yalnız sahibine görünür; paylasilan = 1 olan kayıt herkese görünür (yalnız sahibi değiştirir ve siler).
-- Bugünkü kayıtlar özeldir. Ekip imzalı (makine) kayıtlar Orhan'ındır: imzalarında sahip yoktur, yani sahip Orhan'dır.
-- Telefon imzalı kayıtta sahip yazan telefonun kullanıcısıdır (goc-027'den beri kullanici sütununda; işçi de telefonun
-- güven kaydındaki kişiyle karşılaştırır). Ad benzersizliği kişi başınadır: Sema, Orhan'ın kullandığı
-- "Kategori / Ad"ı kendi kütüphanesinde kullanabilir. UNIQUE kısıtı değiştiği için tablo yeniden kurulur.
-- Sıra: önce bu göç, hemen ardından yeni sunucu kodu (yeni kod göçsüz 500 verir: paylasilan sütunu yok). Aradaki
-- kısa sürede eski kod çalışır ama liste süzülmez ve eski upsert sahibi değiştirebilir: ikisi art arda yapılmalı.
CREATE TABLE kutuphane_yeni (
  id TEXT PRIMARY KEY, kategori TEXT NOT NULL, ad TEXT NOT NULL, icerik TEXT NOT NULL,
  imza TEXT NOT NULL, kaynak TEXT NOT NULL, guncel INTEGER NOT NULL, ara TEXT,
  kullanici TEXT NOT NULL DEFAULT 'yerel', paylasilan INTEGER NOT NULL DEFAULT 0,
  UNIQUE (kullanici, kategori, ad)
);
INSERT INTO kutuphane_yeni (id, kategori, ad, icerik, imza, kaynak, guncel, ara, kullanici, paylasilan)
  SELECT id, kategori, ad, icerik, imza, kaynak, guncel, ara,
    CASE WHEN json_extract(imza, '$.tur') = 'telefon' THEN COALESCE(kullanici, 'yerel') ELSE 'yerel' END, 0 FROM kutuphane;
DROP TABLE kutuphane;
ALTER TABLE kutuphane_yeni RENAME TO kutuphane;
CREATE INDEX IF NOT EXISTS kutuphane_paylasilan ON kutuphane(paylasilan) WHERE paylasilan = 1;
