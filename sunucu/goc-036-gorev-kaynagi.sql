-- Görevin hangi akıştan geldiği: elle devredilen Benim, havuz işleri İşçiler listesinde görünür.
ALTER TABLE gorevler ADD COLUMN kaynak TEXT NOT NULL DEFAULT 'devir';
UPDATE gorevler SET kaynak = 'rutin' WHERE rutin IS NOT NULL;
