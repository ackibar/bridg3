-- goc-038-oturum-esitleme.sql: kullanıcının oturum düzeni (gruplama, etiketler, sabitler, gizliler) ve
-- masaüstü tercihleri sunucuda kullanıcıya bağlı tutulur; hangi cihazdan girerse girsin aynı Bridg3'ü görür.
-- Elle çalıştır: wrangler d1 execute <db> --remote --file=goc-038-oturum-esitleme.sql
CREATE TABLE IF NOT EXISTS kullanici_ayar (
  kullanici TEXT PRIMARY KEY,
  duzen TEXT,
  tercihler TEXT,
  guncel INTEGER NOT NULL
);
