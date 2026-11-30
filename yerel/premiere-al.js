// Premiere projesini medyasıyla bu makinede bir klasöre toplar (komut: kopru premiere-al <proje> [--hedef K] [--proxy|--yalniz-proxy]).
// Premiere'in "Project Manager > Collect files and copy to new location" karşılığı. ExtendScript'te Project Manager
// API'si yoktur; bu yüzden iki parça birlikte çalışır:
//  - Açık proje (Premiere + Köprü Render paneli): salt okunur bir JSX kullanılan medyayı, proxy'leri ve çevrimdışı
//    öğeleri okur (sekanslardaki klipler; kaydetmez, açmaz, değiştirmez). Panel yolu: yerel/render-dagit.js başlığı.
//  - Kopyalama: mcp/premiere.js planla/paketKur — .prproj'daki medya yolları gerçek kopyayla Medya/ altına
//    konur, proje "<ad> (toplanan).prproj" olarak yeni yollarla (ve göreli yollarla) yazılır; Windows'ta
//    klasör taşınınca Premiere göreli yoldan bulur.
// Yalnız .prproj yolu verilirse Premiere gerekmez; o durumda kullanılan/kullanılmayan ayrımı yapılamaz (projedeki tüm
// medya toplanır) ve proxy'ler "Proxy/" klasöründen tanınır (kopru proxy'nin yerleşimi).
// 100 MB üstü köprüyle gitmez: yalnız yol ve SMB/Taildrop/Drive önerisi yazılır; hiçbir şey gönderilmez.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const zlib = require('zlib');
const premiere = require('../mcp/premiere');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const KOPRU_SINIRI = 100e6;
const PANEL_DIZINI = path.join(KIMLIK.veriKoku(), 'premiere-is');
const VARSAYILAN_KOK = path.join(KIMLIK.gelenKlasoru(), 'premiere-al');
const PROXY_KLASORU = /(^|[\\/])Proxy[\\/]/;
const WINDOWS_YOL = 240; // MAX_PATH 260: hedef klasör uzunluğuna pay bırakılır

const anahtar = y => String(y).normalize('NFC').replace(/\\/g, '/').toLowerCase();
const boyutYaz = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(0)} KB`;
const iki = n => String(n).padStart(2, '0');
const tarihYaz = d => `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;

// Klasör adı için proje adı: yol ayracı, Windows'un sevmediği karakterler, baştaki nokta, aygıt adları temizlenir.
function adTemizle(ad, atlanan = new Set()) {
  return premiere.parcaTemizle(String(ad).replace(/\.prproj$/i, '').replace(/[/\\]/g, '_').trim(), atlanan);
}

// ~/Kopru-Gelen/premiere-al/<proje>-<tarih>/; doluysa -2, -3... eklenir.
function varsayilanHedef(ad, simdi = new Date(), { kok = VARSAYILAN_KOK, varMi = fs.existsSync } = {}) {
  const taban = `${adTemizle(ad)}-${tarihYaz(simdi)}`;
  let aday = path.join(kok, taban);
  for (let i = 2; varMi(aday); i++) aday = path.join(kok, `${taban}-${i}`);
  return aday;
}

function argumanlar(arg) {
  const s = { kuru: arg.includes('--kuru'), proxy: arg.includes('--proxy'), yalnizProxy: arg.includes('--yalniz-proxy') };
  const i = arg.indexOf('--hedef');
  if (i >= 0) s.hedef = arg[i + 1];
  s.proje = arg.find((a, j) => !a.startsWith('--') && (i < 0 || j !== i + 1));
  return s;
}

// --- Premiere'den açık proje ---

