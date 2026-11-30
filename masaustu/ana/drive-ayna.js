// Drive'a tek yönlü kopyalar (rsync benzeri; silme yansıtılmaz, Drive'daki dosya hiç silinmez):
// - md yedeği: Claude yapılandırma dizinlerindeki bütün .md dosyaları → <kullanıcı>/md-yedek/<dizin adı>/... (node_modules ve
//   plugins hariç; yöneticinin ilk elle aldığı kopyayla aynı kapsam ve düzen).
// - oturum aynası: oturumun jsonl dökümü → <kullanıcı>/oturumlar/<oturum>.jsonl; öbür cihazda içe alınır (cwd eşlenerek).
// - proje aynası (git olmayan klasör): <kullanıcı>/projeler/<ad>/ (node_modules, derleme çıktıları, büyük medya hariç; boyut sınırı).
// Dosya değişmemişse (aynı boyut ve hedef daha yeni) kopyalanmaz.

const fs = require('fs');
const path = require('path');
const drive = require('./drive');
const { atomikYaz } = require('./drive');
const { claudeProjeAdi, onekKalan, winMi } = require('./yol-esle');

const MD_HARIC = new Set(['node_modules', 'plugins']);
const PROJE_HARIC = new Set(['node_modules', '.git', 'build', 'dist', 'out', '.next', '.nuxt', 'target', '__pycache__', '.venv', 'venv', '.cache', 'DerivedData', 'Pods', '.gradle', 'coverage']);
const MEDYA = /\.(mp4|m4v|mov|mxf|avi|mkv|webm|wav|aif|aiff|mp3|m4a|flac|r3d|braw|crm|ari|dng|cfa|pek|prmdc|mcdb|ims)$/i;
const TEK_DOSYA_SINIRI = 50 * 1024 * 1024;

// kaynak → hedef tek yönlü. suz(rel, { dizin, ad, boyut }) false dönerse atlanır. boyutSiniri aşılınca durur.
// son: bitiş zamanı (ms); dolunca temiz biçimde durur (sureDoldu), sonraki tur kaldığı yerden sürdürür.
function tekYonluKopya(kaynak, hedef, { suz = () => true, boyutSiniri = Infinity, son = Infinity, fsx = fs } = {}) {
  const sonuc = { kopyalanan: 0, ayni: 0, bayt: 0, sinirAsildi: false, sureDoldu: false, hatalar: 0 };
  const gez = rel => {
    if (sonuc.sinirAsildi || sonuc.sureDoldu) return;
    let girdiler = [];
    try { girdiler = fsx.readdirSync(path.join(kaynak, rel), { withFileTypes: true }); } catch { sonuc.hatalar++; return; }
    for (const g of girdiler) {
      if (sonuc.sinirAsildi || sonuc.sureDoldu) return;
      if (Date.now() > son) { sonuc.sureDoldu = true; return; }
      const r = rel ? path.join(rel, g.name) : g.name;
      if (g.isSymbolicLink()) continue;
      if (g.isDirectory()) { if (suz(r, { dizin: true, ad: g.name })) gez(r); continue; }
      if (!g.isFile()) continue;
      let st;
      try { st = fsx.statSync(path.join(kaynak, r)); } catch { sonuc.hatalar++; continue; }
      if (!suz(r, { dizin: false, ad: g.name, boyut: st.size })) continue;
      const h = path.join(hedef, r);
      let hst = null;
      try { hst = fsx.statSync(h); } catch {}
      if (hst && hst.size === st.size && hst.mtimeMs >= st.mtimeMs - 1000) { sonuc.ayni++; continue; }
      if (sonuc.bayt + st.size > boyutSiniri) { sonuc.sinirAsildi = true; return; }
      try {
        fsx.mkdirSync(path.dirname(h), { recursive: true });
        fsx.copyFileSync(path.join(kaynak, r), h);
        try { fsx.utimesSync(h, st.atime, st.mtime); } catch {}
        sonuc.kopyalanan++; sonuc.bayt += st.size;
      } catch { sonuc.hatalar++; }
    }
  };
  gez('');
  return sonuc;
}

const mdSuzgeci = (rel, { dizin, ad }) => (dizin ? !MD_HARIC.has(ad) : /\.md$/i.test(ad));
const projeSuzgeci = (rel, { dizin, ad, boyut }) => (dizin ? !PROJE_HARIC.has(ad) : !MEDYA.test(ad) && boyut <= TEK_DOSYA_SINIRI && !/\.tmp$/i.test(ad));

// claudeDizinleri: [yol]. Döner: { dizin: sonuc } (her dizin <kd>/md-yedek/<basename> altına).
function mdYedekle(claudeDizinleri, kd, { son = Infinity, fsx = fs } = {}) {
  const sonuc = {};
  for (const d of claudeDizinleri) {
    if (!d || !fs.existsSync(d)) continue;
    sonuc[d] = tekYonluKopya(d, path.join(kd, 'md-yedek', path.basename(d)), { suz: mdSuzgeci, son, fsx });
  }
  return sonuc;
}

