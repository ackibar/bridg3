// Premiere projesini medyasıyla başka makineye taşıma (gönderen: yerel/kopru.js premiere-al).
// .prproj gzip'li XML'dir; medya yolları <ActualMediaFilePath> ve <FilePath> öğelerindedir (proxy,
// MOGRT medyası (.aegraphic), ses ve görseller de ayrı <Media> nesnesi olarak aynı öğeleri taşır).
// <ConformedAudioPath>/<PeakFilePath> önbellektir, taşınmaz: Premiere yeniden üretir.
//
// Paket: <Proje>/<Proje>.prproj (dokunulmamış kopya) + <Proje>/Medya/... + <Proje>/kopru-premiere.json
// (eski mutlak yol → Medya altındaki göreli yol). Alıcıda grup tamamlanınca (gelenDosya) yanına
// "<Proje> (bu makine).prproj" yazılır: eşlemedeki yollar bu makinedeki gerçek yollarla değişir.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn, execFileSync } = require('child_process');

const ESLEME = 'kopru-premiere.json';
const MEDYA = 'Medya';
const MEDYA_OGELERI = ['ActualMediaFilePath', 'FilePath'];
const AZAMI_XML = 1 << 30;

// --- XML ---

const xmlCoz = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, h, d, a) =>
  h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[a.toLowerCase()]);
const xmlKacir = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Mac yolları NFD olabilir ("ü" iki kod noktası); karşılaştırma hep NFC üzerinden.
const nfc = s => s.normalize('NFC');

function projeOku(dosya) {
  const ham = fs.readFileSync(dosya);
  const gzip = ham[0] === 0x1f && ham[1] === 0x8b;
  return { xml: (gzip ? zlib.gunzipSync(ham, { maxOutputLength: AZAMI_XML }) : ham).toString('utf8'), gzip };
}

const mutlakMi = y => y.startsWith('/') || /^[a-z]:[\\/]/i.test(y) || y.startsWith('\\\\');

// Döner: [{ yol, oge }] — medya öğelerindeki mutlak yollar (çözülmüş, sırayla, tekrarsız).
// Üretilmiş medya (renk matı vb.) bu öğelerde sayı taşır; onlar atlanır.
function medyaYollari(xml) {
  const sonuc = new Map();
  const re = new RegExp(`<(${MEDYA_OGELERI.join('|')})>([^<]+)</\\1>`, 'g');
  for (const [, oge, metin] of xml.matchAll(re)) {
    const yol = xmlCoz(metin);
    if (mutlakMi(yol) && !sonuc.has(nfc(yol))) sonuc.set(nfc(yol), { yol, oge });
  }
  return [...sonuc.values()];
}

// Taşınmayan ama mutlak yol taşıyan öğeler (incelemek için): { öğe adı: sayı }.
function digerYollar(xml) {
  const say = {};
  for (const [, oge, metin] of xml.matchAll(/<([\w.]+)(?:\s[^>]*)?>(\/[^<]*|[A-Za-z]:\\[^<]*)<\/\1>/g)) {
    if (MEDYA_OGELERI.includes(oge) || /^MediaFileHistory\d+$/.test(oge)) continue;
    // En az iki parçalı olmalı: "/v4=" gibi "/" ile başlayan base64 değerleri yol değildir.
    if (/^(\/|[A-Za-z]:\\)[^/\\]+[/\\][^/\\]/.test(xmlCoz(metin))) say[oge] = (say[oge] || 0) + 1;
  }
  return say;
}

