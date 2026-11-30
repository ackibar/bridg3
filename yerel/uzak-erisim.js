// Uzak erişimin komut satırı tarafı (kopru.js çağırır).
// - Laptop (Windows): "kopru erisim-iste --hedef Mac --ne ekran|dosya" ev sahibine erişim
//   ister; gereken hizmet zaten açıksa hemen, değilse telefondan onay gelince kendiliğinden bağlanır.
//   "dosya" onay istemez: SMB ve SSH Tailscale üzerinden hep açıktır, Gezgin doğrudan açılır.
//   "kopru kisayollar" masaüstüne erişim kısayollarını, "Mac'i onar" ve "Tam kilit"i koyar.
// - "kopru tam-kilit" (Windows): Windows Hello ve onay penceresinden sonra, ekip anahtarıyla imzalı tam
//   kilit isteği gönderir; Mac imzayı doğrulayıp bütün SSH anahtarlarını kilitler (yerel/ssh-kilit.js).
// - Ev sahibi (Mac): "kopru erisim kur | birak | durum | kapat". kur RustDesk'i Giriş Öğeleri'nden
//   çıkarır. SSH köprüden yönetilmez (hep açık); birak eski ssh_yonet kurulumundan kalan saklı satırları
//   authorized_keys'e geri koyar.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync, spawnSync } = require('child_process');
const { erisimBasliklari } = require('../mcp/istemci');
const { tamKilitImzala, ekipVar } = require('../mcp/ekip');
const erisim = require('./erisim');
const { mt } = require('./dil');

const WIN = process.platform === 'win32';
const NE = { ekran: 'ekranına bağlan', dosya: 'dosyaları' }; // kısayol adı: "Mac ekranına bağlan"
const TAILSCALE_IP = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;
const PF = process.env.ProgramFiles || 'C:\\Program Files';
const uygulamaYolu = (ayar, ad) => ({
  rustdesk: ayar.erisim_istemci?.rustdesk || path.win32.join(PF, 'RustDesk', 'rustdesk.exe'),
}[ad]);
const uyu = ms => new Promise(r => setTimeout(r, ms));

async function cagir(ayar, yontem, yol, govde) {
  const y = await fetch(ayar.sunucu.replace(/\/+$/, '') + yol, {
    method: yontem,
    headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar), ...(govde ? { 'content-type': 'application/json' } : {}) },
    body: govde ? JSON.stringify(govde) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const veri = await y.json().catch(() => ({}));
  if (!y.ok) throw new Error(veri.hata || `HTTP ${y.status}`);
  return veri;
}

