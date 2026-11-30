// Kullanıcı Mac başında mı: son 2 saniyede klavye/fare kullanıldıysa evet. Tur sonunda bekleyen
// kancalar (kanca.js telefon yanıtı, rapor-kanca.js görev raporu) buna bakıp beklemeyi bırakır;
// yoksa VS Code "çalışıyor"da kalır ve kullanıcı Esc'e basmadan yazamaz.
const { execFileSync } = require('child_process');

function macBasinda() {
  if (process.platform !== 'darwin') return false;
  try {
    const m = /"HIDIdleTime" = (\d+)/.exec(execFileSync('ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { encoding: 'utf8', maxBuffer: 8 << 20, timeout: 2000 }));
    return !!m && Number(m[1]) / 1e9 < 2;
  } catch { return false; }
}

module.exports = { macBasinda };
