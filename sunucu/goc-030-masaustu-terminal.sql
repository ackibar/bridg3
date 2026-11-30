-- Bridg3 masaüstünden uzak terminal: masaüstü sunucuya telefon gibi kaydolur (telefonlar.tur = 'masaustu').
-- imza_acik onda Windows Hello'nun RSA anahtarıdır; belirteci yalnız /t/ben, /t/cikis ve /t/terminal uçlarına girer
-- (sunucu/src/telefon.js). Var olan satırlar 'telefon' olur; telefon akışı değişmez.
ALTER TABLE telefonlar ADD COLUMN tur TEXT NOT NULL DEFAULT 'telefon';
-- Eşleştirme kodu türü: masaüstünün kodu bekleyen telefon kodunu silmez (ve tersi); kod yalnız kendi türüyle kullanılır.
ALTER TABLE eslestirmeler ADD COLUMN tur TEXT NOT NULL DEFAULT 'telefon';
