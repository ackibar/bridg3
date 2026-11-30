-- Donanım paylaşımı: cihazın yetenekleri (servis saatte bir bildirir, JSON: platform, cpu, ram, gpu, disk,
-- uygulamalar, araclar, whisper; bkz. yerel/yetenek.js) ve görevin gerektirdikleri (JSON liste, ör. ["premiere"]).
-- İşçi seçimi gönderende yapılır (mcp/istemci.js isciSec). 021 başka dalda kullanılıyor.
ALTER TABLE cihazlar ADD COLUMN yetenek TEXT;
ALTER TABLE gorevler ADD COLUMN gerekenler TEXT;