// esleme: Map(NFC eski yol → yeni mutlak yol). Yalnız metni eşlemedeki bir yolla birebir aynı olan
// öğeler değişir (ActualMediaFilePath, FilePath, MediaFileHistoryN...). Eşlenen medyanın
// <RelativePath>'i de yeni proje dosyasına göre yeniden hesaplanır (Premiere mutlak yolu bulamazsa
// buna bakar). Döner: { xml, degisen: Map(eski → kaç öğe) }.
function yollariDegistir(xml, esleme, { projeDizini, yolModulu = path } = {}) {
  const degisen = new Map();
  const yeniYol = metin => {
    const y = esleme.get(nfc(xmlCoz(metin)));
    return y === undefined ? null : y;
  };
  let sonuc = xml.replace(/>([^<]+)</g, (tam, metin) => {
    const y = yeniYol(metin);
    if (y === null) return tam;
    const anahtar = nfc(xmlCoz(metin));
    degisen.set(anahtar, (degisen.get(anahtar) || 0) + 1);
    return `>${xmlKacir(y)}<`;
  });
  if (projeDizini) {
    // Yeni değerler artık XML'de; eski yol üzerinden değil, yeni yol üzerinden göreli yol kurulur.
    const yeniler = new Set(esleme.values());
    sonuc = sonuc.replace(/<Media(?:\s[^>]*[^/>])?>[\s\S]*?<\/Media>/g, blok => {
      const m = /<ActualMediaFilePath>([^<]+)<\/ActualMediaFilePath>/.exec(blok);
      const hedef = m && xmlCoz(m[1]);
      if (!hedef || !yeniler.has(hedef)) return blok;
      let goreli = yolModulu.relative(projeDizini, hedef);
      if (yolModulu.isAbsolute(goreli)) return blok;
      goreli = goreli.split(yolModulu.sep).join('/');
      if (!goreli.startsWith('..')) goreli = './' + goreli;
      return blok.replace(/<RelativePath>[^<]*<\/RelativePath>/, `<RelativePath>${xmlKacir(goreli)}</RelativePath>`);
    });
  }
  return { xml: sonuc, degisen };
}

// --- Gönderen ---

// Windows'ta ve aktarımda sorun çıkaracak yol parçalarını düzeltir: yasak karakterler, sondaki nokta
// ve boşluk, aygıt adları (CON, NUL...), gizli parçalar (doğrudan aktarım almaz) ve klasör
// gönderirken atlanan adlar (node_modules, dist...).
function parcaTemizle(p, atlanan) {
  let s = nfc(p).replace(/[<>:"\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, m => '_'.repeat(m.length));
  if (s.startsWith('.')) s = '_' + s.slice(1);
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s) || atlanan.has(s)) s += '_';
  return s || '_';
}

const ortakKok = dizinler => dizinler.reduce((kok, d) => {
  while (kok !== path.dirname(kok) && !(d === kok || d.startsWith(kok.endsWith(path.sep) ? kok : kok + path.sep))) kok = path.dirname(kok);
  return kok;
});

function klasorDosyalari(kok) {
  const sonuc = [];
  for (const g of fs.readdirSync(kok, { withFileTypes: true })) {
    const tam = path.join(kok, g.name);
    if (g.isDirectory()) sonuc.push(...klasorDosyalari(tam));
    else if (g.isFile() && g.name !== '.DS_Store') sonuc.push(tam);
  }
  return sonuc;
}

