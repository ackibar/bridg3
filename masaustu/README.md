# Bridg3 masaüstü (1. aşama)

VS Code'un yerine geçen masaüstü uygulaması: Windows'ta pencere + sistem tepsisi, Mac'te pencere + menü çubuğu.
Electron, çerçevesiz sade JS/HTML/CSS. Paketleme yok.

```
cd masaustu
npm install        # electron ve node-pty'nin kurulum betikleri package.json "allowScripts" ile izinli
npm start
npm test           # motor, ekler, terminal komut onayı, oturum dökümü, kütüphane parçaları
```

node-pty 1.1 hazır N-API derlemesiyle gelir (win32-x64/arm64, darwin-x64/arm64); Electron için yeniden
derleme gerekmez. Derleme gerekirse: `npm run rebuild` (@electron/rebuild; derleme araçları ister).

## Yapı

```
ana/ana.js        Electron ana süreci: pencere, tepsi/menü çubuğu, bridg3:// ve medya:// protokolleri, IPC, CSP
ana/onyukle.js    preload: arayüze açılan tek API (window.kopru)
ana/motor.js      sohbet motoru: claude CLI kalıcı oturum (stream-json giriş/çıkış, --resume, izin protokolü)
ana/oturumlar.js  ~/.claude/projects dökümleri: liste ve geçmiş
ana/ekler.js      ek türü/boyutu (100 MB), Claude'a yol metni, yanıttaki yerel medya yolları
ana/terminal.js   node-pty sekmeleri ve kod bloğundan gelen komutun onaylı çalıştırılması
ana/veri.js       köprü verisi (mcp/istemci.js): cihazlar, görevler, kullanım, kütüphane; acil, görev, erişim
ana/komut-kuyrugu.js  telefondan gelen oturum komutları: servisin masaustu-bekleyen kuyruğu (yerel/masaustu-kuyruk.js)
ana/simge.js      halka logosu PNG'si (Mac menü çubuğu şablonu; simge/bridg3-1024.png okunamazsa pencere) — dosyasız çizilir
arayuz/           index.html, stil.css, uygulama.js (menü ve yönlendirme), ekranlar/, bilesen/
deneme/surucu.js  geliştirme: BRIDG3_DENEME=<adımlar.json> ile arayüzü betikle gezip ekran görüntüsü alma
test/             node --test
```

