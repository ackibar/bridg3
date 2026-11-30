#!/bin/zsh
# Mac kurulum paketi: imzasız Bridg3-<sürüm>-<mimari>.dmg üretir. `npm run paket-mac` (masaustu).
# Kurulum yapmaz, ~/Applications/Bridg3.app'e, çalışan uygulamaya ya da servise dokunmaz: her şey geçici klasörde kurulur, yalnız .dmg çıkar.
# Nasıl (yeni paket indirmez; kur-bridg3-mac.sh ile aynı yöntem): masaustu/node_modules'teki Electron.app kopyalanır; ikili, yardımcılar,
# ad, kimlik ve simge Bridg3 yapılır; uygulama kaynaktan YÜKLENMEZ, depo düzeniyle içine gömülür (paket/agac.js → Contents/Resources/app);
# giriş dosyası paket/giris.js (sigorta: baslatici.js), kopru komutu ve eklentiler de içeridedir. Paketin içi geçici (ad-hoc) imzalıdır:
# Apple Silicon'da değiştirilmiş paket imzasız açılmaz; Developer ID imzası ve notarization YOKTUR (ilk açılışta sağ tık > Aç gerekir).
# Mimari, bu makinedeki Electron'unkidir (arm64 makinede arm64 paket). Disk görüntüsü: Bridg3.app + Uygulamalar kısayolu.
#   Çıktı: <depo>/dagitim/ (BRIDG3_DAGITIM ile değişir; git'te yoktur). Depo: BRIDG3_DEPO (varsayılan bu betiğin deposu).
# Kendi kurulumu paketi (üçüncü kişiye dağıtılır): BRIDG3_PAKET_TUR=kendi (`npm run paket:kendi`). Farkları:
#   kimlik app.bridg3.desktop (helper'lar app.bridg3.desktop.helper.*), paket.json'da tur 'kendi' (ortak/kimlik.cjs: ayrı userData
#   "Bridg3 Desktop", ~/.bridg3-masaustu, app.bridg3.* launchd etiketleri, kişiye özel adresler boş, ek bölümler kapalı, ilk açılışta
#   sihirbaz); cloudflared Resources/bin'e gömülür (paket/cloudflared-al.js, tunel.js'teki sabit sürüm + SHA-256; indirme yalnız
#   burada); lisanslar Resources/LISANSLAR/; .dmg yanında .zip; çıktı <depo>/dagitim/.
#   x64 (Intel Mac): BRIDG3_MIMARI=x64 (`npm run paket:kendi:x64`); Electron darwin-x64 resmi zip'ten (paket/electron-x64-al.js), node-pty
#   yalnız darwin-x64 ön derlemesiyle gelir (başka .node yok), cloudflared darwin-amd64; çıktı Bridg3-<sürüm>-kendi-x64.dmg/.zip (ad: x86_64 değil x64).
#   Mimari: BRIDG3_ELECTRON ile başka bir Electron.app (ör. x64 dist) verilirse onun mimarisi (lipo) kullanılır.
set -e
BETIK="${0:A}"
DEPO="${BRIDG3_DEPO:-${BETIK:h:h:h}}"
TUR="${BRIDG3_PAKET_TUR:-}"
[ -z "$TUR" ] || [ "$TUR" = kendi ] || { echo "Bilinmeyen paket turu: $TUR (yalniz kendi)"; exit 1; }
if [ "$TUR" = kendi ]; then
  CIKTI="${BRIDG3_DAGITIM:-$DEPO/dagitim}"
  KIMLIK_KOK=app.bridg3.desktop
  AD_EK=-kendi
else
  CIKTI="${BRIDG3_DAGITIM:-$DEPO/dagitim}"
  KIMLIK_KOK=com.bridg3.app
  AD_EK=
fi
SIMGE="$DEPO/simge/bridg3-1024.png"
NODE="${BRIDG3_NODE:-$(command -v node)}"
MIMARI_ISTEK="${BRIDG3_MIMARI:-}"
case "$MIMARI_ISTEK" in ""|arm64|x64) ;; *) echo "Bilinmeyen BRIDG3_MIMARI: $MIMARI_ISTEK (arm64 | x64)"; exit 1 ;; esac
if [ -n "${BRIDG3_ELECTRON:-}" ]; then
  ELECTRON="$BRIDG3_ELECTRON"