// PowerShell betiği UTF-16LE base64 olarak verilir (tırnak ve Türkçe harf sorunu olmaz); veri ortam değişkeniyle gider.
const psKodla = betik => Buffer.from(betik, 'utf16le').toString('base64');
function powershell(betik, ortam = {}, { bekle = false } = {}) {
  const arg = ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', psKodla(betik)];
  const env = { ...process.env, ...ortam };
  if (bekle) return execFileSync('powershell.exe', arg, { env, encoding: 'utf8', windowsHide: true });
  spawn('powershell.exe', arg, { env, detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}

// Küçük masaüstü bildirimi (kısayoldan pencere açılmadan çalışırken tek görünen şey). Kuru kipte yalnız yazılır.
function bildir(baslik, metin, kuru) {
  console.log(`${baslik}: ${metin}`);
  if (kuru) return;
  if (WIN) {
    return powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Information
$n.BalloonTipTitle = $env:KOPRU_BASLIK
$n.BalloonTipText = $env:KOPRU_METIN
$n.Visible = $true
$n.ShowBalloonTip(6000)
Start-Sleep -Seconds 7
$n.Dispose()`, { KOPRU_BASLIK: baslik, KOPRU_METIN: metin });
  }
  require('./denetim').macBildir(baslik, metin);
}

// Pencereyi görünür açan PowerShell betiği. Kısayol node'u wscript ile gizli başlatır; node'un doğrudan
// açtığı süreç bu gizli pencere ayarını (SW_SHOWDEFAULT → SW_HIDE) devralır ve RustDesk görünmez.
// Start-Process -WindowStyle Normal pencereyi açıkça normal açar (başlatıcı gizli kalır).
const GORUNUR_AC = `$a = @($env:KOPRU_ARG | ConvertFrom-Json)
if ($a.Count) { Start-Process -FilePath $env:KOPRU_KOMUT -ArgumentList $a -WindowStyle Normal }
else { Start-Process -FilePath $env:KOPRU_KOMUT -WindowStyle Normal }`;

// Bağlantıyı başlatır. Windows dışında (ya da --kuru) yalnız ne yapılacağını yazar.
function baglan(ayar, ne, adres, kuru) {
  if (!TAILSCALE_IP.test(String(adres || ''))) throw new Error('Hedefin Tailscale adresi bilinmiyor: Mac\'te servis çalışıyor ve Tailscale açık mı?');
  const [komut, arg] = {
    ekran: [uygulamaYolu(ayar, 'rustdesk'), ['--connect', adres]],
    dosya: ['explorer.exe', [`\\\\${adres}\\`]],
  }[ne];
  if (kuru || !WIN) return console.log(`Bağlanılacak (görünür pencere): ${[komut, ...arg].map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
  if (komut !== 'explorer.exe' && !fs.existsSync(komut)) throw new Error(`Uygulama bulunamadı: ${komut}`);
  try { powershell(GORUNUR_AC, { KOPRU_KOMUT: komut, KOPRU_ARG: JSON.stringify(arg) }, { bekle: true }); }
  catch (e) { bildir(mt(ayar, 'makine.uzak.baslik'), mt(ayar, 'makine.uzak.acilamadi', { mesaj: String(e.stderr || e.message).trim().slice(0, 200) })); throw e; }
}

const DOSYA_BILGI = 'SMB ve SSH Tailscale üzerinden hep açık';

// kopru erisim-iste --hedef Mac --ne ekran [--kuru]
async function iste(ayar, arg) {
  const deger = ad => { const i = arg.indexOf(`--${ad}`); return i >= 0 ? arg[i + 1] : undefined; };
  const hedef = deger('hedef') || 'Mac', ne = deger('ne'), kuru = arg.includes('--kuru');
  if (!NE[ne]) throw new Error('kullanım: kopru erisim-iste --hedef Mac --ne ekran|dosya [--kuru]');
  try {
    const r = await cagir(ayar, 'POST', '/erisim/iste', { hedef, ne });
    // Dosyalar onay istemez: yalnız bilgi notu, Gezgin doğrudan açılır.
    if (ne === 'dosya') { bildir(mt(ayar, 'makine.uzak.mac_dosyalari'), `${r.bilgi || mt(ayar, 'makine.uzak.dosya_bilgi')}.`, kuru); return baglan(ayar, ne, r.adres, kuru); }
    if (r.acik) return baglan(ayar, ne, r.adres, kuru);
    bildir(mt(ayar, 'makine.uzak.baslik'), mt(ayar, 'makine.uzak.onay_bekleniyor', { hedef, ne }), kuru);
    // İstek 3 dk'da düşer; onaylandıysa Mac'in açması için bir dakika daha beklenir.
    let son = Date.now() + (r.omur || 180000) + 5000, uzatildi = false, hata = 0;
    while (Date.now() < son) {
      await uyu(3000);
      let d;
      try { d = await cagir(ayar, 'GET', `/erisim/istek/${encodeURIComponent(r.id)}`); hata = 0; }
      catch (e) { if (++hata >= 10) throw e; continue; }
      if (d.erisim?.acik && d.erisim.hangileri.includes(d.gerekli)) return baglan(ayar, ne, d.adres, kuru);
      if (d.durum === 'reddedildi') throw new Error('Telefondan reddedildi.');
      if (d.durum === 'dustu') throw new Error('Telefondan onay gelmedi (3 dakika).');
      if (d.komut?.durum === 'hata') throw new Error(`${hedef} erişimi açamadı: ${d.komut.sonuc || 'bilinmeyen hata'}`);
      if (d.durum === 'onaylandi' && !uzatildi) { son = Math.max(son, Date.now() + 60000); uzatildi = true; }
    }
    throw new Error(`${hedef} yanıt vermedi; servis çalışıyor mu?`);
  } catch (e) {
    bildir(mt(ayar, 'makine.uzak.baslik'), e.message, kuru);
    throw e;
  }
}

// PowerShell 5.1 BOM'suz .ps1'i ANSI okur (Türkçe harfler bozulur): betik dosyaları BOM'lu UTF-8 yazılır.
const bomluYaz = (dosya, metin) => fs.writeFileSync(dosya, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(metin.replace(/\r?\n/g, '\r\n'), 'utf8')]));
// Windows Script Host .vbs'yi UTF-16LE + BOM ile Türkçe harfli yollarda da doğru okur.
const vbsYaz = (dosya, metin) => fs.writeFileSync(dosya, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(metin, 'utf16le')]));