const jsonlDriveYolu = (kd, oturum) => path.join(kd, 'oturumlar', `${oturum}.jsonl`);

// Oturum jsonl dosyasını sırayla Ortak ile eski kök klasörlerde arar.
function jsonlBul(kd, oturum, { fsx = fs } = {}) {
  if (!oturum) return null;
  return drive.dosyaBul(kd, path.join('oturumlar', `${oturum}.jsonl`), { fsx });
}

// Üç kökteki oturum aynalarını birleştirir (aynı ad varsa Ortak'taki kalır).
function oturumAynalariListele(kd, { fsx = fs } = {}) {
  const gorulen = new Set();
  const liste = [];
  for (const k of drive.okumaDizinleri(kd, { fsx })) {
    const d = path.join(k, 'oturumlar');
    let adlar = [];
    try { adlar = fsx.readdirSync(d).filter(a => a.endsWith('.jsonl') && !a.startsWith('.')).sort(); } catch { continue; }
    for (const ad of adlar) {
      if (gorulen.has(ad)) continue;
      gorulen.add(ad);
      liste.push({ dosya: ad, oturum: ad.slice(0, -6), yol: path.join(d, ad), kok: k });
    }
  }
  return liste;
}

// Yerel jsonl → Drive (değiştiyse). Döner: Drive'a göre göreli yol ya da null.
function jsonlAynala(yerelJsonl, kd, oturum, { fsx = fs } = {}) {
  if (!yerelJsonl || !/^[\w-]{8,80}$/.test(String(oturum || ''))) return null;
  let st;
  try { st = fsx.statSync(yerelJsonl); } catch { return null; }
  const h = jsonlDriveYolu(kd, oturum);
  try { const hst = fsx.statSync(h); if (hst.size === st.size && hst.mtimeMs >= st.mtimeMs - 1000) return path.relative(kd, h); } catch {}
  atomikYaz(h, fsx.readFileSync(yerelJsonl), fsx);
  return path.relative(kd, h);
}

// Döküm satırlarındaki cwd alanını yeni cihazın yoluna çevirir (claude --resume oturumu yeni klasörde açsın).
function cwdCevir(satirlar, eskiCwd, yeniCwd) {
  const ayrac = winMi(yeniCwd) ? '\\' : '/';
  return String(satirlar).split('\n').map(s => {
    if (!s.trim() || !eskiCwd || !s.includes('"cwd"')) return s;
    try {
      const o = JSON.parse(s);
      if (typeof o.cwd !== 'string') return s;
      const kalan = onekKalan(o.cwd, eskiCwd);
      if (!kalan) return s;
      o.cwd = [yeniCwd.replace(/[\\/]+$/, ''), ...kalan].join(ayrac);
      return JSON.stringify(o);
    } catch { return s; }
  }).join('\n');
}

// Drive'daki jsonl'i bu cihazın Claude dizinine alır: <claudeKok>/projects/<cwd adı>/<oturum>.jsonl.
// Yerelde daha uzun (yeni) döküm varsa üstüne yazılmaz. Döner: { yol, yazildi }.
function jsonlIceAl({ kd, oturum, claudeKok, eskiCwd, yeniCwd, fsx = fs }) {
  const kaynak = jsonlBul(kd, oturum, { fsx }) || jsonlDriveYolu(kd, oturum);
  const ham = fsx.readFileSync(kaynak, 'utf8');
  const hedef = path.join(claudeKok, 'projects', claudeProjeAdi(yeniCwd), `${oturum}.jsonl`);
  try { if (fsx.statSync(hedef).size >= Buffer.byteLength(ham)) return { yol: hedef, yazildi: false }; } catch {}
  atomikYaz(hedef, cwdCevir(ham, eskiCwd, yeniCwd), fsx);
  return { yol: hedef, yazildi: true };
}

// Git olmayan proje klasörü → <kd>/projeler/<ad>/. sinirMb: toplam kopya sınırı.
function projeAynala(cwd, kd, { sinirMb = 500, son = Infinity, fsx = fs } = {}) {
  const ad = path.basename(cwd).replace(/[\\/:*?"<>|]/g, '') || 'proje';
  const hedef = path.join(kd, 'projeler', ad);
  const r = tekYonluKopya(cwd, hedef, { suz: projeSuzgeci, boyutSiniri: Math.max(1, Number(sinirMb) || 500) * 1024 * 1024, son, fsx });
  return { ...r, yol: path.relative(kd, hedef) };
}

module.exports = { tekYonluKopya, mdSuzgeci, projeSuzgeci, mdYedekle, jsonlDriveYolu, jsonlBul, oturumAynalariListele, jsonlAynala, jsonlIceAl, cwdCevir, projeAynala };