elif [ "$MIMARI_ISTEK" = x64 ]; then
  # x64: aynı Electron sürümünün resmi darwin-x64 zip'i, SHASUMS256 ile doğrulanıp önbelleğe (~/Library/Caches/bridg3-paket) açılır.
  [ -n "$NODE" ] || { echo "node bulunamadi"; exit 1; }
  ELECTRON=$(cd "$DEPO/masaustu" && "$NODE" paket/electron-x64-al.js) || exit 1
  ELECTRON="${ELECTRON##*$'\n'}"
else
  ELECTRON="$DEPO/masaustu/node_modules/electron/dist/Electron.app"
fi

[ -d "$ELECTRON" ] || { echo "Electron yok: cd $DEPO/masaustu && npm ci"; exit 1; }
[ -f "$DEPO/masaustu/paket/agac.js" ] || { echo "Depo eski (paket/agac.js yok): $DEPO"; exit 1; }
[ -n "$NODE" ] || { echo "node bulunamadi"; exit 1; }
CALISMA=$(mktemp -d)
# Geçici klasör çıkışta silinmez, çöpe taşınır (rm -rf kullanılmaz).
trap '[ -d "$CALISMA" ] && mv "$CALISMA" "$HOME/.Trash/bridg3-paket-$(date +%s)-$$" 2>/dev/null || true' EXIT
PAKET="$CALISMA/Bridg3.app"
C="$PAKET/Contents"

# 1) Electron.app kopyası (genişletilmiş öznitelikler ve karantina olmadan).
ditto --norsrc --noextattr "$ELECTRON" "$PAKET"

# 2) Ad, kimlik, simge: hiçbir yerde "Electron" görünmesin (kur-bridg3-mac.sh ile aynı adlar: userData ve tek örnek kilidi ortak).
pl() { /usr/libexec/PlistBuddy -c "Set :$2 $3" "$1" >/dev/null 2>&1 || /usr/libexec/PlistBuddy -c "Add :$2 string $3" "$1"; }
SURUM=$(/usr/bin/plutil -extract version raw -o - "$DEPO/masaustu/package.json")
mv "$C/MacOS/Electron" "$C/MacOS/Bridg3"
P="$C/Info.plist"
pl "$P" CFBundleExecutable Bridg3
pl "$P" CFBundleName Bridg3
pl "$P" CFBundleDisplayName Bridg3
pl "$P" CFBundleIdentifier "$KIMLIK_KOK"
pl "$P" CFBundleShortVersionString "$SURUM"
pl "$P" CFBundleVersion "$SURUM"
for ek in "" " (GPU)" " (Plugin)" " (Renderer)"; do
  ESKI="$C/Frameworks/Electron Helper$ek.app"
  [ -d "$ESKI" ] || continue
  YENI="$C/Frameworks/Bridg3 Helper$ek.app"
  mv "$ESKI" "$YENI"
  mv "$YENI/Contents/MacOS/Electron Helper$ek" "$YENI/Contents/MacOS/Bridg3 Helper$ek"
  HP="$YENI/Contents/Info.plist"
  pl "$HP" CFBundleExecutable "Bridg3 Helper$ek"
  pl "$HP" CFBundleName "Bridg3 Helper$ek"
  pl "$HP" CFBundleDisplayName "Bridg3 Helper$ek"
  KIMLIK=$(echo "$ek" | tr -d ' ()' | tr '[:upper:]' '[:lower:]')
  pl "$HP" CFBundleIdentifier "$KIMLIK_KOK.helper${KIMLIK:+.$KIMLIK}"
done
if [ -f "$SIMGE" ]; then
  zsh "$DEPO/simge/simge-uret.sh" "$SIMGE" "$CALISMA/simge" >/dev/null # depoya yazmaz
  cp "$CALISMA/simge/bridg3.icns" "$C/Resources/bridg3.icns"
  pl "$P" CFBundleIconFile bridg3.icns
  mv "$C/Resources/electron.icns" "$CALISMA/electron.icns"
fi