// Ortak bildirim işlevi (.ps1 betiklerinde): görev çubuğu balonu.
const PS_BILDIR = `Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Bildir([string]$baslik, [string]$metin, [string]$tur = 'Info') {
  $n = New-Object System.Windows.Forms.NotifyIcon
  $n.Icon = if ($tur -eq 'Error') { [System.Drawing.SystemIcons]::Error } else { [System.Drawing.SystemIcons]::Information }
  $n.BalloonTipTitle = $baslik
  $n.BalloonTipText = $metin
  $n.Visible = $true
  $n.ShowBalloonTip(8000)
  Start-Sleep -Seconds 9
  $n.Dispose()
}
function Sor([string]$baslik, [string]$metin) {
  $sahip = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }
  $c = [System.Windows.Forms.MessageBox]::Show($sahip, $metin, $baslik, 'YesNo', 'Warning', 'Button2')
  $sahip.Dispose()
  return $c -eq 'Yes'
}`;

// "Mac'i onar": ssh mac üzerinden Mac'te "kopru guvenli-yeniden-baslat". Çalışan görev varsa (çıkış 2) önce
// sorar, onaylanırsa --zorla ile yeniden çalıştırır; sonuç bildirimle görünür. Uzak kabuk etkileşimsiz
// (PATH kısa): node ve kopru tam yoluyla aranır. ayar.mac_ssh: ~/.ssh/config'teki Host adı (varsayılan "mac").
function macOnarBetigi(ayar) {
  const host = /^[\w.-]{1,64}$/.test(ayar.mac_ssh || '') ? ayar.mac_ssh : 'mac';
  return `# Bridg3: Mac'i onar. ssh ${host} ile Mac'te köprü servisini güvenle yeniden başlatır.
${PS_BILDIR}
$uzak = 'export PATH=/usr/local/bin:/opt/homebrew/bin:$PATH; ~/.local/bin/kopru guvenli-yeniden-baslat'
function Calistir([string]$ek) {
  $cikti = & ssh.exe -o BatchMode=yes -o ConnectTimeout=15 '${host}' "$uzak $ek" 2>&1 | Out-String
  return @{ kod = $LASTEXITCODE; cikti = $cikti.Trim() }
}
$r = Calistir ''
if ($r.kod -eq 2) {
  if (-not (Sor "Mac'i onar" "Mac'te çalışan görev var:\`n\`n$($r.cikti)\`n\`nYine de servis yeniden başlatılsın mı? Görevler ayrık çalışır, yeni servis onları sahiplenir.")) {
    Bildir "Mac'i onar" 'Vazgeçildi; servis yeniden başlatılmadı.'
    exit 0
  }
  $r = Calistir '--zorla'
}
if ($r.kod -eq 0) { Bildir "Mac'i onar" "Mac'te köprü servisi yeniden başlatıldı." }
else {
  $son = ($r.cikti -split "\`n" | Select-Object -Last 2) -join ' '
  Bildir "Mac'i onar: başarısız" "ssh ${host} (çıkış $($r.kod)): $son" 'Error'
  exit 1
}
`;
}

