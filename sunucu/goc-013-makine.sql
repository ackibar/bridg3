-- Makine başına anahtar: sunucuda yalnız karması durur; kimlik (cihaz adı) anahtardan gelir.
CREATE TABLE IF NOT EXISTS makineler (cihaz TEXT PRIMARY KEY, ozet TEXT NOT NULL UNIQUE, olusma INTEGER NOT NULL, son INTEGER);
