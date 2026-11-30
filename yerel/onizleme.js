// Telefondaki medya kartı için büyük dosyanın ön izlemesi (yerel/dosyalar.js, dosya_al niyetinde onizleme: true).
// Asıl dosya değişmez; ön izleme geçici klasöre yazılır, gönderildikten sonra silinir. Yalnız macOS'in kendi araçları:
//   görsel: sips ile en uzun kenarı 2048 piksel JPEG (HEIC ve TIFF her zaman çevrilir; telefon onları gösteremez)
//   video:  avconvert PresetAppleM4VCellular (telefona uygun H.264); olmazsa qlmanage ile kapak resmi (JPEG değil PNG)
//   ses:    avconvert PresetAppleM4A (AAC)
// Eşiğin altındaki dosya olduğu gibi gider (null döner). Mac dışında ya da araç hata verirse null: asıl dosya, 100 MB
// sınırıyla. Döner: { yol, ad, tur: 'gorsel' | 'video' | 'ses', kapak?: true, temizle() } ya da null.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const GORSEL_ESIK = 2 * 1000 * 1000;
const AKIS_ESIK = 40 * 1000 * 1000;
const SURE = { gorsel: 60e3, video: 8 * 60e3, ses: 4 * 60e3, kapak: 60e3 };
const GORSEL = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tif', 'tiff', 'bmp'];
const HEP_CEVIR = ['heic', 'heif', 'tif', 'tiff', 'bmp'];
const VIDEO = ['mp4', 'm4v', 'mov', 'webm', 'mkv'];
const SES = ['mp3', 'm4a', 'aac', 'wav', 'aif', 'aiff', 'flac', 'ogg', 'opus'];

const uzanti = ad => path.extname(String(ad)).slice(1).toLowerCase();
function turu(ad) {
  const u = uzanti(ad);
  return GORSEL.includes(u) ? 'gorsel' : VIDEO.includes(u) ? 'video' : SES.includes(u) ? 'ses' : null;
}

// Ön izleme gerekiyor mu (saf): türü ve boyutuna göre.
function gerekirMi(ad, boyut) {
  const tur = turu(ad);
  if (tur === 'gorsel') return HEP_CEVIR.includes(uzanti(ad)) || boyut > GORSEL_ESIK;
  if (tur === 'video' || tur === 'ses') return boyut > AKIS_ESIK;
  return false;
}

const calistirVarsayilan = (komut, arg, sure) => new Promise((coz, red) =>
  execFile(komut, arg, { timeout: sure, maxBuffer: 1024 * 1024 }, h => (h ? red(h) : coz())));

// gercek: asıl dosyanın gerçek yolu; boyut: bayt. secenek: { platform, calistir(komut, arg, sure), tmp } (testte sahte).
async function hazirla(gercek, boyut, { platform = process.platform, calistir = calistirVarsayilan, tmp = os.tmpdir() } = {}) {
  if (platform !== 'darwin' || !gerekirMi(gercek, boyut)) return null;
  const tur = turu(gercek), ad = path.basename(gercek, path.extname(gercek));
  const dizin = fs.mkdtempSync(path.join(tmp, 'kopru-onizleme-'));
  const temizle = () => { try { fs.rmSync(dizin, { recursive: true, force: true }); } catch {} };
  const sonuc = (yol, ek = {}) => (fs.existsSync(yol) && fs.statSync(yol).size > 0 ? { yol, ad: path.basename(yol), tur, temizle, ...ek } : null);
  try {
    if (tur === 'gorsel') {
      const cikti = path.join(dizin, `${ad}.jpg`);
      await calistir('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', '2048', gercek, '--out', cikti], SURE.gorsel);
      const s = sonuc(cikti);
      if (s) return s;
    } else {
      const cikti = path.join(dizin, `${ad}.${tur === 'ses' ? 'm4a' : 'm4v'}`);
      try {
        await calistir('/usr/bin/avconvert', ['--source', gercek, '--preset', tur === 'ses' ? 'PresetAppleM4A' : 'PresetAppleM4VCellular', '--output', cikti, '--replace'], SURE[tur]);
        const s = sonuc(cikti);
        if (s) return s;
      } catch {}
      if (tur === 'video') {
        // Çevrilemeyen video: kapak resmi (Quick Look); telefon "kapak" diye gösterir, oynatmaz.
        await calistir('/usr/bin/qlmanage', ['-t', '-s', '1280', '-o', dizin, gercek], SURE.kapak);
        const kapak = fs.readdirSync(dizin).find(f => f.endsWith('.png'));
        const s = kapak && sonuc(path.join(dizin, kapak), { tur: 'gorsel', kapak: true });
        if (s) return s;
      }
    }
  } catch {}
  temizle();
  return null;
}

module.exports = { hazirla, gerekirMi, turu, GORSEL_ESIK, AKIS_ESIK };