// "Tam kilit" onayı: önce Windows Hello (UserConsentVerifier), sonra onay penceresi. Çıkış: 0 onaylandı,
// 1 vazgeçildi, 3 Windows Hello kurulu değil, 4 doğrulanamadı.
const TAM_KILIT_ONAY = `# Bridg3: Tam kilit onayı (Windows Hello + onay penceresi).
${PS_BILDIR}
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Bekle($islem, [Type]$tur) { $g = $asTask.MakeGenericMethod($tur).Invoke($null, @($islem)); $g.Wait(-1) | Out-Null; $g.Result }
[void][Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$var = Bekle ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
if ("$var" -ne 'Available') { Bildir 'Tam kilit' "Windows Hello kullanılamıyor ($var). Tam kilidi telefondan yap." 'Error'; exit 3 }
$sonuc = Bekle ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync('Bridg3: Tam kilit')) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
if ("$sonuc" -ne 'Verified') { exit 4 }
if (-not (Sor 'Bridg3: Tam kilit' "SSH dahil her şey kapanır, bütün görevler durur, Mac'in bütün SSH anahtarları kilitlenir.\`n\`nGeri açmak için Mac'in başında olman gerekecek (kopru kilit-ac).\`n\`nTam kilit açılsın mı?")) { exit 1 }
exit 0
`;

// kopru tam-kilit [--kuru]: onaydan sonra niyet ekip anahtarıyla imzalanır ve makine anahtarıyla gönderilir
// (POST /acil { acik, tam }). Yerel acil kilidi de yazılır: bu makinenin servisi de hemen durur.
async function tamKilitIste(ayar, kopruDizini, arg) {
  const kuru = arg.includes('--kuru');
  if (!ekipVar(ayar)) throw new Error('Bu makinede ekip anahtarı yok: Mac isteği doğrulayamaz. Tam kilidi telefondan yap.');
  if (WIN && !kuru) {
    const ps1 = path.join(kopruDizini, 'tam-kilit-onay.ps1');
    bomluYaz(ps1, TAM_KILIT_ONAY);
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { windowsHide: true, stdio: 'ignore' });
    if (r.status === 1) return console.log('Vazgeçildi.');
    if (r.status === 3) throw new Error('Windows Hello kullanılamıyor; tam kilidi telefondan yap.');
    if (r.status !== 0) throw new Error('Windows Hello doğrulanamadı.');
  } else if (!kuru) {
    if (!process.stdin.isTTY) throw new Error('Bu komut onay sorar; terminalde çalıştırın.');
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    const c = await new Promise(coz => rl.question('Tam kilit: SSH dahil her şey kapanır; geri açmak için Mac\'in başında "kopru kilit-ac" gerekir. Onay için KILITLE yazın: ', x => { rl.close(); coz(x.trim()); }));
    if (c !== 'KILITLE') return console.log('Vazgeçildi.');
  }
  const niyet = { v: 1, tur: 'tam_kilit', id: crypto.randomBytes(8).toString('hex'), zaman: Date.now(), kimden: ayar.cihaz };
  const govde = { cihaz: ayar.cihaz, acik: true, tam: { niyet, imza: tamKilitImzala(ayar, niyet) } };
  if (kuru) return console.log(`(kuru) POST /acil ${JSON.stringify(govde)}`);
  fs.writeFileSync(path.join(kopruDizini, 'acil.kilit'), String(Date.now()), { mode: 0o600 });
  try { await cagir(ayar, 'POST', '/acil', govde); }
  catch (e) { bildir(mt(ayar, 'makine.uzak.tam_kilit_gonderilemedi'), mt(ayar, 'makine.uzak.tam_kilit_gonderilemedi_metin', { mesaj: e.message })); throw e; }
  bildir(mt(ayar, 'makine.uzak.tam_kilit'), mt(ayar, 'makine.uzak.tam_kilit_gonderildi'));
}

// Liste PowerShell 5.1'e ortam değişkeniyle geçerken Türkçe harfler ANSI'ye düşüyordu (ı→i): UTF-8 → base64 (yalnız ASCII) gider,
// betikte [Text.Encoding]::UTF8 ile çözülür. Betiğin kendisi -EncodedCommand (UTF-16) olduğundan Türkçe harf taşır.
const kisayolKodla = veri => Buffer.from(JSON.stringify(veri), 'utf8').toString('base64');
const kisayolCoz = b64 => JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));