Telefonla ortak: `sunucu/public/simge.js` (simgeler, logo) ve `sunucu/public/yazi/` (DM Sans, JetBrains Mono)
doğrudan oradan sunulur (bridg3://uygulama/ortak/…, /yazi/…). Renk değişkenleri `arayuz/stil.css`'te
telefonla aynı adlarla (`--zemin`, `--yuzey2`, `--mavi`…) tekrar yazıldı: telefonun stil.css'i telefon yerleşimini
de taşıdığı için bütün olarak yüklenmiyor.

## Arayüz API'si (window.kopru)

Bileşenler yalnız bu nesneyi kullanır; Electron'a doğrudan bağlı değildir. Telefon tarafı aynı adlarla bir
arka uç (sunucu + servis) verirse `arayuz/ekranlar/*` ve `arayuz/bilesen/*` paylaşılabilir.

## Ortam değişkenleri (geliştirme)

- `BRIDG3_KANCASIZ=1`: claude oturumları köprü kancaları kapalı açılır (deneme sırasında sunucuya olay gitmez).
- `BRIDG3_DENEME=<adımlar.json>`, `BRIDG3_FOTO=<klasör>`: deneme sürücüsü (`deneme/surucu.js`; adımda `gonder` arayüze olay yollar).
- `BRIDG3_USERDATA=<klasör>` (yalnız `BRIDG3_KANCASIZ=1` ile): deneme örneğinin ayrı userData'sı; tek örnek kilidi oradadır,
  çalışan uygulamaya değmez. `KOPRU_DIZIN` / `KOPRU_DIZIN_2`: deneme örneğinin sahte Hesap 1 / Ek hesap köprü dizinleri.
- `BRIDG3_SAHTE_ISCILER=<veri.json>` (yalnız `BRIDG3_DENEME` ile): İşçiler ekranı gerçek veri yerine bu dosyayı okur.
  `node deneme/isciler-ornek.js <dizin>` gerçekçi örnek veri ve sürücü adımları yazar (ekran görüntüleri için).
  `BRIDG3_SAHTE_SUNUCU=1` (yalnız `BRIDG3_DENEME` ile): sunucu eşitlemesi yapılmaz. Sürücüde `boyut` ve `yakin` adımları uzun ekranı tek karede almaya yarar.

## İşçiler ekranı

Sol menüde "İşçiler" (Ctrl/Cmd+1..4 kısayolları değişmez). Yuva başına kart: durum (çalışıyor / boşta / çevrimdışı / kota dolu),
çalışan oturumlar (başlık, model, süre), 5 saatlik ve haftalık/aylık kota çubukları, varsa vites rozeti. Veri: `ana/isciler.js`
(`kopru.isciler()`): `veri.ozet()` + `yerel/kota-oku.js` (Claude/Codex 60 sn, Gemini 5 dk önbellek) + varsa `yerel/vites.js`.
Kartlara çevirme saf mantıktır (`arayuz/bilesen/isci-mantik.js`, test: `test/isciler.test.js`); çizim `isci-kart.js`.
Kip seçici yalnız görseldir, ayara yazmaz.

## İki hesap tek uygulamada

Hesap 1 (`~/.cihaz-koprusu`, Claude `~/.claude` ya da ayar.json `claude_dizin`) ve varsa Ek hesap (`~/.cihaz-koprusu-2`,
Claude ayar.json `claude_dizin` ya da `~/.claude-ikinci`) aynı pencerede çalışır (`ana/hesaplar.js`). Sohbetin hesabı
mesaj kutusunun altındaki seçim notundan seçilir (son seçilen hatırlanır); süreç o hesabın `CLAUDE_CONFIG_DIR` ve
`KOPRU_DIZIN`'iyle açılır, geçmiş sohbet dökümü hangi hesabın dizinindeyse orada sürer. Gelen görev / dosya alıcısı, telefon
komut kuyruğu ve "Köprüyü kur / onar" hesap başınadır; hesabın `gorev_yeri` `terminal` ise o hesabın görevlerine karışılmaz.
Ek hesap dizini yoksa seçim ve rozetler görünmez. Eski `--profil=2` ikinci örnek açmaz: açık pencere Sohbet'te öne gelir.

Mac: `kur-bridg3-mac.sh` → `~/Applications/Bridg3.app` (Terminal penceresi açmaz, Dock'ta "Bridg3"). Windows:
`kur-bridg3.ps1` (önce `-WhatIf` ile kuru çalıştırın) Başlat menüsü ve masaüstüne kısayol kurar, penceresiz VBS
`%LOCALAPPDATA%\Programs\Bridg3\` altında. `-Profil 2` artık bir şey kurmaz;
eski "Bridg3 2" kısayollarının nasıl kaldırılacağını yazar.

Kaynak varsayılan olarak servis kopyası `~\cihaz-koprusu\masaustu` (`-Masaustu <yol>` ile değişir); kısayol oradan açar,
kopya güncellenince yeniden kurmak gerekmez. Orada `ana\hesaplar.js` ya da `node_modules\electron` yoksa betik durur ve
gereken komutu yazar (kopyayı güncelleyin, sonra `cd ~\cihaz-koprusu\masaustu; npm ci`); kendisi npm çalıştırmaz.

## Ayarlar

Uygulama ayarı Electron'un userData klasöründe `ayar.json` (görünüm, SSH hedefleri, son model/efor/kip/klasör).
Köprünün `~/.cihaz-koprusu/ayar.json`'ı yalnız okunur; orada `terminal_hedefleri: [{ ad, ssh }]` varsa terminal
hedeflerine eklenir.

## Sigorta: duman testi, bekçi, güvenli kip, son sağlam sürüm

Bridg3 kaynaktan yüklenir (`~/cihaz-koprusu/masaustu`); main'e giren bozuk bir değişiklik tek pencereyi siyah bırakabilir. Üç katman:

1. **Duman testi** (`npm run duman`, ~10 sn): deneme kopyası (ayrı userData, kancasız, sessiz, `--mute-audio`, gizli pencere; gerçek ayar, sır
   ve görevlere dokunmaz, çalışan Bridg3 ile kilit çakışmaz) üç turda açılır: tek kullanıcı / çok kullanıcı + kilitli / çok kullanıcı + açık.
   Denetimler (`ana/duman.js`): ana süreç hazır ve yakalanmamış hata yok, arayüz `html[data-hazir]` sinyali (`ana` = ana ekran modülü yüklendi
   ve ilk bölüm çizildi, `kilit` = kilit ekranı), konsolda error yok, bekçinin ilk sağlıklı nabzı, `capturePage` siyah/boş değil (piksel
   çeşitliliği). Tur başına 30 sn sınır; çıkış kodu 0/1 ve kısa rapor; kalırsa tur dizinleri (acilis.log) bırakılır.
   **Her masaüstü birleştirmesinden sonra çalıştırılır.** Geçerse son sağlam kopya alınır (aşağıda); `--saglam-alma` ya da `--tur <ad>` ile alınmaz.
   `BRIDG3_SAGLAM_DIZIN=<dizin>` kopya kökünü değiştirir (deneme için).
2. **Bekçi** (`ana/bekci.js`): arayüz (`arayuz/acilis.js`) 10 sn'de bir nabız yollar (`window.kopru.nabiz(cizildi)`); 30 sn nabız yoksa, render
   süreci çökerse, ana çerçeve yüklenemezse, 10 sn unresponsive kalırsa ya da 30 sn hiçbir şey çizilmezse sayfa yeniden yüklenir. Sağlıklı
   nabız gelmeden **art arda 2 başarısız yeniden yüklemeden** sonra pencere **güvenli kip** sayfasına geçer (`arayuz/guvenli.html`): hiçbir modüle,
   sözlüğe ya da stil dosyasına bağlı olmayan statik sayfa (yalnız klasik `guvenli.js` düğmeleri bağlar). "Yeniden yükle" güncel kaynakla yeniden
   dener, "Son sağlam sürümle aç" aşağıdaki kopyadan yükler; günlük yolu ve hata özeti gösterilir. Pencere gizliyken (tepsi) ve uyku dönüşünde
   nabız aranmaz (Chromium gizli sayfa zamanlayıcılarını dakikada bire indirir). Önceki tek hak (`acilis-teshis.js`) bekçiye bağlandı (`kurtar`).
   - **Dil testi istisnası:** güvenli sayfa sözlük yüklenemese de açılmalı; en kısa metinler TR/EN ikisi birden gömülüdür (`guvenli.html`
     içinde `lang="tr"` satırları, `guvenli.js` içinde `_tr` anahtarları; `ortak/dil/tara.mjs` ISTISNALAR). Dil `navigator.language`'dan seçilir.
3. **Son sağlam sürüm** (`ana/saglam.js`): duman testi geçince `~/.cihaz-koprusu-masaustu/saglam/<commit>/` altına depo düzeniyle kopya
   (`masaustu/ana`, `masaustu/arayuz`, `ortak`, `mcp`, `yerel`, `sunucu/public`, `simge`; `masaustu/node_modules` kaynağa bağ), son 3 tutulur,
   `son.json` en sonu gösterir. Çalışma ağacı kirliyse commit adı `-kirli` ekini alır. "Son sağlam sürümle aç": `bridg3://` protokol kökleri
   geçici olarak kopyaya çevrilir, pencere başlığında "güvenli sürüm" yazar; uygulama yeniden başlayınca ya da "Yeniden yükle" ile kaynağa dönülür.
   - **Ana süreç kodu yedeği** (`baslatici/baslatici.js`): `kur-bridg3-mac.sh` bunu `Bridg3.app/Contents/Resources/app/baslatici.js` olarak,
     `kur-bridg3.ps1` ise `%LOCALAPPDATA%\Programs\Bridg3\baslatici.js` olarak kopyalar; her ikisinde `index.js` şablonu onu çağırır. Ana kod
     açılışta 20 sn içinde çökerse (yüklenirken senkron hata, ilk 20 sn'de yakalanmamış istisna, ya da süreç 20 sn dolmadan ölüp açılış işaretini
     bırakırsa) aynı kopyadan (`--saglam-ana`) yeniden açılır; sağlamdayken tekrar yedeğe geçmez. **Mevcut kurulu başlatıcı yeni yedeği ancak
     `zsh kur-bridg3-mac.sh` / `.\kur-bridg3.ps1` yeniden çalıştırılınca alır** (yönetici, kullanıcı onayıyla).

## Mac kurulum paketi (.dmg) ve ilk kurulum ekranı

`npm run paket-mac` (`paket/paket-mac.sh`) imzasız `Bridg3-<sürüm>-<mimari>.dmg` üretir → `~/cihaz-koprusu/dagitim/` (`BRIDG3_DAGITIM` ile değişir; git'te yok) ve yanına `.sha256`.
Yeni paket indirmez: `kur-bridg3-mac.sh` ile aynı yöntem (masaustu/node_modules'teki Electron.app kopyalanır, ad/kimlik/simge Bridg3 olur), ama uygulama
**kaynaktan yüklenmez, içine gömülür**: `paket/agac.js` depo düzenini `Contents/Resources/app` altına koyar (masaustu/ana+arayuz, ortak, mcp, yerel, sunucu/public, simge,
mac-sunucu; node_modules'ten yalnız node-pty Mac ön derlemeleri ve xterm; test/deneme/fixture yok; köke `paket.json`: sürüm, commit, zaman, mimari). Böylece kodun yol
varsayımları değişmez. Giriş `paket/giris.js` (→ `index.js`), sigorta `baslatici.js`. Paket ad-hoc imzalıdır (Apple Silicon'da değişmiş paket imzasız açılmaz); Developer ID ve
notarization yok, ilk açılışta sağ tık > Aç gerekir. Mimari, bu makinedeki Electron'unkidir. Komut paketi kurmaz ve açmaz: her şey geçici klasörde, yalnız `.dmg` çıkar.

**Sigorta paketli kipte:** çökme yakalama kaynaktakiyle aynıdır (`baslatici.js`). Fark: duman testi olmadığından, normal açılışta 20 sn ayakta kalınca uygulama kendi ağacını
`~/.cihaz-koprusu-masaustu/saglam/<paket.json commit'i>/` altına alır (`ana/saglam.js` `paketKopyasi`; `node_modules` bağ değil kopya, çünkü uygulama güncellenince bağ boşta kalırdı;
aynı sürümün sonraki açılışı kopyayı yeniden yazmaz). Yeni sürüm açılışta çökerse bir önceki sağlam sürüm açılır. Günlük: `~/Library/Logs/Bridg3/masaustu-calisma.log`.

**İlk kurulum ekranı** (`arayuz/bilesen/ilk-kurulum.js`, `ana/ilk-kurulum.js`): yalnız `paket.json` varsa (paketli kip) ve köprü bu hesapta tam kurulu değilse, kilitten sonra
bir kez çıkar. Davet kodunu sorar (makine zaten katılmışsa sormaz); "Kur" mevcut adımları çalıştırır: `kopru katil <davet>` → `kopru kur` → `claude mcp add-json` (`kurulum.js kurVeKaydet`).
Davet kodu yalnız alt sürecin argümanına gider, çıktıya/günlüğe yazılmaz. Uygulama disk görüntüsünden (`/Volumes`) ya da App Translocation'dan çalışıyorsa kurulum reddedilir
(kanca ve servis yolları uygulamanın içine yazılır): önce Uygulamalar'a sürükleyin. Bitince "Yeniden başlat" önerilir. "Şimdi değil" ekranı kapatır. `BRIDG3_ILK_KURULUM=1` ekranı zorlar (deneme).
Gerçek Node gerekir (kancaya ve servise yolu yazılır; Electron'un yolu yazılmaz): yoksa "Kur" Node'un bulunamadığını söyler (Node otomatik kurulmaz; açık iş).
