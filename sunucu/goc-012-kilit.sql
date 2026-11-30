-- Sunucuda doğrulanan parmak izi kilidi: telefonun geçiş anahtarı ve kısa ömürlü onay.
ALTER TABLE telefonlar ADD COLUMN kilit_id TEXT;
ALTER TABLE telefonlar ADD COLUMN kilit_acik TEXT;
ALTER TABLE telefonlar ADD COLUMN kilit_alg INTEGER;
ALTER TABLE telefonlar ADD COLUMN onay_ozet TEXT;
ALTER TABLE telefonlar ADD COLUMN onay_bas INTEGER;
ALTER TABLE telefonlar ADD COLUMN onay_son INTEGER;
CREATE TABLE IF NOT EXISTS meydanlar (deger TEXT PRIMARY KEY, telefon TEXT NOT NULL, tur TEXT NOT NULL, bitis INTEGER NOT NULL);
