// Görev oturumlarının servisten bağımsız yaşaması: servis yeniden başlasa (launchctl kickstart -k,
// Windows'ta Stop-Process) da oturum sürer. Claude ayrık başlar (detached: Mac/Linux'ta setsid ile kendi
// oturumu ve süreç grubu, Windows'ta ayrı süreç grubu); stdin istem dosyası, stdout (stream-json) ve
// stderr dosyalardır, servisle arasında boru yoktur. Her oturumun kaydı <köprü>/gorev-oturumlari/<görev>.json'dadır;
// yeni servis açılışta bunları sahiplenir (servis.js gorevleriSahiplen): süreç yaşıyorsa çıktıyı izlemeyi
// sürdürür, ölmüşse sonucu dosyadan okur ya da oturumu --resume ile en çok AZAMI_DENEME kez yeniden başlatır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const KLASOR = 'gorev-oturumlari';
const AZAMI_DENEME = 2;
const NABIZ_MS = 5 * 60 * 1000; // izlenen görev için sunucuya nabız (takılı sayılmasın, bkz. sunucu takiliMi)
const DEVAM_NOTU = '(Not: Bu görevin oturumu, köprü servisi yeniden başlarken yarıda kaldı. Kaldığın yerden devam et: '
  + 'önce diskteki mevcut durumu kontrol et, tamamlanmış adımları tekrarlama. İş bitince gorev_guncelle ile raporla.)';

const temiz = id => String(id).replace(/[^\w-]/g, '');
function yollar(dizin, gorev) {
  const k = path.join(dizin, KLASOR), a = temiz(gorev);
  return { klasor: k, kayit: path.join(k, `${a}.json`), cikti: path.join(k, `${a}.jsonl`), hata: path.join(k, `${a}.err`), istem: path.join(k, `${a}.istem`) };
}

function kayitYaz(dizin, kayit) {
  const y = yollar(dizin, kayit.gorev);
  fs.mkdirSync(y.klasor, { recursive: true, mode: 0o700 });
  fs.writeFileSync(y.kayit + '.yeni', JSON.stringify(kayit), { mode: 0o600 });
  fs.renameSync(y.kayit + '.yeni', y.kayit);
}
function kayitOku(dizin, gorev) { try { return JSON.parse(fs.readFileSync(yollar(dizin, gorev).kayit, 'utf8')); } catch { return null; } }
function kayitlar(dizin) {
  let adlar = [];
  try { adlar = fs.readdirSync(path.join(dizin, KLASOR)).filter(a => a.endsWith('.json')); } catch {}
  return adlar.map(a => kayitOku(dizin, a.slice(0, -5))).filter(Boolean);
}
function kayitSil(dizin, gorev) {
  const y = yollar(dizin, gorev);
  for (const f of [y.kayit, y.cikti, y.cikti + '.1', y.hata, y.istem]) fs.rmSync(f, { force: true });
}

// Claude'u ayrık başlatır. Döner: { kayit, surec }. surec yalnız bu servis yaşadıkça kullanılır.
// ek: kayda yazılacak bilgiler (yeniden başlatma için cwd, model, deneme…).
function baslat({ dizin, gorev, komut, arglar, cwd, ortam, istem, ek = {} }) {
  const y = yollar(dizin, gorev);
  fs.mkdirSync(y.klasor, { recursive: true, mode: 0o700 });
  // Önceki denemenin çıktısı .1'e alınır (son eylem/hata tanısı için); yeni oturum temiz dosyaya yazar.
  if (fs.existsSync(y.cikti)) fs.renameSync(y.cikti, y.cikti + '.1');
  fs.writeFileSync(y.istem, istem, { mode: 0o600 });
  const fd = [fs.openSync(y.istem, 'r'), fs.openSync(y.cikti, 'a', 0o600), fs.openSync(y.hata, 'a', 0o600)];
  let surec;
  try {
    surec = spawn(komut, arglar, { cwd, env: ortam, stdio: fd, detached: true, windowsHide: true });
  } finally { fd.forEach(f => fs.closeSync(f)); }
  surec.unref();
  const kayit = { deneme: 0, ...ek, gorev, pid: surec.pid, baslangic: Date.now(), cwd };
  if (surec.pid) kayitYaz(dizin, kayit);
  return { kayit, surec };
}

// Süreç hâlâ bu oturumun süreci mi: pid yaşıyor ve makine oturum başladıktan sonra yeniden açılmamış.
function yasiyor(kayit, simdi = Date.now()) {
  if (!kayit?.pid) return false;
  if (kayit.baslangic < simdi - os.uptime() * 1000 - 60000) return false; // açılıştan önce başlamış: pid başkasının
  try { process.kill(kayit.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Oturumu (ve açtığı alt süreçleri) durdurur: Mac/Linux'ta süreç grubuna, Windows'ta ağaca.
function oldur(pid, sinyal = 'SIGTERM') {
  if (!pid) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(pid), '/T', ...(sinyal === 'SIGKILL' ? ['/F'] : [])], { stdio: 'ignore' }); } catch {}
    return;
  }
  try { process.kill(-pid, sinyal); } catch { try { process.kill(pid, sinyal); } catch {} }
}

