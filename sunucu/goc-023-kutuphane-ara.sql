-- Kütüphane araması Türkçe harflerde: ara = katlanmış "ad\nkategori\niçerik" (sunucu/public/katla.js; ı/İ/I→i,
-- ş→s, ğ→g, ç→c, ö→o, ü→u, â→a, î→i, û→u, küçük harf). Yazarken doldurulur; göçten önceki kayıtlar
-- POST /kutuphane/ara-doldur ile (Mac'teki senkron her turda çağırır) doldurulur, o zamana dek eski arama sürer.
-- 021 rutinler dalında kullanılıyor.
ALTER TABLE kutuphane ADD COLUMN ara TEXT;
