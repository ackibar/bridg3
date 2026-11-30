// Windows Hello: masaüstündeki tek Hello modülü. İki iş yapar, ikisi de PowerShell üzerinden WinRT çağırır (tam kilitteki
// gibi, yerel/uzak-erisim.js TAM_KILIT_ONAY; yeni paket yok). Betikler -EncodedCommand ile gider (diske yazılmaz), girdiler
// ortam değişkeniyle geçer (betiğe karışmaz). Hello kurulu değilse ya da kullanılamıyorsa hiçbir şey yapılmaz; parola
// sorulmaz, başka yola düşülmez. Mac'te Hello yok (masaüstünde ikinci kullanıcı da uzak sekme de yok).
//
// 1. Kullanıcı geçişi (UserConsentVerifier; belgeler/cok-kullanici-tasarim.md, kullanıcı kararı 5):
//      kullanilabilirMi()  → true | false (soru sormaz)
//      helloDogrula(neden) → true; geçmezse HelloHatasi (her geçişte sorulur)
// 2. Uzak terminalin imza anahtarı (KeyCredentialManager): RSA 2048, TPM'de durur, dışarı çıkmaz; her imza Hello'yu
//    (yüz, parmak izi ya da Hello PIN'i) açar. Her Bridg3 kullanıcısının ayrı anahtarı vardır ("Bridg3-terminal").
//    İmza RSASSA-PKCS1-v1_5 / SHA-256 (Mac yerel/imza.js böyle doğrular).
//      terminalAnahtari({ kullanici }) → { destek(), olustur(), imzala(veri) }
//        destek()     → { durum: 'yok' | 'destek' | 'var', acik? }  (soru sormaz)
//        olustur()    → açık anahtar (SPKI, base64url); Hello sorar, eskisini değiştirir
//        imzala(veri) → { imza, acik } (base64url); Hello sorar
//      oturumBelgesi(alanlar, kanonik) → Hello'nun imzaladığı oturum belgesi (bayt)

const { spawn } = require('child_process');
const { t } = require('./dil');

const SURE_MS = 3 * 60 * 1000; // Hello penceresi açık kalabilir
const VARSAYILAN_KULLANICI = 'yerel';
const KULLANICI_KIMLIGI = /^[a-z][a-z0-9-]{1,31}$/;

// Ortak: WinRT eşzamansız çağrısını beklemek (iki betik de kullanır).
const ORTAK = `Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Bekle($islem, [Type]$tur) { $g = $asTask.MakeGenericMethod($tur).Invoke($null, @($islem)); $g.Wait(-1) | Out-Null; $g.Result }
`;

// Kullanıcı doğrulama. Çıkış: 0 doğrulandı (ya da yalnız denetimde kullanılabilir), 3 Hello kullanılamıyor, 4 doğrulanmadı ya da iptal.
const BETIK = `
${ORTAK}[void][Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$var = Bekle ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
if ("$var" -ne 'Available') { exit 3 }
if ($env:BRIDG3_HELLO_IS -eq 'denetle') { exit 0 }
$sonuc = Bekle ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:BRIDG3_HELLO_NEDEN)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
if ("$sonuc" -ne 'Verified') { exit 4 }
exit 0
`;