// stream-json satırlarından özet: oturum kimliği, sonuç olayı, adım sayısı (araç çağrısı) ve son eylem.
function eylemMetni(a) {
  const g = a.input || {};
  const ayrinti = g.command || g.file_path || g.pattern || g.url || g.description || g.prompt || '';
  return `${a.name}${ayrinti ? `: ${String(ayrinti).replace(/\s+/g, ' ').slice(0, 80)}` : ''}`;
}
function olayIsle(ozet, o) {
  if (!ozet.oturum && o.session_id) ozet.oturum = o.session_id;
  if (o.type === 'assistant') {
    for (const p of o.message?.content || []) if (p.type === 'tool_use') { ozet.adim++; ozet.sonEylem = eylemMetni(p); }
  }
  if (o.type === 'result') ozet.sonucOlay = o;
  return ozet;
}
const bosOzet = () => ({ oturum: null, sonucOlay: null, adim: 0, sonEylem: null });
function ciktiCoz(metin, ozet = bosOzet()) {
  for (const satir of String(metin).split('\n')) {
    let o;
    try { o = JSON.parse(satir); } catch { continue; }
    olayIsle(ozet, o);
  }
  return ozet;
}
function ciktiOku(dizin, gorev) {
  try { return ciktiCoz(fs.readFileSync(yollar(dizin, gorev).cikti, 'utf8')); } catch { return bosOzet(); }
}
function hataOku(dizin, gorev, n = 2000) {
  try { return fs.readFileSync(yollar(dizin, gorev).hata, 'utf8').slice(-n); } catch { return ''; }
}
const ilerlemeMetni = ozet => `Çalışıyor · ${ozet.adim} adım${ozet.sonEylem ? ` · son: ${ozet.sonEylem}` : ''}`;

// Çıktı dosyasını baştan sona izler: yeni her olay için olay(o, ozet), süreç bitince bitti(ozet) bir kez.
// yasiyorMu(): süreç sürüyor mu (kendi çocuğumuzsa exit olayı, sahiplenilmişse pid denetimi).
// Döner: { tik() (hemen bak), dur() }.
function izle(dosya, { yasiyorMu, olay = () => {}, bitti, aralik = 2000 }) {
  const ozet = bosOzet();
  let konum = 0, kalan = '', bitmis = false;
  const oku = () => {
    let fd;
    try { fd = fs.openSync(dosya, 'r'); } catch { return; }
    try {
      const boyut = fs.fstatSync(fd).size;
      if (boyut <= konum) return;
      const tampon = Buffer.alloc(boyut - konum);
      fs.readSync(fd, tampon, 0, tampon.length, konum);
      konum = boyut;
      const parcalar = (kalan + tampon.toString('utf8')).split('\n');
      kalan = parcalar.pop();
      for (const satir of parcalar) {
        let o;
        try { o = JSON.parse(satir); } catch { continue; }
        olayIsle(ozet, o);
        olay(o, ozet);
      }
    } finally { fs.closeSync(fd); }
  };
  const tik = () => {
    if (bitmis) return;
    const yasar = yasiyorMu();
    oku();
    if (yasar) return;
    if (kalan) { try { const o = JSON.parse(kalan); olayIsle(ozet, o); olay(o, ozet); } catch {} kalan = ''; }
    bitmis = true;
    clearInterval(zaman);
    bitti(ozet);
  };
  const zaman = setInterval(tik, aralik);
  setImmediate(tik);
  return { tik, dur: () => { bitmis = true; clearInterval(zaman); }, ozet };
}

// Açılışta bir kayıt için ne yapılacağı (saf karar; servis.js uygular).
// g: sunucudaki görev (null: okunamadı). Döner: { is: 'bekle'|'temizle'|'izle'|'sonuc'|'yeniden'|'hata', ... }
function karar(kayit, g, { yasar, ozet }) {
  if (!g) return { is: 'bekle' }; // ağ hatası: sonraki turda
  if (yasar) return { is: 'izle' };
  if (g.durum !== 'basladi') return { is: 'temizle' };
  if (ozet.sonucOlay) return { is: 'sonuc' };
  if ((kayit.deneme || 0) >= AZAMI_DENEME) return { is: 'hata' };
  const oturum = [ozet.oturum, kayit.oturum].find(o => /^\w[\w-]{0,63}$/.test(String(o || ''))) || null; // claude argümanı olur
  return { is: 'yeniden', oturum, deneme: (kayit.deneme || 0) + 1 };
}

// Çalışan görev oturumları (kopru guvenli-yeniden-baslat).
const calisanlar = dizinler => dizinler.flatMap(d => kayitlar(d).filter(k => yasiyor(k)).map(k => ({ ...k, dizin: d })));

module.exports = { KLASOR, AZAMI_DENEME, NABIZ_MS, DEVAM_NOTU, yollar, kayitYaz, kayitOku, kayitlar, kayitSil, baslat, yasiyor, oldur, ciktiCoz, ciktiOku, hataOku, ilerlemeMetni, izle, karar, calisanlar };
