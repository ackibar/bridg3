-- Codex işçisi (OpenAI Codex CLI, ChatGPT hesabı): Mac-CX / Win-CX yuvaları "codex" hesabıdır (Gemini gibi ayrı kotalı
-- yedek işçi; mcp/isci-sec.js YEDEK_HESAPLAR). İsteğe bağlı: göç yapılmazsa da hesapListesi Codex'i yuvadan (-CX)
-- türetir ve yoklama (sunucu/src/hesap.js yuvaDoldur) yuvanın hesabını yazar; satır yalnız hesabı Ayarlar'dan yeniden
-- adlandırmak için gerekir. sema.sql'e konmadı: Codex kurulmamış köprüde hesap listesinde boş "Codex" görünmesin.
-- Yalnız Codex yuvası kurulduktan sonra, kullanıcı uygular (wrangler d1 execute … --remote --file sunucu/goc-033-codex.sql).
INSERT OR IGNORE INTO hesaplar (id, ad, tur, sira, olusma) VALUES ('codex', 'Codex', 'codex', 10, unixepoch() * 1000);
UPDATE cihazlar SET hesap = 'codex' WHERE ad LIKE '%-CX' AND hesap IS NULL;
