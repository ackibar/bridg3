#!/bin/zsh
# Uygulama simgelerini tek kaynaktan üretir: simge/bridg3-1024.png → simge/bridg3.icns (Mac paketi, kur-bridg3-mac.sh)
# ve simge/bridg3.ico (Windows; 16–256 px PNG'li). Logo değişince yalnız bridg3-1024.png değiştirilip bu betik çalıştırılır
# (kur-bridg3-mac.sh her kurulumda geçici klasöre üretir; kur-bridg3.ps1 hazır bridg3.ico'yu kullanır). Yalnız sips + iconutil + python3 standart kitaplığı (Pillow gerekmez).
# Uygulama içindeki Dock / pencere / bildirim simgesi doğrudan bridg3-1024.png'den okunur (masaustu/ana/ana.js).
# Hedef klasör verilmezse Android simgeleri de üretilir (android/.../res/mipmap-* ve drawable/ic_stat_bridg3.xml; SVG → PNG için
# headless Chrome, yoksa atlanır). ANDROID_ONIZLEME=/yol/onizleme.png verilirse maske önizlemesi de çıkar.
#   Kullanım: zsh simge/simge-uret.sh [kaynak.png] [hedef klasör]   (varsayılan: simge/)
set -e
KLASOR="${0:A:h}"
KAYNAK="${1:-$KLASOR/bridg3-1024.png}"
HEDEF="${2:-$KLASOR}"
mkdir -p "$HEDEF"
[ -f "$KAYNAK" ] || { echo "Kaynak simge yok: $KAYNAK"; exit 1; }
CALISMA=$(mktemp -d)
trap 'rm -rf "$CALISMA"' EXIT

# Mac: iconset → icns
mkdir "$CALISMA/bridg3.iconset"
for n in 16 32 128 256 512; do
  sips -z $n $n "$KAYNAK" --out "$CALISMA/bridg3.iconset/icon_${n}x${n}.png" >/dev/null
  sips -z $((n * 2)) $((n * 2)) "$KAYNAK" --out "$CALISMA/bridg3.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$CALISMA/bridg3.iconset" -o "$HEDEF/bridg3.icns"

# Windows: PNG gömülü ICO (Vista+): 16, 24, 32, 48, 64, 128, 256
for n in 16 24 32 48 64 128 256; do sips -z $n $n "$KAYNAK" --out "$CALISMA/ico-$n.png" >/dev/null; done
python3 -I - "$CALISMA" "$HEDEF/bridg3.ico" <<'PY'
import struct, sys
d, hedef = sys.argv[1], sys.argv[2]
boylar = [16, 24, 32, 48, 64, 128, 256]
veriler = [open(f"{d}/ico-{n}.png", "rb").read() for n in boylar]
bas = struct.pack("<HHH", 0, 1, len(boylar))
kayit, yer = b"", 6 + 16 * len(boylar)
for n, v in zip(boylar, veriler):
    kayit += struct.pack("<BBBBHHII", n % 256, n % 256, 0, 0, 1, 32, len(v), yer)
    yer += len(v)
open(hedef, "wb").write(bas + kayit + b"".join(veriler))
PY
echo "Üretildi: $HEDEF/bridg3.icns, $HEDEF/bridg3.ico"

# Android: başlatıcı simgeleri (kare + yuvarlak eski tip, uyarlanabilir ön/arka katman) ve tek renk beyaz bildirim simgesi.
# Yalnız hedef klasör verilmeden çalıştırılınca (kur-bridg3-mac.sh geçici klasöre üretir, depoya yazmaz).
[ -n "$2" ] && exit 0
RES="${ANDROID_RES:-$KLASOR/../android/android/app/src/main/res}"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -d "$RES" ] || { echo "Android res klasörü yok, atlandı: $RES"; exit 0; }
[ -x "$CHROME" ] || { echo "Chrome yok, Android simgeleri atlandı ($CHROME)"; exit 0; }
RES="${RES:A}"
mkdir "$CALISMA/android"
# SVG'ler: ön plan logosu uyarlanabilir maskenin güvenli alanında (108 dp tuvalde ortadaki 66 dp daire) kalacak şekilde küçültülür.
python3 -I - "$KLASOR" "$CALISMA/android" "$RES" "${ANDROID_ONIZLEME:-}" <<'PY'
import re, sys
kaynak, d, res, onizleme = sys.argv[1:5]
def ic(ad):  # SVG'nin <svg> sarmalı içindeki içerik
    return re.search(r"<svg[^>]*>(.*)</svg>", open(f"{kaynak}/{ad}").read(), re.S).group(1)
