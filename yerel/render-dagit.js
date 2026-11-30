// Dağıtık Premiere render (komut: kopru render-dagit). Sekans makinelerin hızına göre zaman aralıklarına
// bölünür; her makine kendi parçasını aynı hazır ayarla (ProRes 422: her kare tam kare, birleşme yeri görünmez)
// AME'de render eder. Parçalar geri gelince Mac'te ffmpeg concat ile kayıpsız birleşir, ses (tüm sekans,
// tek parça WAV) sonda bindirilir; istenirse son adımda tek bir H.264/H.265 kodlaması yapılır.
//
// Premiere'i sürmek: Premiere'in komut satırından betik çalıştırma yolu yoktur, ExtendScript Toolkit 64-bit
// Apple Silicon'da çalışmaz, Premiere AppleScript "do script" desteklemez; Premiere paneli imzalı ve dışarıdan
// komut almaz. Bu yüzden kendi küçük CEP panelimiz var (premiere-panel/): ~/.cihaz-koprusu/premiere-is/ klasörüne
// düşen .jsx'i evalScript ile çalıştırır. JSX (jsxUret) projeyi açar, sekansı bulur, giriş/çıkış noktalarını
// kare sınırına koyar, app.encoder.encodeSequence(..., 1 = giriş-çıkış, ...) + startBatch ile AME'ye verir,
// bitince <is>.sonuc.json yazar.
//
// Bölme payda birimiyle yapılır (PAYDA = 1000): sınır k için kare = round(N × pay_k / PAYDA). N (toplam kare)
// her makinede Premiere'den okunur (seq.end / seq.timebase); aynı proje aynı N'yi verir, sınırlar her yerde
// aynı çıkar. Plan sırasında N bilinmiyorsa (XML'den tahmin ya da --sure) yalnız gösterim için hesaplanır.
//
// Durum: ~/.cihaz-koprusu/render-dagit/<id>/durum.json — parça başına makine, görev, deneme sayısı, durum.
// Başarısız parça başka makineye verilir (en çok AZAMI_DENEME). Ölçülen hızlar render-olcum.json'da birikir.

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const TIK = 254016000000; // Premiere zaman tabanı: saniyedeki tik
const PAYDA = 1000;
const AZAMI_DENEME = 3;
const KOK = KIMLIK.veriKoku();
const IS_DIZINI = path.join(KOK, 'render-dagit');
const OLCUM = path.join(KOK, 'render-olcum.json');
// İşçide hazır ayar yolları: sabah AME'den bir kez dışa aktarılır (bkz. NOTLAR / rapor).
const ONAYAR = { video: 'onayar/ProRes422.epr', ses: 'onayar/Ses-WAV.epr' };

// --- Zaman ---

// NTSC hızları kesirlidir; tik/kare tam sayı çıkar (29.97 → 8475667200).
const NTSC = { 23.976: [24000, 1001], 29.97: [30000, 1001], 59.94: [60000, 1001], 47.952: [48000, 1001], 119.88: [120000, 1001] };
function kareTik(fps) {
  const n = Number(fps);
  if (!(n > 0)) throw new Error(`Geçersiz kare hızı: ${fps}`);
  if (n > 1000) return Math.round(n); // zaten tik/kare (prproj FrameRate)
  const k = Object.keys(NTSC).find(x => Math.abs(Number(x) - n) < 0.006);
  return k ? Math.round(TIK * NTSC[k][1] / NTSC[k][0]) : Math.round(TIK / n);
}
const fpsYaz = tpf => (TIK / tpf).toFixed(3).replace(/\.?0+$/, '');

