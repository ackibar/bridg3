#!/bin/zsh
# Mac'te Bridg3 uygulaması: "~/Applications/Bridg3.app" (Bridg3.command ve osacompile başlatıcısının yerine).
# Gerçek bir .app paketidir: Terminal penceresi açmaz, Dock'ta ve Cmd+Tab'da "Bridg3" adı ve simgesiyle görünür.
# Nasıl: masaustu/node_modules'teki Electron.app kopyalanır; ikili, yardımcılar, ad, kimlik ve simge Bridg3 yapılır (hiçbir
# yerde "Electron" görünmez; simge simge/bridg3-1024.png'den, simge/simge-uret.sh ile); içine yalnız küçük bir
# başlatıcı konur (Contents/Resources/app): PATH'i tamamlar (~/.local/bin, /opt/homebrew/bin, /usr/local/bin), deneme
# ortamını temizler ve uygulamayı kaynaktan (~/cihaz-koprusu/masaustu/ana/ana.js) yükler. Kaynak güncellenince yeniden
# kurmak gerekmez; Electron sürümü değişince (npm) bir kez yeniden çalıştırın. Tek örnektir: açıksa pencere öne gelir
# (Bridg3.command ile açılmış olsa da: userData ve kilit aynı, ~/Library/Application Support/Bridg3).
# İki hesap tek uygulamada (masaustu/ana/hesaplar.js): ayrı "Bridg3 2.app" gerekmez.
#   Kullanım: zsh kur-bridg3-mac.sh            (→ ~/Applications/Bridg3.app; eskisi ~/cihaz-koprusu-yedek'e taşınır)
#             zsh kur-bridg3-mac.sh /tmp/x/Bridg3.app   (deneme: başka yere kurar, eskisine dokunmaz)
set -e
DEPO="${BRIDG3_DEPO:-${0:A:h}}"
HEDEF="${1:-$HOME/Applications/Bridg3.app}"
YEDEK="$HOME/cihaz-koprusu-yedek"
GUNLUK="$YEDEK/masaustu-calisma.log"
ELECTRON="$DEPO/masaustu/node_modules/electron/dist/Electron.app"
SIMGE="$DEPO/simge/bridg3-1024.png"

[ -d "$ELECTRON" ] || { echo "Electron yok: cd $DEPO/masaustu && npm ci"; exit 1; }
[ -f "$DEPO/masaustu/ana/hesaplar.js" ] || { echo "Kaynak eski (ana/hesaplar.js yok): $DEPO güncellenmeli"; exit 1; }
[ -f "$DEPO/masaustu/baslatici/baslatici.js" ] || { echo "Kaynak eski (baslatici/baslatici.js yok): $DEPO güncellenmeli"; exit 1; }
CALISMA=$(mktemp -d)
trap 'rm -rf "$CALISMA"' EXIT
PAKET="$CALISMA/Bridg3.app"

# 1) Electron.app kopyası (genişletilmiş öznitelikler ve karantina olmadan).
ditto --norsrc --noextattr "$ELECTRON" "$PAKET"

# 2) Ad, kimlik, simge: hiçbir yerde "Electron" görünmesin (Dock, Cmd+Tab, uygulama menüsü, Etkinlik Monitörü,
#    bildirimler). Ana ikili ve yardımcı paketler (electron-packager'ın yaptığı gibi) "Bridg3" / "Bridg3 Helper (…)" olur;
#    Electron yardımcıları ana paketin adıyla arar, ikisi birlikte değişir. Electron Framework adı değişmez (görünmez).
C="$PAKET/Contents"
pl() { /usr/libexec/PlistBuddy -c "Set :$2 $3" "$1" >/dev/null 2>&1 || /usr/libexec/PlistBuddy -c "Add :$2 string $3" "$1"; }
mv "$C/MacOS/Electron" "$C/MacOS/Bridg3"
P="$C/Info.plist"
SURUM=$(/usr/bin/plutil -extract version raw -o - "$DEPO/masaustu/package.json" 2>/dev/null || echo 0.1.1)
pl "$P" CFBundleExecutable Bridg3
pl "$P" CFBundleName Bridg3
pl "$P" CFBundleDisplayName Bridg3
pl "$P" CFBundleIdentifier com.bridg3.app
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
  pl "$HP" CFBundleIdentifier "com.bridg3.app.helper${KIMLIK:+.$KIMLIK}"
