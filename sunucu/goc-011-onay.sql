-- Yeni eşleşen telefon, kayıtlı bir telefon onaylayana kadar hiçbir şey yapamaz.
ALTER TABLE telefonlar ADD COLUMN onayli INTEGER NOT NULL DEFAULT 1;
