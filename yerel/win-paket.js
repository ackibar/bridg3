// Windows güncelleme paketi (komut: kopru win-paket [--hedef <klasör>] [--kuru]).
// Windows makinesi çevrimdışıyken Mac'te güncel çalışma kodunu (yerel/, masaustu/ana+arayuz+baslatici, ortak/, mcp/,
// kur-bridg3.ps1 — node_modules hariç) ~/Kopru-Gelen/win-paket/<commit>.zip olarak paketler
// ve yanına BOM'lu UTF-8, ASCII çıktılı uygula.ps1 üretir. Gönderme yapmaz; yönetici için scp + ssh satırlarını yazar.

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const DEPO = path.resolve(__dirname, '..');
const GIRDILER = [
  'yerel',
  'masaustu/ana',
  'masaustu/arayuz',
  'masaustu/baslatici',
  'ortak',
  'mcp',
  'kur-bridg3.ps1',
];
const ATLANAN = new Set(['node_modules', '.git', '.DS_Store']);
// Windows'taki köprü yuvaları: Win (.cihaz-koprusu), Win-2 (.cihaz-koprusu-2), Win-GM (.cihaz-koprusu-ag).
const YUVA_DIZINLERI = ['.cihaz-koprusu', '.cihaz-koprusu-2', '.cihaz-koprusu-ag'];
const VARSAYILAN_SAHIP = 'yerel';
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

const varsayilanHedef = (ev = os.homedir()) => path.join(ev, 'Kopru-Gelen', 'win-paket');
const boyutYaz = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

function argumanlar(arg = []) {
  const s = { kuru: arg.includes('--kuru') };
  const deger = ad => { const k = arg.indexOf(ad); const v = k >= 0 ? arg[k + 1] : undefined; return v && !v.startsWith('--') ? v : undefined; }; // bayrak değer yerine geçmez
  const i = deger('--hedef');
  if (i) s.hedef = i;
  const j = deger('--ssh');
  if (j) s.ssh = j;
  return s;
}

