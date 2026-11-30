// Depolama sağlayıcı tablosu: Bridg3 ortak klasörünün (<kök>/Bridg3/Ortak) bulunduğu eşitleme klasörünü bulur.
// Hepsi bilgisayardaki eşitleme klasörüdür; OAuth yok. Ayar: depolama { tur, yol }.
// Google Drive kök bulma drive.js'te kalır (mevcut davranış); burada yalnız diğer sağlayıcılar ve liste var.
// depolama ayarı yoksa hiçbir şey değişmez (drive.kokBul eski yoldan sürer).

const fs = require('fs');
const os = require('os');
const path = require('path');

const TURLER = ['google-drive', 'dropbox', 'onedrive', 'icloud', 'klasor'];
// Sihirbaz/Ayarlar sırası (bulunanların ilki varsayılan).
const SIRA = ['google-drive', 'icloud', 'dropbox', 'onedrive', 'klasor'];

const dizinMi = (y, fsx = fs) => { try { return fsx.statSync(y).isDirectory(); } catch { return false; } };

function cloudStorageAltlari(ev, onek, fsx) {
  const bulut = path.join(ev, 'Library', 'CloudStorage');
  let adlar = [];
  try { adlar = fsx.readdirSync(bulut).filter(a => a.startsWith(onek)).sort(); } catch { return []; }
  return adlar.map(a => path.join(bulut, a)).filter(y => dizinMi(y, fsx));
}

// Her sağlayıcı için aday kökler (varsa), öncelik sırasıyla.
const ADAYLAR = {
  dropbox: ({ platform, ev, fsx }) => (platform === 'darwin'
    ? [...cloudStorageAltlari(ev, 'Dropbox', fsx), path.join(ev, 'Dropbox')]
    : platform === 'win32' ? [path.win32.join(ev, 'Dropbox')] : [path.join(ev, 'Dropbox')]),
  onedrive: ({ platform, ev, ortam, fsx }) => (platform === 'darwin'
    ? [...cloudStorageAltlari(ev, 'OneDrive-', fsx), path.join(ev, 'OneDrive')]
    : platform === 'win32' ? [ortam.OneDrive, ortam.OneDriveConsumer, ortam.OneDriveCommercial, path.win32.join(ev, 'OneDrive')].filter(Boolean) : []),
  icloud: ({ platform, ev }) => (platform === 'darwin'
    ? [path.join(ev, 'Library', 'Mobile Documents', 'com~apple~CloudDocs')]
    : platform === 'win32' ? [path.win32.join(ev, 'iCloudDrive')] : []),
};

// Tek sağlayıcının kökü ya da null. google-drive burada bulunmaz (drive.js).
function bulSaglayici(tur, { platform = process.platform, ev = os.homedir(), ortam = process.env, fsx = fs } = {}) {
  const f = ADAYLAR[tur];
  if (!f) return null;
  return f({ platform, ev, ortam, fsx }).find(y => dizinMi(y, fsx)) || null;
}

// Bulunan sağlayıcılar: [{ tur, kok }] (SIRA'ya göre). googleKok: drive.js'in bulduğu kök (varsa). "klasor" listeye girmez
// (kullanıcı seçer); sihirbaz onu her zaman son seçenek olarak gösterir.
function bulunanlar({ platform = process.platform, ev = os.homedir(), ortam = process.env, fsx = fs, googleKok = null } = {}) {
  const l = [];
  for (const tur of SIRA) {
    if (tur === 'google-drive') { if (googleKok) l.push({ tur, kok: googleKok }); continue; }
    if (tur === 'klasor') continue;
    const kok = bulSaglayici(tur, { platform, ev, ortam, fsx });
    if (kok) l.push({ tur, kok });
  }
  return l;
}

// Ayardaki depolama değerini doğrular: { tur, yol? } ya da null.
function temizle(d) {
  if (!d || typeof d !== 'object') return null;
  if (!TURLER.includes(d.tur)) return null;
  const s = { tur: d.tur };
  if (d.yol != null && d.yol !== '') {
    if (typeof d.yol !== 'string' || !path.isAbsolute(d.yol) || d.yol.length > 500) return null;
    s.yol = d.yol;
  }
  if (d.tur === 'klasor' && !s.yol) return null;
  return s;
}

// Ayara göre kök. Google Drive için null döner (çağıran eski yoldan sürer). Hata fırlatmaz: { kok, kaynak } ya da { hata, yol }.
function kokBul(depolama, o = {}) {
  const d = temizle(depolama);
  if (!d || d.tur === 'google-drive') return null;
  const fsx = o.fsx || fs;
  if (d.yol) return dizinMi(d.yol, fsx) ? { kok: d.yol, kaynak: 'depolama' } : { hata: 'secilen_yok', yol: d.yol };
  if (d.tur === 'klasor') return { hata: 'secilen_yok', yol: '' };
  const kok = bulSaglayici(d.tur, o);
  return kok ? { kok, kaynak: 'depolama' } : { hata: 'yok', tur: d.tur };
}

module.exports = { TURLER, SIRA, ADAYLAR, bulSaglayici, bulunanlar, temizle, kokBul };
