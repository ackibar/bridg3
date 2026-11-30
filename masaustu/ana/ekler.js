// Sohbet ekleri: tür ve boyut denetimi, Claude'a verilecek metin ve yanıtta geçen yerel medya yolları.
// Dosyalar Claude'a kopyalanmadan, olduğu yerde yol olarak verilir.

const fs = require('fs');
const path = require('path');
const { t } = require('./dil');

const AZAMI_BOYUT = 100 * 1024 * 1024;
const TURLER = {
  gorsel: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'],
  video: ['mp4', 'mov', 'webm', 'm4v', 'mkv'],
  ses: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'],
  pdf: ['pdf'],
};
// Önizlemesi olmayan dosyalar için kısa tür etiketi.
const ETIKET = { prproj: 'Premiere', aep: 'After Effects', psd: 'Photoshop', zip: 'ZIP', rar: 'RAR', '7z': '7z', docx: 'Word', doc: 'Word', xlsx: 'Excel', xls: 'Excel', pptx: 'PowerPoint', txt: 'metin', md: 'Markdown', json: 'JSON', csv: 'CSV', js: 'JS', srt: 'altyazi' };
const ETIKET_ANAHTARI = { metin: 'masaustu.ek.tur.metin', altyazi: 'masaustu.ek.tur.altyazi', dosya: 'masaustu.ek.tur.dosya' };

const uzanti = yol => path.extname(String(yol)).slice(1).toLowerCase();
function turBul(yol) {
  const u = uzanti(yol);
  return Object.keys(TURLER).find(t => TURLER[t].includes(u)) || 'diger';
}
const etiketBul = yol => { const u = uzanti(yol), e = ETIKET[u] || (u ? u.toUpperCase() : 'dosya'); return ETIKET_ANAHTARI[e] ? t(ETIKET_ANAHTARI[e]) : e; };

// Ekin bilgisi; klasör, bulunmayan ya da 100 MB'ı aşan dosya hata verir.
function ekBilgisi(yol, statFn = fs.statSync) {
  const tam = path.resolve(String(yol || ''));
  let st;
  try { st = statFn(tam); } catch { throw new Error(t('masaustu.ek.bulunamadi', { ad: path.basename(tam) })); }
  if (!st.isFile()) throw new Error(t('masaustu.ek.klasor', { ad: path.basename(tam) }));
  if (st.size > AZAMI_BOYUT) throw new Error(t('masaustu.ek.buyuk', { ad: path.basename(tam) }));
  return { yol: tam, ad: path.basename(tam), boyut: st.size, tur: turBul(tam), etiket: etiketBul(tam) };
}

// Açılınca kod çalıştıran türler: yolu-ac bunları açmaz, klasörde gösterir. Windows sondaki nokta ve boşluğu
// atar ("a.exe." = "a.exe"), uzantı ona göre okunur.
// Betik dilleri de (Windows'ta .py/.pyw çift tıkla çalışır), kısayollar (.url, .webloc, .desktop), kurulum ve disk
// görüntüleri (.pkg, .dmg, .iso) ve Mac paketleri (.app, .prefpane…) de bu kümede.
const CALISTIRILABILIR = new Set(['exe', 'bat', 'cmd', 'com', 'vbs', 'vbe', 'vb', 'ws', 'ps1', 'psm1', 'psd1', 'ps1xml', 'psc1', 'sh', 'bash', 'zsh', 'csh', 'ksh', 'fish',
  'command', 'app', 'scpt', 'scptd', 'applescript', 'jar', 'msi', 'msp', 'mst', 'lnk', 'scr', 'pif', 'hta', 'cpl', 'msc', 'reg', 'js', 'jse', 'wsf', 'wsh',
  'url', 'webloc', 'inetloc', 'fileloc', 'desktop', 'scf', 'workflow', 'action', 'terminal', 'tool', 'pkg', 'mpkg', 'dmg', 'iso', 'img', 'appref-ms',
  'application', 'xbap', 'gadget', 'settingcontent-ms', 'library-ms', 'search-ms', 'diagcab', 'xll', 'py', 'pyw', 'pyz', 'pyc', 'pl', 'rb', 'php',
  'prefpane', 'kext', 'plugin', 'bundle', 'osax', 'mobileconfig', 'xpi', 'crx', 'vsix']);
const MAC_KOD = new Set(['js', 'applescript']); // .py Python Launcher ile, .sh Terminal ile çalışabilir: onlar gösterilir.
function calistirilabilirMi(yol) {
  const ad = String(yol || '').split(/[\\/]/).pop().replace(/:.*$/, '').replace(/[. ]+$/, '');
  return CALISTIRILABILIR.has(path.extname(ad).slice(1).toLowerCase());
}

// yolu-ac kararı: 'ac' (shell.openPath) ya da 'goster' (shell.showItemInFolder). Yol sembolik bağlantıysa gerçek hedefi de
// denetlenir ("a.png" → X.app); dosya değilse (klasör, Mac paketi) ve Mac/Linux'ta çalıştırma izni olan uzantısız dosya
// (açılınca Terminal'de çalışır) gösterilir. Bulunamayan yol hata verir.
function acmaKarari(yol, { statFn = fs.statSync, realpathFn = fs.realpathSync, platform = process.platform } = {}) {
  const tam = path.resolve(String(yol || ''));
  let gercek, st;
  try { gercek = realpathFn(tam); st = statFn(gercek); } catch { throw new Error(t('masaustu.ek.bulunamadi', { ad: path.basename(tam) })); }
  if (!st.isFile()) return 'goster';
  // Mac'te kod dosyaları (.js, .applescript) çift tıklayınca çalışmaz, düzenleyicide açılır; sohbetteki kod yolları açılabilsin.
  const macKod = platform === 'darwin' && [tam, gercek].every(y => MAC_KOD.has(path.extname(y).slice(1).toLowerCase()));
  if (!macKod && (calistirilabilirMi(tam) || calistirilabilirMi(gercek))) return 'goster';
  if (platform !== 'win32' && (st.mode & 0o111)) return 'goster';
  return 'ac';
}

