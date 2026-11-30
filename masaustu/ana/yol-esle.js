// Cihazlar arası yol eşleme: bir cihazdaki proje klasörünün öbür cihazdaki karşılığı.
// Sıra: 1) taşınabilir disk (etikete göre: Mac /Volumes/<ETİKET>/... ↔ Windows <harf>:\...; harf Get-Volume ile bulunur),
// 2) kullanıcının eşlemeleri (Ayarlar; en uzun önek kazanır), 3) ev klasörü (/Users/ad/x ↔ C:\Users\ad\x, varsa),
// 4) yol bu cihazda olduğu gibi varsa o. Hiçbiri yoksa { durum: 'esleme-yok' } (arayüz klasör sorar ve eşlemeyi kaydeder).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// Claude Code'un ~/.claude/projects altındaki klasör adı: harf ve rakam dışı her karakter '-'.
const claudeProjeAdi = cwd => String(cwd || '').replace(/[^a-zA-Z0-9]/g, '-');

const winMi = y => /^[A-Za-z]:[\\/]/.test(String(y || '')) || String(y || '').startsWith('\\\\');
const parcalar = y => String(y || '').split(/[\\/]+/).filter(Boolean);
const yolModu = platform => (platform === 'win32' ? path.win32 : path.posix);

// Kaynak yol taşınabilir diskte mi. Mac: /Volumes/<ETİKET>/... (sistem diski değilse); Windows: C dışı harf ve etiket
// verilmişse (etiketBul: harf → etiket). Döner: { etiket, ic: ['klasor', 'alt'] } ya da null.
async function diskBilgisi(yol, { platform = process.platform, etiketBul = harfEtiketi, sistemKoku = macSistemDiskiMi } = {}) {
  const y = String(yol || '');
  if (platform === 'darwin') {
    const m = /^\/Volumes\/([^/]+)(?:\/(.*))?$/.exec(y);
    if (!m || sistemKoku(m[1])) return null;
    return { etiket: m[1], ic: parcalar(m[2] || '') };
  }
  if (platform === 'win32') {
    const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(y);
    if (!m || m[1].toUpperCase() === 'C') return null;
    const etiket = await etiketBul(m[1].toUpperCase()).catch(() => null);
    return etiket ? { etiket, ic: parcalar(m[2]) } : null;
  }
  return null;
}

function macSistemDiskiMi(etiket) {
  try { return fs.realpathSync(path.join('/Volumes', etiket)) === '/'; } catch { return false; }
}

function powershell(komut, calistir = execFile) {
  return new Promise((tamam, ret) => {
    calistir('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', komut], { windowsHide: true, timeout: 8000, encoding: 'utf8' },
      (h, out) => (h ? ret(h) : tamam(String(out || '').trim())));
  });
}
const psMetin = s => `'${String(s).replace(/'/g, "''")}'`;

async function harfEtiketi(harf, calistir) {
  if (!/^[A-Z]$/.test(harf)) return null;
  const r = await powershell(`(Get-Volume -DriveLetter ${harf}).FileSystemLabel`, calistir);
  return r || null;
}
async function etikettenHarf(etiket, calistir) {
  const r = await powershell(`Get-Volume | Where-Object { $_.FileSystemLabel -eq ${psMetin(etiket)} -and $_.DriveLetter } | Select-Object -First 1 -ExpandProperty DriveLetter`, calistir);
  return /^[A-Za-z]$/.test(r) ? r.toUpperCase() : null;
}

// Disk bu cihazda takılıysa kökü: Mac /Volumes/<ETİKET>, Windows <harf>:\. Takılı değilse null.
async function diskKoku(etiket, { platform = process.platform, varMi = y => fs.existsSync(y), harfBul = etikettenHarf } = {}) {
  if (!etiket) return null;
  if (platform === 'darwin') { const k = path.posix.join('/Volumes', etiket); return varMi(k) ? k : null; }
  if (platform === 'win32') { const h = await harfBul(etiket).catch(() => null); return h ? `${h}:\\` : null; }
  return null;
}

// Önek eşleşmesi: Windows yolları büyük/küçük harf duyarsız, ayraç bağımsız.
function onekKalan(yol, onek) {
  const a = parcalar(yol), b = parcalar(onek);
  if (!b.length || b.length > a.length) return null;
  const esit = winMi(yol) || winMi(onek) ? (x, y) => x.toLowerCase() === y.toLowerCase() : (x, y) => x === y;
  for (let i = 0; i < b.length; i++) if (!esit(a[i], b[i])) return null;
  return a.slice(b.length);
}

function birlestir(kok, kalan, platform) {
  const p = yolModu(platform);
  return kalan.length ? p.join(kok, ...kalan) : kok;
}

// kayit: { cwd, disk?: { etiket, ic }, ev? } (devam kaydı). o: { platform, eslemeler: [{ kaynak, hedef }], ev, varMi, diskKokuBul }.
async function yolEsle(kayit = {}, { platform = process.platform, eslemeler = [], ev = os.homedir(), varMi = y => fs.existsSync(y), diskKokuBul = e => diskKoku(e, { platform }) } = {}) {
  const kaynak = String(kayit.cwd || '');
  if (kayit.disk?.etiket) {
    const kok = await diskKokuBul(kayit.disk.etiket);
    if (!kok) return { durum: 'disk-yok', etiket: kayit.disk.etiket, kaynak };
    return { durum: 'tamam', yol: birlestir(kok, kayit.disk.ic || [], platform), neden: 'disk' };
  }
  if (!kaynak) return { durum: 'tamam', yol: ev, neden: 'ev' };
  let enIyi = null;
  for (const e of Array.isArray(eslemeler) ? eslemeler : []) {
    const kalan = onekKalan(kaynak, e?.kaynak);
    if (kalan && e.hedef && (!enIyi || parcalar(e.kaynak).length > enIyi.uzunluk)) enIyi = { kalan, hedef: e.hedef, uzunluk: parcalar(e.kaynak).length };
  }
  if (enIyi) return { durum: 'tamam', yol: birlestir(enIyi.hedef, enIyi.kalan, platform), neden: 'esleme' };
  if (kayit.ev) {
    const kalan = onekKalan(kaynak, kayit.ev);
    if (kalan) {
      const aday = birlestir(ev, kalan, platform);
      if (varMi(aday)) return { durum: 'tamam', yol: aday, neden: 'ev' };
    }
  }
  if (winMi(kaynak) === (platform === 'win32') && varMi(kaynak)) return { durum: 'tamam', yol: kaynak, neden: 'ayni' };
  return { durum: 'esleme-yok', kaynak };
}

// Eşleme listesi temizliği (ayar.js): mutlak iki yol, en çok 50, aynı kaynak bir kez (sonuncusu kalır).
function eslemeleriTemizle(girdi) {
  if (!Array.isArray(girdi)) return null;
  const mutlak = y => typeof y === 'string' && y.length < 500 && (path.posix.isAbsolute(y) || winMi(y));
  const harita = new Map();
  for (const e of girdi.slice(-50)) if (e && mutlak(e.kaynak) && mutlak(e.hedef)) harita.set(e.kaynak, { kaynak: e.kaynak, hedef: e.hedef });
  return [...harita.values()];
}

module.exports = { claudeProjeAdi, diskBilgisi, diskKoku, harfEtiketi, etikettenHarf, yolEsle, onekKalan, eslemeleriTemizle, winMi };
