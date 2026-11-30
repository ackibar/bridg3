// Yetenek toplayıcı denemeleri: node --test yerel/yetenek.test.js
// Gerçek makineye bakılmaz: sahte dosya ağacı, sahte komut çıktıları (Mac ve Windows).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const yetenek = require('./yetenek');
const { yetenekOzeti, yetenekEtiketleri } = require('../mcp/istemci');

// Verilen dosyalardan (ve üst klasörlerinden) oluşan sahte ağaç. bos: 0 baytlık dosyalar.
function sahteDosya(yollar, yol, bos = []) {
  const hepsi = new Set();
  for (const y of yollar) for (let d = yol.normalize(y); !hepsi.has(d); d = yol.dirname(d)) { hepsi.add(d); if (yol.dirname(d) === d) break; }
  return {
    liste: d => [...hepsi].filter(x => x !== yol.normalize(d) && yol.dirname(x) === yol.normalize(d)).map(x => yol.basename(x)),
    var: f => hepsi.has(yol.normalize(f)),
    bos: f => bos.map(b => yol.normalize(b)).includes(yol.normalize(f)),
  };
}

const MAC_PROFILER = JSON.stringify({ SPDisplaysDataType: [{ _name: 'kHW_AppleM1MaxItem', sppci_model: 'Apple M1 Max', sppci_cores: '32', spdisplays_ndrvs: [{ _name: 'Color LCD' }] }] });
const MAC_PROFILER_METIN = `Graphics/Displays:

    Apple M1 Max:

      Chipset Model: Apple M1 Max
      Type: GPU
      Total Number of Cores: 32
`;

test('Mac GPU: system_profiler JSON ve düz metin çıktısı', () => {
  assert.deepEqual(yetenek.macGpuAyristir(MAC_PROFILER), ['Apple M1 Max']);
  assert.deepEqual(yetenek.macGpuAyristir(MAC_PROFILER_METIN), ['Apple M1 Max']);
  assert.deepEqual(yetenek.macGpuAyristir('Intel Mac:\n  Chipset Model: Intel UHD Graphics 630\n  Chipset Model: AMD Radeon Pro 5500M\n'), ['Intel UHD Graphics 630', 'AMD Radeon Pro 5500M']);
  assert.deepEqual(yetenek.macGpuAyristir(''), []);
});

test('Windows GPU: Win32_VideoController adları, sanal bağdaştırıcılar atlanır', () => {
  const cikti = 'NVIDIA GeForce RTX 3060 Laptop GPU\r\nIntel(R) UHD Graphics\r\nMicrosoft Basic Display Adapter\r\n\r\n';
  assert.deepEqual(yetenek.winGpuAyristir(cikti), ['NVIDIA GeForce RTX 3060 Laptop GPU', 'Intel(R) UHD Graphics']);
});

test('Mac: uygulamalar (en yeni sürüm), PATH dışındaki bilinen yollardaki araçlar, whisper türü, özet', async () => {
  const ev = '/Users/kullanici', yol = path.posix;
  const dosya = sahteDosya([
    '/Applications/Adobe Premiere Pro 2024/Adobe Premiere Pro 2024.app',
    '/Applications/Adobe Premiere Pro 2025/Adobe Premiere Pro 2025.app',
    '/Applications/Adobe Media Encoder 2025/Adobe Media Encoder 2025.app',
    '/Applications/Adobe After Effects 2025/Uninstall.txt', // uygulaması yok: sayılmaz
    '/Applications/DaVinci Resolve/DaVinci Resolve.app',
    '/opt/homebrew/bin/ffmpeg', '/opt/homebrew/bin/python3',
    `${ev}/Library/Python/3.11/bin/mlx_whisper`,
  ], yol);
  const cagrilar = [];
  const y = await yetenek.topla({
    platform: 'darwin', ev, dosya, ortam: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    calistir: async (k, a) => { cagrilar.push([k, ...a].join(' ')); return MAC_PROFILER; },
    cpus: Array(10).fill({ model: 'Apple M1 Max' }), ram: 32 * 2 ** 30, disk: { bos: 1.2e12, toplam: 2e12 },
  });
  assert.deepEqual(cagrilar, ['system_profiler SPDisplaysDataType -json']);
  assert.equal(y.platform, 'darwin');
  assert.deepEqual(y.cpu, { model: 'Apple M1 Max', cekirdek: 10 });
  assert.deepEqual(y.gpu, ['Apple M1 Max']);
  assert.deepEqual(y.uygulamalar, { premiere: '2025', ame: '2025', resolve: true });
  assert.deepEqual(y.araclar, ['ffmpeg', 'python3', 'node']);
  assert.deepEqual(y.whisper, ['mlx_whisper']);
  assert.deepEqual(yetenekEtiketleri(y), ['premiere', 'ame', 'resolve', 'ffmpeg', 'whisper', 'gpu', 'python3', 'node', 'mac']);
  assert.equal(yetenekOzeti(y), 'Premiere, AME, DaVinci Resolve, ffmpeg, whisper · M1 Max · 32 GB · 1,2 TB boş');
  // Yol bilgisi gönderilmez.
  assert.doesNotMatch(JSON.stringify(y), /Users|homebrew|Applications/);
});