function commitAl(depo = DEPO, { calistir = execFileSync, simdi = Date.now } = {}) {
  try {
    const sha = String(calistir('git', ['-C', depo, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim();
    if (/^[0-9a-f]{7,40}$/.test(sha)) return sha;
  } catch {}
  return `paket-${simdi()}`;
}

// Depodaki GIRDILER altındaki tüm dosyaları (node_modules/.git/.DS_Store hariç) POSIX göreli yol olarak döner.
function dosyaListesi(depo = DEPO, { girdiler = GIRDILER, fsMod = fs } = {}) {
  const sonuc = [];
  const gez = (tam, goreli) => {
    const ad = path.basename(tam);
    if (ATLANAN.has(ad)) return;
    const st = fsMod.statSync(tam, { throwIfNoEntry: false });
    if (!st) throw new Error(`paket girdisi bulunamadi: ${goreli}`);
    if (st.isDirectory()) {
      for (const c of fsMod.readdirSync(tam).sort()) {
        if (!ATLANAN.has(c)) gez(path.join(tam, c), `${goreli}/${c}`);
      }
    } else if (st.isFile()) {
      sonuc.push(goreli.replace(/\\/g, '/'));
    }
  };
  for (const g of girdiler) gez(path.join(depo, g), g.replace(/\\/g, '/'));
  return sonuc;
}

// --- Standart PKZIP (Deflate / Store, UTF-8 bayraklı) ---

const CRC_TABLO = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLO[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosZamani(d = new Date()) {
  const yil = Math.max(1980, d.getFullYear());
  const tarih = ((yil - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const saat = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { saat, tarih };
}

function zipOlustur(depo, dosyalar, { fsMod = fs, zaman = new Date() } = {}) {
  const yerelParcalar = [], merkezParcalar = [];
  const { saat, tarih } = dosZamani(zaman);
  let ofset = 0;
  for (const goreli of dosyalar) {
    const icerik = fsMod.readFileSync(path.join(depo, goreli));
    const adBuf = Buffer.from(goreli.replace(/\\/g, '/'), 'utf8');
    const sikismis = zlib.deflateRawSync(icerik);
    const depola = sikismis.length >= icerik.length;
    const veri = depola ? icerik : sikismis;
    const yontem = depola ? 0 : 8;
    const crc = crc32(icerik);

    const yerel = Buffer.alloc(30 + adBuf.length);
    yerel.writeUInt32LE(0x04034b50, 0);
    yerel.writeUInt16LE(20, 4);
    yerel.writeUInt16LE(0x0800, 6); // UTF-8 dosya adı
    yerel.writeUInt16LE(yontem, 8);
    yerel.writeUInt16LE(saat, 10);
    yerel.writeUInt16LE(tarih, 12);
    yerel.writeUInt32LE(crc, 14);
    yerel.writeUInt32LE(veri.length, 18);
    yerel.writeUInt32LE(icerik.length, 22);
    yerel.writeUInt16LE(adBuf.length, 26);
    yerel.writeUInt16LE(0, 28);
    adBuf.copy(yerel, 30);

    const merkez = Buffer.alloc(46 + adBuf.length);
    merkez.writeUInt32LE(0x02014b50, 0);
    merkez.writeUInt16LE(20, 4);
    merkez.writeUInt16LE(20, 6);
    merkez.writeUInt16LE(0x0800, 8);
    merkez.writeUInt16LE(yontem, 10);
    merkez.writeUInt16LE(saat, 12);
    merkez.writeUInt16LE(tarih, 14);
    merkez.writeUInt32LE(crc, 16);
    merkez.writeUInt32LE(veri.length, 20);
    merkez.writeUInt32LE(icerik.length, 24);
    merkez.writeUInt16LE(adBuf.length, 28);
    merkez.writeUInt16LE(0, 30);
    merkez.writeUInt16LE(0, 32);
    merkez.writeUInt16LE(0, 34);
    merkez.writeUInt16LE(0, 36);
    merkez.writeUInt32LE(0, 38);
    merkez.writeUInt32LE(ofset, 42);
    adBuf.copy(merkez, 46);

    yerelParcalar.push(yerel, veri);
    merkezParcalar.push(merkez);
    ofset += yerel.length + veri.length;
  }
  const merkezBuf = Buffer.concat(merkezParcalar);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0);
  son.writeUInt16LE(0, 4);
  son.writeUInt16LE(0, 6);
  son.writeUInt16LE(dosyalar.length, 8);
  son.writeUInt16LE(dosyalar.length, 10);
  son.writeUInt32LE(merkezBuf.length, 12);
  son.writeUInt32LE(ofset, 16);
  son.writeUInt16LE(0, 20);
  return Buffer.concat([...yerelParcalar, merkezBuf, son]);
}

// ZIP merkezi dizininden (Central Directory) içindeki dosya adlarını okur.
function zipListele(kaynak, { fsMod = fs } = {}) {
  const buf = Buffer.isBuffer(kaynak) ? kaynak : fsMod.readFileSync(kaynak);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('gecersiz zip: EOCD bulunamadi');
  const adet = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const adlar = [];
  for (let i = 0; i < adet; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('gecersiz zip: merkez kaydi bozuk');
    const adUz = buf.readUInt16LE(p + 28);
    const ekUz = buf.readUInt16LE(p + 30);
    const yorumUz = buf.readUInt16LE(p + 32);
    adlar.push(buf.subarray(p + 46, p + 46 + adUz).toString('utf8'));
    p += 46 + adUz + ekUz + yorumUz;
  }
  return adlar;
}

// --- Ayar birleştirme (her yuvada kutuphane_sahibi='yerel' yoksa ekler, öbür alanlara dokunmaz) ---

function ayarBirlestir(ayar, sahip = VARSAYILAN_SAHIP) {
  if (!ayar || typeof ayar !== 'object' || Array.isArray(ayar)) throw new Error('ayar nesne olmali');
  const mevcut = typeof ayar.kutuphane_sahibi === 'string' && ayar.kutuphane_sahibi.trim();
  if (mevcut) return { degisti: false, ayar: { ...ayar } };
  return { degisti: true, ayar: { ...ayar, kutuphane_sahibi: sahip } };
}

function yuvaAyarlariniGuncelle(ev = os.homedir(), { sahip = VARSAYILAN_SAHIP, yuvalar = YUVA_DIZINLERI, fsMod = fs } = {}) {
  const guncellenen = [], dokunulmayan = [], atlanan = [];
  for (const yuva of yuvalar) {
    const dosya = path.join(ev, yuva, 'ayar.json');
    if (!fsMod.existsSync(dosya)) { atlanan.push(dosya); continue; }
    const mevcut = JSON.parse(String(fsMod.readFileSync(dosya, 'utf8')).replace(/^\uFEFF/, '')); // Windows BOM'u tolere edilir
    const { degisti, ayar } = ayarBirlestir(mevcut, sahip);
    if (!degisti) { dokunulmayan.push(dosya); continue; }
    const gecici = `${dosya}.yeni`;
    fsMod.writeFileSync(gecici, JSON.stringify(ayar, null, 2) + '\n', { mode: 0o600 });
    fsMod.renameSync(gecici, dosya);
    guncellenen.push(dosya);
  }
  return { guncellenen, dokunulmayan, atlanan };
}

// --- uygula.ps1 üretimi (BOM'lu UTF-8, yalnız ASCII çıktı ve içerik) ---

function bomluMetin(metin) {
  return Buffer.concat([BOM, Buffer.from(String(metin).replace(/\r?\n/g, '\r\n'), 'utf8')]);
}

function uygulaBetigi({ zipAdi = 'paket.zip', sahip = VARSAYILAN_SAHIP, yuvalar = YUVA_DIZINLERI } = {}) {
  const yuvaListesi = yuvalar.map(y => `'${y}'`).join(', ');
  return `# Bridg3 Windows update script (ASCII output, UTF-8 with BOM).
param(
  [string]$Paket = "",
  [string]$Depo = (Join-Path $env:USERPROFILE "cihaz-koprusu"),
  [switch]$Zorla
)
$ErrorActionPreference = "Stop"
$ev = $env:USERPROFILE
$yuvalar = @(${yuvaListesi})

if (-not $Paket) {
  $aday1 = Join-Path $PSScriptRoot "${zipAdi}"
  $aday2 = Join-Path $ev "${zipAdi}"
  if (Test-Path $aday1) { $Paket = $aday1 }
  elseif (Test-Path $aday2) { $Paket = $aday2 }
  else {
    $son = Get-ChildItem -Path $PSScriptRoot -Filter "*.zip" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($son) { $Paket = $son.FullName } else { $Paket = $aday1 }
  }
}
if (-not (Test-Path $Paket)) {
  Write-Output "HATA: Paket bulunamadi: $Paket"
  exit 1
}

# 1) Servis durdurmadan once calisan gorev oturumu var mi bak (yerel/gorev-oturum.js Windows karsiligi).
$acilis = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
$acilisMs = [DateTimeOffset]::new($acilis).ToUnixTimeMilliseconds()
$calisanlar = @()
foreach ($y in ($yuvalar + @('.cihaz-koprusu-cx'))) {
  $klasor = Join-Path (Join-Path $ev $y) "gorev-oturumlari"
  if (-not (Test-Path $klasor)) { continue }
  foreach ($f in (Get-ChildItem -Path $klasor -Filter "*.json" -File -ErrorAction SilentlyContinue)) {
    try {
      $k = Get-Content -Raw -Path $f.FullName | ConvertFrom-Json
      if (-not $k.pid) { continue }
      if ($k.baslangic -and ([int64]$k.baslangic -lt ($acilisMs - 60000))) { continue }
      $p = Get-Process -Id ([int]$k.pid) -ErrorAction SilentlyContinue
      if ($p) { $calisanlar += $k }
    } catch {}
  }
}
if ($calisanlar.Count -gt 0) {
  Write-Output "Calisan gorev oturumu: $($calisanlar.Count)"
  foreach ($c in $calisanlar) {
    Write-Output "  gorev=$($c.gorev) pid=$($c.pid) cwd=$($c.cwd)"
  }
  if (-not $Zorla) {
    Write-Output "Bitmelerini bekleyip yeniden deneyin. Zorla guncellemek icin: -Zorla"
    exit 2
  }
} else {
  Write-Output "Calisan gorev oturumu yok."
}

# 2) Kodu yerine koy (node_modules korunur).
New-Item -ItemType Directory -Force -Path $Depo | Out-Null
$gecici = Join-Path $env:TEMP ("bridg3-win-paket-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $gecici | Out-Null
try {
  Expand-Archive -Path $Paket -DestinationPath $gecici -Force
  foreach ($oge in (Get-ChildItem -Path $gecici -Force)) {
    Copy-Item -Path $oge.FullName -Destination $Depo -Recurse -Force
  }
} finally {
  if (Test-Path $gecici) { Remove-Item -Path $gecici -Recurse -Force -ErrorAction SilentlyContinue }
}
$kopyalaMjs = Join-Path $Depo "ortak\\dil\\kopyala.mjs"
if (Test-Path $kopyalaMjs) {
  & node $kopyalaMjs | Out-Null
}
Write-Output "Kod guncellendi: $Depo ($Paket)"

# 3) Her yuva ayarinda (Win, Win-2, Win-GM) kutuphane_sahibi='yerel' yoksa ekle (obur alanlara dokunma, atomik yaz).
$utf8Bomsuz = [Text.UTF8Encoding]::new($false)
foreach ($y in $yuvalar) {
  $ayarYolu = Join-Path (Join-Path $ev $y) "ayar.json"
  if (-not (Test-Path $ayarYolu)) { continue }
  $ayar = Get-Content -Raw -Encoding UTF8 -Path $ayarYolu | ConvertFrom-Json
  $mevcut = $ayar.PSObject.Properties["kutuphane_sahibi"]
  if (-not $mevcut -or -not [string]$mevcut.Value) {
    $ayar | Add-Member -NotePropertyName "kutuphane_sahibi" -NotePropertyValue "${sahip}" -Force
    $yeniYol = "$ayarYolu.yeni"
    $json = ($ayar | ConvertTo-Json -Depth 10) + "\`n"
    [IO.File]::WriteAllText($yeniYol, $json, $utf8Bomsuz)
    Move-Item -Force -Path $yeniYol -Destination $ayarYolu
    Write-Output "Ayar guncellendi (kutuphane_sahibi=${sahip}): $ayarYolu"
  } else {
    Write-Output "Ayar korundu (kutuphane_sahibi=$($mevcut.Value)): $ayarYolu"
  }
}

# 4) Masaustu baslaticisini tazele (kur-bridg3.ps1).
$kurBetigi = Join-Path $Depo "kur-bridg3.ps1"
if (Test-Path $kurBetigi) {
  & $kurBetigi -Masaustu (Join-Path $Depo "masaustu")
}

# 5) Servisi yeniden baslat (kopru-servis.vbs dongusu node surecini 5 sn icinde yeniden acar).
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*yerel*servis.js*" } | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
$vbs = Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\Startup\\kopru-servis.vbs"
$vbsCalisiyor = Get-CimInstance Win32_Process -Filter "Name='wscript.exe'" | Where-Object { $_.CommandLine -like "*kopru-servis.vbs*" }
if (-not $vbsCalisiyor -and (Test-Path $vbs)) {
  Start-Process -FilePath "wscript.exe" -ArgumentList @($vbs) -WindowStyle Hidden
}
Write-Output "Servis yeniden baslatildi."
`;
}

// Yönetici için kullanım satırları (ssh içinde tek tırnak '' kullanılmaz).
function kullanimSatirlari({ zipYolu, ps1Yolu, zipAdi, sshHedef = 'sema' }) {
  const scp = `scp "${zipYolu}" "${ps1Yolu}" ${sshHedef}:`;
  const ssh = `ssh ${sshHedef} powershell -NoProfile -ExecutionPolicy Bypass -File uygula.ps1 -Paket ${zipAdi}`;
  return { scp, ssh };
}

function calistir(arg = [], { depo = DEPO, hedef, t = (k, d) => k, log = console.log, fsMod = fs, calistirKomut = execFileSync, simdi = Date.now } = {}) {
  const s = argumanlar(arg);
  const ciktiKlasoru = s.hedef ? path.resolve(s.hedef) : (hedef || varsayilanHedef());
  const commit = commitAl(depo, { calistir: calistirKomut, simdi });
  const zipAdi = `${commit}.zip`;
  const zipYolu = path.join(ciktiKlasoru, zipAdi);
  const ps1Yolu = path.join(ciktiKlasoru, 'uygula.ps1');
  const dosyalar = dosyaListesi(depo, { fsMod });
  const zipBuf = zipOlustur(depo, dosyalar, { fsMod });
  const ps1Buf = bomluMetin(uygulaBetigi({ zipAdi }));

  if (!s.kuru) {
    fsMod.mkdirSync(ciktiKlasoru, { recursive: true });
    fsMod.writeFileSync(`${zipYolu}.yeni`, zipBuf);
    fsMod.renameSync(`${zipYolu}.yeni`, zipYolu);
    fsMod.writeFileSync(`${ps1Yolu}.yeni`, ps1Buf);
    fsMod.renameSync(`${ps1Yolu}.yeni`, ps1Yolu);
  }

  const { scp, ssh } = kullanimSatirlari({ zipYolu, ps1Yolu, zipAdi, sshHedef: s.ssh || 'sema' });
  const boyut = boyutYaz(zipBuf.length);
  log(t(s.kuru ? 'makine.cli.win_paket_kuru' : 'makine.cli.win_paket_hazir', { n: dosyalar.length, boyut, zip: zipYolu, ps1: ps1Yolu }));
  log(t('makine.cli.win_paket_kullanim', { scp, ssh }));
  return { commit, zipAdi, zipYolu, ps1Yolu, dosyalar, boyut: zipBuf.length, scp, ssh, kuru: s.kuru };
}

module.exports = {
  DEPO, GIRDILER, ATLANAN, YUVA_DIZINLERI, VARSAYILAN_SAHIP, BOM,
  varsayilanHedef, argumanlar, commitAl, dosyaListesi, zipOlustur, zipListele,
  ayarBirlestir, yuvaAyarlariniGuncelle, bomluMetin, uygulaBetigi, kullanimSatirlari, calistir,
};
