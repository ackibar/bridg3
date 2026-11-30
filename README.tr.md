# Bridg3

Bridg3, yapay zekâ kod ajanlarını kendi bilgisayarlarında çalıştırıp telefondan takip etmeni sağlayan bir masaüstü uygulamasıdır (macOS ve Windows). Claude Code, Codex, Gemini CLI ve OpenCode tek panelde işçi olarak çalışır, böylece var olan aboneliklerini yan yana kullanabilirsin; bir model başka bir modele iş verir ve raporu geri alır. Aynı düzene ikinci bir bilgisayar ekleyebilir, her hesabın kotasını izleyebilirsin. Telefondan bir oturumun ne yaptığını okuyabilir, sorularını yanıtlayabilir, araç izinlerini onaylayabilir, görev başlatabilir ve iki yönlü dosya gönderebilirsin. Varsayılan olarak her şey kendi bilgisayarında çalışır; hesap ya da barındırılan bir sunucu gerekmez.

Bu kişisel bir proje, olduğu gibi paylaşılıyor. Kodun bir kısmı (yorumlar, adlar, bazı arayüz metinleri) Türkçedir.

## İndirme

Hazır paketler [Releases sayfasında](https://github.com/ackibar/bridg3/releases) olacak: Windows zip, macOS dmg ve Android APK. Paketler yalnız geçici (ad-hoc) imzalıdır; sistem ilk açılışta onay ister (macOS'ta sağ tık, Aç). Kendin derlemek için [Derleme (Build)](#derleme-build) ve [Telefon uygulaması](#telefon-uygulaması) bölümlerine bak.

## Özellikler

Her maddede yeni kurulumda açık mı kapalı mı olduğu yazar. Ayar adları uygulamada göründüğü gibidir.

- **Var olan aboneliklerini tek panelden kullan.** Claude Code, Codex, Gemini CLI ve OpenCode kendi bilgisayarında işçi olarak çalışır; her biri kendi resmi CLI'ı ve senin girişinle. Birinin kotası azalınca iş ötekine gidebilir.
- **Ayarlar > İşçi ekle.** Claude Code, Codex CLI, Gemini CLI, OpenCode, Claude API ve Gemini API işçilerini tek yerden ekler ya da kaldırırsın. Listede her CLI'ın kurulu ve giriş yapılmış olup olmadığı görünür. Bir CLI işçisi eklenince Bridg3'ün MCP sunucusu o CLI'ın ayarına eklenir (önce yedek alınır, dosyanın kalanı korunur).
- **Öteki modeller OpenCode üzerinden.** OpenCode ücretsiz modellere, yerel modellere (Ollama, LM Studio) ve OpenRouter, Groq, DeepSeek, Mistral gibi API anahtarlı sağlayıcılara bağlanır; böylece çoğu yapay zekâ servisi işçi olarak çalışabilir.
- **Bir model başka bir modele iş verir.** Bir oturum `gorev_gonder` MCP aracıyla başka bir işçiye iş gönderir, örneğin Claude'dan Codex'e ya da Codex'ten Gemini'ye. Rapor işi gönderen oturuma döner. Arka plandaki işçilerin sınırları var: ücretli API işçilerine ya da kendine iş gönderemez, bir iş en çok 3 alt iş açabilir, alt iş yeni alt iş açamaz.
- **İkinci bilgisayar.** Bir Mac ya da Windows bilgisayar 6 haneli kodla ilkine katılır, ilk bilgisayar onaylar. Bkz. [İkinci bilgisayar ekleme](#i̇kinci-bilgisayar-ekleme).
- **Kota takibi.** İşçiler paneli Claude ve Codex kotasını kendi yerel kayıtlarından gösterir. Gemini CLI kotası modeli çağırmadan okunamadığı için "bilinmiyor" görünür ve saatlik iş sınırıyla korunur. Bir oturum sınıra gelince başka sağlayıcıya geçmeyi öneren bir kart çıkar; geçiş yalnız sen onaylarsan olur.
- **Ayarlar > Dağıtım ve sınırlar** (macOS ve Windows):
  - Otomatik dağıtım: **kapalı**. Açılınca bekleyen işler on dakikada bir boş işçilere gider.
  - Vites (otomatik, sakin, tam gaz): **otomatik**. Kalan kotaya göre işçilerin ne kadar yoğun kullanılacağını belirler.
  - Rutinler: **kapalı**. Açılınca abonelikli işçideki bir rutin en sık 30 dakikada bir çalışır.
  - Aynı anda iş: abonelik hesabı başına, tüm bilgisayarlarda toplam **1**, 2'ye çıkarılabilir. API işçilerinde sınır yok.
  - Saatlik iş sınırı: kotası okunamayan abonelikli işçi için **20**.
  - Telefondan terminal: **kapalı**.
- **Yerleşik terminal.** Masaüstü uygulamasında "Bu bilgisayar" için bir terminal var. Ayarlar > Terminal hedefleri'ne bir SSH hedefi ekleyerek başka bir bilgisayarda kabuk açabilirsin (hedef parolasız anahtarla girişe izin vermeli). Bu yalnız bir terminaldir; iki Bridg3 bilgisayarı birbiriyle SSH ile değil, yukarıdaki eşleşmeyle konuşur. Telefondan gelen her komut güvenilir bir telefonca imzalanır ve `terminal.log` dosyasına yazılır.
- **Oturum notları.** Eski oturumlar kısa notlara çevrilir; ham kayıtlar ancak not denetimden geçince silinir. Gizli bilgiler maskelenir; model gerekirse yalnız ücretsiz OpenCode modelleri kullanılır. **Hazırda kapalı:** Ayarlar > Oturum arşivi'nden "Eski oturumları arşivle"yi aç.
- **Ortak klasör.** Dosyalar bilgisayarında zaten olan bir eşitleme klasörüyle paylaşılabilir: Google Drive, Dropbox, OneDrive, iCloud Drive ya da herhangi bir klasör. OAuth yoktur; Bridg3 yalnız yerel klasörü kullanır.
- **Claude API ve Gemini API işçileri.** Kendi anahtarınla token başına ücretlenen işçiler. Her birinin aylık dolar sınırı vardır ve yalnız adıyla gönderilen işi alır. **Hazırda kapalı:** anahtarı Ayarlar > Claude API ya da Ayarlar > Gemini API'ye gir. Anahtarlar işletim sisteminin güvenli deposunda saklanır ve maskeli görünür.
- **Telefon erişimi.** Telefonu QR kod ya da 6 haneli kodla eşleştir (10 dakika geçerli, tek kullanımlık); bilgisayar telefona anahtarı ancak sen İzin ver'e basınca verir. İsteğe bağlı Cloudflare hızlı tüneli, telefonun bilgisayara Wi-Fi dışından da ulaşmasını sağlar.
- **Ek bölümler** (Tezgâh, Yayın Merkezi, finans, Premiere): **hazırda kapalı**, Ayarlar'dan açılır.

## Sağlayıcı kuralları

Bridg3 sağlayıcıların kurallarına uyacak şekilde yapıldı:

- **Yalnız resmi CLI'lar.** Abonelikli işçiler sağlayıcının kendi programını çalıştırır (`claude -p`, `codex exec`, `gemini -p`). Bridg3 giriş anahtarını hiçbir zaman okumaz, kopyalamaz, başka araca vermez; başlattığı programların ortamından `CLAUDE_CODE_OAUTH_TOKEN` gibi anahtar değişkenlerini siler.
- **Her şirkete tek bağlantı.** Anthropic: Claude Code ya da Claude API. OpenAI: Codex ya da OpenAI API adresi. Google: Gemini CLI ya da Gemini API. Biri bağlıyken aynı şirketin öteki seçeneği pasif görünür; ikinci hesap seçeneği yoktur. Bir bağlantının içinde model seçmek (örneğin Opus ya da Sonnet) sana kalmış.
- **Her bilgisayarda kendi hesabın.** İkinci bilgisayarda her CLI'a ilkinde kullandığın hesapla giriş yap. Hesabı başkasıyla paylaşma. Aynı anda iş sınırı tüm bilgisayarlarda hesap başına sayılır; iki bilgisayar bir aboneliğin yükünü ikiye katlamaz.
- **OpenCode içinde abonelik girişi yok.** OpenCode'da Claude ya da ChatGPT abonelik giriş eklentisi varsa OpenCode işçisi eklenmez; `anthropic/*` ve `openai/*` modelleri ona hiç verilmez.
- **Varsayılan olarak ölçülü.** Her abonelik hesabı tüm bilgisayarlarda toplam aynı anda tek iş yapar; kota %80'i geçince yeni iş gitmez; oran sınırı hatasından sonra kota sıfırlanana (ya da bir saat) kadar bekler; otomatik yeniden deneme yoktur; otomatik dağıtım ve rutinler kapalı başlar.
- **Antigravity yok.** Bridg3 Google Antigravity'yi çalıştırmaz ve kotasını kullanmaz. Gemini için Gemini CLI'ı ya da Gemini API'yi kullan.

Sağlayıcılar kurallarını değiştirebilir; kendi planının şartlarına bak.

## Durum

Bu, olduğu gibi paylaşılan kişisel bir proje; destek garantisi yok. Ben her gün farklı, kişisel bir sürüm kullanıyorum: kendi sunucum ve cihaz düzenimle çalışıyor (koddaki `bizim` kipi) ve aylarca kullanımla şekillendi. Bu açık sürüm ondan çıkarılan kendi kurulumu kipidir; kodun çoğu ortak, ama daha yenidir ve çok daha az gerçek kullanım gördü. Windows sürümü baştan sona denendi: kurulum sihirbazı, QR eşleşme, tünel ve bir Claude oturumu.

En yeni bölümler otomatik testlerden geçiyor ama henüz gerçek cihazda denenmedi: İşçi ekle, Gemini CLI işçisi, Dağıtım ve sınırlar, oran sınırında bekleme, iki bilgisayar arasında iş verme ve telefon uygulamasıyla macOS sürümü. Buralarda pürüz çıkabilir.

## İkinci bilgisayar ekleme

Yerel sunucu ilk bilgisayarda çalışır. İkinci bilgisayar (Mac ya da Windows) ona katılır ve aynı sunucuyu kullanır; telefon yalnız ilk bilgisayarla eşleşir.

1. Bridg3'ü iki bilgisayara da kur. İlk bilgisayarda kurulum sihirbazını bitir.
2. İki bilgisayarı aynı yerel ağa bağla.
3. İlk bilgisayarda Ayarlar > Cihazlar > Cihaz ekle'yi aç. Bir QR kod ve 6 haneli kod çıkar (10 dakika geçerli, tek kullanımlık).
4. İkinci bilgisayarda Bridg3'ü aç. Sihirbazda "Var olan Bridg3'üme bağla"yı seç ve 6 haneli kodu yaz. İstersen QR kodun metnini de (`bridg3://bagla?...`) yapıştırabilirsin; bu yol ağı taramadan çalışır.
5. İkinci bilgisayar ağda ilk bilgisayarı bulur (port 47321) ve kodu gönderir. İlk bilgisayarda bir istek belirir; İzin ver'e bas.
6. İkinci bilgisayar anahtarını kaydeder ve kurulumu bitirir. Artık cihaz listesinde bilgisayarlar arasında görünür.

Katılma mantığı `masaustu/ana/ilk-kurulum.js` (`yerelKatil`) ve `sunucu/public/yerel-eslesme.js` içinde, sunucu tarafı `mac-sunucu/eslesme.mjs` içinde. İlk bilgisayarda 47321 portu doluysa başka bir port seçilir ve o zaman yalnız QR metniyle bağlanılır.

## Codex, Gemini ve öteki modelleri bağlama

Hepsi isteğe bağlı. CLI'ı kur, sağlayıcının kendi komutuyla bir kez giriş yap, sonra Ayarlar > İşçi ekle'den ekle.

- **Codex:** `npm i -g @openai/codex`, ardından `codex login`.
- **Gemini CLI:** Google'ın Gemini CLI'ını (`gemini`) kur ve bir kez çalıştırıp giriş yap.
- **OpenCode:** OpenCode CLI'ı (`opencode`) kur ve ücretsiz, yerel ya da API anahtarlı bir sağlayıcı ayarla. Ücretli OpenRouter modelleri yalnız `opencode_ucretli: true` yaparsan kullanılır.
- **Claude API / Gemini API:** anahtarını Ayarlar > Claude API ya da Ayarlar > Gemini API'ye yapıştır, sonra işçiyi aç.

Her şirkete tek bağlantı kuralına uy (bkz. [Sağlayıcı kuralları](#sağlayıcı-kuralları)).

## Telefon uygulaması

Telefon arayüzü `sunucu/public` içindeki bir web uygulamasıdır ve yerel sunucu onu sunar. Telefonun tarayıcısında bilgisayarın adresinden (aynı Wi-Fi'da) ya da tünel adresinden açabilirsin.

Android uygulaması aynı arayüzün Capacitor kabuğudur:

```
cd android
npm ci
npm run apk
```

`npm run apk` önce `hazirla.mjs` dosyasını çalıştırır (`../sunucu/public` içeriğini `www/` klasörüne kopyalar, yerel eklentileri `www/yerel.js` olarak paketler), sonra `cap sync android` ve Gradle yayın derlemesini çalıştırır. Betik JDK 21'i Homebrew `openjdk@21` yolunda bekler; seninki başka yerdeyse `android/package.json` içindeki `JAVA_HOME` değerini değiştir. Android SDK da gerekir. İmzalı APK için `BRIDG3_IMZA` değişkenini bir `keystore.properties` dosyasına yönlendir; yoksa yayın derlemesi imzasız kalır. Anlık bildirimler için `android/android/app/` içine kendi `google-services.json` dosyan gerekir.

iOS uygulaması yok. iPhone'da aynı web arayüzünü tarayıcıdan kullanabilir ya da aynı yolla kendin bir kabuk yapabilirsin.

## Mimari

- `masaustu/`: Electron masaüstü uygulaması. İlk açılışta kurulum sihirbazını gösterir, küçük bir yerel sunucu başlatır ve telefon için QR kodla 6 haneli eşleşme kodunu gösterir (port 47321).
- `masaustu/ana/tunel.js`: isteğe bağlı Cloudflare hızlı tüneli. `cloudflared` paketli sürümlere sabit sürüm ve SHA-256 denetimiyle gömülür; telefon Wi-Fi dışından da bilgisayara ulaşır.
- `mac-sunucu/`: yerel sunucu. `sunucu/src` içindeki Worker ile aynı API'yi yerel bir SQLite veritabanıyla çalıştırır ve telefon web uygulamasını sunar.
- `yerel/`: arka plandaki köprü servisi: Claude Code kancaları, oturum takibi, dosya aktarımı ve isteğe bağlı arka plan işçileri (Codex, Gemini CLI, OpenCode, Claude API, Gemini API).
- `mcp/`: CLI'lara telefonla ve diğer işçilerle konuşma araçları veren MCP sunucusu (iş gönderme, dosya gönderme, görev okuma, kütüphane).
- `ortak/`: ortak kod: kimlik ve klasör düzeni (`kimlik.cjs`), roller (`roller.cjs`, şablonlar `roller-sablon/`), modül bayrakları (`moduller.cjs`) ve çeviriler (`dil/`).
- `sunucu/` ve `android/`: telefon web uygulaması, isteğe bağlı Cloudflare Worker ve Capacitor Android kabuğu.

## Gerekenler

- macOS (Apple çipli ya da Intel) ya da paketli sürümle Windows x64. Windows paketi Mac'te üretilir.
- Node.js LTS ve npm
- Claude Code (`claude` PATH'te, bir kez giriş yapılmış)
- zsh (macOS'ta varsayılan)
- İsteğe bağlı: Codex CLI (`codex`), Gemini CLI (`gemini`), OpenCode CLI (`opencode`)

## Kurulum (kaynaktan çalıştırma)

```
git clone https://github.com/ackibar/bridg3.git bridg3
cd bridg3/mac-sunucu && npm ci
cd ../masaustu && npm ci
npm start
```

İlk açılışta sihirbaz çıkar. Adımları izle, sonra telefonla QR kodu okut ve 6 haneli kodu gir. Ayarlar ve durum ev dizininde ayrı klasörlere yazılır (`~/.bridg3`, `~/.bridg3-masaustu`, `~/Bridg3-Gelen`).

## Derleme (Build)

Paketleme betikleri kendi kurulumu ("kendi") uygulamasını `dagitim/` klasörüne derler:

```
cd masaustu
npm ci
npm run paket:kendi        # macOS arm64 (.dmg ve .zip)
npm run paket:kendi:x64    # macOS Intel
npm run paket:kendi:win    # Windows x64 zip
```

Paketler yalnız geçici (ad-hoc) imzalıdır; macOS ilk açılışta onay ister (sağ tık, Aç). Ayrıntı: `masaustu/paket/KURULUM.md` ve `KURULUM-WINDOWS.md`.

## Ayar

Sihirbaz köprü ayarını `~/.bridg3/ayar.json` dosyasına yazar. En küçük örnek:

```json
{
  "sunucu_modu": "yerel",
  "tunel": { "tur": "hizli" },
  "moduller": { "tezgah": false, "yayin_merkezi": false, "finans": false, "premiere": false }
}
```

Ek bölümler (Tezgâh, Yayın Merkezi, finans, Premiere) kapalı başlar, Ayarlar'dan açılır. `true` yapılmadıkça kapalı kalan diğer anahtarlar: `havuz_otomatik` (otomatik dağıtım), `terminal_telefon` (telefondan terminal), `api_isci_acik` ve `ga_isci_acik` (API işçileri), `opencode_ucretli` (ücretli OpenRouter modelleri). Bunların çoğu Ayarlar > Dağıtım ve sınırlar'dan değiştirilir. `isci_sinirlari` işçi başına elle sınır koyar (günlük ya da haftalık iş sayısı ya da kota yüzdesi); henüz ekranı yok.

### İsteğe bağlı bulut sunucu

Yerel sunucu yerine barındırılan sunucu istersen `sunucu/` içindeki Worker'ı kendi Cloudflare hesabına kur: `sunucu/wrangler.example.toml` dosyasını `sunucu/wrangler.toml` olarak kopyala, kendi D1 veritabanını ve R2 kovanı aç, yer tutucuları doldur, `sunucu/sema.sql` şemasını uygula ve gizli değerleri `wrangler secret put` ile gir. Anlık bildirimler için kendi VAPID anahtarların, Android için de kendi Firebase projen gerekir (`google-services.json` depoda yok). `ortak/kimlik-bizim.example.json` isteğe bağlı istasyon adreslerini ve yerel model ayarını gösterir.

## Testler

```
cd masaustu && npm test
node --test yerel/*.test.js mcp/*.test.js sunucu/*.test.mjs mac-sunucu/*.test.mjs ortak/dil/*.test.mjs
```

Çok cihazlı düzene (`BRIDG3_KIP=bizim`) ihtiyaç duyan testler bunu kendileri ayarlar.

## Lisans

MIT, bkz. `LICENSE`.
