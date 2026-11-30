#!/bin/zsh
# Windows x64 "kendi kurulumu" paketi: Mac'te çapraz derlenir, Windows makinesine dokunmaz. `npm run paket:kendi:win` (masaustu).
# Kurulum yapmaz, çalışan uygulamaya ya da servise dokunmaz: her şey geçici klasörde kurulur, yalnız .zip çıkar.
# Nasıl:
#   - Electron: kurulu electron sürümünün resmi win32-x64 zip'i (paket/electron-x64-al.js --platform win32): SHASUMS256.txt ve
#     electron paketinin checksums.json'ı ile doğrulanır, ~/Library/Caches/bridg3-paket'e açılır. electron.exe → Bridg3.exe.
#   - Uygulama ağacı resources/app (paket/agac.js --tur kendi --platform win32): Mac paketiyle aynı süzgeç; node-pty'ye Mac
#     ön derlemeleri yerine npm tarball'ından (package-lock sha512) çıkarılan prebuilds/win32-x64 konur (paket/node-pty-al.js).
#   - cloudflared windows-amd64 (tunel.js'teki sabit sürüm + SHA-256) → resources/bin/cloudflared.exe.
#   - Lisanslar resources/LISANSLAR/. Simge ve sürüm bilgisi exe'ye YAZILMAZ (rcedit Mac'te wine ister; bilerek atlandı).
#   - İmza yok: Windows SmartScreen ilk açılışta uyarır ("Ek bilgi > Yine de çalıştır").
# Çıktı: <depo>/dagitim/Bridg3-<sürüm>-kendi-win-x64.zip (+ .sha256, KURULUM-WINDOWS.md). BRIDG3_DAGITIM ile değişir.
# Depo: BRIDG3_DEPO (varsayılan bu betiğin deposu); node_modules (electron, node-pty, xterm) depo/masaustu altında olmalı.
set -e
BETIK="${0:A}"
DEPO="${BRIDG3_DEPO:-${BETIK:h:h:h}}"
CIKTI="${BRIDG3_DAGITIM:-$DEPO/dagitim}"
NODE="${BRIDG3_NODE:-$(command -v node)}"
M="$DEPO/masaustu"
[ -n "$NODE" ] || { echo "node bulunamadi"; exit 1; }
[ -f "$M/paket/agac.js" ] || { echo "Depo eski (paket/agac.js yok): $DEPO"; exit 1; }
[ -d "$M/node_modules/electron" ] || { echo "Bagimlilik yok: cd $M && npm ci"; exit 1; }
SURUM=$("$NODE" -p "require('$M/package.json').version")

CALISMA=$(mktemp -d)
# Geçici klasör çıkışta silinmez, çöpe taşınır (rm -rf kullanılmaz).
trap '[ -d "$CALISMA" ] && mv "$CALISMA" "$HOME/.Trash/bridg3-paket-win-$(date +%s)-$$" 2>/dev/null || true' EXIT

# 1) Doğrulanmış indirmeler (önbellekten gelir; ilk seferde indirilir).
ESURUM=$(cd "$M" && "$NODE" -p "require('electron/package.json').version")
ELECTRON=$(cd "$M" && "$NODE" paket/electron-x64-al.js "$ESURUM" --platform win32) || exit 1
ELECTRON="${ELECTRON##*$'\n'}"
[ -f "$ELECTRON/electron.exe" ] || { echo "Electron win32-x64 yok: $ELECTRON"; exit 1; }
PTY=$(cd "$M" && "$NODE" paket/node-pty-al.js) || exit 1
PTY="${PTY##*$'\n'}"

# 2) Electron kopyası: önbellek işaretleri (.tamam, .indirilen.zip) ve varsayılan uygulama girmez.
P="$CALISMA/Bridg3"
mkdir -p "$P"
( cd "$ELECTRON" && tar -cf - --exclude ./.tamam --exclude ./.indirilen.zip --exclude ./resources/default_app.asar . ) | ( cd "$P" && tar -xf - )
mv "$P/electron.exe" "$P/Bridg3.exe"
mkdir -p "$P/resources/LISANSLAR"
for l in LICENSE LICENSES.chromium.html; do [ -f "$P/$l" ] && mv "$P/$l" "$P/resources/LISANSLAR/electron-$l"; done
cp "$M/ana/ucuncu/LISANSLAR.txt" "$P/resources/LISANSLAR/LISANSLAR.txt"

# 3) Uygulama ağacı (kendi kurulumu, win32): giriş (index.js) ve sigorta (baslatici.js) kökte.
APP="$P/resources/app"
"$NODE" "$M/paket/agac.js" "$APP" --tur kendi --mimari x64 --platform win32 --pty "$PTY"
cat > "$APP/package.json" <<EOF
{ "name": "bridg3-masaustu", "productName": "Bridg3", "version": "$SURUM", "private": true, "main": "index.js" }
EOF
cp "$M/paket/giris.js" "$APP/index.js"
cp "$M/baslatici/baslatici.js" "$APP/baslatici.js"

# 4) cloudflared (Apache-2.0): resources/bin/cloudflared.exe (tunel.js ikiliBul Windows'ta bu adı da arar).
"$NODE" "$M/paket/cloudflared-al.js" "$CALISMA/cf" x64 win32
mkdir -p "$P/resources/bin"
mv "$CALISMA/cf/cloudflared-win32-x64.exe" "$P/resources/bin/cloudflared.exe"

# 5) Zip (kökte Bridg3/ klasörü), özet ve kurulum notu.
ZIP="$CIKTI/Bridg3-$SURUM-kendi-win-x64.zip"
mkdir -p "$CIKTI" "$HOME/.Trash"
if [ -e "$ZIP" ]; then mv "$ZIP" "$HOME/.Trash/Bridg3-$SURUM-kendi-win-x64-$(date +%s).zip"; fi
( cd "$CALISMA" && COPYFILE_DISABLE=1 zip -qrX -9 "$ZIP" Bridg3 )
( cd "$CIKTI" && shasum -a 256 "${ZIP:t}" > "${ZIP:t}.sha256" )
cp "$M/paket/KURULUM-WINDOWS.md" "$CIKTI/KURULUM-WINDOWS.md"
echo "Hazir: $ZIP ($(du -h "$ZIP" | cut -f1))"
echo "$(cut -d' ' -f1 "$ZIP.sha256")  sha256"
echo "Imzasiz: Windows'ta SmartScreen uyarir (Ek bilgi > Yine de calistir). Simge/surum bilgisi yok (rcedit atlandi)."