// "90", "1:30", "00:01:30:12" (SS:DD:SN:KARE) → kare sayısı
function sureKare(metin, tpf) {
  const p = String(metin).split(':').map(Number);
  if (p.some(x => !(x >= 0))) throw new Error(`Geçersiz süre: ${metin}`);
  const fps = TIK / tpf;
  if (p.length === 4) return Math.round((p[0] * 3600 + p[1] * 60 + p[2]) * fps) + p[3];
  const sn = p.reduce((t, x) => t * 60 + x, 0);
  return Math.round(sn * fps);
}
// Yüzde bir saniyeye yuvarlanır, sonra bölünür (59.996 → "1:00.00", "0:59.60" değil).
const sureYaz = (kare, tpf) => {
  const cs = Math.round(kare * tpf / TIK * 100), sn = Math.floor(cs / 100), s = Math.floor(sn / 3600), d = Math.floor(sn % 3600 / 60);
  return `${s ? `${s}:` : ''}${String(d).padStart(s ? 2 : 1, '0')}:${String(sn % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

// --- Hız ağırlığı ---

// Yetenekten kaba tahmin (göreli puan). os.cpus mantıksal çekirdek sayar: Intel/AMD'de SMT yarısı sayılır.
// Apple Silicon ProRes'i donanımda kodlar; Max/Ultra ek pay alır. Ayrık NVIDIA/AMD GPU Premiere'de CUDA/OpenCL hızlandırır.
function hizTahmini(y) {
  if (!y) return 1;
  const model = y.cpu?.model || '', gpu = (y.gpu || []).join(' ');
  const cekirdek = y.cpu?.cekirdek || 4;
  const apple = /apple m\d/i.test(model) || /apple m\d/i.test(gpu);
  let puan = cekirdek * (apple ? 1.5 : 0.6);
  if (apple) puan *= /max|ultra/i.test(model + gpu) ? 1.3 : /pro/i.test(model + gpu) ? 1.15 : 1;
  else if (/nvidia|geforce|rtx|quadro|radeon (rx|pro)/i.test(gpu)) puan *= 1.3;
  return Math.round(puan * 10) / 10;
}

const olcumOku = (dosya = OLCUM) => { try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return {}; } };
// Ölçüm: sekans saniyesi / duvar saniyesi. Üstel ortalama; yeni ölçüm %50 ağırlık.
function olcumEkle(olcum, makine, sekansSn, duvarSn) {
  if (!(sekansSn > 0 && duvarSn > 0)) return olcum;
  const hiz = sekansSn / duvarSn, eski = olcum[makine];
  return { ...olcum, [makine]: { hiz: eski ? (eski.hiz + hiz) / 2 : hiz, sayi: (eski?.sayi || 0) + 1, zaman: Date.now() } };
}
// Hepsinin ölçümü varsa ölçüm (birimler karışmasın), yoksa yetenek tahmini.
function agirliklar(makineler, olcum = {}) {
  const hepsi = makineler.every(m => olcum[m.ad]?.hiz > 0);
  return makineler.map(m => ({ ...m, agirlik: hepsi ? olcum[m.ad].hiz : hizTahmini(m.yetenek), kaynak: hepsi ? 'ölçüm' : 'tahmin' }));
}

// --- Planlayıcı ---

// Kümülatif yuvarlama: paylar tam sayı, toplamı PAYDA, son sınır tam PAYDA. Payı 0 olan makine atlanır.
function paylar(makineler) {
  const toplam = makineler.reduce((t, m) => t + m.agirlik, 0);
  if (!(toplam > 0)) throw new Error('Makine ağırlıkları sıfır');
  let kum = 0, onceki = 0;
  const sonuc = [];
  for (const m of makineler) {
    kum += m.agirlik;
    const sinir = Math.round(PAYDA * kum / toplam);
    if (sinir > onceki) sonuc.push({ makine: m.ad, basPay: onceki, bitPay: sinir });
    onceki = sinir;
  }
  return sonuc;
}
// JSX'teki formülün aynısı (ikisi de IEEE double; N × pay tam sayıdır).
const sinirKare = (kare, pay) => Math.round(kare * pay / PAYDA);

// kare/tpf bilinirse parçalara kare aralıkları ve tikler eklenir. Boş parça (tek kare bile düşmeyen) atılır.
function planla({ makineler, kare = null, tpf = null }) {
  let parcalar = paylar(makineler).map((p, i) => ({ no: i + 1, ...p }));
  if (kare != null) {
    parcalar = parcalar.map(p => ({ ...p, basKare: sinirKare(kare, p.basPay), bitKare: sinirKare(kare, p.bitPay) }))
      .filter(p => p.bitKare > p.basKare).map((p, i) => ({ ...p, no: i + 1 }));
    if (tpf) for (const p of parcalar) Object.assign(p, { basTik: String(BigInt(p.basKare) * BigInt(tpf)), bitTik: String(BigInt(p.bitKare) * BigInt(tpf)) });
  }
  const toplam = makineler.reduce((t, m) => t + m.agirlik, 0), enHizli = Math.max(...makineler.map(m => m.agirlik));
  return { kare, tpf, parcalar, beklenenHiz: Math.round(100 * toplam / enHizli) / 100 };
}

// --- Proje XML'inden sekans bilgisi (yalnız tahmin; gerçek değer işçide Premiere'den okunur) ---

// <Sequence> nesnelerinin adları; her birinin kare hızı (ilk <FrameRate>, tik/kare) ve süresi (en büyük
// <End>, tik) aynı nesne bloğundan. prproj'da sekans içeriği başka nesnelerdedir; bulunamazsa null döner.
function sekanslar(xml) {
  const sonuc = [];
  for (const m of xml.matchAll(/<Sequence\s[^>]*ObjectUID="[^"]+"[^>]*>([\s\S]*?)<\/Sequence>/g)) {
    const ad = m[1].match(/<Name>([^<]*)<\/Name>/)?.[1];
    if (!ad) continue;
    const fr = Number(m[1].match(/<FrameRate>(\d+)<\/FrameRate>/)?.[1]) || null;
    const sonlar = [...m[1].matchAll(/<End>(\d+)<\/End>/g)].map(x => Number(x[1]));
    sonuc.push({ ad: require('../mcp/premiere').xmlCoz(ad), tpf: fr, sonTik: sonlar.length ? Math.max(...sonlar) : null });
  }
  return sonuc;
}

// --- Durum, devam, yeniden deneme ---

function durumOlustur({ id, proje, sekans, plan, son = null, merkez }) {
  return {
    v: 1, id, proje, sekans, son, merkez, olusturma: Date.now(), makineler: [...new Set(plan.parcalar.map(p => p.makine))],
    kare: plan.kare, tpf: plan.tpf,
    parcalar: plan.parcalar.map(p => ({ ...p, durum: 'bekliyor', deneme: 0, denenen: [], gorev: null, dosya: null })),
    ses: { makine: merkez, durum: 'bekliyor', dosya: null },
    birlesik: null,
  };
}
const durumYolu = (id, kok = IS_DIZINI) => path.join(kok, id, 'durum.json');
function durumKaydet(d, kok = IS_DIZINI) {
  const f = durumYolu(d.id, kok);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 1));
  fs.renameSync(f + '.tmp', f);
}
const durumYukle = (id, kok = IS_DIZINI) => JSON.parse(fs.readFileSync(durumYolu(id, kok), 'utf8'));

// Parça sonucu geldi (JSX'in sonuc.json'u). Kare hesabı işçide yapıldı: N ve tpf ilk sonuçtan alınır,
// sonrakiler aynı olmalı (farklıysa projeler farklıdır, parça reddedilir).
function parcaGeldi(d, no, sonuc) {
  const p = d.parcalar.find(x => x.no === no);
  if (!p) throw new Error(`Böyle bir parça yok: ${no}`);
  if (d.kare != null && (sonuc.kare !== d.kare || String(sonuc.tpf) !== String(d.tpf))) {
    return parcaBasarisiz(d, no, `sekans farklı: ${sonuc.kare} kare/${sonuc.tpf} (beklenen ${d.kare}/${d.tpf})`);
  }
  d.kare = sonuc.kare; d.tpf = sonuc.tpf;
  Object.assign(p, { durum: 'geldi', dosya: sonuc.dosya, basKare: sonuc.basKare, bitKare: sonuc.bitKare, sure: sonuc.sure, hata: null });
  return d;
}

// Başka makine seç: bu parçayı denememiş olanlar önce, sonra en az denenen; deneme hakkı biterse vazgeçilir.
function parcaBasarisiz(d, no, neden, makineler = d.makineler || [...new Set(d.parcalar.map(x => x.makine))]) {
  const p = d.parcalar.find(x => x.no === no);
  p.denenen = [...new Set([...p.denenen, p.makine])];
  p.deneme += 1; p.hata = neden;
  if (p.deneme >= AZAMI_DENEME) { p.durum = 'vazgecildi'; return d; }
  const yeni = makineler.find(m => !p.denenen.includes(m)) || makineler.find(m => m !== p.makine) || p.makine;
  Object.assign(p, { makine: yeni, durum: 'bekliyor', gorev: null, dosya: null });
  return d;
}

// Sıradaki işler: gönderilecek parçalar, ses, birleştirme. Kaldığı yerden devam bunu çağırır.
function sonrakiAdimlar(d) {
  const adim = [];
  for (const p of d.parcalar) if (p.durum === 'bekliyor') adim.push({ tur: 'parca', no: p.no, makine: p.makine });
  if (d.ses.durum === 'bekliyor') adim.push({ tur: 'ses', makine: d.ses.makine });
  if (d.parcalar.some(p => p.durum === 'vazgecildi')) adim.push({ tur: 'dur', neden: 'parça deneme hakkını bitirdi' });
  else if (d.parcalar.every(p => p.durum === 'geldi') && d.ses.durum === 'geldi' && !d.birlesik) adim.push({ tur: 'birlestir' });
  return adim;
}

// Sıra ve süre denetimi. kareSayilari: { no: ffprobe ile sayılan kare }. Premiere çıkış noktasını kapsayıcı
// sayarsa parça 1 kare uzun gelir; concat listesindeki outpoint onu keser. Kısa parça hatadır.
function parcalariDenetle(d, kareSayilari = {}) {
  const hatalar = [], p = [...d.parcalar].sort((a, b) => a.no - b.no);
  if (p[0]?.basKare !== 0) hatalar.push(`ilk parça 0. kareden başlamıyor (${p[0]?.basKare})`);
  for (let i = 1; i < p.length; i++) if (p[i].basKare !== p[i - 1].bitKare) hatalar.push(`parça ${p[i - 1].no}→${p[i].no} arasında ${p[i].basKare - p[i - 1].bitKare} kare boşluk/örtüşme`);
  if (p.at(-1)?.bitKare !== d.kare) hatalar.push(`son parça ${p.at(-1)?.bitKare}. karede bitiyor, sekans ${d.kare} kare`);
  for (const x of p) {
    const n = kareSayilari[x.no], beklenen = x.bitKare - x.basKare;
    if (n == null) continue;
    if (n < beklenen) hatalar.push(`parça ${x.no}: ${n} kare, beklenen ${beklenen}`);
    else if (n > beklenen + 1) hatalar.push(`parça ${x.no}: ${n} kare, beklenen ${beklenen} (fazla)`);
  }
  return hatalar;
}

// --- ffmpeg ---

const tirnak = s => `'${String(s).replace(/'/g, "'\\''")}'`;
// Her parça tam olarak kendi kare sayısı kadar alınır (outpoint saniye, kare sınırında).
function concatListesi(d) {
  return ['ffconcat version 1.0', ...[...d.parcalar].sort((a, b) => a.no - b.no).flatMap(p => [
    `file ${tirnak(p.dosya)}`,
    `outpoint ${((p.bitKare - p.basKare) * d.tpf / TIK).toFixed(6)}`,
  ])].join('\n') + '\n';
}

