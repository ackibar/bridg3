-- Hesap odaklı model, aşama 0 (belgeler/cok-kullanici-tasarim.md §2, §8): arayüzde çalışan hesaptır
-- ("Hesap 1", "Ek hesap", "Gemini"); makine yalnız "nerede" bilgisidir. Bugünkü cihaz satırı silinmez,
-- anlamı "bir hesabın bir makinedeki yuvası" olur; kime ve anahtar yine onun üzerinden çalışır.
-- Yalnız ekleme var: eski kod yeni sütunları görmez. Kullanıcı (kullanicilar, yerel) bu göçte yok.
CREATE TABLE IF NOT EXISTS hesaplar (
  id TEXT PRIMARY KEY,            -- 12 hex hesap kimliği (yerel/eklentiler.js) ya da 'gemini'
  ad TEXT NOT NULL,               -- 'Hesap 1', 'Ek hesap', 'Gemini' (değiştirilebilir)
  tur TEXT NOT NULL,              -- 'claude' | 'gemini'
  sira INTEGER NOT NULL DEFAULT 0,
  olusma INTEGER NOT NULL
);
ALTER TABLE cihazlar ADD COLUMN makine TEXT;      -- fiziksel makinenin görünen adı ('Mac', 'Win'); Ayarlar → Makineler'den değişir
ALTER TABLE cihazlar ADD COLUMN hesap TEXT;       -- hesaplar.id
ALTER TABLE cihazlar ADD COLUMN bilgisayar TEXT;  -- servisin bildirdiği bilgisayar adı: aynı bilgisayardaki yeni yuva aynı makineye düşer

-- Taşıma: makine adı önekten tahmin edilir (Mac-2 → Mac). Yalnız geçiş içindir: yeni kurulumda servisin
-- bildirdiği bilgisayar adı kullanılır (sunucu/src/hesap.js yuvaSql).
UPDATE cihazlar SET makine = CASE
  WHEN ad LIKE 'Mac%' THEN 'Mac' WHEN ad LIKE 'Win%' THEN 'Win' ELSE ad END WHERE makine IS NULL;
-- Hesap: -GM yuvaları Gemini; ötekiler eklentinin bildirdiği kullanım verisinden.
UPDATE cihazlar SET hesap = 'gemini' WHERE ad LIKE '%-GM';
UPDATE cihazlar SET hesap = (SELECT json_extract(e.veri, '$.kullanim.hesap') FROM eklenti e WHERE e.cihaz = cihazlar.ad)
  WHERE hesap IS NULL;
INSERT OR IGNORE INTO hesaplar (id, ad, tur, sira, olusma) VALUES ('gemini', 'Gemini', 'gemini', 9, unixepoch() * 1000);
-- Claude hesapları: "Hesap 1", "Ek hesap" … Mac'teki hesap 1 olur: sıra, hesabın yuvalarının en öndekine göre
-- (adı tam "Mac" olan, sonra Mac makinesindekiler, sonra ekli olmayan ad, sonra alfabe). Sonradan görülen
-- hesabı sunucu kodu ekler (hesapKaydet). Aynı kural mcp/isci-sec.js hesapListesi'nde.
INSERT OR IGNORE INTO hesaplar (id, ad, tur, sira, olusma)
  SELECT hesap, 'Hesap ' || ROW_NUMBER() OVER (ORDER BY oncelik, ilk), 'claude', ROW_NUMBER() OVER (ORDER BY oncelik, ilk), unixepoch() * 1000
  FROM (SELECT hesap,
          MIN(CASE WHEN ad = 'Mac' THEN 0 WHEN makine = 'Mac' THEN 1 WHEN ad NOT LIKE '%-%' THEN 2 ELSE 3 END) AS oncelik,
          MIN(ad) AS ilk
        FROM cihazlar WHERE hesap IS NOT NULL AND hesap != 'gemini' GROUP BY hesap);

-- Görev ve oturum: hangi hesapla, nerede, neden orada.
ALTER TABLE gorevler  ADD COLUMN hesap  TEXT;  -- istenen hesap
ALTER TABLE gorevler  ADD COLUMN makine TEXT;  -- seçilen makine (rozet)
ALTER TABLE gorevler  ADD COLUMN sabit  INTEGER NOT NULL DEFAULT 0; -- makine kullanıcıca sabitlendi mi
ALTER TABLE gorevler  ADD COLUMN neden  TEXT;  -- seçim gerekçesi ("en boş (%32 dolu) · dosya burada")
ALTER TABLE oturumlar ADD COLUMN hesap  TEXT;
ALTER TABLE oturumlar ADD COLUMN devam  TEXT;  -- başka makinede sürdürüldüyse önceki oturumun kimliği (aşama 6)

UPDATE gorevler  SET hesap = (SELECT c.hesap FROM cihazlar c WHERE c.ad = gorevler.kime),
                     makine = (SELECT c.makine FROM cihazlar c WHERE c.ad = gorevler.kime) WHERE hesap IS NULL;
UPDATE oturumlar SET hesap = (SELECT c.hesap FROM cihazlar c WHERE c.ad = oturumlar.cihaz) WHERE hesap IS NULL;
