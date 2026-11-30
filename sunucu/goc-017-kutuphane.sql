-- Kütüphane: kategorili MD talimatları. İçerik ekip anahtarıyla (makine) ya da güvenilen telefonun
-- imzasıyla imzalıdır; sunucu doğrulamaz, işi yapan makine doğrular (mcp/ekip.js).
CREATE TABLE IF NOT EXISTS kutuphane (
  id TEXT PRIMARY KEY, kategori TEXT NOT NULL, ad TEXT NOT NULL, icerik TEXT NOT NULL,
  imza TEXT NOT NULL, kaynak TEXT NOT NULL, guncel INTEGER NOT NULL, UNIQUE (kategori, ad)
);
ALTER TABLE gorevler ADD COLUMN kutuphane TEXT;
ALTER TABLE gorevler ADD COLUMN ekip_imza TEXT;