// son: null (ProRes + PCM, kayıpsız), 'h264' ya da 'h265'.
function birlestirArgumanlari({ liste, ses, cikti, son = null }) {
  const a = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', liste, '-i', ses, '-map', '0:v:0', '-map', '1:a:0'];
  if (!son) a.push('-c:v', 'copy', '-c:a', 'pcm_s24le');
  else if (son === 'h264') a.push('-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart');
  else if (son === 'h265') a.push('-c:v', 'libx265', '-crf', '19', '-preset', 'slow', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart');
  else throw new Error(`Bilinmeyen son biçim: ${son} (h264 | h265)`);
  a.push('-shortest', cikti);
  return a;
}
const kareSayArgumanlari = dosya => ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', dosya];

// --- JSX (Premiere ExtendScript, ES3) ---

// is: { id, proje, sekans, basPay, bitPay | ses:true, cikti, sonuc, onayar }. Yollar işçideki gerçek yollar.
function jsxUret(is) {
  const js = JSON.stringify(is);
  return `// kopru render-dagit: ${is.ses ? 'ses' : `parça ${is.no}`} — ${is.sekans}
(function () {
var IS = ${js};
var PAYDA = ${PAYDA};
function kac(s) { return String(s).replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"').replace(/[\\r\\n]/g, ' '); }
function yaz(o) {
  var p = [], k;
  for (k in o) if (o.hasOwnProperty(k)) p.push('"' + k + '":' + (typeof o[k] === 'number' || typeof o[k] === 'boolean' ? String(o[k]) : '"' + kac(o[k]) + '"'));
  var f = new File(IS.sonuc); f.encoding = 'UTF-8'; f.open('w'); f.write('{' + p.join(',') + '}'); f.close();
}
function ayni(a, b) { return String(a).replace(/\\\\/g, '/').toLowerCase() === String(b).replace(/\\\\/g, '/').toLowerCase(); }
// setInPoint önce tik metni, olmazsa Time nesnesi, en son saniye ile denenir; sonuç tik tik doğrulanır.
function noktaKoy(seq, giris, tik, tpf) {
  var al = function () { return giris ? seq.getInPointAsTime().ticks : seq.getOutPointAsTime().ticks; };
  var koy = function (v) { try { if (giris) seq.setInPoint(v); else seq.setOutPoint(v); } catch (e) {} };
  koy(tik); if (al() === tik) return true;
  var t = new Time(); t.ticks = tik; koy(t); if (al() === tik) return true;
  koy(Number(tik) / ${TIK}); return al() === tik;
}
var bas = new Date().getTime();
try {
  if (!app.project || !ayni(app.project.path, IS.proje)) app.openDocument(IS.proje, true, true, true, true);
  var seq = null, i;
  for (i = 0; i < app.project.sequences.numSequences; i++) if (app.project.sequences[i].name === IS.sekans) seq = app.project.sequences[i];
  if (!seq) { yaz({ durum: 'hata', hata: 'sekans yok: ' + IS.sekans }); return 'hata'; }
  var tpf = Number(seq.timebase), N = Math.round(Number(seq.end) / tpf);
  var basKare = 0, bitKare = N, alan = 0;
  if (!IS.ses) {
    basKare = Math.round(N * IS.basPay / PAYDA); bitKare = Math.round(N * IS.bitPay / PAYDA); alan = 1;
    if (!noktaKoy(seq, true, String(basKare * tpf), tpf) || !noktaKoy(seq, false, String(bitKare * tpf), tpf)) {
      yaz({ durum: 'hata', hata: 'giriş/çıkış noktası kare sınırına konamadı' }); return 'hata';
    }
  }
  var onayar = new File(IS.onayar);
  if (!onayar.exists) { yaz({ durum: 'hata', hata: 'hazır ayar yok: ' + IS.onayar }); return 'hata'; }
  var ozet = { no: IS.no || 0, kare: N, tpf: String(tpf), basKare: basKare, bitKare: bitKare, dosya: IS.cikti };
  app.encoder.launchEncoder();
  app.encoder.bind('onEncoderJobComplete', function (job, yol) { ozet.durum = 'bitti'; ozet.dosya = yol || IS.cikti; ozet.sure = (new Date().getTime() - bas) / 1000; yaz(ozet); });
  app.encoder.bind('onEncoderJobError', function (job, hata) { yaz({ durum: 'hata', hata: 'AME: ' + hata }); });
  app.encoder.bind('onEncoderJobCanceled', function () { yaz({ durum: 'hata', hata: 'AME işi iptal edildi' }); });
  var job = app.encoder.encodeSequence(seq, IS.cikti, IS.onayar, alan, 1);
  if (!job || job === '0') { yaz({ durum: 'hata', hata: 'encodeSequence iş vermedi' }); return 'hata'; }
  ozet.durum = 'kuyrukta'; ozet.job = String(job); yaz(ozet);
  app.encoder.startBatch();
  return 'kuyrukta';
} catch (e) { yaz({ durum: 'hata', hata: String(e) }); return 'hata'; }
})();
`;
}

// İşçinin görev metni. Proje medyasıyla gelir (premiere-al paketi); JSX işçide "kopru render-parca" ile yazılır.
function gorevMetni({ is, ben, adProje }) {
  return [
    `Dağıtık render, parça ${is.no}: "${adProje}" projesinin "${is.sekans}" sekansının PAYDA=${PAYDA} birimiyle ${is.basPay}–${is.bitPay} aralığı (kare sınırları Premiere'den okunan sekans süresiyle işçide hesaplanır).`,
    `Proje medyasıyla bu görevle geliyor; tamamlanınca gelen klasöründe "${adProje.replace(/\.prproj$/i, '')} (bu makine).prproj" hazırlanır.`,
    'Adımlar:',
    '1. Girdi gelene kadar bekle (gelen_dosyalar / dosya_indir).',
    '2. Premiere açık değilse aç; Köprü Render paneli otomatik yüklenir (yoksa Pencere > Uzantılar > Köprü Render).',
    `3. Şu iş tanımını is.json olarak kaydet ve çalıştır: kopru render-parca is.json --proje "<(bu makine).prproj yolu>"`,
    '```json', JSON.stringify(is, null, 1), '```',
    '4. Komut AME bitene kadar bekler ve çıktıyı yazar. Hata olursa raporla, kendin başka ayarla render ETME (parçalar aynı ayarla olmalı).',
    `5. Bitince çıktı .mov ile .sonuc.json dosyasını dosya_gonder(kime: "${ben}", yol: <dosya>, gorev: bu görevin kimliği) ile gönder; raporda süreyi yaz.`,
  ].join('\n');
}

// --- Panel iş klasörü (işçide) ---
const PANEL_DIZINI = path.join(KOK, 'premiere-is');
// İş JSX'ini panelin klasörüne atomik koyar; sonuç dosyasının yolunu döner.
function paneleBirak(is, dizin = PANEL_DIZINI) {
  fs.mkdirSync(dizin, { recursive: true });
  const f = path.join(dizin, `${is.id}-${is.ses ? 'ses' : is.no}.jsx`);
  fs.writeFileSync(f + '.tmp', jsxUret(is));
  fs.renameSync(f + '.tmp', f);
  return f;
}

module.exports = {
  TIK, PAYDA, AZAMI_DENEME, IS_DIZINI, OLCUM, ONAYAR, PANEL_DIZINI,
  kareTik, fpsYaz, sureKare, sureYaz, hizTahmini, olcumOku, olcumEkle, agirliklar, paylar, sinirKare, planla, sekanslar,
  durumOlustur, durumKaydet, durumYukle, durumYolu, parcaGeldi, parcaBasarisiz, sonrakiAdimlar, parcalariDenetle,
  concatListesi, birlestirArgumanlari, kareSayArgumanlari, jsxUret, gorevMetni, paneleBirak,
};
