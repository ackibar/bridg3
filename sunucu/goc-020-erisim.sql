-- Uzak erişim: ev sahibi Mac'in erişim durumu (servis bildirir, JSON { acik, bitis, hangileri }; null = desteklemiyor)
-- ve laptoptan gelen erişim istekleri (telefondan onaylanır, 3 dakikada düşer).
ALTER TABLE cihazlar ADD COLUMN erisim TEXT;
CREATE TABLE IF NOT EXISTS erisim_istekleri (
  id TEXT PRIMARY KEY, kimden TEXT NOT NULL, hedef TEXT NOT NULL, ne TEXT NOT NULL,
  durum TEXT NOT NULL, komut TEXT, telefon TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS erisim_istek_olusma ON erisim_istekleri(olusma);
