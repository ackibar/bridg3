# Windows'ta Bridg3 masaüstü başlatıcısı (Mac: kur-bridg3-mac.sh). Tek uygulama: Hesap 1 (~/.cihaz-koprusu) ve varsa
# Ek hesap (~/.cihaz-koprusu-2, Claude ~/.claude-ikinci) aynı pencerede çalışır (masaustu/ana/hesaplar.js); sohbet açarken
# hesap seçilir. Ayrı "Bridg3 2" artık gerekmez: -Profil 2 hiçbir şey kurmaz, eski kısayolların nasıl kaldırılacağını yazar.
# Tek örnektir: açıksa pencereyi öne getirir. userData %APPDATA%\Bridg3.
# Kurduğu: %LOCALAPPDATA%\Programs\<ad>\ (penceresiz VBS + package.json + index.js + baslatici.js + simge), Başlat menüsü ve masaüstünde "<ad>.lnk".
# Kaynak varsayılan olarak servis kopyası ~\cihaz-koprusu\masaustu: kısayol başlatıcı yedeği (baslatici.js) üzerinden oradan açar,
# kopya güncellenince yeniden kurmak gerekmez (yeniden çalıştırmak başlatıcıyı günceller); açılışta çökerse son sağlam kopyadan
# (~/.cihaz-koprusu-masaustu/saglam/) açar. Betik npm çalıştırmaz; eksik varsa gereken komutu yazıp durur.
#   Kuru çalıştırma (hiçbir şey yazmaz): .\kur-bridg3.ps1 -WhatIf
#   Başka kaynak:                        .\kur-bridg3.ps1 -Masaustu C:\yol\cihaz-koprusu\masaustu
[CmdletBinding(SupportsShouldProcess)]
param(
  [ValidateSet(1, 2)][int]$Profil = 1, # geriye uyum: 2 artık kurulmaz (tek uygulama)
  [string]$Masaustu = (Join-Path $env:USERPROFILE 'cihaz-koprusu\masaustu')
)
$ErrorActionPreference = 'Stop'
$Masaustu = [IO.Path]::GetFullPath($Masaustu)
$ev = $env:USERPROFILE