done
# Simge tek kaynaktan: simge/bridg3-1024.png → simge/bridg3.icns (simge/simge-uret.sh; logo değişince yalnız PNG değişir).
if [ -f "$SIMGE" ]; then
  zsh "$DEPO/simge/simge-uret.sh" "$SIMGE" "$CALISMA/simge" >/dev/null # depoya yazmaz
  cp "$CALISMA/simge/bridg3.icns" "$C/Resources/bridg3.icns"
  pl "$P" CFBundleIconFile bridg3.icns
  rm -f "$C/Resources/electron.icns"
fi

# 3) Başlatıcı: Resources/app varsa Electron varsayılan uygulama yerine onu açar. productName "Bridg3" → userData
#    ~/Library/Application Support/Bridg3 (bugünkü uygulamayla aynı: ayarlar, sohbet sahipleri, tek örnek kilidi).
mkdir -p "$PAKET/Contents/Resources/app"
cat > "$PAKET/Contents/Resources/app/package.json" <<EOF
{ "name": "bridg3-masaustu", "productName": "Bridg3", "version": "$SURUM", "private": true, "main": "index.js" }
EOF
cat > "$PAKET/Contents/Resources/app/index.js" <<EOF
// Bridg3.app başlatıcısı (kur-bridg3-mac.sh yazdı): uygulamayı kaynaktan yükler. Finder'dan açılınca PATH kısadır;
// claude ve MCP sunucuları (node) bulunabilsin. Deneme ortamı (KOPRU_DIZIN, BRIDG3_PROFIL…) sızmasın. Çıktı günlüğe.
const fs = require('fs');
const path = require('path');
const os = require('os');
const KAYNAK = '$DEPO/masaustu';
const GUNLUK = '$GUNLUK';
const ev = os.homedir();
process.env.PATH = [...new Set([path.join(ev, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(':')])].join(':');
for (const k of ['ELECTRON_RUN_AS_NODE', 'KOPRU_DIZIN', 'KOPRU_DIZIN_2', 'CLAUDE_CONFIG_DIR', 'BRIDG3_PROFIL', 'BRIDG3_KANCASIZ', 'BRIDG3_DENEME', 'BRIDG3_USERDATA', 'BRIDG3_DUMAN', 'BRIDG3_DUMAN_BEKLENEN']) delete process.env[k];
try {
  fs.mkdirSync(path.dirname(GUNLUK), { recursive: true });
  const akis = fs.createWriteStream(GUNLUK, { flags: 'a' });
  for (const s of [process.stdout, process.stderr]) { const yaz = s.write.bind(s); s.write = (p, ...a) => { akis.write(p); return yaz(p, ...a); }; }
} catch {}
// Paketteki Electron kaynağınkinden farklıysa (npm güncellemesi) uyar: node-pty gibi yerel modüller uyuşmayabilir.
try {
  const kaynakSurum = require(path.join(KAYNAK, 'node_modules', 'electron', 'package.json')).version;
  if (kaynakSurum !== process.versions.electron) console.error('[Bridg3.app] Electron ' + process.versions.electron + ', kaynak ' + kaynakSurum + ': kur-bridg3-mac.sh yeniden çalıştırılmalı');
} catch {}
// Ana kod: kaynaktan; açılışta 20 sn içinde çökerse ya da önceki açılış öldüyse son sağlam kopyadan (baslatici.js, duman testi geçince
// ~/.cihaz-koprusu-masaustu/saglam/ altına alınan kopya). baslatici.js kurulum anında paketin içine kopyalanır (kaynak bozuksa da yüklenir).
require('./baslatici').baslat({ electron: require('electron'), kaynak: KAYNAK, durumDizini: path.join(ev, '.cihaz-koprusu-masaustu') });
EOF
cp "$DEPO/masaustu/baslatici/baslatici.js" "$PAKET/Contents/Resources/app/baslatici.js"

# 4) İmza (paket değişti: yerel, geçici imza) ve yerleştirme. Eski başlatıcı silinmez, yedeğe taşınır.
codesign --force --deep --sign - "$PAKET" >/dev/null 2>&1
mkdir -p "$(dirname "$HEDEF")"
if [ -e "$HEDEF" ]; then
  mkdir -p "$YEDEK"
  ESKI="$YEDEK/$(basename "$HEDEF" .app)-eski-$(date +%Y%m%d-%H%M%S).app"
  mv "$HEDEF" "$ESKI"
  echo "Eski paket yedeğe taşındı: $ESKI"
fi
ditto "$PAKET" "$HEDEF"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$HEDEF"
echo "Hazır: $HEDEF"
[ -d "$HOME/Applications/Bridg3 2.app" ] && echo "Not: \"$HOME/Applications/Bridg3 2.app\" artık gerekmez (dokunulmadı); kaldırmak isterseniz çöpe atın." || true
