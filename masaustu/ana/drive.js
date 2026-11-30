// Google Drive kökü ve Bridg3 ortak klasörü (Drive'ım/Bridg3/Ortak/).
// Kök sırası: ayardaki driveKok (Ayarlar → Google Drive) → ortamdaki BRIDG3_DRIVE_KOK → platforma göre arama.
// Mac: ~/Library/CloudStorage/GoogleDrive-<hesap>/<Drive'ım | My Drive>. Windows: Google Drive (DriveFS) sürücü harfi sabit
// değildir; kayıt defterindeki DriveFS bilgisinden (mount_point_path, DefaultMountPoint) ve D..Z harflerini tarayarak
// "<harf>:\Drive'ım" ya da "<harf>:\My Drive" aranır. Bulunamazsa DriveBulunamadi fırlatılır (arayüz açık mesaj gösterir).
// Yazma atomiktir (geçici ad + rename): Drive yarım dosyayı eşitlemez.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { t } = require('./dil');
const depolama = require('./depolama');

// Drive'ın "Drive'ım" klasörünün bilinen adları (Drive arayüz diline göre değişir).
const DRIVEIM_ADLARI = ["Drive'\u0131m", 'My Drive', 'Meine Ablage', 'Mi unidad', 'Mon Drive', 'Il mio Drive', 'Meu Drive', 'Mijn Drive'];
const BRIDG3 = 'Bridg3';
const ORTAK = 'Ortak';
// Eski kişi klasörleri (Ortak'tan önceki düzen) yalnız bizim kurulumda okunur; kendi kurulumu paketinde yok (ortak/kimlik.cjs).
const ESKI_KOKLER = [...require('../../ortak/kimlik.cjs').veriKimligi().driveEskiKokler];
const KOK_ADLARI = [ORTAK, ...ESKI_KOKLER];

class DriveBulunamadi extends Error {
  constructor(ayrinti = '') {
    super(ayrinti || t('masaustu.drive.hata_yok'));
    this.kod = 'drive_yok';
  }
}

const dizinMi = (y, fsx = fs) => { try { return fsx.statSync(y).isDirectory(); } catch { return false; } };

// Bir hesap kökünün altındaki "Drive'ım" klasörü: bilinen adlardan biri, yoksa içinde Bridg3 olan alt klasör.
function driveimBul(hesapKoku, fsx = fs, p = path) {
  for (const ad of DRIVEIM_ADLARI) if (dizinMi(p.join(hesapKoku, ad), fsx)) return p.join(hesapKoku, ad);
  let altlar = [];
  try { altlar = fsx.readdirSync(hesapKoku); } catch { return null; }
  for (const ad of altlar) {
    if (ad.startsWith('.')) continue;
    if (dizinMi(p.join(hesapKoku, ad, BRIDG3), fsx)) return p.join(hesapKoku, ad);
  }
  return null;
}

// Mac: CloudStorage altındaki GoogleDrive-* hesapları; içinde Bridg3 olan önce.
function macAdaylari({ ev = os.homedir(), fsx = fs } = {}) {
  const bulut = path.join(ev, 'Library', 'CloudStorage');
  let adlar = [];
  try { adlar = fsx.readdirSync(bulut).filter(a => a.startsWith('GoogleDrive-')).sort(); } catch { return []; }
  const kokler = adlar.map(a => driveimBul(path.join(bulut, a), fsx)).filter(Boolean);
  return [...kokler.filter(k => dizinMi(path.join(k, BRIDG3), fsx)), ...kokler.filter(k => !dizinMi(path.join(k, BRIDG3), fsx))];
}

