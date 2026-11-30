// Mac'e gelen bağlantıları algılar (SSH, RustDesk). Servis 30 sn'de bir yoklar; her yeni bağlantı
// için telefona bir kez bildirim ister (POST /erisim/baglanti, bkz. servis.js). Kaynaklar salt okunur:
//  - SSH: "netstat -an -p tcp" (yerel port 22, ESTABLISHED, uzak adres): tty'li ve tty'siz (scp, "ssh mac komut")
//    oturumların ikisi de görünür. Ayrıca "last": tty oturumları 30 sn'den kısa sürse de kayıtta kalır.
//    (macOS unified log'da sshd'nin "Accepted publickey" satırı yer almıyor; utmpx tty'siz oturumu yazmıyor.)
//  - RustDesk: ~/Library/Logs/RustDesk/*.log, "#<no> Connection opened from <ip>:<port>." satırı.
// Köprünün kendi doğrudan aktarımı (yerel/dogrudan.js) port 22'yi kullanmaz, sayılmaz. Yerel adresler (127.x,
// ::1) ve Mac'in kendi adresleri atlanır. Aynı hizmet ve kaynaktan (ip) BIRLESTIR_MS
// içinde yeniden görülen bağlantı yeni sayılmaz; açık kaldıkça (netstat) süre uzar. İlk turda yalnız mevcut
// durum kaydedilir, geçmiş için bildirim gitmez. Durum <köprü dizini>/baglantilar.json'da.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const BIRLESTIR_MS = 2 * 60 * 1000;
const UNUT_MS = 24 * 3600 * 1000;
const AZAMI_OKUMA = 1024 * 1024;
const RUSTDESK_DIZINI = () => path.join(os.homedir(), 'Library', 'Logs', 'RustDesk');

const durumDosyasi = dizin => path.join(dizin, 'baglantilar.json');
const jsonOku = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const calistir = (komut, arg) => new Promise(coz => execFile(komut, arg, { timeout: 10000, maxBuffer: 4 << 20 }, (e, c) => coz(e ? '' : String(c))));

const yerelMi = ip => /^127\./.test(ip) || ip === '::1' || /^fe80:/i.test(ip) || ip === '0.0.0.0';
const kendiAdresleri = () => new Set(Object.values(os.networkInterfaces()).flat().map(a => a?.address).filter(Boolean));

// --- Ayrıştırıcılar ---

// macOS netstat: "tcp4 0 0 100.64.50.10.22 100.64.50.20.63719 ESTABLISHED"; adres ve port son noktayla ayrılır.
function netstatAyristir(metin) {
  const sonuc = [];
  for (const s of String(metin || '').split('\n')) {
    const p = s.trim().split(/\s+/);
    if (!/^tcp[46]?$/.test(p[0]) || p[5] !== 'ESTABLISHED') continue;
    const yerel = p[3] || '', uzak = p[4] || '';
    if (!/\.22$/.test(yerel)) continue;
    const i = uzak.lastIndexOf('.');
    if (i < 1) continue;
    sonuc.push({ ip: uzak.slice(0, i), port: Number(uzak.slice(i + 1)) || 0 });
  }
  return sonuc;
}

const AYLAR = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
// "yerel  ttys028  100.64.50.20  Sun Oct 18 04:53 - 04:53  (00:00)": yalnız uzak adresli satırlar. Yıl yazmaz:
// bu yıl sayılır, gelecekte kalırsa geçen yıl.
function lastAyristir(metin, simdi = Date.now()) {
  const sonuc = [];
  for (const s of String(metin || '').split('\n')) {
    const m = /^(\S+)\s+(\S+)\s+(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]{3,})\s+\w{3} (\w{3})\s+(\d{1,2}) (\d\d):(\d\d)/i.exec(s);
    if (!m || !(m[4] in AYLAR)) continue;
    const yil = new Date(simdi).getFullYear();
    let t = new Date(yil, AYLAR[m[4]], Number(m[5]), Number(m[6]), Number(m[7])).getTime();
    if (t > simdi + 60000) t = new Date(yil - 1, AYLAR[m[4]], Number(m[5]), Number(m[6]), Number(m[7])).getTime();
    sonuc.push({ kullanici: m[1], tty: m[2], ip: m[3], zaman: t });
  }
  return sonuc;
}

// "[2026-10-18 01:09:14.187518 +03:00] DEBUG [src/server/connection.rs:1498] #1150 Connection opened from 100.64.50.20:63719."
function rustdeskAyristir(satir) {
  const m = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? ([+-]\d\d:\d\d)\].*?#(\d+) Connection opened from \[?([0-9a-f.:]+?)\]?:(\d+)\.?\s*$/i.exec(satir);
  if (!m) return null;
  const zaman = Date.parse(`${m[1]}T${m[2]}${m[3]}`);
  return { no: m[4], ip: m[5].replace(/^::ffff:/, ''), port: Number(m[6]), zaman: Number.isFinite(zaman) ? zaman : null };
}

// --- Günlük dosyalarının yeni satırları ---

