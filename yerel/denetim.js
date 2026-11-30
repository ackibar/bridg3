// Mac tarafı denetimler (servis ve kanca ortak kullanır):
// - macBildir: telefondan gelen her iş Mac'in bildirim merkezinde de görünür; senin göndermediğin
//   bir şey olursa fark edilir.
// - sinirDenetle: telefondan gelen komutlar telefon başına sayılır (niyeti imzalayan telefon, niyet.telefon;
//   imzasız ya da telefonu belli olmayan işler tek "bilinmeyen" kovaya düşer). Bir telefon saatte
//   ayar.saatlik_sinir'i (varsayılan 150) aşarsa yalnız o iş reddedilir ve Mac'e bildirim gider; reddedilen
//   iş sayılmaz. Oturum mesajları (kanca) sayılmaz. Uzak erişimi kapatan iş (erisim, ac: false) ve
//   "Cihazı at" (cihaz_at) sınırdan muaftır (sinirdenMuaf).
//   Hiçbir sayaç Mac'i kendiliğinden kilitlemez: acil.kilit yazılmaz, RustDesk kapatılmaz. Acil kilit
//   yalnız elle konur (telefondaki düğme, "kopru acil-kapat"); tam kilidi de hiçbir sayaç tetiklemez.
// - terminalSinirDenetle: telefondan terminal komutları genel sınıra sayılmaz; kendi sayacı vardır, telefon
//   başına saatte ayar.terminal_saatlik_sinir (varsayılan 200). Aşılınca yalnız terminal isteği reddedilir;
//   acil durdurma ya da kilit hiçbir koşulda tetiklenmez.
// - klasorIzinli: ayar.izinli_klasorler doluysa telefondan yalnız bu klasörlerde (ve altında) çalışılır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { mt, nedenKodu } = require('./dil');

const SAAT = 3600 * 1000;
const sayacDosyasi = dizin => path.join(dizin, 'komut-sayac.json');
const oku = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const yaz = (f, v) => { const g = `${f}.${process.pid}.tmp`; fs.writeFileSync(g, JSON.stringify(v), { mode: 0o600 }); fs.renameSync(g, f); };

// Metin AppleScript'e argüman olarak geçer, betiğin içine gömülmez (enjeksiyon olmaz).
function macBildir(baslik, metin) {
  // node --test altında gerçek bildirim düşmez (sınır testleri yüzlerce "sınır aştı" üretiyordu).
  if (process.platform !== 'darwin' || process.env.NODE_TEST_CONTEXT) return;
  const tek = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  try {
    spawn('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', tek(baslik), tek(metin)],
      { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {}
}

const saatlikSinir = ayar => (Number(ayar?.saatlik_sinir) > 0 ? Number(ayar.saatlik_sinir) : 150);
const terminalSaatlikSinir = ayar => (Number(ayar?.terminal_saatlik_sinir) > 0 ? Number(ayar.terminal_saatlik_sinir) : 200);
// Ret nedeninin kodu (sunucuya sonucKod / nedenKod; telefon kendi dilinde gösterir). Ret metni makinenin dilindedir.
const sinirKodu = ayar => nedenKodu('sinir_ret', { sinir: saatlikSinir(ayar) });
const terminalSinirKodu = ayar => nedenKodu('terminal_sinir_ret', { sinir: terminalSaatlikSinir(ayar) });

// Sayaç <köprü dizini>/komut-sayac.json: { telefon: [zaman, ...] }; eski biçim (düz dizi) yok sayılır.
// Bilerek yalnız reddeder: acil.kilit yazmaz. Döner: null (geçer) ya da kullanıcıya gösterilecek ret nedeni.
const BILINMEYEN = 'bilinmeyen';
function sinirDenetle(dizin, ayar, ne, telefon, simdi = Date.now()) {
  const sinir = saatlikSinir(ayar);
  const kim = telefon ? String(telefon).slice(0, 64) : BILINMEYEN;
  const hepsi = oku(sayacDosyasi(dizin), {});
  const sayac = {};
  for (const [t, l] of Object.entries(hepsi && typeof hepsi === 'object' && !Array.isArray(hepsi) ? hepsi : {})) {
    const kalan = Array.isArray(l) ? l.filter(z => simdi - z < SAAT) : [];
    if (kalan.length) sayac[t] = kalan;
  }
  const l = sayac[kim] || [];
  if (l.length >= sinir) {
    try { yaz(sayacDosyasi(dizin), sayac); } catch {}
    macBildir(mt(ayar, 'makine.sinir.baslik'), mt(ayar, kim === BILINMEYEN ? 'makine.sinir.metin_bilinmeyen' : 'makine.sinir.metin_telefon', { n: l.length, sinir, ne }));
    return mt(ayar, 'makine.sinir.ret', { sinir });
  }
  sayac[kim] = [...l, simdi];
  try { yaz(sayacDosyasi(dizin), sayac); } catch {}
  return null;
}

// Terminal sayacı <köprü dizini>/terminal-sayac.json: { telefon: [zaman, ...] }. Döner: null ya da ret nedeni.
// Bilerek yalnız reddeder: acil.kilit yazmaz, Mac'te bildirim de göstermez (her komut zaten bildirilir).
const terminalSayacDosyasi = dizin => path.join(dizin, 'terminal-sayac.json');
function terminalSinirDenetle(dizin, ayar, telefon, simdi = Date.now()) {
  const sinir = terminalSaatlikSinir(ayar);
  const kim = String(telefon || '?').slice(0, 64);
  const hepsi = oku(terminalSayacDosyasi(dizin), {});
  const sayac = {};
  for (const [t, l] of Object.entries(hepsi && typeof hepsi === 'object' && !Array.isArray(hepsi) ? hepsi : {})) {
    const kalan = Array.isArray(l) ? l.filter(z => simdi - z < SAAT) : [];
    if (kalan.length) sayac[t] = kalan;
  }
  const l = sayac[kim] || [];
  if (l.length >= sinir) { try { yaz(terminalSayacDosyasi(dizin), sayac); } catch {} return mt(ayar, 'makine.sinir.terminal_ret', { sinir }); }
  sayac[kim] = [...l, simdi];
  try { yaz(terminalSayacDosyasi(dizin), sayac); } catch {}
  return null;
}

// Sınıra takılmayan ve sayılmayan iş: uzak erişimi kapatmak ve cihazı atmak (sınır aşılsa da çalışsın).
const sinirdenMuaf = k => (k?.tur === 'erisim' && k.ac === false) || k?.tur === 'cihaz_at';

const altindaMi = (ust, yol) => yol === ust || yol.startsWith(ust + path.sep);
function klasorIzinli(ayar, gercek) {
  const l = Array.isArray(ayar?.izinli_klasorler) ? ayar.izinli_klasorler : [];
  if (!l.length) return true;
  return l.some(k => {
    try { return altindaMi(fs.realpathSync(k.replace(/^~(?=$|\/)/, os.homedir())), gercek); } catch { return false; }
  });
}

module.exports = { macBildir, sinirDenetle, sinirKodu, terminalSinirDenetle, terminalSinirKodu, sinirdenMuaf, klasorIzinli };