logo, arka = ic("bridg3-on.svg"), ic("bridg3-arka.svg")
def svg(govde): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{govde}</svg>'
def olcek(k, govde): return f'<g transform="translate(512 512) scale({k}) translate(-512 -512)">{govde}</g>'
# Logonun merkeze en uzak noktası (halkaların dış köşesi) ≈ 296 birim; 66 dp güvenli daire 1024'lük tuvalde 313 birim yarıçap.
ON_OLCEK = 0.84  # görünen 72 dp'de logo Mac simgesindeki oranla aynı (~%66 genişlik)
assert 296 * ON_OLCEK < 33 / 108 * 1024
open(f"{d}/on.svg", "w").write(svg(olcek(ON_OLCEK, logo)))
open(f"{d}/yuvarlak.svg", "w").write(svg(f'<clipPath id="y"><circle cx="512" cy="512" r="512"/></clipPath>'
                                          f'<g clip-path="url(#y)">{arka}</g>{olcek(1.15, logo)}'))
# Bildirim simgesi: halkalar kesişim boşluklu açık yollar (VectorDrawable maske desteklemez); çizgi logodan kalın, 24 dp'de ~2 dp kenar payı.
K, G = 46, 37  # çizgi kalınlığı, kesişim boşluğunun yarı boyu (logoda 34 / 33)
h1 = f"M567,{452 + G} V510 A62,62 0 0 1 505,572 H319 A62,62 0 0 1 257,510 V414 A62,62 0 0 1 319,352 H505 A62,62 0 0 1 567,414 V{452 - G}"
h2 = f"M457,{572 - G} V514 A62,62 0 0 1 519,452 H705 A62,62 0 0 1 767,514 V610 A62,62 0 0 1 705,672 H519 A62,62 0 0 1 457,610 V{572 + G}"
V = 660; T = V // 2 - 512
yol = lambda h: (f'    <path android:strokeColor="#FFFFFFFF" android:strokeWidth="{K}" android:fillColor="#00000000"\n'
                 f'        android:pathData="{h}"/>')
open(f"{res}/drawable/ic_stat_bridg3.xml", "w").write(f"""<?xml version="1.0" encoding="utf-8"?>
<!-- Bildirim çubuğu simgesi: Bridg3 logosunun (iç içe iki halka) tek renk beyaz hali. simge/simge-uret.sh üretir. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="{V}" android:viewportHeight="{V}">
  <group android:translateX="{T}" android:translateY="{T}">
{yol(h1)}
{yol(h2)}
  </group>
</vector>
""")
open(f"{d}/bildirim.svg", "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-T} {-T} {V} {V}">'
    + "".join(f'<path d="{h}" fill="none" stroke="#fff" stroke-width="{K}"/>' for h in (h1, h2)) + "</svg>")