// Önceki sürümlerin bıraktığı kısayollar (Parsec "kurgu", ASCII'ye düşmüş adlar); silinmez, eski-kisayollar altına taşınır.
const eskiAdlar = hedef => [`${hedef} kurgu`, `${hedef} ekrani`, `${hedef} ekranina baglan`, `${hedef} dosyalari`, `${hedef} ekranı`];
const kisayolOrtami = veri => ({ KOPRU_KISAYOL: kisayolKodla(veri) });
// WScript.Shell kaydederken de adı ANSI'ye indirir (ı→i, ğ→g): kısayol geçici ASCII adla kaydedilip Move-Item ile asıl adına taşınır.
const KISAYOL_BETIGI = `$k = New-Object -ComObject WScript.Shell
$masa = [Environment]::GetFolderPath('Desktop')
$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:KOPRU_KISAYOL)) | ConvertFrom-Json
$arsiv = Join-Path $env:USERPROFILE '.cihaz-koprusu\\eski-kisayollar'
foreach ($a in $p.eski) {
  $d = Join-Path $masa ($a + '.lnk')
  if (Test-Path -LiteralPath $d) {
    New-Item -ItemType Directory -Force -Path $arsiv | Out-Null
    $h = Join-Path $arsiv ($a + '.lnk')
    if (Test-Path -LiteralPath $h) { $h = Join-Path $arsiv ($a + '-' + (Get-Date -Format 'yyyyMMddHHmmss') + '.lnk') }
    Move-Item -LiteralPath $d -Destination $h
    Write-Output ('Eski kısayol taşındı: ' + $a + '.lnk -> ' + $h)
  }
}
foreach ($s in $p.liste) {
  $g = Join-Path $masa ('kopru-' + [Guid]::NewGuid().ToString('N') + '.lnk')
  $l = $k.CreateShortcut($g)
  $l.TargetPath = $s.hedef
  $l.Arguments = $s.arguman
  $l.WorkingDirectory = $env:USERPROFILE
  $l.IconLocation = $s.simge
  $l.Description = $s.aciklama
  $l.WindowStyle = 7
  $l.Save()
  Move-Item -LiteralPath $g -Destination (Join-Path $masa ($s.ad + '.lnk')) -Force
  Write-Output (Join-Path $masa ($s.ad + '.lnk'))
}`;

