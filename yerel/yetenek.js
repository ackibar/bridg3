// Makinenin yetenekleri: donanım (CPU, RAM, GPU, boş disk), kurulu uygulamalar ve araçlar.
// Servis açılışta ve saatte bir ölçüp sunucuya bildirir (POST /cihaz/yetenek); görevin "gerekenler"i
// işçiyi buna göre seçer (mcp/istemci.js isciSec). Hızlı ve hatasızdır: en çok bir komut çalışır
// (GPU sorgusu), gerisi dosya varlığına bakar; bulunamayan şey yok sayılır, hiçbir hata dışarı çıkmaz.
// Yol bilgisi gönderilmez, yalnız adlar.
// Deneme: node yerel/yetenek.js  (ölçer ve yazar, sunucuya göndermez)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// Görev gerekenleriyle aynı adlar (mcp/istemci.js GEREKENLER). Uygulama klasöründeki yıl sürüm sayılır.
// mac: /Applications altındaki .app adının başı; win: Program Files altındaki klasörde aranan dosya.
const UYGULAMALAR = [
  { ad: 'premiere', klasor: /^Adobe Premiere Pro(?: (\d{4})| \(Beta\))?$/, mac: 'Adobe Premiere Pro', win: ['Adobe Premiere Pro.exe'], winKok: 'Adobe' },
  { ad: 'ame', klasor: /^Adobe Media Encoder(?: (\d{4})| \(Beta\))?$/, mac: 'Adobe Media Encoder', win: ['Adobe Media Encoder.exe'], winKok: 'Adobe' },
  { ad: 'after-effects', klasor: /^Adobe After Effects(?: (\d{4})| \(Beta\))?$/, mac: 'Adobe After Effects', win: ['Support Files/AfterFX.exe'], winKok: 'Adobe' },
  { ad: 'resolve', klasor: /^DaVinci Resolve$/, mac: 'DaVinci Resolve', win: ['Resolve.exe'], winKok: 'Blackmagic Design' },
];

// Araç adı → aranan çalıştırılabilir adlar. Whisper'ın her türü ayrı tutulur (işçi hangisini kullanacağını bilsin).
const ARACLAR = { ffmpeg: ['ffmpeg'], python3: ['python3'], node: ['node'] };
const WHISPER = {
  'whisper.cpp': ['whisper-cli', 'whisper-cpp', 'whisper.cpp'],
  mlx_whisper: ['mlx_whisper'],
  'faster-whisper': ['faster-whisper', 'faster-whisper-xxl', 'whisper-ctranslate2'],
  'openai-whisper': ['whisper'],
};

// Sanal/uzak ekran bağdaştırıcıları GPU sayılmaz.
const SANAL_GPU = /basic (display|render)|remote display|virtual|citrix|vmware|hyper-v|mirage|displaylink|indirect display|spacedesk|splashtop|dameware/i;

function macGpuAyristir(cikti) {
  const s = String(cikti || '');
  try {
    const l = JSON.parse(s).SPDisplaysDataType;
    if (Array.isArray(l)) return [...new Set(l.map(g => String(g.sppci_model || g._name || '').trim()).filter(Boolean))];
  } catch {}
  return [...new Set([...s.matchAll(/^\s*Chipset Model:\s*(.+?)\s*$/gm)].map(m => m[1]))];
}

function winGpuAyristir(cikti) {
  return [...new Set(String(cikti || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !SANAL_GPU.test(s)))];
}

// Komut çıktısı (stdout); hata ya da zaman aşımında ''.
const calistir = (komut, arglar, zamanAsimi = 15000) => new Promise(coz => {
  try {
    execFile(komut, arglar, { timeout: zamanAsimi, windowsHide: true, encoding: 'utf8', maxBuffer: 4 << 20 }, (e, cikti) => coz(e ? '' : String(cikti || '')));
  } catch { coz(''); }
});

