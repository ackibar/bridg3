'use strict';

// Çapraz platform yol yardımcıları.
// Metin (görev başlığı/Metni) içinden çalışma klasörü yolunu bulur, yolu mutlak yola çevirir
// ve iki yolun aynı yer olup olmadığını platformdan bağımsız karşılaştırır.
// Windows'ta \ ve / aynı ayırıcıdır, büyük/küçük harf fark etmez; POSIX'te harf farkı eder.

const os = require('os');
const path = require('path');

const SURUCU_RE = /^[a-z]:[\\/]/i;
const UNC_RE = /^\\\\/;

// Metin içindeki yol: POSIX (~, /Users/...) ve isteğe bağlı geçici dizinler (/var/folders/..., /tmp/...).
const POSIX_RE = /(?:^|[\s:(])((?:~|\/Users\/[^\s/]+)\/[^\s),;]+)/;
const POSIX_GECICI_RE = /(?:^|[\s:(])((?:~|\/Users\/[^\s/]+|\/(?:private\/)?(?:var\/folders|tmp)\/[^\s/]+)\/[^\s),;]+)/;
// Metin içindeki yol: Windows sürücü yolu (C:\..., C:/...) ve UNC paylaşımı (\\sunucu\pay\...).
const WINDOWS_RE = /(?:^|[\s:(])((?:[a-z]:[\\/]|\\\\)[^\s),;]+)/i;

function windowsYoluMu(yol) {
  const s = String(yol || '');
  return SURUCU_RE.test(s) || UNC_RE.test(s);
}

// Windows yolunu tek biçime getirir: ayraçlar '\', UNC başı korunur, sondaki ayraç atılır.
function windowsNormalize(yol) {
  const s = String(yol || '');
  const unc = UNC_RE.test(s);
  const duz = s.replace(/\//g, '\\');
  const tek = unc ? '\\\\' + duz.slice(2).replace(/\\{2,}/g, '\\') : duz.replace(/\\{2,}/g, '\\');
  if (/^[a-z]:\\$/i.test(tek) || tek === '\\\\') return tek;
  return tek.replace(/\\+$/, '');
}

// Metinden yol çıkarır (yoksa null). geciciDizinler=false ile yalnız ev dizini biçimi aranır.
function metindenYol(metin, secenek = {}) {
  const s = String(metin || '');
  if (!s) return null;
  const p = (secenek.geciciDizinler === false ? POSIX_RE : POSIX_GECICI_RE).exec(s);
  const w = WINDOWS_RE.exec(s);
  if (p && w) return p.index <= w.index ? p[1] : w[1];
  if (p) return p[1];
  if (w) return w[1];
  return null;
}

// Yolu mutlak yola çevirir: ~ genişletilir; Windows yolu kendi biçiminde (sürücü harfiyle) kalır.
function coz(yol, ev = os.homedir()) {
  if (!yol) return null;
  let s = String(yol).trim();
  if (!s) return null;
  if (s === '~') return path.resolve(ev);
  if (s.startsWith('~/') || s.startsWith('~\\')) s = path.join(ev, s.slice(2));
  if (windowsYoluMu(s)) {
    const t = windowsNormalize(s);
    return process.platform === 'win32' ? path.resolve(t) : t;
  }
  return path.resolve(s);
}

// Karşılaştırma anahtarı: ayraçlar tek biçime iner; Windows yolları küçük harfe çevrilir.
function anahtar(yol) {
  if (!yol) return null;
  const ham = String(yol).trim();
  if (!ham) return null;
  let s = ham.replace(/[\\/]+/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  if (windowsYoluMu(ham)) s = s.toLowerCase();
  return s;
}

function ayniYol(a, b) {
  const ka = anahtar(a);
  const kb = anahtar(b);
  return !!ka && !!kb && ka === kb;
}

// Platformdan bağımsız parçalar (Windows ayırıcıları da anılır).
function parcalar(yol) {
  return String(yol || '').split(/[\\/]+/).filter(Boolean);
}

// Dosya/klasör adı (path.basename'in her platformda çalışan hâli).
function ad(yol) {
  const p = parcalar(yol);
  return p.length ? p[p.length - 1] : '';
}

// Üst dizin adı (path.basename(path.dirname(...)) hâli).
function ustDizin(yol) {
  const p = parcalar(yol);
  return p.length > 1 ? p[p.length - 2] : '';
}

module.exports = {
  metindenYol,
  coz,
  anahtar,
  ayniYol,
  ad,
  ustDizin,
  windowsYoluMu,
  windowsNormalize,
};