// Terminal anahtarı. Yanıt stdout'a tek satır JSON.
const ANAHTAR_BETIGI = `$ErrorActionPreference = 'Stop'
${ORTAK}[void][Windows.Security.Credentials.KeyCredentialManager, Windows.Security.Credentials, ContentType = WindowsRuntime]
[void][Windows.Security.Cryptography.CryptographicBuffer, Windows.Security.Cryptography, ContentType = WindowsRuntime]
[void][Windows.Security.Cryptography.Core.CryptographicPublicKeyBlobType, Windows.Security.Cryptography.Core, ContentType = WindowsRuntime]
$KCM = [Windows.Security.Credentials.KeyCredentialManager]
$CB = [Windows.Security.Cryptography.CryptographicBuffer]
$SONUC = [Windows.Security.Credentials.KeyCredentialRetrievalResult]
$ad = $env:BRIDG3_HELLO_AD
function Yaz($o) { [Console]::Out.Write(($o | ConvertTo-Json -Compress)) }
function Acik($k) { $CB::EncodeToBase64String($k.RetrievePublicKey([Windows.Security.Cryptography.Core.CryptographicPublicKeyBlobType]::X509SubjectPublicKeyInfo)) }
if (-not (Bekle ($KCM::IsSupportedAsync()) ([bool]))) { Yaz @{ durum = 'yok' }; exit 0 }
switch ($env:BRIDG3_HELLO_IS) {
  'destek' {
    $r = Bekle ($KCM::OpenAsync($ad)) $SONUC
    if ("$($r.Status)" -eq 'Success') { Yaz @{ durum = 'var'; acik = (Acik $r.Credential) } } else { Yaz @{ durum = 'destek' } }
  }
  'olustur' {
    $r = Bekle ($KCM::RequestCreateAsync($ad, [Windows.Security.Credentials.KeyCredentialCreationOption]::ReplaceExisting)) $SONUC
    if ("$($r.Status)" -ne 'Success') { Yaz @{ durum = "$($r.Status)" }; exit 0 }
    Yaz @{ durum = 'tamam'; acik = (Acik $r.Credential) }
  }
  'imzala' {
    $r = Bekle ($KCM::OpenAsync($ad)) $SONUC
    if ("$($r.Status)" -ne 'Success') { Yaz @{ durum = "$($r.Status)" }; exit 0 }
    $s = Bekle ($r.Credential.RequestSignAsync($CB::DecodeFromBase64String($env:BRIDG3_HELLO_VERI))) ([Windows.Security.Credentials.KeyCredentialOperationResult])
    if ("$($s.Status)" -ne 'Success') { Yaz @{ durum = "$($s.Status)" }; exit 0 }
    Yaz @{ durum = 'tamam'; imza = $CB::EncodeToBase64String($s.Result); acik = (Acik $r.Credential) }
  }
}
`;

const kodla = betik => Buffer.from(betik, 'utf16le').toString('base64');

// ---- 1. Kullanıcı geçişi ----

class HelloHatasi extends Error {}

function dogrulamaCalistir(is, neden, calistir) {
  return new Promise(coz => {
    const c = calistir('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', kodla(BETIK)], {
      windowsHide: true, stdio: 'ignore', env: { ...process.env, BRIDG3_HELLO_IS: is, BRIDG3_HELLO_NEDEN: String(neden || 'Bridg3').slice(0, 120) },
    });
    c.on('error', () => coz(null));
    c.on('close', k => coz(k));
  });
}