const varsayilanDosya = {
  liste: d => { try { return fs.readdirSync(d); } catch { return []; } },
  var: f => { try { return fs.statSync(f).isFile() || fs.statSync(f).isDirectory(); } catch { return false; } },
  // Windows'ta Microsoft Store'un python3 "uygulama takma adı" 0 baytlık yer tutucudur.
  bos: f => { try { return fs.statSync(f).size === 0; } catch { return false; } },
};

function disk(ev) {
  try {
    const s = fs.statfsSync(ev);
    return { bos: Number(s.bavail) * Number(s.bsize), toplam: Number(s.blocks) * Number(s.bsize) };
  } catch { return null; }
}

// Aranan klasörler: PATH (servis launchd altında kısa PATH'le çalışır) ve araçların bilinen yerleri.
function aramaKlasorleri(platform, ortam, ev, dosya, yol) {
  const p = String(ortam.PATH || ortam.Path || '').split(platform === 'win32' ? ';' : ':').filter(Boolean);
  const alt = (kok, kalip, ...ek) => dosya.liste(kok).filter(a => kalip.test(a)).map(a => yol.join(kok, a, ...ek));
  if (platform === 'win32') {
    const yerel = ortam.LOCALAPPDATA || yol.join(ev, 'AppData', 'Local'), dolasan = ortam.APPDATA || yol.join(ev, 'AppData', 'Roaming');
    const pf = ortam.ProgramW6432 || ortam.ProgramFiles || 'C:\\Program Files';
    const pyKok = yol.join(yerel, 'Programs', 'Python');
    return [...p, yol.join(yerel, 'Microsoft', 'WinGet', 'Links'), yol.join(ev, 'scoop', 'shims'), 'C:\\ProgramData\\chocolatey\\bin',
      'C:\\ffmpeg\\bin', yol.join(pf, 'ffmpeg', 'bin'), yol.join(pf, 'nodejs'),
      ...alt(pyKok, /^Python3\d+$/i), ...alt(pyKok, /^Python3\d+$/i, 'Scripts'), ...alt(yol.join(dolasan, 'Python'), /^Python3\d+$/i, 'Scripts'),
      yol.join(ev, '.local', 'bin'), yol.join(ev, 'whisper.cpp', 'build', 'bin', 'Release'), yol.join(ev, 'whisper.cpp', 'build', 'bin'),
      yol.join(ev, 'Faster-Whisper-XXL')];
  }
  return [...p, '/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin', '/usr/bin', yol.join(ev, '.local', 'bin'), yol.join(ev, 'bin'),
    ...alt(yol.join(ev, 'Library', 'Python'), /^3\.\d+$/, 'bin'), ...['miniforge3', 'miniconda3', 'anaconda3'].map(d => yol.join(ev, d, 'bin')),
    yol.join(ev, 'whisper.cpp', 'build', 'bin'), yol.join(ev, 'whisper.cpp')];
}

// Uygulamalar: { premiere: '2025', resolve: true } (sürüm bilinmiyorsa true).
function uygulamalariBul(platform, ortam, ev, dosya, yol) {
  const sonuc = {};
  const kaydet = (ad, surum) => { if (!sonuc[ad] || (surum && (sonuc[ad] === true || surum > sonuc[ad]))) sonuc[ad] = surum || true; };
  if (platform === 'darwin') {
    for (const kok of ['/Applications', yol.join(ev, 'Applications')]) {
      const icerik = dosya.liste(kok);
      for (const u of UYGULAMALAR) {
        // Uygulama klasöründe (Adobe Premiere Pro 2025/Adobe Premiere Pro 2025.app) ya da doğrudan kökte (.app).
        for (const k of icerik) {
          const m = u.klasor.exec(k);
          if (m && dosya.liste(yol.join(kok, k)).some(a => a.startsWith(u.mac) && a.endsWith('.app'))) kaydet(u.ad, m[1]);
          else if (k.startsWith(u.mac) && k.endsWith('.app')) kaydet(u.ad, (/ (\d{4})\.app$/.exec(k) || [])[1]);
        }
      }
    }
  } else if (platform === 'win32') {
    const pf = ortam.ProgramW6432 || ortam.ProgramFiles || 'C:\\Program Files';
    for (const u of UYGULAMALAR) {
      const kok = yol.join(pf, u.winKok);
      for (const k of dosya.liste(kok)) {
        const m = u.klasor.exec(k);
        if (m && u.win.some(f => dosya.var(yol.join(kok, k, ...f.split('/'))))) kaydet(u.ad, m[1]);
      }
    }
  }
  return sonuc;
}

