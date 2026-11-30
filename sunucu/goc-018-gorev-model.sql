-- Görevde işçinin kullanacağı Claude modeli ve efor (claude --model / --effort).
ALTER TABLE gorevler ADD COLUMN model TEXT;
ALTER TABLE gorevler ADD COLUMN efor TEXT;