// kopru kisayollar [--hedef Mac] [--kuru]: masaüstüne "Mac ekranına bağlan", "Mac dosyaları",
// "Mac'i onar" ve "Tam kilit". Kısayol wscript ile bir .vbs çalıştırır; .vbs işi pencere açmadan başlatır,
// RustDesk/Gezgin ise görünür pencerede açılır (baglan → Start-Process).
function kisayollar(ayar, kopruDizini, kopruJs, arg) {
  const i = arg.indexOf('--hedef');
  const hedef = (i >= 0 && arg[i + 1]) || 'Mac', kuru = arg.includes('--kuru');
  if (!WIN && !kuru) throw new Error('Bu komut Windows içindir (denemek için --kuru).');
  const vbs = path.join(kopruDizini, 'erisim-iste.vbs');
  const onarPs1 = path.join(kopruDizini, 'mac-onar.ps1'), onarVbs = path.join(kopruDizini, 'mac-onar.vbs');
  const kilitVbs = path.join(kopruDizini, 'tam-kilit.vbs');
  const tirnak = s => `""${s}""`;
  const vbsMetni = [
    "' Kopru: masaustu kisayolundan uzak erisim istegi (pencere acmadan). Arguman: <hedef> <ne>",
    'Set k = CreateObject("WScript.Shell")',
    `k.Run "${tirnak(process.execPath)} ${tirnak(kopruJs)} erisim-iste --hedef ""\" & WScript.Arguments(0) & \""" --ne " & WScript.Arguments(1), 0, False`,
    '',
  ].join('\r\n');
  const onarVbsMetni = [
    "' Kopru: Mac'i onar (ssh mac ile kopru guvenli-yeniden-baslat), pencere acmadan.",
    'Set k = CreateObject("WScript.Shell")',
    `k.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ${tirnak(onarPs1)}", 0, False`,
    '',
  ].join('\r\n');
  const kilitVbsMetni = [
    "' Kopru: Tam kilit (Windows Hello ve onay penceresi sorulur), konsol penceresi acmadan.",
    'Set k = CreateObject("WScript.Shell")',
    `k.Run "${tirnak(process.execPath)} ${tirnak(kopruJs)} tam-kilit", 0, False`,
    '',
  ].join('\r\n');
  const sistem = process.env.SystemRoot || 'C:\\Windows';
  const simge = (yol, yedek) => (fs.existsSync(yol) ? `${yol},0` : yedek);
  const wscript = path.win32.join(sistem, 'System32', 'wscript.exe');
  const liste = [...Object.entries(NE).map(([ne, ek]) => ({
    ad: `${hedef} ${ek}`,
    hedef: wscript,
    arguman: `"${vbs}" "${hedef}" ${ne}`,
    simge: ne === 'ekran' ? simge(uygulamaYolu(ayar, 'rustdesk'), `${sistem}\\System32\\shell32.dll,15`) : `${sistem}\\System32\\shell32.dll,3`,
    aciklama: ne === 'dosya' ? `${hedef}: dosyaları Gezgin'de aç (${DOSYA_BILGI})` : `${hedef}: uzak erişim iste (${ne}); telefondan onaylanınca bağlanır`,
  })),
  { ad: `${hedef}'i onar`, hedef: wscript, arguman: `"${onarVbs}"`, simge: `${sistem}\\System32\\shell32.dll,238`, aciklama: `${hedef}: ssh ile köprü servisini güvenle yeniden başlatır` },
  { ad: 'Tam kilit', hedef: wscript, arguman: `"${kilitVbs}"`, simge: `${sistem}\\System32\\shell32.dll,47`, aciklama: 'Bridg3 tam kilit: SSH dahil her şey kapanır (Windows Hello ve onay sorulur)' }];
  const yeniAdlar = new Set(liste.map(s => s.ad));
  const eski = eskiAdlar(hedef).filter(a => !yeniAdlar.has(a));
  const betik = KISAYOL_BETIGI;
  if (kuru) {
    console.log(`--- ${vbs}\n${vbsMetni}\n--- ${onarVbs}\n${onarVbsMetni}\n--- ${onarPs1} (UTF-8 BOM)\n${macOnarBetigi(ayar)}\n--- ${kilitVbs}\n${kilitVbsMetni}`
      + `\n--- PowerShell\n${betik}\n--- KOPRU_KISAYOL (UTF-8 base64 → JSON)\n${JSON.stringify(liste, null, 2)}`
      + `\n--- Eski kısayollar (masaüstünden ~\\.cihaz-koprusu\\eski-kisayollar\\ altına taşınır)\n${eski.map(a => a + '.lnk').join('\n')}`);
    return;
  }
  vbsYaz(vbs, vbsMetni);
  vbsYaz(onarVbs, onarVbsMetni);
  vbsYaz(kilitVbs, kilitVbsMetni);
  bomluYaz(onarPs1, macOnarBetigi(ayar));
  bomluYaz(path.join(kopruDizini, 'tam-kilit-onay.ps1'), TAM_KILIT_ONAY);
  console.log(powershell(betik, kisayolOrtami({ liste, eski }), { bekle: true }).trim());
  console.log('Kısayollar masaüstünde. Ekran bağlantısı telefondan onaylanınca kendiliğinden bağlanır; dosyalar hemen açılır.');
}

// --- Ev sahibi (Mac) ---

