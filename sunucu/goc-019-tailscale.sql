-- Doğrudan dosya aktarımı: cihazın Tailscale IPv4 adresi (servis /cihaz yoklamasıyla bildirir).
ALTER TABLE cihazlar ADD COLUMN tailscale TEXT;
