-- Rutinler: zamanı gelince kendiliğinden görev olan tekrarlayan işler (sunucu/src/rutin.js).
-- zaman: JSON { tur: gunluk|haftaici|haftalik|aylik|saatlik, saat: 'SS:DD', gun? }, kutuphane: JSON kimlik listesi.
-- imza: JSON, makine { tur: 'ekip', mac } ya da telefon { tur: 'telefon', niyet, imza }; sunucu doğrulamaz,
-- rutin görevini onaysız başlatmadan önce işçi doğrular (mcp/ekip.js rutinGorevDenetle).
-- sonraki: sıradaki tetik (ms, UTC); 5 dakikalık cron zamanı gelenleri görev yapar.
-- gorevler.rutin: rutinden doğan görevde JSON { id, tetik } ("şimdi çalıştır"da ayrıca elle: imza).
CREATE TABLE IF NOT EXISTS rutinler (
  id TEXT PRIMARY KEY, ad TEXT NOT NULL, metin TEXT NOT NULL, zaman TEXT NOT NULL, saat_dilimi TEXT NOT NULL,
  kime TEXT NOT NULL, model TEXT, efor TEXT, kutuphane TEXT, bildir INTEGER NOT NULL, onay_iste INTEGER NOT NULL,
  acik INTEGER NOT NULL, imza TEXT NOT NULL, kaynak TEXT NOT NULL, sonraki INTEGER, son_calisma INTEGER,
  son_gorev TEXT, son_durum TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rutin_sonraki ON rutinler(acik, sonraki);
ALTER TABLE gorevler ADD COLUMN rutin TEXT;