// Salt okunur ExtendScript (ES3: JSON yok, let/const yok). Sonucu sonucYolu'na yazar:
// { durum: 'tamam'|'yok'|'kayitsiz'|'hata', yol, ad, kullanilan: [{ yol, cevrimdisi, proxy }] }.
function jsxAcikProje(sonucYolu) {
  return `// kopru premiere-al: açık projeyi okur (salt okunur; kaydetmez, açmaz, değiştirmez)
(function () {
var SONUC = ${JSON.stringify(sonucYolu)};
function js(v) {
  var p = [], i, k;
  if (v instanceof Array) { for (i = 0; i < v.length; i++) p.push(js(v[i])); return '[' + p.join(',') + ']'; }
  if (typeof v === 'object' && v !== null) { for (k in v) if (v.hasOwnProperty(k)) p.push(js(k) + ':' + js(v[k])); return '{' + p.join(',') + '}'; }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '"' + String(v).replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"').replace(/[\\r\\n\\t]/g, ' ') + '"';
}
function yaz(o) { var f = new File(SONUC); f.encoding = 'UTF-8'; f.open('w'); f.write(js(o)); f.close(); }
var gorulen = {}, liste = [];
function ekle(oge) {
  if (!oge || !oge.getMediaPath) return;
  var y = String(oge.getMediaPath());
  if (!y) return;
  var k = y.replace(/\\\\/g, '/').toLowerCase();
  if (gorulen[k]) return;
  gorulen[k] = 1;
  var kayit = { yol: y, cevrimdisi: false, proxy: '' };
  try { kayit.cevrimdisi = !!oge.isOffline(); } catch (e) {}
  try { if (oge.hasProxy()) kayit.proxy = String(oge.getProxyPath()); } catch (e) {}
  liste.push(kayit);
}
function izleri(izler) {
  var i, j, klip, oge;
  for (i = 0; i < izler.numTracks; i++) for (j = 0; j < izler[i].clips.numItems; j++) {
    klip = izler[i].clips[j]; oge = klip.projectItem;
    try { if (oge && oge.isSequence && oge.isSequence()) continue; } catch (e) {}
    ekle(oge);
  }
}
try {
  if (!app.project) { yaz({ durum: 'yok' }); return 'yok'; }
  if (!app.project.path) { yaz({ durum: 'kayitsiz' }); return 'kayitsiz'; }
  var i, seq;
  for (i = 0; i < app.project.sequences.numSequences; i++) { seq = app.project.sequences[i]; izleri(seq.videoTracks); izleri(seq.audioTracks); }
  yaz({ durum: 'tamam', yol: String(app.project.path), ad: String(app.project.name), kullanilan: liste });
  return 'tamam';
} catch (e) { yaz({ durum: 'hata', hata: String(e) }); return 'hata'; }
})();
`;
}

