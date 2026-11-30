-- Çok kullanıcı (belgeler/cok-kullanici-tasarim.md §2, §3, aşama 4–5): kişiler, kayıtların sahibi ve yuvanın yerel
-- kullanıcısı. Belgedeki 023 (kullanicilar, kullanici sütunları) ile 025'in (eşleştirme ve abonelik) birleşimidir;
-- 023–026 başka göçlerle dolu. Yalnız ekleme var: eski kod yeni sütunları görmez. Eski kayıtların hepsi Orhan'ındır;
-- kod boş (NULL) kullanici değerini de 'yerel' okur (src/ortak.js kullaniciAl). Kullanıcı ekleme: kopru kullanici ekle.
CREATE TABLE IF NOT EXISTS kullanicilar (
  id TEXT PRIMARY KEY,              -- 'yerel', 'sema'
  ad TEXT NOT NULL UNIQUE,          -- görünen ad
  yonetici INTEGER NOT NULL DEFAULT 0,
  gorebilen TEXT,                   -- JSON: işlerimi salt okunur görebilen kullanıcılar (Ayarlar; varsayılan kimse)
  olusma INTEGER NOT NULL
);
INSERT OR IGNORE INTO kullanicilar (id, ad, yonetici, olusma) VALUES ('yerel', 'Orhan', 1, unixepoch() * 1000);

ALTER TABLE telefonlar       ADD COLUMN kullanici TEXT;  -- her telefon kaydı tek kullanıcıya ait (aynı telefonda iki kullanıcı: iki kayıt)
ALTER TABLE gorevler         ADD COLUMN kullanici TEXT;
ALTER TABLE gorevler         ADD COLUMN oturum TEXT;     -- görevi yürüten oturum (servisin nabzı bildirir): oturumun sahibi görevin sahibi
ALTER TABLE oturumlar        ADD COLUMN kullanici TEXT;
ALTER TABLE izinler          ADD COLUMN kullanici TEXT;
ALTER TABLE komutlar         ADD COLUMN kullanici TEXT;
ALTER TABLE mesajlar         ADD COLUMN kullanici TEXT;
ALTER TABLE ekler            ADD COLUMN kullanici TEXT;
ALTER TABLE erisim_istekleri ADD COLUMN kullanici TEXT;  -- isteğin gittiği kişi: hedef makinenin yerel kullanıcısı
ALTER TABLE rutinler         ADD COLUMN kullanici TEXT;
ALTER TABLE kutuphane        ADD COLUMN kullanici TEXT;  -- kaydın sahibi (goc-034: kütüphane kişi başı)
ALTER TABLE eslestirmeler    ADD COLUMN kullanici TEXT;  -- telefon eşleştirme kodu hangi kullanıcı için
ALTER TABLE abonelikler      ADD COLUMN kullanici TEXT;  -- bildirim yönlendirmesi (telefonlar'dan da çıkar, hız için)
ALTER TABLE cihazlar         ADD COLUMN yerel TEXT;      -- yuvada masaüstünden açılan oturumların sahibi (makinenin başındaki kişi)

-- Mevcut veri: tek kullanıcı vardı, o da Orhan.
UPDATE telefonlar       SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE gorevler         SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE oturumlar        SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE izinler          SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE komutlar         SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE mesajlar         SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE ekler            SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE erisim_istekleri SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE rutinler         SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE kutuphane        SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE eslestirmeler    SET kullanici = 'yerel' WHERE kullanici IS NULL;
UPDATE abonelikler      SET kullanici = COALESCE((SELECT t.kullanici FROM telefonlar t WHERE t.id = abonelikler.telefon), 'yerel') WHERE kullanici IS NULL;
UPDATE cihazlar         SET yerel = 'yerel' WHERE yerel IS NULL;

CREATE INDEX IF NOT EXISTS gorev_kullanici  ON gorevler(kullanici, guncel);
CREATE INDEX IF NOT EXISTS oturum_kullanici ON oturumlar(kullanici, guncel);
CREATE INDEX IF NOT EXISTS gorev_oturum     ON gorevler(oturum);
CREATE INDEX IF NOT EXISTS komut_oturum     ON komutlar(oturum);