// Arayüze verilen dosyaların izin kümesi (medya:// önizleme ve yolu-ac yalnız bunlar için çalışır). Küme yalnız ana
// sürecin bildiği yollarla büyür: dosya seçicisi, sürükleme (önyüklemede webUtils.getPathForFile) ve yanıtta geçen
// medya. Arayüzün düz metin olarak verdiği yol (ekYollari) kümeye girmez; yalnız önceden izinli olanın bilgisi döner.
function izinKumesi() {
  const kume = new Set();
  const ver = b => { kume.add(path.resolve(b.yol)); return b; };
  const var_ = yol => kume.has(path.resolve(String(yol || '')));
  function bilgiler(yollar = [], { izinVer = false, statFn = fs.statSync } = {}) {
    return [...yollar].map(y => {
      try {
        if (!izinVer && !var_(y)) throw new Error(t('masaustu.hata.izin_yok'));
        const b = ekBilgisi(y, statFn);
        return izinVer ? ver(b) : b;
      } catch (e) { return { yol: y, ad: path.basename(String(y)), hata: e.message }; }
    });
  }
  return { kume, ver, var: var_, bilgiler };
}

// Arayüzün gönderdiği ek listesi ({ yol } ya da düz yol): her biri izin kümesinde olmalı, yoksa hata. Döner: tam yollar.
// sohbet-gonder (Claude'a verilen ek) ve gorev-gonder (başka cihaza giden dosya) ikisi de bundan geçer.
function izinliYollar(izin, liste) {
  return (Array.isArray(liste) ? liste : []).map(e => {
    const y = String((e && typeof e === 'object' ? e.yol : e) || '');
    if (!y || !izin.var(y)) throw new Error(t('masaustu.hata.izin_yok'));
    return path.resolve(y);
  });
}

// Kullanıcı başına izin kümesi (çok kullanıcı): kim() etkin kullanıcıyı verir; her çağrı onun kümesinde çalışır.
function izinKumeleri(kim) {
  const kumeler = new Map();
  const al = () => { const k = String(kim() || ''); if (!kumeler.has(k)) kumeler.set(k, izinKumesi()); return kumeler.get(k); };
  return { ver: b => al().ver(b), var: y => al().var(y), bilgiler: (y, s) => al().bilgiler(y, s), kumeler };
}

// Mesajın sonuna eklenen satırlar.
function ekMetni(yollar = []) {
  const l = yollar.filter(Boolean);
  return l.length ? `\n\n${t('masaustu.ek.ekli_dosyalar')}\n${l.map(y => `- ${y}`).join('\n')}` : '';
}

// Yanıt metninde geçen yerel görsel ve video yolları (Windows "C:\…" ya da "C:/…", Unix "/…", "~/…").
// Yol tırnak, ters tırnak ya da boşlukla biter; içinde boşluk varsa tırnak/ters tırnak içinde olmalıdır.
const MEDYA_UZ = [...TURLER.gorsel, ...TURLER.video].join('|');
const YOL_DESENLERI = [
  new RegExp(String.raw`[\`"'“(\[]((?:[A-Za-z]:[\\/]|~[\\/]|/)[^\`"'”\n<>|*?]+?\.(?:${MEDYA_UZ}))[\`"'”)\]]`, 'gi'),
  new RegExp(String.raw`(?:^|[\s(])((?:[A-Za-z]:[\\/]|~[\\/]|/)[^\s\`"'<>|*?]+?\.(?:${MEDYA_UZ}))(?=$|[\s),.;:!?])`, 'gim'),
];
function yollariBul(metin, ev = require('os').homedir()) {
  const bulunan = [];
  for (const d of YOL_DESENLERI) {
    for (const m of String(metin || '').matchAll(d)) {
      let y = m[1].trim();
      if (/^\/\//.test(y) || /^\/[a-z]+\/?$/i.test(y)) continue;
      if (y.startsWith('~')) y = path.join(ev, y.slice(2));
      if (!bulunan.includes(y)) bulunan.push(y);
    }
  }
  return bulunan;
}

// Yanıttaki yollardan gerçekten var olan medya dosyaları.
function yanittakiMedya(metin, statFn = fs.statSync) {
  const sonuc = [];
  for (const y of yollariBul(metin)) {
    try { const b = ekBilgisi(y, statFn); if (b.tur === 'gorsel' || b.tur === 'video') sonuc.push(b); } catch {}
  }
  return sonuc.slice(0, 8);
}

module.exports = { AZAMI_BOYUT, TURLER, CALISTIRILABILIR, calistirilabilirMi, acmaKarari, izinKumesi, izinKumeleri, izinliYollar, turBul, etiketBul, ekBilgisi, ekMetni, yollariBul, yanittakiMedya };