// Windows kayıt defteri çıktısından (reg query ... /s) bağlama noktaları: "G", "G:", "G:\\" ya da tam klasör yolu.
function kayittanBaglamaNoktalari(cikti = '') {
  const s = String(cikti || '');
  const sonuc = [];
  const ekle = v => {
    const d = String(v || '').trim().replace(/\\\\/g, '\\').replace(/^"|"$/g, '');
    if (!d) return;
    const harf = /^([A-Za-z]):?\\?$/.exec(d);
    const yol = harf ? `${harf[1].toUpperCase()}:\\` : d;
    if (!sonuc.includes(yol)) sonuc.push(yol);
  };
  for (const m of s.matchAll(/mount_point_path"?\s*[:=]\s*"([^"]+)"/gi)) ekle(m[1]);
  for (const m of s.matchAll(/^\s*(?:DefaultMountPoint|MountPoint\w*)\s+REG_\w+\s+(.+?)\s*$/gim)) ekle(m[1]);
  return sonuc;
}

function kayitOku(calistir = execFile) {
  const sorgular = [['query', 'HKCU\\Software\\Google\\DriveFS', '/s'], ['query', 'HKLM\\Software\\Policies\\Google\\DriveFS', '/s']];
  return Promise.all(sorgular.map(arg => new Promise(tamam => {
    try {
      calistir('reg', arg, { windowsHide: true, timeout: 5000, encoding: 'utf8' }, (h, out) => tamam(h ? '' : String(out || '')));
    } catch { tamam(''); }
  }))).then(l => l.join('\n'));
}

// Windows adayları: kayıt defterinden gelenler önce, sonra D..Z harfleri (C sistem diskidir, en sona), sonra ev dizini
// (ev verilmişse): Drive for Desktop "yansıtma" kipinde %USERPROFILE%\My Drive (ya da dile göre Drive'ım), eski Yedekle ve
// Eşitle düzeninde %USERPROFILE%\Google Drive\<Drive'ım>.
function windowsAdaylari(kayitCiktisi = '', { fsx = fs, harfler = 'DEFGHIJKLMNOPQRSTUVWXYZC', ev = null } = {}) {
  const evde = ev ? [...DRIVEIM_ADLARI.map(a => path.win32.join(ev, a)), path.win32.join(ev, 'Google Drive')] : [];
  const kokler = [...kayittanBaglamaNoktalari(kayitCiktisi), ...[...harfler].map(h => `${h}:\\`), ...evde];
  const sonuc = [];
  for (const k of kokler) {
    // Bağlama noktası doğrudan "Drive'ım" ise o; değilse altında Drive'ım aranır.
    const ad = path.win32.basename(k.replace(/\\$/, ''));
    const kok = DRIVEIM_ADLARI.includes(ad) && dizinMi(k, fsx) ? k.replace(/\\$/, '') : driveimBul(k, fsx, path.win32);
    if (kok && !sonuc.includes(kok)) sonuc.push(kok);
  }
  return sonuc;
}

// Drive'ım kökünü bulur. o: { ayarKok, ortam, platform, ev, fsx, kayit: () => Promise<string> }.
async function kokBul({ ayarKok = '', depolama: depAyar = null, ortam = process.env, platform = process.platform, ev = os.homedir(), fsx = fs, kayit = kayitOku } = {}) {
  // Yeni ayar: depolama {tur, yol}. Yoksa ya da google-drive ise aşağıdaki eski davranış aynen sürer.
  if (!ayarKok && depAyar?.tur === 'google-drive' && depAyar.yol) ayarKok = depAyar.yol;
  const dep = depolama.kokBul(depAyar, { platform, ev, ortam, fsx });
  if (dep) {
    if (dep.kok) return dep;
    if (dep.hata === 'secilen_yok') throw new DriveBulunamadi(t('masaustu.drive.hata_secilen_yok', { yol: dep.yol }));
    throw new DriveBulunamadi(t('masaustu.depolama.hata_yok', { ad: t(`masaustu.depolama.ad.${dep.tur.replace('-', '_')}`) }));
  }
  for (const elle of [ayarKok, ortam.BRIDG3_DRIVE_KOK]) {
    if (!elle) continue;
    if (dizinMi(elle, fsx)) return { kok: elle, kaynak: elle === ayarKok ? 'ayar' : 'ortam' };
    throw new DriveBulunamadi(t('masaustu.drive.hata_secilen_yok', { yol: elle }));
  }
  const adaylar = platform === 'darwin' ? macAdaylari({ ev, fsx })
    : platform === 'win32' ? windowsAdaylari(await kayit(), { fsx, ev }) : [];
  if (adaylar.length) return { kok: adaylar[0], kaynak: 'arama' };
  throw new DriveBulunamadi();
}

// Bulunan Google Drive kökü (eşzamanlı, yalnız Mac; Windows taraması kayıt defteri istediği için googleKokuBulAsync).
function googleKokuBul({ ev = os.homedir(), fsx = fs, platform = process.platform } = {}) {
  return platform === 'darwin' ? (macAdaylari({ ev, fsx })[0] || null) : null;
}
// Sağlayıcı listesi (sihirbaz, Ayarlar) için: Windows'ta kayıt defteri + sürücü harfi + ev dizini taraması; öbür platformlar eşzamanlı yol.
async function googleKokuBulAsync({ ev = os.homedir(), fsx = fs, platform = process.platform, kayit = kayitOku } = {}) {
  if (platform !== 'win32') return googleKokuBul({ ev, fsx, platform });
  return windowsAdaylari(await kayit(), { fsx, ev })[0] || null;
}

// Klasör adı temizliği: yol karakterleri ayıklanır.
function klasorAdi(ad) {
  const s = String(ad || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  return s || ORTAK;
}

const ortakDizini = kok => path.join(kok, BRIDG3, ORTAK);
const kullaniciDizini = kok => ortakDizini(kok);

// Atomik yazma: aynı klasörde geçici dosya, sonra rename. Klasörler gerekirse açılır.
function atomikYaz(yol, veri, fsx = fs) {
  fsx.mkdirSync(path.dirname(yol), { recursive: true });
  const gecici = path.join(path.dirname(yol), `.${path.basename(yol)}.${process.pid}.${Date.now()}.tmp`);
  fsx.writeFileSync(gecici, veri);
  try { fsx.renameSync(gecici, yol); } catch (e) { try { fsx.unlinkSync(gecici); } catch {} throw e; }
}

// Kopyasız geçiş: okurken öncelik sırası Ortak > eski kökler (eski kökler yalnız bizim kurulumda).
// kokVeyaKd: Drive kökü (içinde Bridg3 olan), Bridg3 klasörü ya da doğrudan Ortak dizini.
function okumaDizinleri(kokVeyaKd, { fsx = fs } = {}) {
  if (!kokVeyaKd) return [];
  let bridg3Kok = null;
  const taban = path.basename(kokVeyaKd);
  if (taban.toLowerCase() === ORTAK.toLowerCase() && path.basename(path.dirname(kokVeyaKd)) === BRIDG3) {
    bridg3Kok = path.dirname(kokVeyaKd);
  } else if (taban === BRIDG3) {
    bridg3Kok = kokVeyaKd;
  } else if (dizinMi(path.join(kokVeyaKd, BRIDG3), fsx) || fsx.existsSync?.(path.join(kokVeyaKd, BRIDG3))) {
    bridg3Kok = path.join(kokVeyaKd, BRIDG3);
  }

  if (!bridg3Kok) return [kokVeyaKd];

  let altlar = [];
  try { altlar = fsx.readdirSync(bridg3Kok); } catch { altlar = []; }

  const bul = hedef => {
    const varOlan = altlar.find(a => a.toLowerCase() === hedef.toLowerCase());
    return varOlan ? path.join(bridg3Kok, varOlan) : path.join(bridg3Kok, hedef);
  };

  return [bul(ORTAK), ...ESKI_KOKLER.map(bul)];
}

// Ortak > eski kökler sırasıyla ilk bulunan dosyanın tam yolunu döner (yalnız okuma).
function dosyaBul(kokVeyaKd, goreliYol, { fsx = fs } = {}) {
  if (!kokVeyaKd || !goreliYol) return null;
  const kokler = okumaDizinleri(kokVeyaKd, { fsx });
  for (const k of kokler) {
    const tam = path.join(k, goreliYol);
    try {
      const st = (fsx.statSync || fs.statSync)(tam);
      if (st.isFile?.() !== false) return tam;
    } catch {}
  }
  return null;
}

// İlk bulunan dosyayı okur.
function dosyaOku(kokVeyaKd, goreliYol, { fsx = fs, encoding = 'utf8' } = {}) {
  const tam = dosyaBul(kokVeyaKd, goreliYol, { fsx });
  if (!tam) return null;
  try { return fsx.readFileSync(tam, encoding); } catch { return null; }
}

// Üç kökü birleştirip listeler; aynı ada sahip dosya Ortak'ta varsa eski köklerdekiler maskelenir.
function birlestirListele(kokVeyaKd, goreliAltDizin = '', { fsx = fs } = {}) {
  const kokler = okumaDizinleri(kokVeyaKd, { fsx });
  const gorulen = new Set();
  const liste = [];
  for (const k of kokler) {
    const hedef = goreliAltDizin ? path.join(k, goreliAltDizin) : k;
    let adlar = [];
    try { adlar = fsx.readdirSync(hedef).filter(a => !a.startsWith('.')).sort(); } catch { continue; }
    for (const ad of adlar) {
      if (gorulen.has(ad)) continue;
      gorulen.add(ad);
      liste.push({ ad, yol: path.join(hedef, ad), kok: k });
    }
  }
  return liste;
}

module.exports = {
  DRIVEIM_ADLARI,
  BRIDG3,
  ORTAK,
  ESKI_KOKLER,
  KOK_ADLARI,
  DriveBulunamadi,
  driveimBul,
  macAdaylari,
  windowsAdaylari,
  kayittanBaglamaNoktalari,
  kayitOku,
  kokBul,
  googleKokuBul,
  googleKokuBulAsync,
  depolamaBulunanlar: async (o = {}) => depolama.bulunanlar({ googleKok: await googleKokuBulAsync(o), ...o }),
  klasorAdi,
  ortakDizini,
  kullaniciDizini,
  okumaDizinleri,
  dosyaBul,
  dosyaOku,
  birlestirListele,
  atomikYaz,
};