// RustDesk Giriş Öğeleri'nden çıkarılır: erişim kapalıyken açılışta kendiliğinden başlamasınlar.
// Uygulamaların kendi arka plan hizmetleri (LaunchAgent/LaunchDaemon) yönetici izni ister; yalnız bildirilir.
const ARKA_PLAN = ['/Library/LaunchAgents/com.carriez.RustDesk_server.plist', '/Library/LaunchDaemons/com.carriez.RustDesk_service.plist'];
function girisOgeleriniTemizle(kuru) {
  for (const ad of ['RustDesk']) {
    const arg = ['-e', 'on run argv', '-e', 'tell application "System Events" to delete (every login item whose name is (item 1 of argv))', '-e', 'end run', ad];
    if (kuru) { console.log(`(kuru) osascript ${arg.map(a => JSON.stringify(a)).join(' ')}`); continue; }
    try { execFileSync('osascript', arg, { stdio: ['ignore', 'ignore', 'pipe'] }); console.log(`✓ ${ad} Giriş Öğeleri'nden çıkarıldı (varsa).`); }
    catch (e) { console.log(`! ${ad} çıkarılamadı: ${String(e.stderr || e.message).trim()} (Sistem Ayarları → Genel → Giriş Öğeleri'nden elle çıkarın)`); }
  }
  for (const f of ARKA_PLAN.filter(f => fs.existsSync(f))) console.log(`! ${f} duruyor: RustDesk'in arka plan hizmeti uygulama kapalıyken de bağlantı kabul edebilir. Gerekirse: sudo launchctl bootout … ve dosyayı kaldırın.`);
}

// kopru erisim kur|birak|durum|kapat [--kuru]. ayarGuncelle: kopru.js'deki ayarlariGuncelle (ssh_yonet bayrağı).
async function evSahibi(dizin, ayar, alt, arg, ayarGuncelle) {
  if (process.platform !== 'darwin') throw new Error('Uzak erişim şimdilik yalnız Mac\'te yönetiliyor.');
  const kuru = arg.includes('--kuru');
  let o = erisim.secenekler(dizin, ayar, { kuru, gunluk: (...p) => console.log(...p) });
  const bayrak = deger => {
    if (kuru) return console.log(`(kuru) ayar.erisim.ssh_yonet = ${deger} yazılmadı.`);
    ayarGuncelle(a => ({ ...a, erisim: { ...a.erisim, ssh_yonet: deger } }));
    o = { ...o, sshYonet: deger };
  };
  if (alt === 'kur') {
    girisOgeleriniTemizle(kuru);
    const r = await erisim.kur(o);
    bayrak(false);
    if (r.geriKonan) console.log(`Eski SSH yönetiminden kalan ${r.geriKonan} satır authorized_keys'e geri kondu.`);
  } else if (alt === 'birak') {
    const r = await erisim.birak(o);
    bayrak(false);
    console.log(`${r.geriKonan} saklı satır authorized_keys'e özgün haliyle geri kondu${r.yedektenGeri ? ' (kurulum yedeğinden, bayt bayt)' : ''}${r.kilitli ? ' (tam kilit açık: önce kopru kilit-ac)' : ''}.${kuru ? ' (kuru: dosyalar değiştirilmedi)' : ''}`);
    if (r.bekleyenKapat.length) console.log(`! Kapatılamadı: ${r.bekleyenKapat.map(h => erisim.HIZMET_ADI[h]).join(', ')} (elle kapatın).`);
  } else if (alt === 'kapat') {
    const r = await erisim.kapat(o, 'mac');
    console.log(kuru ? '(kuru) Uzak erişim kapatılmadı; yapılacaklar yukarıda.' : 'Uzak erişim kapatıldı.');
    if (r.bekleyenKapat.length) console.log(`! Kapatılamadı: ${r.bekleyenKapat.map(h => erisim.HIZMET_ADI[h]).join(', ')} (servis her dakika yeniden dener).`);
  } else if (alt !== 'durum') throw new Error('kullanım: kopru erisim kur|birak|durum|kapat [--kuru]');
  console.log(`Uzak erişim: ${erisim.ozet(erisim.durum(o))}`);
  console.log(erisim.durum(o).sshKilitli ? 'SSH: TAM KİLİT — anahtarlar kilit yedeğinde. Geri açmak için bu Mac\'in başında: kopru kilit-ac'
    : 'SSH: hep açık (yalnız Tailscale + anahtar); köprü kapatmaz.');
}

module.exports = { kisayolKodla, kisayolCoz, eskiAdlar, KISAYOL_BETIGI, kisayolOrtami, psKodla, iste, kisayollar, evSahibi, tamKilitIste, macOnarBetigi, TAM_KILIT_ONAY, bomluYaz };