# 3) Uygulama ağacı: depo düzeni içeri gömülür; giriş (index.js) ve sigorta (baslatici.js) kökte.
# Mimari: Electron ikilisinin kendisinden (lipo); x86_64 → x64 (Node adı). Bulunamazsa bu makinenin mimarisi.
MIMARI=$(/usr/bin/lipo -archs "$C/MacOS/Bridg3" 2>/dev/null || uname -m)
case "$MIMARI" in arm64) NMIMARI=arm64 ;; x86_64) NMIMARI=x64; MIMARI=x86_64 ;; *) echo "Tek mimarili Electron gerekli: $MIMARI"; exit 1 ;; esac
APP="$C/Resources/app"
if [ "$TUR" = kendi ]; then
  "$NODE" "$DEPO/masaustu/paket/agac.js" "$APP" --tur kendi --mimari "$NMIMARI"
  # cloudflared (Apache-2.0): Resources/bin/cloudflared-darwin-<mimari>; sabit sürüm ve özet tunel.js'te.
  "$NODE" "$DEPO/masaustu/paket/cloudflared-al.js" "$C/Resources/bin" "$NMIMARI"
  chmod 755 "$C/Resources/bin"
  # Üçüncü taraf lisansları: kendi listemiz + Electron/Chromium'un kendi lisans dosyaları.
  mkdir -p "$C/Resources/LISANSLAR"
  cp "$DEPO/masaustu/ana/ucuncu/LISANSLAR.txt" "$C/Resources/LISANSLAR/LISANSLAR.txt"
  for l in LICENSE LICENSES.chromium.html; do [ -f "${ELECTRON:h}/$l" ] && cp "${ELECTRON:h}/$l" "$C/Resources/LISANSLAR/electron-$l"; done
else
  "$NODE" "$DEPO/masaustu/paket/agac.js" "$APP"
fi
cat > "$APP/package.json" <<EOF
{ "name": "bridg3-masaustu", "productName": "Bridg3", "version": "$SURUM", "private": true, "main": "index.js" }
EOF
cp "$DEPO/masaustu/paket/giris.js" "$APP/index.js"
cp "$DEPO/masaustu/baslatici/baslatici.js" "$APP/baslatici.js"

# 4) Geçici (ad-hoc) imza: paket değişti; Developer ID / notarization yok.
codesign --force --deep --sign - "$PAKET" >/dev/null 2>&1

# 5) Disk görüntüsü: Bridg3.app + /Applications kısayolu, sıkıştırılmış (UDZO).
DMG="$CIKTI/Bridg3-$SURUM$AD_EK-$NMIMARI.dmg"
mkdir -p "$CIKTI"
if [ -e "$DMG" ]; then mkdir -p "$HOME/.Trash"; mv "$DMG" "$HOME/.Trash/Bridg3-$SURUM$AD_EK-$NMIMARI-$(date +%s).dmg"; fi
SAHNE="$CALISMA/dmg"
mkdir -p "$SAHNE"
ditto "$PAKET" "$SAHNE/Bridg3.app"
ln -s /Applications "$SAHNE/Applications"
hdiutil create -quiet -volname "Bridg3 $SURUM" -srcfolder "$SAHNE" -fs HFS+ -format UDZO -ov "$DMG"
( cd "$CIKTI" && shasum -a 256 "${DMG:t}" > "${DMG:t}.sha256" )
echo "Hazir: $DMG ($(du -h "$DMG" | cut -f1))"
if [ "$TUR" = kendi ]; then
  # Zip: aynı Bridg3.app (sağ tık > Aç gerekir); ditto izinleri ve sembolik bağları korur.
  ZIP="$CIKTI/Bridg3-$SURUM$AD_EK-$NMIMARI.zip"
  if [ -e "$ZIP" ]; then mv "$ZIP" "$HOME/.Trash/Bridg3-$SURUM$AD_EK-$NMIMARI-$(date +%s).zip"; fi
  ditto -c -k --sequesterRsrc --keepParent "$PAKET" "$ZIP"
  ( cd "$CIKTI" && shasum -a 256 "${ZIP:t}" > "${ZIP:t}.sha256" )
  echo "Hazir: $ZIP ($(du -h "$ZIP" | cut -f1))"
  cp "$DEPO/masaustu/paket/KURULUM.md" "$CIKTI/KURULUM.md" # iki mimari için tek not: önkoşullar (Node.js LTS, Claude Code) bağlantılı
fi
echo "$(cut -d' ' -f1 "$DMG.sha256")  sha256"
echo "Imzasiz (ad-hoc): kurmak icin Bridg3.app'i Uygulamalar'a surukleyin, ilk acilista sag tik > Ac."