// Projeyi okur, medyayı bulur, Medya altındaki yerleşimi kurar. Hiçbir şeye yazmaz.
// Döner: { ad, proje, xmlBoyut, esleme:[{eski, yeni}], dosyalar:[{kaynak, goreli, boyut}], eksik:[yol], toplam, diger }
function planla(projeYolu, { atlanan = new Set() } = {}) {
  const proje = path.resolve(projeYolu);
  const { xml } = projeOku(proje);
  const ad = parcaTemizle(path.basename(proje).replace(/\.prproj$/i, ''), atlanan);
  const var_ = [], eksik = [];
  for (const m of medyaYollari(xml)) {
    // Windows biçimli yollar bu makinede olamaz; eksik sayılır.
    const st = mutlakMi(m.yol) ? fs.statSync(m.yol, { throwIfNoEntry: false }) : null;
    if (st && (st.isFile() || st.isDirectory())) var_.push({ ...m, n: nfc(m.yol), klasor: st.isDirectory() });
    else eksik.push(m.yol);
  }
  const kok = var_.length ? ortakKok(var_.map(m => (m.klasor ? m.n : path.dirname(m.n)))) : '/';
  const kullanilan = new Set();
  const benzersiz = goreli => {
    let aday = goreli, i = 2;
    const uz = path.posix.extname(goreli);
    while (kullanilan.has(aday.toLowerCase())) aday = `${goreli.slice(0, goreli.length - uz.length)}-${i++}${uz}`;
    kullanilan.add(aday.toLowerCase());
    return aday;
  };
  const gorelisi = y => path.relative(kok, nfc(y)).split(path.sep).filter(Boolean).map(p => parcaTemizle(p, atlanan)).join('/');
  // Aynı dosya iki farklı yazımla geçebilir (NFC/NFD, sembolik bağlantı): tek kopya gider.
  const esleme = [], gercekler = new Map();
  const ekle = (kaynak, goreli) => {
    const gercek = fs.realpathSync(kaynak);
    if (!gercekler.has(gercek)) gercekler.set(gercek, { kaynak, goreli: benzersiz(goreli()), boyut: fs.statSync(kaynak).size });
    return gercekler.get(gercek);
  };
  for (const m of var_) {
    if (!m.klasor) {
      esleme.push({ eski: m.yol, yeni: ekle(m.yol, () => gorelisi(m.yol) || parcaTemizle(path.basename(m.yol), atlanan)).goreli });
      continue;
    }
    // Klasör medyası (görüntü dizisi klasörü, kamera kartı yapısı): içindeki her dosya gider.
    const kgoreli = gorelisi(m.yol) || parcaTemizle(path.basename(m.yol), atlanan);
    esleme.push({ eski: m.yol, yeni: kgoreli });
    for (const f of klasorDosyalari(m.yol)) ekle(f, () => gorelisi(f));
  }
  const dosyalar = [...gercekler.values()];
  const toplam = dosyalar.reduce((t, d) => t + d.boyut, 0);
  return { ad, proje, projeBoyut: fs.statSync(proje).size, kok, esleme, dosyalar, eksik, toplam, diger: digerYollar(xml) };
}

// APFS klonu → sabit bağlantı → sembolik bağlantı: medya diske yeniden yazılmaz (klon orijinalin
// kaydına da dokunmaz; sabit bağlantı yalnız bağlantı sayısını değiştirir). Sembolik bağlantı
// yalnız farklı birimdeki medya için; gönderirken izlenir (istemci.dosyaGonder baglantiIzle).
function yerlestir(kaynak, hedef) {
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  // Node macOS'ta klonlamıyor (COPYFILE_FICLONE_FORCE → ENOSYS); cp -c klonlar. Farklı birimde cp -c
  // tam kopyaya döner, o yüzden yalnız aynı birimde denenir.
  if (process.platform === 'darwin' && fs.statSync(kaynak).dev === fs.statSync(path.dirname(hedef)).dev) {
    try { execFileSync('/bin/cp', ['-c', kaynak, hedef], { stdio: 'ignore' }); return 'klon'; } catch { fs.rmSync(hedef, { force: true }); }
  }
  try { fs.linkSync(kaynak, hedef); return 'bag'; } catch {}
  fs.symlinkSync(kaynak, hedef);
  return 'sembolik';
}

// Paketi hedef klasörün içinde <ad>/ olarak kurar (duz: hedef klasörün kendisi paket olur; yerlestirici: medyayı
// koyma yolu, varsayılan klon/bağlantı; toplama gerçek kopya ister). Döner: paket klasörü ve yerleştirme sayıları.
function paketKur(plan, hedefKok, { duz = false, yerlestirici = yerlestir } = {}) {
  const kok = duz ? hedefKok : path.join(hedefKok, plan.ad);
  fs.mkdirSync(path.join(kok, MEDYA), { recursive: true });
  fs.copyFileSync(plan.proje, path.join(kok, `${plan.ad}.prproj`));
  const say = {};
  for (const d of plan.dosyalar) {
    const tur = yerlestirici(d.kaynak, path.join(kok, MEDYA, ...d.goreli.split('/')));
    say[tur] = (say[tur] || 0) + 1;
  }
  const json = {
    surum: 1,
    proje: `${plan.ad}.prproj`,
    kaynak: plan.proje,
    esleme: plan.esleme,
    dosyalar: [{ yol: `${plan.ad}.prproj`, boyut: plan.projeBoyut }, ...plan.dosyalar.map(d => ({ yol: `${MEDYA}/${d.goreli}`, boyut: d.boyut }))],
    eksik: plan.eksik,
  };
  fs.writeFileSync(path.join(kok, ESLEME), JSON.stringify(json, null, 2));
  return { kok, say };
}

