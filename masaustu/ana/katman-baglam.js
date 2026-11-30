// Üst katmanın bağlamı: öndeki uygulamanın adı ve pencere başlığı. Yalnız katman açılırken bir kez ve katman öne gelmeden
// önce okunur (sonra öndeki Bridg3'ün kendisi olurdu). Mac: osascript (System Events); Windows: PowerShell (ön plan pencere).
// Komut çalıştırıcı dışarıdan verilir (testte sahte). Döner: { uygulama, baslik, izin } — izin false: Erişilebilirlik / Otomasyon
// izni yok, başlık okunamadı (uygulama adı bilinebilir).

const { execFile } = require('child_process');

const SURE_MS = 3000;
const AZAMI = 200;
// Çıktı: "<uygulama>\t<başlık>" ya da başlık yerine "!izin" (pencere adı için Erişilebilirlik izni yok).
const MAC_BETIK = `tell application "System Events"
  set p to first application process whose frontmost is true
  set n to name of p
  try
    set w to name of front window of p
  on error errMsg number errNum
    if errNum is -25211 or errNum is -1719 then
      set w to "!izin"
    else
      set w to ""
    end if
  end try
  return n & (ASCII character 9) & w
end tell`;
const WIN_BETIK = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -Namespace B3 -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'
$h = [B3.W]::GetForegroundWindow()
$s = New-Object System.Text.StringBuilder 512
[void][B3.W]::GetWindowText($h, $s, 512)
$id = 0
[void][B3.W]::GetWindowThreadProcessId($h, [ref]$id)
$p = Get-Process -Id $id -ErrorAction SilentlyContinue
Write-Output ($p.ProcessName + [char]9 + $s.ToString())`;
const MAC_UYGULAMALAR_BETIK = `tell application "System Events"
  set l to name of every application process whose background only is false
  set AppleScript's text item delimiters to linefeed
  return l as text
end tell`;
const WIN_UYGULAMALAR_BETIK = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName } | Select-Object -ExpandProperty ProcessName -Unique`;

const IZIN_HATASI = /-25211|-1719|-1743|assistive access|not authorized|not allowed/i;

const sade = (s, n = AZAMI) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// Öndeki uygulama ve pencere başlığı. calistir(komut, argumanlar, { timeout }) → Promise<{ stdout }> (varsayılan: execFile).
async function baglamOku({ platform, calistir = varsayilanCalistir }) {
  const bos = { uygulama: '', baslik: '', izin: true };
  try {
    let cikti;
    if (platform === 'darwin') cikti = (await calistir('osascript', ['-e', MAC_BETIK], { timeout: SURE_MS })).stdout;
    else if (platform === 'win32') cikti = (await calistir('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_BETIK], { timeout: SURE_MS })).stdout;
    else return bos;
    const [ad, ...kalan] = String(cikti || '').replace(/\r?\n$/, '').split('\t');
    const baslik = kalan.join(' ');
    if (baslik.trim() === '!izin') return { uygulama: sade(ad), baslik: '', izin: false };
    return { uygulama: sade(ad), baslik: sade(baslik), izin: true };
  } catch (e) {
    // Uygulama adını bile okutmayan Otomasyon izni (-1743) ya da Erişilebilirlik izni yok.
    return { ...bos, izin: !IZIN_HATASI.test(`${e?.stderr || ''} ${e?.message || ''}`) };
  }
}

function varsayilanCalistir(komut, args, { timeout }) {
  return new Promise((coz, red) => execFile(komut, args, { timeout, windowsHide: true, maxBuffer: 1 << 16 }, (hata, stdout, stderr) => (hata ? red(Object.assign(hata, { stderr })) : coz({ stdout }))));
}

// "[Bağlam: <uygulama> — <başlık>]"; başlık yoksa "[Bağlam: <uygulama>]"; uygulama da yoksa boş.
function baglamMetni(b, etiket = 'Context') {
  if (!b?.uygulama) return '';
  return `[${etiket}: ${sade(b.uygulama)}${b.baslik ? ` — ${sade(b.baslik)}` : ''}]`;
}

// Şu an açık (ön plan / penceresi olan) uygulamaların ad listesi (Ayarlar → Üst katman profil seçici).
async function acikUygulamalar({ platform = process.platform, calistir = varsayilanCalistir } = {}) {
  try {
    let cikti;
    if (platform === 'darwin') cikti = (await calistir('osascript', ['-e', MAC_UYGULAMALAR_BETIK], { timeout: SURE_MS })).stdout;
    else if (platform === 'win32') cikti = (await calistir('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_UYGULAMALAR_BETIK], { timeout: SURE_MS })).stdout;
    else return [];
    const gorulen = new Set(), sonuc = [];
    for (const satir of String(cikti || '').split(/\r?\n/)) {
      const ad = sade(satir, 80);
      const k = ad.toLowerCase();
      if (!ad || k === 'bridg3' || k === 'electron' || gorulen.has(k)) continue;
      gorulen.add(k);
      sonuc.push(ad);
    }
    return sonuc.sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

module.exports = { baglamOku, baglamMetni, acikUygulamalar, MAC_BETIK, sade };