# Eski "Bridg3 2" (Ek hesap ayrı örneği) artık gerekmez: Ek hesap tek Bridg3'te. Var olan kısayollara dokunulmaz.
if ($Profil -ne 1) {
  "Bridg3 2 artık gerekmez: Ek hesap tek Bridg3 uygulamasında açılır (sohbet açarken hesap seçilir). Kurmak için: .\kur-bridg3.ps1"
  $eski = Join-Path $env:LOCALAPPDATA 'Programs\Bridg3 2'
  if (Test-Path $eski) {
    "Eski Bridg3 2 kısayolları kaldırılabilir (dokunulmadı; önce Bridg3 2'yi kapatın):"
    "  Remove-Item `"$([Environment]::GetFolderPath('Programs'))\Bridg3 2.lnk`", `"$([Environment]::GetFolderPath('Desktop'))\Bridg3 2.lnk`""
    "  Remove-Item -Recurse `"$eski`""
    "  ~\.claude-ikinci ve ~\.cihaz-koprusu-2 ek hesabındır: SİLMEYİN."
  }
  exit 0
}
$ad = 'Bridg3'
$argumanlar = ''
$hedef = Join-Path $env:LOCALAPPDATA "Programs\$ad"
$electron = Join-Path $Masaustu 'node_modules\electron\dist\electron.exe'
$baslaticiKaynak = Join-Path $Masaustu 'baslatici\baslatici.js'
$baslaticiHedef = Join-Path $hedef 'baslatici.js'
$paketJson = Join-Path $hedef 'package.json'
$indexJs = Join-Path $hedef 'index.js'
$vbs = Join-Path $hedef "$ad.vbs"
$ico = Join-Path $hedef "$ad.ico"
$kaynakSimge = Join-Path $Masaustu '..\simge\bridg3-1024.png'
$kuru = [bool]$WhatIfPreference
$uygulamaKimligi = 'com.bridg3.app'

# WScript.Shell kısayol nesnesi AppUserModelID yazamaz; Windows Property Store API'sini kullan.
if (-not ('Bridg3.KisayolKimligi' -as [type])) {
  Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Bridg3 {
  [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr pwszVal; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore { uint GetCount(); void GetAt(uint i, out PROPERTYKEY key); void GetValue(ref PROPERTYKEY key, out PROPVARIANT value); void SetValue(ref PROPERTYKEY key, ref PROPVARIANT value); void Commit(); }
  public static class KisayolKimligi {
    [DllImport("shell32.dll", CharSet=CharSet.Unicode, PreserveSig=false)] static extern void SHGetPropertyStoreFromParsingName(string path, IntPtr bind, int flags, ref Guid iid, out IPropertyStore store);
    public static void Yaz(string path, string id) {
      Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); IPropertyStore store;
      SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out store);
      PROPERTYKEY key = new PROPERTYKEY { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
      PROPVARIANT value = new PROPVARIANT { vt = 31, pwszVal = Marshal.StringToCoTaskMemUni(id) };
      try { store.SetValue(ref key, ref value); store.Commit(); } finally { Marshal.FreeCoTaskMem(value.pwszVal); Marshal.ReleaseComObject(store); }
    }
  }
}
'@
}

# Kaynak hazır değilse dur ve ne yapılacağını yaz (kuru kipte uyarıp devam eder).
$eksik = @()
if (-not (Test-Path (Join-Path $Masaustu 'ana\hesaplar.js'))) { $eksik += "iki hesap desteği yok: $Masaustu\ana\hesaplar.js" }
if (-not (Test-Path $baslaticiKaynak)) { $eksik += "başlatıcı yedeği yok: $baslaticiKaynak" }
if (-not (Test-Path $electron)) { $eksik += "Electron yok: $electron" }
if ($eksik) {
  $eksik | ForEach-Object { Write-Warning $_ }
  $kok = Split-Path $Masaustu
  Write-Warning "Önce `"$kok`" kopyasını güncel kaynakla (vsc-birlesik) güncelleyin, sonra:"
  Write-Warning "  cd `"$Masaustu`"; npm ci"
  Write-Warning "ve bu betiği yeniden çalıştırın: .\kur-bridg3.ps1"
  if (-not $kuru) { exit 1 }
}

# Başlatıcı paketi (%LOCALAPPDATA%\Programs\Bridg3): package.json + index.js + baslatici.js (Mac: Resources/app).
# Kaynak bozuksa bile baslatici.js buradan yüklenir ve son sağlam kopyaya (~/.cihaz-koprusu-masaustu/saglam/) düşer.
$paketKaynagi = Join-Path $Masaustu 'package.json'
$surum = try { (Get-Content -Raw $paketKaynagi | ConvertFrom-Json).version } catch { $null }
if (-not $surum) { $surum = '0.1.1' }
$paketMetin = "{ `"name`": `"bridg3-masaustu`", `"productName`": `"Bridg3`", `"version`": `"$surum`", `"private`": true, `"main`": `"index.js`" }"
$ozelKaynak = if ($PSBoundParameters.ContainsKey('Masaustu')) { $Masaustu | ConvertTo-Json } else { 'null' }
$indexMetin = @"
// Bridg3 başlatıcısı (kur-bridg3.ps1 yazdı): uygulamayı kaynaktan yükler. claude (~/.local/bin) bulunabilsin.
// Deneme ortamı (KOPRU_DIZIN, BRIDG3_PROFIL, BRIDG3_DUMAN…) sızmasın. Çıktı günlüğe.
const fs = require('fs');
const path = require('path');
const os = require('os');
const ev = os.homedir();
const KAYNAK = $ozelKaynak || path.join(ev, 'cihaz-koprusu', 'masaustu');
const GUNLUK = path.join(ev, 'cihaz-koprusu-yedek', 'masaustu-calisma.log');
process.env.PATH = [...new Set([path.join(ev, '.local', 'bin'), ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)])].join(path.delimiter);
for (const k of ['ELECTRON_RUN_AS_NODE', 'KOPRU_DIZIN', 'KOPRU_DIZIN_2', 'CLAUDE_CONFIG_DIR', 'BRIDG3_PROFIL', 'BRIDG3_KANCASIZ', 'BRIDG3_DENEME', 'BRIDG3_USERDATA', 'BRIDG3_DUMAN', 'BRIDG3_DUMAN_BEKLENEN']) delete process.env[k];
try {
  fs.mkdirSync(path.dirname(GUNLUK), { recursive: true });
  const akis = fs.createWriteStream(GUNLUK, { flags: 'a' });
  for (const s of [process.stdout, process.stderr]) { const yaz = s.write.bind(s); s.write = (p, ...a) => { akis.write(p); return yaz(p, ...a); }; }
} catch {}
// Ana kod: kaynaktan; açılışta 20 sn içinde çökerse ya da önceki açılış öldüyse son sağlam kopyadan (baslatici.js, duman testi geçince
// ~/.cihaz-koprusu-masaustu/saglam/ altına alınan kopya). baslatici.js kurulum anında başlatıcı klasörüne kopyalanır (kaynak bozuksa da yüklenir).
require('./baslatici').baslat({ electron: require('electron'), kaynak: KAYNAK, durumDizini: path.join(ev, '.cihaz-koprusu-masaustu') });
"@

# Penceresiz başlatıcı: deneme ortamı sızmasın (ortamdaki KOPRU_DIZIN hesaplar.js'te deneme örneği sayılır), sonra
# Electron'u başlatıcı klasörüyle ($hedef) açar; o da index.js → baslatici.js üzerinden kaynağı yükler.
$temizle = @('ELECTRON_RUN_AS_NODE', 'KOPRU_DIZIN', 'KOPRU_DIZIN_2', 'BRIDG3_PROFIL', 'BRIDG3_KANCASIZ', 'BRIDG3_DENEME', 'BRIDG3_USERDATA', 'BRIDG3_DUMAN', 'BRIDG3_DUMAN_BEKLENEN')
$vbsMetin = @"
' $ad başlatıcı (kur-bridg3.ps1 yazdı): masaüstü uygulamasını (iki hesap tek pencerede) başlatıcı yedeği üzerinden açar.
Set k = CreateObject("WScript.Shell")
Set o = k.Environment("Process")
On Error Resume Next
$(($temizle | ForEach-Object { "o.Remove ""$_""" }) -join "`r`n")
On Error GoTo 0
k.CurrentDirectory = "$Masaustu"
k.Run """$electron"" ""$hedef""$argumanlar", 1, False
"@

if ($kuru) {
  "--- Kuru çalıştırma ($ad): hiçbir şey yazılmadı ---"
  "Kaynak     : $Masaustu"
  "Electron   : $electron (var: $(Test-Path $electron))"
  "Hedef      : $hedef"
  "--- $indexJs ---"
  $indexMetin
  "--- $vbs ---"
  $vbsMetin
  "---"
}

if ($PSCmdlet.ShouldProcess($hedef, 'Klasör oluştur')) { New-Item -ItemType Directory -Force $hedef | Out-Null }
$utf8 = [Text.UTF8Encoding]::new($false)
if ($PSCmdlet.ShouldProcess($paketJson, 'Başlatıcı package.json yaz')) { [IO.File]::WriteAllText($paketJson, $paketMetin, $utf8) }
if ($PSCmdlet.ShouldProcess($indexJs, 'Başlatıcı index.js yaz')) { [IO.File]::WriteAllText($indexJs, $indexMetin, $utf8) }
if ((Test-Path $baslaticiKaynak) -and $PSCmdlet.ShouldProcess($baslaticiHedef, 'Başlatıcı yedeğini kopyala (baslatici.js)')) { Copy-Item -Force $baslaticiKaynak $baslaticiHedef }
# VBS ANSI (sistem kod sayfası) okunur: Türkçe/boşluklu yollar için UTF-16 (Unicode) yazılır, wscript onu da okur.
if ($PSCmdlet.ShouldProcess($vbs, 'VBS başlatıcı yaz')) { $vbsMetin | Set-Content -Encoding Unicode $vbs }

# Simge tek kaynaktan (simge/): hazır simge\bridg3.ico (simge/simge-uret.sh, 16–256 px) varsa o kopyalanır; yoksa
# bridg3-1024.png'den 256 px PNG gömülü .ico üretilir (Vista+ .lnk okur). İkisi de yoksa electron.exe simgesi.
$simge = "$electron,0"
$hazirIco = Join-Path $Masaustu '..\simge\bridg3.ico'
if ((Test-Path $hazirIco) -and $PSCmdlet.ShouldProcess($ico, "Simge kopyala (simge\bridg3.ico)")) {
  Copy-Item -Force $hazirIco $ico
  $simge = "$ico,0"
} elseif ((Test-Path $kaynakSimge) -and -not (Test-Path $hazirIco) -and $PSCmdlet.ShouldProcess($ico, "Simge oluştur (bridg3-1024.png)")) {
  Add-Type -AssemblyName System.Drawing
  $kaynak = [Drawing.Image]::FromFile([IO.Path]::GetFullPath($kaynakSimge))
  $bmp = New-Object Drawing.Bitmap 256, 256
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.DrawImage($kaynak, 0, 0, 256, 256)
  $g.Dispose(); $kaynak.Dispose()
  $png = New-Object IO.MemoryStream
  $bmp.Save($png, [Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  $veri = $png.ToArray()
  $f = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
  $f.Write([uint16]0); $f.Write([uint16]1); $f.Write([uint16]1)               # ICONDIR: tür 1 (simge), 1 görüntü
  $f.Write([byte]0); $f.Write([byte]0); $f.Write([byte]0); $f.Write([byte]0)  # 256x256 (0), renk paleti yok
  $f.Write([uint16]1); $f.Write([uint16]32); $f.Write([uint32]$veri.Length); $f.Write([uint32]22)
  $f.Write($veri); $f.Close()
  $simge = "$ico,0"
} elseif ($kuru -and ((Test-Path $hazirIco) -or (Test-Path $kaynakSimge))) { $simge = "$ico,0" }

$sh = New-Object -ComObject WScript.Shell
foreach ($yer in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
  $yol = Join-Path $yer "$ad.lnk"
  if ($PSCmdlet.ShouldProcess($yol, "Kısayol: wscript.exe `"$vbs`" (simge $simge)")) {
    $lnk = $sh.CreateShortcut($yol)
    $lnk.TargetPath = 'wscript.exe'
    $lnk.Arguments = "`"$vbs`""
    $lnk.WorkingDirectory = $Masaustu
    $lnk.IconLocation = $simge
    $lnk.Description = 'Bridg3'
    $lnk.Save()
    [Bridg3.KisayolKimligi]::Yaz($yol, $uygulamaKimligi)
  }
}
if (-not $kuru) { "Hazır: Başlat menüsü / masaüstü → $ad (Ek hesap varsa aynı pencerede)" }
# Eski Bridg3 2 kısayollarına dokunulmaz; kaldırmak kullanıcının kararı. Yalnız nasıl yapılacağı yazılır.
$eski = Join-Path $env:LOCALAPPDATA 'Programs\Bridg3 2'
if (Test-Path $eski) {
  ""
  "Eski Bridg3 2 artık gerekmez (dokunulmadı). Kaldırmak için (önce Bridg3 2'yi kapatın):"
  "  Remove-Item `"$([Environment]::GetFolderPath('Programs'))\Bridg3 2.lnk`", `"$([Environment]::GetFolderPath('Desktop'))\Bridg3 2.lnk`""
  "  Remove-Item -Recurse `"$eski`""
  "  ~\.claude-ikinci ve ~\.cihaz-koprusu-2 ek hesabındır: SİLMEYİN."
}