test('Windows: Program Files uygulamaları, Store python3 yer tutucusu sayılmaz, WinGet/bilinen yollar, özet', async () => {
  const ev = 'C:\\Users\\ornek', yol = path.win32;
  const yerel = `${ev}\\AppData\\Local`;
  const dosya = sahteDosya([
    'C:\\Program Files\\Adobe\\Adobe Premiere Pro 2026\\Adobe Premiere Pro.exe',
    'C:\\Program Files\\Adobe\\Adobe Media Encoder 2026\\Adobe Media Encoder.exe',
    'C:\\Program Files\\Adobe\\Adobe After Effects 2025\\Support Files\\AfterFX.exe',
    'C:\\Program Files\\Adobe\\Adobe Photoshop 2026\\Photoshop.exe',
    'C:\\Program Files\\Blackmagic Design\\DaVinci Resolve\\Fusion.exe', // Resolve.exe yok: sayılmaz
    `${yerel}\\Microsoft\\WindowsApps\\python3.exe`, `${yerel}\\Microsoft\\WindowsApps\\python.exe`,
    `${yerel}\\Microsoft\\WinGet\\Links\\ffmpeg.exe`,
    `${ev}\\Faster-Whisper-XXL\\faster-whisper-xxl.exe`,
  ], yol, [`${yerel}\\Microsoft\\WindowsApps\\python3.exe`, `${yerel}\\Microsoft\\WindowsApps\\python.exe`]);
  const y = await yetenek.topla({
    platform: 'win32', ev, dosya,
    ortam: { Path: `C:\\Windows\\system32;${yerel}\\Microsoft\\WindowsApps`, LOCALAPPDATA: yerel, APPDATA: `${ev}\\AppData\\Roaming`, ProgramFiles: 'C:\\Program Files' },
    calistir: async k => (k === 'powershell.exe' ? 'NVIDIA GeForce RTX 3060 Laptop GPU\r\nIntel(R) UHD Graphics\r\nVirtual Display Adapter\r\n' : ''),
    cpus: Array(12).fill({ model: '11th Gen Intel(R) Core(TM) i5-11400H @ 2.70GHz' }), ram: 34111545344, disk: { bos: 374881640448, toplam: 510945914880 },
  });
  assert.deepEqual(y.uygulamalar, { premiere: '2026', ame: '2026', 'after-effects': '2025' });
  assert.deepEqual(y.araclar, ['ffmpeg', 'node']);
  assert.deepEqual(y.whisper, ['faster-whisper']);
  assert.deepEqual(y.gpu, ['NVIDIA GeForce RTX 3060 Laptop GPU', 'Intel(R) UHD Graphics']);
  assert.deepEqual(yetenekEtiketleri(y), ['premiere', 'ame', 'after-effects', 'ffmpeg', 'whisper', 'gpu', 'node', 'windows']);
  assert.equal(yetenekOzeti(y), 'Premiere, AME, After Effects, ffmpeg, whisper · i5-11400H · RTX 3060 · 32 GB · 375 GB boş');
});

test('hatasız: komut ve dosya erişimi bozuksa bulunamayan şey yok sayılır', async () => {
  const bozuk = { liste: () => { throw new Error('EACCES'); }, var: () => { throw new Error('EIO'); }, bos: () => false };
  for (const platform of ['darwin', 'win32', 'linux']) {
    const y = await yetenek.topla({ platform, ev: platform === 'win32' ? 'C:\\Users\\x' : '/home/x', dosya: bozuk, ortam: {}, calistir: () => Promise.reject(new Error('yok')), cpus: [], ram: 0, disk: null });
    assert.deepEqual([y.gpu, y.uygulamalar, y.araclar, y.whisper, y.cpu], [[], {}, ['node'], [], null]);
    assert.equal(yetenekOzeti(y), '');
  }
});

test('gerçek makinede çabuk biter ve biçimi doğrudur', async () => {
  const bas = Date.now();
  const y = await yetenek.topla();
  assert.ok(Date.now() - bas < 20000);
  assert.equal(y.platform, process.platform);
  assert.ok(Array.isArray(y.gpu) && Array.isArray(y.araclar) && y.araclar.includes('node'));
  assert.ok(y.ram > 0 && y.cpu.cekirdek > 0);
});