// roller.json "gerekenler" kataloğundaki ek adlar (ör. blender) aynı adla PATH'te aranır; dosya yoksa liste boştur.
function ekAracAdlari() {
  try { const y = require('../ortak/roller.cjs').etkin(); return y.kaynak === 'kullanici' && y.ayar.gerekenler ? Object.keys(y.ayar.gerekenler) : []; } catch { return []; }
}

function araclariBul(platform, klasorler, dosya, yol, ek = []) {
  const uzantilar = platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  const bul = adlar => klasorler.some(k => adlar.some(a => uzantilar.some(u => {
    const f = yol.join(k, a + u);
    return dosya.var(f) && !(platform === 'win32' && dosya.bos(f));
  })));
  const araclar = Object.keys(ARACLAR).filter(a => bul(platform === 'win32' && a === 'python3' ? ['python3', 'python'] : ARACLAR[a]));
  const whisper = Object.keys(WHISPER).filter(w => bul(WHISPER[w]));
  for (const a of ek) if (!araclar.includes(a) && /^[a-z0-9][a-z0-9-]{0,31}$/.test(a) && bul([a])) araclar.push(a);
  return { araclar, whisper };
}

// secenek: denemelerde sahte ortam (platform, ortam, ev, dosya, calistir, cpus, ram, disk).
async function topla(secenek = {}) {
  const platform = secenek.platform || process.platform;
  const ortam = secenek.ortam || process.env;
  const ev = secenek.ev || os.homedir();
  const dosya = secenek.dosya || varsayilanDosya;
  const kos = secenek.calistir || calistir;
  const yol = platform === 'win32' ? path.win32 : path.posix;
  const guvenli = (f, v) => { try { return f(); } catch { return v; } };

  const gpuSozu = Promise.resolve().then(() => (platform === 'darwin' ? kos('system_profiler', ['SPDisplaysDataType', '-json']).then(macGpuAyristir)
    : platform === 'win32' ? kos('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }']).then(winGpuAyristir)
      : []));
  const cpus = guvenli(() => secenek.cpus || os.cpus(), []);
  const klasorler = guvenli(() => aramaKlasorleri(platform, ortam, ev, dosya, yol), []);
  const { araclar, whisper } = guvenli(() => araclariBul(platform, klasorler, dosya, yol, secenek.ekAraclar || ekAracAdlari()), { araclar: [], whisper: [] });
  // Servisi çalıştıran node her zaman vardır (PATH'te olmasa da).
  if (!araclar.includes('node')) araclar.push('node');
  return {
    v: 1,
    zaman: Date.now(),
    platform,
    cpu: cpus.length ? { model: String(cpus[0].model || '').replace(/\s+/g, ' ').trim(), cekirdek: cpus.length } : null,
    ram: guvenli(() => secenek.ram ?? os.totalmem(), null),
    gpu: await gpuSozu.catch(() => []),
    disk: 'disk' in secenek ? secenek.disk : disk(ev),
    uygulamalar: guvenli(() => uygulamalariBul(platform, ortam, ev, dosya, yol), {}),
    araclar,
    whisper,
  };
}

module.exports = { topla, macGpuAyristir, winGpuAyristir, UYGULAMALAR, ARACLAR, WHISPER };

if (require.main === module) {
  const { yetenekOzeti, yetenekEtiketleri } = require('../mcp/istemci');
  topla().then(y => {
    console.log(JSON.stringify(y, null, 2));
    console.log(`\nÖzet: ${yetenekOzeti(y)}\nEtiketler: ${yetenekEtiketleri(y).join(', ')}`);
  });
}
