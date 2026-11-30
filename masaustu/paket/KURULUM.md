# Bridg3'ü Mac'e kurmak

Bu klasörde Mac için iki sürüm var. Mac'ine uygun olanı seç:

- **...-kendi-arm64**: Apple çipli Mac'ler (M1, M2, M3, M4 ve sonrası).
- **...-kendi-x64**: Intel işlemcili Mac'ler.

Hangisi olduğunu bilmiyorsan sol üstteki elma menüsünden **Bu Mac Hakkında**'ya bak. "Çip" yazıyorsa arm64, "İşlemci: Intel" yazıyorsa x64.

Her sürümün hem `.dmg` hem `.zip` dosyası var, içlerinde aynı uygulama duruyor. Çoğu kişi için DMG en kolayı. DMG açılmazsa zip'i kullan.

## Önce bunlar kurulu olsun

Bridg3 bu iki programla çalışıyor. Kurulu değilse önce bunları kur:

1. **Node.js (LTS sürümü)**: https://nodejs.org adresinden "LTS" yazan sürümü indirip kur.
2. **Claude Code**: Terminal'i aç (Uygulamalar > İzlenceler > Terminal), şunu yapıştırıp Enter'a bas:

```
curl -fsSL https://claude.ai/install.sh | bash
```

Bitince `claude` yaz ve bir kez giriş yap. Ayrıntılar: https://docs.claude.com/en/docs/claude-code/setup

## 1. Uygulamayı Uygulamalar klasörüne koy

**DMG ile:** Dosyaya çift tıkla. Açılan pencerede Bridg3'ü tutup yanındaki Applications (Uygulamalar) klasörünün üstüne bırak. Kopyalama bitince pencereyi kapat. Finder'ın sol kenarında görünen "Bridg3" diskini de çıkar.

**Zip ile:** Dosyaya çift tıkla, yanında Bridg3 çıkar. Onu Finder'da Uygulamalar klasörüne sürükle.

## 2. İlk açılış

Bridg3'ü Apple'a kayıtlı bir geliştirici imzasıyla dağıtmıyoruz. Bu yüzden Mac ilk açılışta "doğrulanamadı" gibi bir uyarı verir. Uygulama bozuk değildir, Mac yalnızca kimin yaptığını tanımıyor. Bunu bir kez onaylarsın, sonra bir daha sormaz.

**Yol A (çoğu zaman yeter):**
1. Uygulamalar klasöründe Bridg3'e **sağ tıkla** (ya da Control tuşuna basılı tutup tıkla).
2. Menüden **Aç**'ı seç.
3. Çıkan pencerede yine **Aç**'a bas.

**Yol B (pencerede Aç düğmesi yoksa):**
1. Bridg3'ü bir kez normal açmayı dene. Uyarı çıkınca **Bitti** ya da **Tamam** de.
2. **Sistem Ayarları > Gizlilik ve Güvenlik** bölümüne gir.
3. Sayfanın aşağısında "Bridg3 engellendi" yazısını bul, yanındaki **Yine de Aç** düğmesine bas.
4. Mac parolanı ya da Touch ID'ni ister, onayla. Bridg3'ü tekrar aç, çıkan pencerede **Aç** de.

## 3. Kurulum sihirbazı

Bridg3 ilk açıldığında kısa bir kurulum sihirbazı çıkar. Soruları sırayla yanıtla. Uygulama kendi bilgisayarında çalışır, bir hesap açman gerekmez. Ek bölümler (Tezgâh, Yayın Merkezi, Finans, Premiere) kapalı başlar. İstersen sonra ayarlardan açarsın.

Telefondan erişmek için gereken tünel aracı (cloudflared) uygulamanın içinde geliyor, ayrıca bir şey indirmene gerek yok.

Oturum özeti ve otomatik arşiv kapalı gelir. Bunlar açılırsa oturum metni özetlenmek için dışarıdaki bir modele gider. Açmak istersen Ayarlar'da yanlarında nereye gittiği yazıyor.

## İstersen: dosyanın sağlam geldiğini kontrol et

Her dosyanın yanında `.sha256` uzantılı küçük bir dosya var. Terminal'de bu klasöre girip şunu yazarsan dosyanın yolda bozulmadığını görürsün (adı indirdiğin dosyaya göre değiştir):

```
shasum -a 256 -c Bridg3-0.1.0-kendi-arm64.dmg.sha256
```

Sonuçta "OK" yazıyorsa dosya sağlamdır.

## Kaldırmak istersen

Uygulamalar klasöründen Bridg3'ü Çöp Sepeti'ne at. Ayarları da silmek istersen `~/Library/Application Support/Bridg3 Desktop` klasörünü de sil.