function premiereAcikMi() {
  try {
    if (process.platform === 'darwin') return /\.app\/Contents\/MacOS\/Adobe Premiere Pro/.test(execFileSync('ps', ['-axo', 'comm='], { encoding: 'utf8', maxBuffer: 1 << 24 }));
    if (process.platform === 'win32') return /Adobe Premiere Pro\.exe/i.test(execFileSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8', maxBuffer: 1 << 24 }));
  } catch {}
  return false;
}

class PremiereHatasi extends Error {
  constructor(kod, d) { super(kod); this.kod = kod; this.d = d; }
}

// Premiere'de açık projeyi okur. Premiere kapalıysa ya da panel yanıt vermezse PremiereHatasi ('premiere_kapali',
// 'panel_yanit_yok'); açık proje yoksa ('acik_proje_yok'); yolu yoksa ('proje_kaydedilmemis').
async function acikProjeOku({ dizin = PANEL_DIZINI, bekleMs = 20000, aralikMs = 250, acikMi = premiereAcikMi } = {}) {
  if (!acikMi()) throw new PremiereHatasi('premiere_kapali');
  fs.mkdirSync(dizin, { recursive: true });
  const id = `premiere-al-${process.pid}-${Date.now()}`;
  const sonuc = path.join(dizin, `${id}.sonuc.json`), jsx = path.join(dizin, `${id}.jsx`);
  fs.writeFileSync(`${jsx}.tmp`, jsxAcikProje(sonuc));
  fs.renameSync(`${jsx}.tmp`, jsx);
  try {
    for (const bas = Date.now(); Date.now() - bas < bekleMs; await new Promise(r => setTimeout(r, aralikMs))) {
      let s = null;
      try { s = JSON.parse(fs.readFileSync(sonuc, 'utf8')); } catch {}
      if (!s) continue;
      if (s.durum === 'yok') throw new PremiereHatasi('acik_proje_yok');
      if (s.durum === 'kayitsiz') throw new PremiereHatasi('proje_kaydedilmemis');
      if (s.durum !== 'tamam') throw new PremiereHatasi('jsx_hata', { hata: s.hata || s.durum });
      return s;
    }
    throw new PremiereHatasi('panel_yanit_yok', { sn: Math.round(bekleMs / 1000) });
  } finally {
    // Panel hiç almadıysa iş sonradan, kullanıcı istemeden çalışmasın.
    fs.rmSync(jsx, { force: true });
    fs.rmSync(sonuc, { force: true });
  }
}

// --- Seçim: plan (planla çıktısı) + açık projedeki kullanım bilgisi (yoksa null) → toplanacaklar ---

// Döner: { esleme, dosyalar, eksik, toplam, proxyDosya (atlanan dosya), proxyBoyut, kullanilmayan, kayitsiz }
//  - kullanilmayan: projede olup hiçbir sekansta kullanılmayan (toplanmayan) medya yolu sayısı
//  - kayitsiz: sekanslarda kullanılan ama diskteki proje kaydında olmayan yollar (kaydedilmemiş değişiklik)
function sec(plan, acik, { proxy = false, yalnizProxy = false } = {}) {
  const kullanilan = acik ? new Set(acik.kullanilan.map(k => anahtar(k.yol))) : null;
  const proxyYollari = new Set(acik ? acik.kullanilan.filter(k => k.proxy).map(k => anahtar(k.proxy)) : []);
  // Proxy: Premiere'in bildirdiği proxy yolu, ya da "Proxy/" klasöründeki (kullanılan özgün olarak görünmeyen) dosya.
  const proxyMi = y => proxyYollari.has(anahtar(y)) || (!kullanilan?.has(anahtar(y)) && PROXY_KLASORU.test(String(y).replace(/\\/g, '/')));
  const ozgununProxyYolu = y => acik?.kullanilan.find(k => anahtar(k.yol) === anahtar(y))?.proxy;
  const sinif = y => {
    if (proxyMi(y)) return yalnizProxy || proxy ? 'al' : 'proxy';
    if (!kullanilan || kullanilan.has(anahtar(y))) {
      if (yalnizProxy && ozgununProxyYolu(y)) return 'proxy-ozgun';
      return 'al';
    }
    return 'kullanilmayan';
  };
  const ekProxy = [];
  if (yalnizProxy && acik) for (const k of acik.kullanilan) if (k.proxy && !plan.esleme.some(e => anahtar(e.eski) === anahtar(k.proxy))) {
    const st = fs.statSync(k.proxy, { throwIfNoEntry: false });
    if (st?.isFile()) ekProxy.push({ esleme: { eski: k.proxy, yeni: `Proxy/${path.posix.basename(k.proxy.replace(/\\/g, '/'))}` }, dosya: { kaynak: k.proxy, goreli: `Proxy/${path.posix.basename(k.proxy.replace(/\\/g, '/'))}`, boyut: st.size } });
  }
  const esleme = [...plan.esleme.filter(e => sinif(e.eski) === 'al').map(e => {
    if (!yalnizProxy || !proxyMi(e.eski)) return e;
    return { ...e, yeni: `Proxy/${path.posix.basename(e.yeni.replace(/\\/g, '/'))}` };
  }), ...ekProxy.map(x => x.esleme)];
  const eksik = plan.eksik.filter(y => sinif(y) === 'al');
  for (const k of acik?.kullanilan || []) if (yalnizProxy && k.proxy && !plan.esleme.some(e => anahtar(e.eski) === anahtar(k.proxy)) && !fs.statSync(k.proxy, { throwIfNoEntry: false })?.isFile()) eksik.push(k.proxy);
  const altinda = (d, e) => d.goreli === e.yeni || d.goreli.startsWith(`${e.yeni}/`);
  const dosyalar = [...plan.dosyalar.filter(d => esleme.some(e => altinda(d, e))), ...ekProxy.map(x => x.dosya)].map(d => {
    if (!yalnizProxy || !proxyMi(d.kaynak)) return d;
    const e = esleme.find(e => altinda(d, e));
    const alt = d.goreli === e.yeni ? '' : d.goreli.slice(e.yeni.length + 1);
    return { ...d, goreli: alt ? `${e.yeni}/${alt}` : e.yeni };
  });
  const proxyAtlanan = plan.dosyalar.filter(d => !dosyalar.some(x => x.kaynak === d.kaynak) && plan.esleme.some(e => ['proxy', 'proxy-ozgun'].includes(sinif(e.eski)) && altinda(d, e)));
  const kullanilmayan = [...plan.esleme.map(e => e.eski), ...plan.eksik].filter(y => sinif(y) === 'kullanilmayan').length;
  const kayitta = new Set([...plan.esleme.map(e => anahtar(e.eski)), ...plan.eksik.map(anahtar)]);
  const kayitsiz = acik ? acik.kullanilan.filter(k => !kayitta.has(anahtar(k.yol))).map(k => k.yol) : [];
  // Premiere'in çevrimdışı dediği kullanılan medya, diskte görünse bile eksik sayılır.
  const cevrimdisi = acik ? acik.kullanilan.filter(k => k.cevrimdisi && !(yalnizProxy && k.proxy) && !eksik.some(y => anahtar(y) === anahtar(k.yol))).map(k => k.yol) : [];
  const proxyYok = yalnizProxy && acik ? acik.kullanilan.filter(k => !k.proxy).map(k => k.yol) : [];
  const proxyYokBoyut = proxyYok.reduce((top, y) => top + (plan.dosyalar.find(d => anahtar(d.kaynak) === anahtar(y))?.boyut || 0), 0);
  return {
    esleme, dosyalar, eksik: eksik.concat(cevrimdisi), toplam: dosyalar.reduce((t, d) => t + d.boyut, 0),
    proxyDosya: proxyAtlanan.length, proxyBoyut: proxyAtlanan.reduce((t, d) => t + d.boyut, 0), proxyYok, proxyYokBoyut, kullanilmayan, kayitsiz,
  };
}

// Proxy bağlantısı özgün medya yolundan ayrı XML alanında tutulur. Paket eşlemesi önce mutlak hedefi
// yazar; burada yalnız proxy alanını paket köküne göreli yapar, özgün ActualMediaFilePath'a dokunmaz.
function proxyYolunuGoreliYap(projeYolu, kok) {
  const { xml, gzip } = premiere.projeOku(projeYolu);
  const yeni = xml.replace(/<(ProxyMediaFilePath|ProxyFilePath)>([^<]+)<\/\1>/g, (tam, oge, metin) => {
    const y = premiere.xmlCoz(metin);
    const goreli = path.relative(kok, y);
    if (path.isAbsolute(goreli) || goreli === '..' || goreli.startsWith(`..${path.sep}`)) return tam;
    return `<${oge}>./${goreli.split(path.sep).join('/')}</${oge}>`;
  });
  if (yeni !== xml) fs.writeFileSync(projeYolu, gzip ? zlib.gzipSync(Buffer.from(yeni, 'utf8')) : yeni);
}

// Gerçek kopya (APFS'de klon: ek yer tutmaz ama bağımsızdır; Windows'a SMB/zip ile giderken tam içerik okunur).
function kopyala(kaynak, hedef) {
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  if (process.platform === 'darwin' && fs.statSync(kaynak).dev === fs.statSync(path.dirname(hedef)).dev) {
    try { execFileSync('/bin/cp', ['-c', kaynak, hedef], { stdio: 'ignore' }); return 'klon'; } catch { fs.rmSync(hedef, { force: true }); }
  }
  fs.copyFileSync(kaynak, hedef);
  return 'kopya';
}

// Taildrop komutu (yalnız yazdırılır). Klasör gönderilemez: önce zip. tailscale yolu: PATH ya da uygulama paketi.
function tailscaleKomutu(hedef, { varMi = fs.existsSync, yollar = (process.env.PATH || '').split(path.delimiter) } = {}) {
  const paket = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
  const ts = yollar.map(d => path.join(d, 'tailscale')).find(varMi) ? 'tailscale' : varMi(paket) ? `"${paket}"` : null;
  if (!ts) return null;
  const zip = `${hedef}.zip`;
  return `ditto -c -k --keepParent "${hedef}" "${zip}" && ${ts} file cp "${zip}" <cihaz>:`;
}

// Özet satırları (t: (anahtar, değişkenler) => metin; sözlük makine.cli.premiere_al_*).
function ozetSatirlari(o, t, { tailscale = null } = {}) {
  const s = [];
  s.push(t('makine.cli.premiere_al_proje', { proje: o.proje, kaynak: t(o.acik ? 'makine.cli.premiere_al_kaynak_acik' : 'makine.cli.premiere_al_kaynak_dosya') }));
  s.push(t(o.acik ? 'makine.cli.premiere_al_kapsam_acik' : 'makine.cli.premiere_al_kapsam_dosya', { proxy: t(o.proxy ? 'makine.cli.premiere_al_dahil' : 'makine.cli.premiere_al_haric') }));
  if (o.yalnizProxy) s.push(t('makine.cli.premiere_al_yalniz_proxy_boyut', { proxy: boyutYaz(o.toplam), tam: boyutYaz(o.tamToplam) }));
  s.push(t(o.kuru ? 'makine.cli.premiere_al_toplanacak' : 'makine.cli.premiere_al_toplandi', { n: o.dosyaSayisi, boyut: boyutYaz(o.toplam), hedef: o.hedef }));
  if (o.proxyDosya) s.push(t('makine.cli.premiere_al_proxy_atlandi', { n: o.proxyDosya, boyut: boyutYaz(o.proxyBoyut) }));
  if (o.proxyYok?.length) s.push(t('makine.cli.premiere_al_proxy_yok', { n: o.proxyYok.length, boyut: boyutYaz(o.proxyYokBoyut), liste: o.proxyYok.join(', ') }));
  if (o.kullanilmayan) s.push(t('makine.cli.premiere_al_kullanilmayan', { n: o.kullanilmayan }));
  if (o.kayitsiz.length) s.push(t('makine.cli.premiere_al_kayitsiz', { n: o.kayitsiz.length, liste: o.kayitsiz.slice(0, 5).join(', ') }));
  if (o.uzunYol) s.push(t('makine.cli.premiere_al_uzun_yol', { n: o.uzunYol }));
  if (o.eksik.length) s.push(t('makine.cli.premiere_al_eksik', { n: o.eksik.length }), ...o.eksik.map(y => `  ${y}`));
  else s.push(t('makine.cli.premiere_al_eksik_yok'));
  if (o.acik) s.push(t('makine.cli.premiere_al_kayitli_not'));
  if (o.kuru) { s.push(t('makine.cli.premiere_al_kuru_son')); return s; }
  s.push(t('makine.cli.premiere_al_ac', { dosya: o.projeDosyasi }));
  if (o.toplam > KOPRU_SINIRI) {
    s.push(t('makine.cli.premiere_al_buyuk', { boyut: boyutYaz(o.toplam), hedef: o.hedef }));
    if (tailscale) s.push(t('makine.cli.premiere_al_taildrop'), `  ${tailscale}`);
  } else s.push(t('makine.cli.premiere_al_kucuk', { boyut: boyutYaz(o.toplam) }));
  return s;
}

// Komutun gövdesi. bagimli: { t, atlanan, log, acikProjeOku, simdi, tailscale } (testte sahtesi verilir).
async function calistir(arg, { t, atlanan = new Set(), log = console.log, acikOku = acikProjeOku, simdi = new Date(), kok = VARSAYILAN_KOK, tailscale = tailscaleKomutu } = {}) {
  const s = argumanlar(arg);
  let acik = null, projeYolu = s.proje && path.resolve(s.proje);
  if (!projeYolu) {
    acik = await acikOku().catch(h => { throw h instanceof PremiereHatasi ? new Error(t(`makine.cli.premiere_al_${h.kod}`, h.d)) : h; });
    projeYolu = acik.yol;
  }
  if (!fs.statSync(projeYolu, { throwIfNoEntry: false })?.isFile()) throw new Error(t('makine.cli.premiere_al_proje_yok', { yol: projeYolu }));
  // Proje yolu verilip aynı proje Premiere'de açıksa kullanım bilgisi de alınır; kapalıysa dosyadan devam edilir.
  if (!acik && s.proje) {
    const o = await acikOku().catch(() => null);
    if (o && anahtar(o.yol) === anahtar(projeYolu)) acik = o;
  }
  const plan = premiere.planla(projeYolu, { atlanan });
  const secim = sec(plan, acik, { proxy: s.proxy, yalnizProxy: s.yalnizProxy });
  const hedef = s.hedef ? path.resolve(s.hedef) : varsayilanHedef(plan.ad, simdi, { kok });
  if (fs.existsSync(hedef) && fs.readdirSync(hedef).length) throw new Error(t('makine.cli.premiere_al_hedef_dolu', { yol: hedef }));
  const uzunYol = secim.dosyalar.filter(d => `${plan.ad}/${premiere.MEDYA}/${d.goreli}`.length > WINDOWS_YOL).length;
  const toplamPlan = { ...plan, esleme: secim.esleme, dosyalar: secim.dosyalar, eksik: secim.eksik, toplam: secim.toplam };
  const tamSecim = s.yalnizProxy ? sec(plan, acik, { proxy: true }) : null;
  const ozet = {
    proje: plan.ad, acik: !!acik, proxy: s.proxy, yalnizProxy: s.yalnizProxy, kuru: s.kuru, hedef, dosyaSayisi: secim.dosyalar.length + 1,
    toplam: secim.toplam + plan.projeBoyut, tamToplam: (tamSecim?.toplam ?? secim.toplam) + plan.projeBoyut,
    proxyYok: secim.proxyYok, proxyYokBoyut: secim.proxyYokBoyut, eksik: secim.eksik, proxyDosya: secim.proxyDosya, proxyBoyut: secim.proxyBoyut,
    kullanilmayan: secim.kullanilmayan, kayitsiz: secim.kayitsiz, uzunYol, projeDosyasi: path.join(hedef, `${plan.ad} (toplanan).prproj`),
  };
  if (!s.kuru) {
    const { kok: paket } = premiere.paketKur(toplamPlan, hedef, { duz: true, yerlestirici: (k, h) => { const r = kopyala(k, h); log(`[${path.relative(hedef, h)}]`); return r; } });
    const yazilan = premiere.paketiIsle(paket);
    if (!yazilan) throw new Error(t('makine.cli.premiere_al_tamamlanamadi', { yol: hedef }));
    if (s.yalnizProxy) proxyYolunuGoreliYap(yazilan, hedef);
    fs.renameSync(yazilan, ozet.projeDosyasi);
  }
  const satirlar = ozetSatirlari(ozet, t, { tailscale: !s.kuru && ozet.toplam > KOPRU_SINIRI ? tailscale(hedef) : null });
  for (const l of satirlar) log(l);
  return ozet;
}

module.exports = {
  KOPRU_SINIRI, PANEL_DIZINI, VARSAYILAN_KOK, PROXY_KLASORU, PremiereHatasi,
  adTemizle, varsayilanHedef, argumanlar, jsxAcikProje, premiereAcikMi, acikProjeOku, sec, kopyala, tailscaleKomutu, ozetSatirlari, proxyYolunuGoreliYap, calistir,
};