// konum: { [dosya]: { ino, boyut } }. İlk turda dosyanın sonundan başlanır (geçmiş okunmaz); sonradan çıkan
// dosya (döndürme) baştan okunur; küçülen dosya baştan. Yarım kalan son satır sonraki tura bırakılır.
function yeniSatirlar(dosya, konum, ilk, fsx = fs) {
  let st;
  try { st = fsx.statSync(dosya); } catch { delete konum[dosya]; return []; }
  const k = konum[dosya];
  let bas = k && k.ino === st.ino && k.boyut <= st.size ? k.boyut : (ilk ? st.size : 0);
  if (st.size - bas > AZAMI_OKUMA) bas = st.size - AZAMI_OKUMA;
  if (bas >= st.size) { konum[dosya] = { ino: st.ino, boyut: st.size }; return []; }
  const fd = fsx.openSync(dosya, 'r');
  let metin;
  try {
    const b = Buffer.alloc(st.size - bas);
    fsx.readSync(fd, b, 0, b.length, bas);
    metin = b.toString('utf8');
  } finally { fsx.closeSync(fd); }
  const son = metin.lastIndexOf('\n');
  if (son < 0) { konum[dosya] = { ino: st.ino, boyut: bas }; return []; }
  konum[dosya] = { ino: st.ino, boyut: bas + Buffer.byteLength(metin.slice(0, son + 1)) };
  return metin.slice(0, son).split('\n');
}

// --- Yoklama ---

// kaynaklar: denemede sahte verilir: { netstat(), last(), rustdeskDosyalari(), fs }.
const varsayilanKaynaklar = {
  netstat: () => calistir('/usr/sbin/netstat', ['-an', '-p', 'tcp']),
  last: () => calistir('/usr/bin/last', ['-50']),
  rustdeskDosyalari: () => { try { return fs.readdirSync(RUSTDESK_DIZINI()).filter(f => /\.log$/.test(f)).map(f => path.join(RUSTDESK_DIZINI(), f)); } catch { return []; } },
  fs,
  kendi: kendiAdresleri,
};

// Bir tur: yeni bağlantıları döner [{ hizmet, ip?, kim?, zaman }] ve durumu yazar.
async function tur(dizin, { kaynaklar = varsayilanKaynaklar, simdi = Date.now() } = {}) {
  const k = { ...varsayilanKaynaklar, ...kaynaklar };
  const d = jsonOku(durumDosyasi(dizin), null);
  const ilk = !d;
  const durum = d || { son: {}, konum: {} };
  durum.son ||= {}; durum.konum ||= {};
  const kendi = k.kendi();
  const atla = ip => !ip || yerelMi(ip) || kendi.has(ip);
  const yeni = [];
  const gordum = (hizmet, kaynak, zaman, ek) => {
    const anahtar = `${hizmet}|${kaynak}`, onceki = durum.son[anahtar];
    if (!ilk && (onceki === undefined || zaman - onceki > BIRLESTIR_MS) && simdi - zaman < UNUT_MS) yeni.push({ hizmet, zaman, ...ek });
    durum.son[anahtar] = Math.max(onceki || 0, zaman);
  };

  for (const b of netstatAyristir(await k.netstat())) if (!atla(b.ip)) gordum('ssh', b.ip, simdi, { ip: b.ip });
  for (const b of lastAyristir(await k.last(), simdi).sort((a, b) => a.zaman - b.zaman)) if (!atla(b.ip)) gordum('ssh', b.ip, b.zaman, { ip: b.ip });
  for (const f of k.rustdeskDosyalari()) {
    for (const s of yeniSatirlar(f, durum.konum, ilk, k.fs)) {
      const b = rustdeskAyristir(s);
      if (b && !atla(b.ip)) gordum('rustdesk', b.ip, Math.min(b.zaman || simdi, simdi), { ip: b.ip });
    }
  }
  for (const [a, z] of Object.entries(durum.son)) if (simdi - z > UNUT_MS) delete durum.son[a];
  const gecici = `${durumDosyasi(dizin)}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(durum), { mode: 0o600 });
  fs.renameSync(gecici, durumDosyasi(dizin));
  // Aynı turda aynı kaynaktan iki kayıt (netstat ve last) tek bildirim olur.
  return yeni.filter((b, i) => yeni.findIndex(x => x.hizmet === b.hizmet && (x.ip || x.kim) === (b.ip || b.kim)) === i);
}

// Tailscale eşleri: { ip: "PC1" } (makine adı büyük harfle). CLI launchd ortamında takılabilir: en iyi çaba.
async function tailscaleAdlari(yollar = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale']) {
  for (const yol of yollar) {
    if (!fs.existsSync(yol)) continue;
    const cikti = await calistir(yol, ['status', '--json']);
    try {
      const v = JSON.parse(cikti), adlar = {};
      for (const e of Object.values(v.Peer || {})) {
        const ad = String(e.HostName || e.DNSName?.split('.')[0] || '').trim().toLocaleUpperCase('tr-TR').slice(0, 32);
        for (const ip of e.TailscaleIPs || []) if (ad) adlar[ip] = ad;
      }
      return adlar;
    } catch {}
  }
  return {};
}

module.exports = { tur, netstatAyristir, lastAyristir, rustdeskAyristir, yeniSatirlar, tailscaleAdlari, BIRLESTIR_MS };
