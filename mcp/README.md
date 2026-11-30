# Cihaz Köprüsü MCP (mcp/)

Claude/Codex/Gemini/OpenCode oturumlarının kullandığı köprü araçları (`mcp.js`, `mcp-chrome.js`) ve köprünün paylaştığı
istemci modülleri (`istemci.js`, `ekip.js`, `isci-sec.js`, `rutin-ortak.js`, `premiere.js` vb.). VS Code eklentisi kaldırıldı;
her şey Bridg3 (masaüstü + servis) üzerinden çalışır.

## Kurulum

- Bridg3 masaüstü: Ayarlar → Köprüyü kur, ya da komut satırında `node yerel/kopru.js kur`.
- `mcp-kopya.js` bu klasördeki MCP dosyalarını `~/.cihaz-koprusu*/mcp/` altına kopyalar (servis açılışta ve 30 dakikada bir tazeler).
  Claude oturumları kopyayı çalıştırır: `~/.cihaz-koprusu/mcp/mcp.js`. Kopyalanan dosya listesi `mcp-kopya.js` içindeki `MCP_DOSYALARI`.
- Ayar dosyası `~/.cihaz-koprusu/ayar.json` konumundadır; anahtarı düz metin tutar, yalnız kullanıcı okuyabilir.

## Testler

`node --test mcp/*.test.js` (bağımlılıksız, gerçek sunucuya ve köprü dizinlerine dokunmaz).

## Ortak Chrome MCP (`bridg3-chrome`)

- `chrome://inspect` sayfasında **Allow remote debugging** seçeneği açık olmalıdır.
- Chrome'a tek kalıcı CDP bağlantısını Bridg3 servisi (`yerel/chrome-araci.js`) tutar; MCP süreçleri (`mcp/mcp-chrome.js`) Chrome'a doğrudan bağlanmaz, `~/.cihaz-koprusu/chrome/arac.sock` soketine `~/.cihaz-koprusu/chrome/anahtar` dosyasındaki anahtarla bağlanır.
- Kurulum: `node yerel/kopru.js chrome-mcp kur` (önizleme için `--deneme`). Claude Hesap 1/2, Codex, Gemini ve OpenCode istemcilerine `bridg3-chrome` kaydını ekler.
- **Güvenlik notu:** Bridg3 servisi ilk bağlandığında Chrome bir kez izin sorar. Bridg3 bağlıyken başka bir program Chrome'a bağlanmaya çalışırsa Chrome ayrı bir izin pencereleri çıkarır; Bridg3 dışında çıkan uzaktan hata ayıklama izin pencereleri **reddedilmelidir**.