// Hello bu bilgisayarda kullanılabilir mi (soru sormaz). Windows dışında false.
async function kullanilabilirMi({ calistir = spawn, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  return (await dogrulamaCalistir('denetle', '', calistir)) === 0;
}

// neden: Hello penceresinde görünen metin ("Bridg3: devam et"). Geçmezse HelloHatasi fırlatır.
// Ana süreç beklerken donmaz: PowerShell eşzamansız beklenir.
async function helloDogrula(neden, { calistir = spawn, platform = process.platform } = {}) {
  if (platform !== 'win32') throw new HelloHatasi(t('masaustu.hello.yalniz_windows'));
  const kod = await dogrulamaCalistir('dogrula', neden, calistir);
  if (kod === 0) return true;
  if (kod === 3) throw new HelloHatasi(t('masaustu.hello.kullanilamiyor'));
  throw new HelloHatasi(t('masaustu.hello.dogrulanmadi'));
}

// ---- 2. Terminal anahtarı ----

// Kullanıcı başına ayrı anahtar. Birinci hesabınki eski adı korur (tek kullanıcıyla kaydolmuş masaüstü bozulmasın).
function anahtarAdi(kullanici = VARSAYILAN_KULLANICI) {
  if (typeof kullanici !== 'string' || /[\r\n]/.test(kullanici) || !KULLANICI_KIMLIGI.test(kullanici)) throw new Error(t('masaustu.terminal.kullanici_gecersiz', { k: kullanici }));
  return kullanici === VARSAYILAN_KULLANICI ? 'Bridg3-terminal' : `Bridg3-terminal-${kullanici}`;
}
const ANAHTAR_ADI = anahtarAdi();

const b64url = s => Buffer.from(String(s || ''), 'base64').toString('base64url');
// KeyCredentialStatus → kullanıcıya gösterilecek metnin anahtarı (sözlükte masaustu.hello.durum.*, etkin dilde).
const DURUM_ANAHTARI = {
  yok: 'masaustu.hello.durum.yok',
  UserCanceled: 'masaustu.hello.durum.iptal',
  UserPrefersPassword: 'masaustu.hello.durum.parola',
  NotFound: 'masaustu.hello.durum.anahtar_yok',
  SecurityDeviceLocked: 'masaustu.hello.durum.aygit_kilitli',
  CredentialAlreadyExists: 'masaustu.hello.durum.anahtar_var',
  UnknownError: 'masaustu.hello.durum.bilinmeyen',
};
const durumMetni = durum => (typeof durum === 'string' && Object.hasOwn(DURUM_ANAHTARI, durum) ? t(DURUM_ANAHTARI[durum]) : t('masaustu.hello.durum.diger', { durum }));
// Eski ad: durum → metin (okundukça etkin dilde).
const DURUM_METNI = new Proxy(DURUM_ANAHTARI, { get: (a, durum) => (typeof durum === 'string' && Object.hasOwn(a, durum) ? t(a[durum]) : undefined) });
const hataVer = durum => Object.assign(new Error(durumMetni(durum)), { hello: durum });

function anahtarCalistir(is, ad, ortam = {}, calistir = spawn) {
  return new Promise((tamam, ret) => {
    const c = calistir('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', kodla(ANAHTAR_BETIGI)], {
      env: { ...process.env, BRIDG3_HELLO_IS: is, BRIDG3_HELLO_AD: ad, ...ortam }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let cikti = '', hata = '';
    const zaman = setTimeout(() => { try { c.kill(); } catch {} }, SURE_MS);
    c.stdout.on('data', p => { cikti += p; });
    c.stderr.on('data', p => { hata += p; });
    c.on('error', e => { clearTimeout(zaman); ret(e); });
    c.on('close', kod => {
      clearTimeout(zaman);
      try { return tamam(JSON.parse(cikti.trim())); } catch {}
      ret(new Error(t('masaustu.hello.cagrilamadi', { kod, ayrinti: (hata || cikti).trim().split('\n').pop() || t('masaustu.hello.yanit_yok') })));
    });
  });
}

// kullanici: anahtarın sahibi (masaüstündeki etkin kullanıcı). platform, calistir: test için. Windows dışında Hello yoktur.
function terminalAnahtari({ kullanici = VARSAYILAN_KULLANICI, platform = process.platform, calistir } = {}) {
  const ad = anahtarAdi(kullanici);
  const cagir = (is, ortam) => (platform === 'win32' ? anahtarCalistir(is, ad, ortam, calistir) : Promise.resolve({ durum: 'yok' }));
  return {
    ad,
    async destek() { const r = await cagir('destek'); return { durum: r.durum, acik: r.acik ? b64url(r.acik) : null }; },
    async olustur() {
      const r = await cagir('olustur');
      if (r.durum !== 'tamam') throw hataVer(r.durum);
      return b64url(r.acik);
    },
    async imzala(veri) {
      const r = await cagir('imzala', { BRIDG3_HELLO_VERI: Buffer.from(veri).toString('base64') });
      if (r.durum !== 'tamam') throw hataVer(r.durum);
      return { imza: b64url(r.imza), acik: b64url(r.acik) };
    },
  };
}
// Eski ad (tek kullanıcı): birinci hesabın anahtarı.
const helloWindows = o => terminalAnahtari(o);

// Hello'nun imzaladığı oturum belgesi: "kopru-oturum-v1\n" + kanonik({ v, telefon, acik, bas, bitis }). kanonik:
// yerel/imza.js'teki (masaüstü depoyu çalışırken yükler). Mac ve sunucu aynı baytları kurup doğrular.
function oturumBelgesi({ telefon, acik, bas, bitis }, kanonik) {
  return Buffer.from(`kopru-oturum-v1\n${kanonik({ v: 1, telefon, acik, bas, bitis })}`);
}

module.exports = {
  kullanilabilirMi, helloDogrula, HelloHatasi, BETIK,
  terminalAnahtari, helloWindows, anahtarAdi, oturumBelgesi, hataVer, DURUM_METNI, ANAHTAR_ADI, ANAHTAR_BETIGI,
};