// --- Alıcı ---

// Paket içindeki göreli yol; dışarı çıkan ya da bozuk yol null.
function icYol(kok, goreli) {
  const parcalar = String(goreli || '').split('/');
  if (!parcalar.length || parcalar.some(p => !p || p === '.' || p === '..' || p.includes('\\'))) return null;
  return path.join(kok, ...parcalar);
}

const ciktiAdi = json => `${String(json.proje).replace(/\.prproj$/i, '')} (bu makine).prproj`;

// Paket tamamsa "<Proje> (bu makine).prproj" üretir. Döner: üretilen yol, zaten varsa ya da paket
// eksikse null. Hatalı paket hata fırlatır.
function paketiIsle(kok) {
  const json = JSON.parse(fs.readFileSync(path.join(kok, ESLEME), 'utf8'));
  if (json.surum !== 1 || !Array.isArray(json.esleme) || !Array.isArray(json.dosyalar) || path.basename(String(json.proje)) !== json.proje) throw new Error(`${ESLEME} geçersiz`);
  const cikti = path.join(kok, ciktiAdi(json));
  if (fs.existsSync(cikti)) return null;
  for (const d of json.dosyalar) {
    const y = icYol(kok, d.yol);
    if (!y) throw new Error(`${ESLEME}: geçersiz yol ${d.yol}`);
    if (fs.statSync(y, { throwIfNoEntry: false })?.size !== d.boyut) return null;
  }
  const esleme = new Map();
  for (const e of json.esleme) {
    const y = icYol(path.join(kok, MEDYA), e.yeni);
    if (!y || typeof e.eski !== 'string') throw new Error(`${ESLEME}: geçersiz eşleme ${e.yeni}`);
    esleme.set(nfc(e.eski), nfc(y));
  }
  const kaynak = path.join(kok, json.proje);
  const { xml, gzip } = projeOku(kaynak);
  const yeni = yollariDegistir(xml, esleme, { projeDizini: kok }).xml;
  const gecici = `${cikti}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, gzip ? zlib.gzipSync(Buffer.from(yeni, 'utf8')) : yeni);
  fs.renameSync(gecici, cikti);
  return cikti;
}

// Gelen her dosyadan sonra çağrılır (doğrudan aktarım, R2 indirmesi). Dosyanın üstündeki klasörlerde
// (gelen klasörüne kadar) kopru-premiere.json aranır. Döner: üretilen proje yolu ya da null.
function gelenDosya(yol, gelenKok) {
  const kok = path.resolve(gelenKok);
  let d = path.dirname(path.resolve(yol));
  while (d.startsWith(kok + path.sep)) {
    if (fs.existsSync(path.join(d, ESLEME))) return paketiIsle(d);
    d = path.dirname(d);
  }
  return null;
}

// Masaüstü bildirimi (Mac: Bildirim Merkezi, Windows: görev çubuğu balonu). Metin argüman/ortam
// değişkeniyle geçer, betiğe gömülmez.
function bildir(baslik, metin) {
  try {
    if (process.platform === 'darwin') {
      spawn('osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', baslik, metin],
        { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    } else if (process.platform === 'win32') {
      const ps = 'Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; $n.ShowBalloonTip(15000, $env:KOPRU_BASLIK, $env:KOPRU_METIN, "Info"); Start-Sleep 16; $n.Dispose()';
      spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps],
        { env: { ...process.env, KOPRU_BASLIK: baslik, KOPRU_METIN: metin }, stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
    }
  } catch {}
}

module.exports = { ESLEME, MEDYA, xmlCoz, xmlKacir, projeOku, medyaYollari, digerYollar, yollariDegistir, planla, paketKur, paketiIsle, gelenDosya, bildir, parcaTemizle };