if onizleme:  # kare, yuvarlak, uyarlanabilir maskeler (daire, squircle, yuvarlak kare, damla), katmanlar ve bildirim simgesi
    m = f"file://{res}/mipmap-xxxhdpi"
    def uy(maske, ad):
        return (f'<figure><div class="uy" style="{maske}"><img src="{m}/ic_launcher_background.png">'
                f'<img src="{m}/ic_launcher_foreground.png"></div><figcaption>{ad}</figcaption></figure>')
    sq = "M96,0 C19.2,0 0,19.2 0,96 C0,172.8 19.2,192 96,192 C172.8,192 192,172.8 192,96 C192,19.2 172.8,0 96,0Z"
    hucre = "".join([
        f'<figure><img class="es" src="{m}/ic_launcher.png"><figcaption>ic_launcher (kare)</figcaption></figure>',
        f'<figure><img class="es" src="{m}/ic_launcher_round.png"><figcaption>ic_launcher_round</figcaption></figure>',
        uy("clip-path:circle(50%)", "uyarlanabilir: daire"),
        uy(f"clip-path:path('{sq}')", "uyarlanabilir: squircle"),
        uy("border-radius:22%", "uyarlanabilir: yuvarlak kare"),
        uy("border-radius:50% 50% 50% 12%", "uyarlanabilir: damla"),
        f'<figure><div class="tam"><img src="{m}/ic_launcher_background.png"><img src="{m}/ic_launcher_foreground.png">'
        f'<i></i></div><figcaption>katmanlar + 66 dp güvenli alan</figcaption></figure>',
        f'<figure><div class="bil"><img src="file://{d}/bildirim.svg"></div><figcaption>ic_stat_bridg3 (bildirim)</figcaption></figure>',
    ])
    open(f"{d}/onizleme.html", "w").write(f"""<!doctype html><meta charset="utf-8"><style>
body{{margin:0;padding:40px;background:#e9e9ee;font:15px -apple-system,sans-serif;color:#333;display:grid;
grid-template-columns:repeat(4,250px);gap:30px 20px;justify-items:center}}
figure{{margin:0;text-align:center}} figcaption{{margin-top:10px}}
.es{{width:192px;height:192px;display:block}}
.uy{{width:192px;height:192px;overflow:hidden;position:relative}}
.uy img{{position:absolute;width:288px;height:288px;left:-48px;top:-48px}}
.tam{{width:192px;height:192px;position:relative}} .tam img{{position:absolute;inset:0;width:192px;height:192px}}
.tam i{{position:absolute;left:37.3px;top:37.3px;width:117.4px;height:117.4px;border:1px dashed #ff3b6b;border-radius:50%;box-sizing:border-box}}
.bil{{width:192px;height:192px;background:#2F7BFF;border-radius:24px;display:grid;place-items:center}} .bil img{{width:96px;height:96px}}
</style>{hucre}""")
PY
cr() { "$CHROME" --headless=new --user-data-dir=/tmp/logo/cr --default-background-color=00000000 --mute-audio --hide-scrollbars \
         --force-device-scale-factor=1 --window-size=$2 --screenshot="$3" "file://$1" >/dev/null 2>&1; }
cr "$CALISMA/android/on.svg" 1024,1024 "$CALISMA/android/on.png"
cr "$CALISMA/android/yuvarlak.svg" 1024,1024 "$CALISMA/android/yuvarlak.png"
cr "$KLASOR/bridg3-arka.svg" 1024,1024 "$CALISMA/android/arka.png"
for yog boy in mdpi 48 hdpi 72 xhdpi 96 xxhdpi 144 xxxhdpi 192; do
  M="$RES/mipmap-$yog"; mkdir -p "$M"; k=$((boy * 9 / 4))  # uyarlanabilir katman 108 dp = başlatıcı 48 dp × 2.25
  sips -z $boy $boy "$KAYNAK" --out "$M/ic_launcher.png" >/dev/null
  sips -z $boy $boy "$CALISMA/android/yuvarlak.png" --out "$M/ic_launcher_round.png" >/dev/null
  sips -z $k $k "$CALISMA/android/on.png" --out "$M/ic_launcher_foreground.png" >/dev/null
  sips -z $k $k "$CALISMA/android/arka.png" --out "$M/ic_launcher_background.png" >/dev/null
done
echo "Üretildi: $RES/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}, $RES/drawable/ic_stat_bridg3.xml"
if [ -n "${ANDROID_ONIZLEME:-}" ]; then
  mkdir -p "${ANDROID_ONIZLEME:h}"
  cr "$CALISMA/android/onizleme.html" 1140,600 "$ANDROID_ONIZLEME" && echo "Önizleme: $ANDROID_ONIZLEME"
fi
