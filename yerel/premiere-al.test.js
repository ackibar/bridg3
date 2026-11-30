require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// kopru premiere-al (yerel toplama): Premiere'siz, sahte Premiere nesneleri ve sahte panel cevabıyla.
// node --test yerel/premiere-al.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const pa = require('./premiere-al');
const { mt } = require('./dil');

const t = (k, d) => mt({}, k, d);
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-pa-'));
const yaz = (yol, icerik) => { fs.mkdirSync(path.dirname(yol), { recursive: true }); fs.writeFileSync(yol, icerik); return yol; };

// Sahte Premiere: ProjectItem benzeri öğeler, sekanslar, iz listeleri (numTracks / clips.numItems).
const oge = (yol, { cevrimdisi = false, proxy = '', sekans = false } = {}) => ({
  getMediaPath: () => yol, isOffline: () => cevrimdisi, hasProxy: () => !!proxy, getProxyPath: () => proxy, isSequence: () => sekans,
});
const izler = (...izKlipleri) => Object.assign(izKlipleri.map(k => ({ clips: Object.assign(k.map(projectItem => ({ projectItem })), { numItems: k.length }) })), { numTracks: izKlipleri.length });
const sekans = (video, ses = []) => ({ videoTracks: izler(...video), audioTracks: izler(...ses) });

// JSX'i sahte app ile çalıştırır; yazılan sonuç dosyasını (varsa) döner. kaydet çağrılırsa test düşer.
function jsxCalistir(app, sonucYolu) {
  const yazilan = {};
  class File {
    constructor(y) { this.y = y; }
    open() {} close() {}
    write(s) { yazilan[this.y] = s; }
  }
  const kutu = { app, File, ProjectItemType: {} }; // Array/String vb. bağlamın kendisinden (başka bölgeden verilirse instanceof şaşar)
  const donus = vm.runInNewContext(pa.jsxAcikProje(sonucYolu), kutu);
  return { donus, sonuc: yazilan[sonucYolu] ? JSON.parse(yazilan[sonucYolu]) : null };
}
const sahteApp = (proje, diziler = []) => ({
  project: proje && {
    ...proje,
    sequences: Object.assign(diziler, { numSequences: diziler.length }),
    save() { throw new Error('kaydetmemeli'); }, saveAs() { throw new Error('kaydetmemeli'); }, openDocument() { throw new Error('açmamalı'); },
  },
  openDocument() { throw new Error('açmamalı'); },
});

test('JSX: sözdizimi geçerli, yalnız okur; kullanılan medya, proxy, çevrimdışı, yinelenen ve iç içe sekans', () => {
  const a = oge('/V/a.mov', { proxy: '/V/Proxy/a_Proxy.mov' }), b = oge('/V/b.wav', { cevrimdisi: true });
  const ic = oge('', { sekans: true }); // iç içe sekans klibi: medya değil
  const app = sahteApp({ path: '/P/film.prproj', name: 'film.prproj' }, [
    sekans([[a, ic], [oge('/V/A.mov')]], [[b]]), // aynı yol (büyük/küçük harf) tek sayılır
    sekans([[oge('C:\\Medya\\c.mov')]]),
  ]);
  const { donus, sonuc } = jsxCalistir(app, '/tmp/sonuc.json');
  assert.equal(donus, 'tamam');
  assert.equal(sonuc.durum, 'tamam');
  assert.equal(sonuc.yol, '/P/film.prproj');
  assert.deepEqual(sonuc.kullanilan, [
    { yol: '/V/a.mov', cevrimdisi: false, proxy: '/V/Proxy/a_Proxy.mov' },
    { yol: '/V/b.wav', cevrimdisi: true, proxy: '' },
    { yol: 'C:\\Medya\\c.mov', cevrimdisi: false, proxy: '' },
  ]);
});

test('JSX: proje yok / kaydedilmemiş / hata durumları; ES3 dışı sözdizimi yok', () => {
  assert.equal(jsxCalistir(sahteApp(null), '/s').sonuc.durum, 'yok');
  assert.equal(jsxCalistir(sahteApp({ path: '', name: 'Adsız' }), '/s').sonuc.durum, 'kayitsiz');
  const bozuk = sahteApp({ path: '/P/x.prproj', name: 'x' });
  bozuk.project.sequences = null;
  const h = jsxCalistir(bozuk, '/s');
  assert.equal(h.sonuc.durum, 'hata');
  assert.match(h.sonuc.hata, /TypeError|null/);
  const jsx = pa.jsxAcikProje('/tmp/x"y\\z.json');
  assert.doesNotMatch(jsx, /\b(let|const)\s|=>|`/);
  assert.match(jsx, /var SONUC = "\/tmp\/x\\"y\\\\z\.json";/); // yol kaçışlı gömülür
  assert.doesNotMatch(jsx, /\.save\(|saveAs|openDocument|\.close\(\)\s*;?\s*app/);
});

test('ad ve hedef: yol ayracı/yasak karakter temizlenir, varsayılan klasör <proje>-<tarih>, doluysa -2', () => {
  assert.equal(pa.adTemizle('Film: "Final"?.prproj'), 'Film_ _Final__');
  assert.equal(pa.adTemizle('a/b\\c'), 'a_b_c');
  assert.equal(pa.adTemizle('CON'), 'CON_');
  assert.equal(pa.adTemizle('.gizli'), '_gizli');
  assert.equal(pa.adTemizle('   '), '_');
  const d = new Date(2026, 9, 5, 12);
  const kok = path.parse(os.homedir()).root === '/' ? '/K' : path.join(path.parse(os.homedir()).root, 'K');
  assert.equal(pa.varsayilanHedef('Film', d, { kok, varMi: () => false }), path.join(kok, 'Film-2026-10-05'));
  const var_ = new Set([path.join(kok, 'Film-2026-10-05'), path.join(kok, 'Film-2026-10-05-2')]);
  assert.equal(pa.varsayilanHedef('Film.prproj', d, { kok, varMi: y => var_.has(y) }), path.join(kok, 'Film-2026-10-05-3'));
  assert.match(pa.VARSAYILAN_KOK, /Kopru-Gelen[\\/]premiere-al$/);
});

test('argümanlar: proje, --hedef, --proxy, --yalniz-proxy, --kuru', () => {
  assert.deepEqual(pa.argumanlar(['a.prproj', '--proxy', '--yalniz-proxy', '--hedef', '/H', '--kuru']), { kuru: true, proxy: true, yalnizProxy: true, hedef: '/H', proje: 'a.prproj' });
  assert.deepEqual(pa.argumanlar([]), { kuru: false, proxy: false, yalnizProxy: false, proje: undefined });
  assert.equal(pa.argumanlar(['--hedef', '/H', 'p.prproj']).proje, 'p.prproj');
});

test('acikProjeOku: Premiere kapalıysa açık hata; yanıt yoksa zaman aşımı ve iş dosyası temizlenir', async () => {
  const dizin = gecici();
  await assert.rejects(pa.acikProjeOku({ dizin, acikMi: () => false }), e => e instanceof pa.PremiereHatasi && e.kod === 'premiere_kapali');
  assert.deepEqual(fs.readdirSync(dizin), []);
  await assert.rejects(pa.acikProjeOku({ dizin, acikMi: () => true, bekleMs: 300, aralikMs: 50 }), e => e.kod === 'panel_yanit_yok' && e.d.sn === 0);
  assert.deepEqual(fs.readdirSync(dizin), []); // panel hiç almadıysa iş sonradan çalışmasın
  fs.rmSync(dizin, { recursive: true, force: true });
});

// Sahte panel: klasördeki .jsx'i alır, sahte Premiere'de çalıştırır (gerçek paneldeki gibi sonucu JSX yazar).
function sahtePanel(dizin, app) {
  const zamanlayici = setInterval(() => {
    for (const f of fs.readdirSync(dizin).filter(x => /\.jsx$/.test(x))) {
      const jsx = fs.readFileSync(path.join(dizin, f), 'utf8');
      const sonuc = path.join(dizin, f.replace(/\.jsx$/, '.sonuc.json'));
      const r = jsxCalistir(app, JSON.parse(/var SONUC = (".*");/.exec(jsx)[1]));
      if (r.sonuc) fs.writeFileSync(sonuc, JSON.stringify(r.sonuc));
      fs.renameSync(path.join(dizin, f), path.join(dizin, f.replace(/\.jsx$/, '.bitti.jsx')));
    }
  }, 20);
  return () => clearInterval(zamanlayici);
}

test('acikProjeOku: sahte panelle uçtan uca; proje yok ve kaydedilmemiş açık hata', async () => {
  const dizin = gecici();
  const ac = { dizin, acikMi: () => true, bekleMs: 3000, aralikMs: 20 };
  let dur = sahtePanel(dizin, sahteApp({ path: '/P/film.prproj', name: 'film.prproj' }, [sekans([[oge('/V/a.mov')]])]));
  const s = await pa.acikProjeOku(ac);
  dur();
  assert.equal(s.yol, '/P/film.prproj');
  assert.deepEqual(s.kullanilan.map(k => k.yol), ['/V/a.mov']);
  dur = sahtePanel(dizin, sahteApp({ path: '', name: 'Adsız' }));
  await assert.rejects(pa.acikProjeOku(ac), e => e.kod === 'proje_kaydedilmemis');
  dur();
  dur = sahtePanel(dizin, sahteApp(null));
  await assert.rejects(pa.acikProjeOku(ac), e => e.kod === 'acik_proje_yok');
  dur();
  fs.rmSync(dizin, { recursive: true, force: true });
});

// Plan: iki video + proxy + kullanılmayan + eksik.
const plan = () => ({
  esleme: [
    { eski: '/V/a.mov', yeni: 'a.mov' }, { eski: '/V/Proxy/a_Proxy.mov', yeni: 'Proxy/a_Proxy.mov' },
    { eski: '/V/unused.mov', yeni: 'unused.mov' }, { eski: '/V/b.wav', yeni: 'b.wav' },
  ],
  dosyalar: [
    { kaynak: '/V/a.mov', goreli: 'a.mov', boyut: 1000 }, { kaynak: '/V/Proxy/a_Proxy.mov', goreli: 'Proxy/a_Proxy.mov', boyut: 100 },
    { kaynak: '/V/unused.mov', goreli: 'unused.mov', boyut: 5000 }, { kaynak: '/V/b.wav', goreli: 'b.wav', boyut: 10 },
  ],
  eksik: ['/V/gone.mov', 'C:\\W\\w.mov'],
});

test('sec: açık projede yalnız kullanılan medya; proxy isteğe bağlı; kullanılmayan, kayıtsız, çevrimdisi sayılır', () => {
  const acik = { kullanilan: [
    { yol: '/V/a.mov', cevrimdisi: false, proxy: '/V/Proxy/a_Proxy.mov' }, { yol: '/V/b.wav', cevrimdisi: true, proxy: '' },
    { yol: '/V/gone.mov', cevrimdisi: true, proxy: '' }, { yol: '/V/yeni.mov', cevrimdisi: false, proxy: '' },
  ] };
  const a = pa.sec(plan(), acik, { proxy: false });
  assert.deepEqual(a.dosyalar.map(d => d.goreli), ['a.mov', 'b.wav']);
  assert.equal(a.toplam, 1010);
  assert.equal(a.proxyDosya, 1);
  assert.equal(a.proxyBoyut, 100);
  assert.equal(a.kullanilmayan, 2); // unused.mov + C:\W\w.mov (hiçbir sekansta yok)
  assert.deepEqual(a.kayitsiz, ['/V/yeni.mov']);
  assert.deepEqual(a.eksik.sort(), ['/V/b.wav', '/V/gone.mov']); // dosya var ama Premiere çevrimdışı diyor + diskte yok
  const b = pa.sec(plan(), acik, { proxy: true });
  assert.deepEqual(b.dosyalar.map(d => d.goreli), ['a.mov', 'Proxy/a_Proxy.mov', 'b.wav']);
  assert.equal(b.proxyDosya, 0);
  assert.equal(b.toplam, 1110);
});

test('sec: yalnız proxy; proxy ilişkisi, proxy olmayan özgün, karışık medya ve çevrimdışı özgün', () => {
  const p = { esleme: [
    { eski: '/V/a.mov', yeni: 'a.mov' }, { eski: '/V/Proxy/a_Proxy.mov', yeni: 'Proxy/a_Proxy.mov' },
    { eski: '/V/b.mov', yeni: 'b.mov' }, { eski: '/V/c.mov', yeni: 'c.mov' },
  ], dosyalar: [
    { kaynak: '/V/a.mov', goreli: 'a.mov', boyut: 900 }, { kaynak: '/V/Proxy/a_Proxy.mov', goreli: 'Proxy/a_Proxy.mov', boyut: 90 },
    { kaynak: '/V/b.mov', goreli: 'b.mov', boyut: 800 }, { kaynak: '/V/c.mov', goreli: 'c.mov', boyut: 700 },
  ], eksik: [] };
  const ac = { kullanilan: [
    { yol: '/V/a.mov', cevrimdisi: false, proxy: '/V/Proxy/a_Proxy.mov' },
    { yol: '/V/b.mov', cevrimdisi: false, proxy: '' },
    { yol: '/V/c.mov', cevrimdisi: true, proxy: '/V/Proxy/c_Proxy.mov' },
  ] };
  const s = pa.sec(p, ac, { yalnizProxy: true });
  assert.deepEqual(s.dosyalar.map(d => [d.kaynak, d.goreli]), [['/V/Proxy/a_Proxy.mov', 'Proxy/a_Proxy.mov'], ['/V/b.mov', 'b.mov']]);
  assert.deepEqual(s.esleme, [{ eski: '/V/Proxy/a_Proxy.mov', yeni: 'Proxy/a_Proxy.mov' }, { eski: '/V/b.mov', yeni: 'b.mov' }]);
  assert.deepEqual(s.proxyYok, ['/V/b.mov']);
  assert.equal(s.proxyYokBoyut, 800);
  assert.deepEqual(s.eksik, ['/V/Proxy/c_Proxy.mov']); // iliştirilmiş proxy diskte yok
});

test('sec: yalnız dosya yolu verilince hepsi toplanır, Proxy/ klasörü --proxy ile gelir; klasör medyası altı dosyalarıyla', () => {
  const a = pa.sec(plan(), null, { proxy: false });
  assert.deepEqual(a.dosyalar.map(d => d.goreli), ['a.mov', 'unused.mov', 'b.wav']);
  assert.equal(a.kullanilmayan, 0);
  assert.deepEqual(a.eksik, ['/V/gone.mov', 'C:\\W\\w.mov']);
  assert.equal(pa.sec(plan(), null, { proxy: true }).dosyalar.length, 4);
  const klasorlu = { esleme: [{ eski: '/V/seq', yeni: 'seq' }], dosyalar: [{ kaynak: '/V/seq/1.png', goreli: 'seq/1.png', boyut: 7 }, { kaynak: '/V/seq/2.png', goreli: 'seq/2.png', boyut: 7 }], eksik: [] };
  assert.equal(pa.sec(klasorlu, { kullanilan: [{ yol: '/V/seq', cevrimdisi: false, proxy: '' }] }).toplam, 14);
  // Proxy/ klasöründe duran ama gerçekten kullanılan özgün proxy sanılmaz.
  const ozgun = { esleme: [{ eski: '/V/Proxy/x.mov', yeni: 'Proxy/x.mov' }], dosyalar: [{ kaynak: '/V/Proxy/x.mov', goreli: 'Proxy/x.mov', boyut: 3 }], eksik: [] };
  assert.equal(pa.sec(ozgun, { kullanilan: [{ yol: '/V/Proxy/x.mov', cevrimdisi: false, proxy: '' }] }).toplam, 3);
});

const ozet = (ek = {}) => ({ proje: 'film', acik: true, proxy: false, kuru: false, hedef: '/H/film-2026-10-05', dosyaSayisi: 3, toplam: 5e6, eksik: [], proxyDosya: 0, proxyBoyut: 0,
  kullanilmayan: 0, kayitsiz: [], uzunYol: 0, projeDosyasi: '/H/film-2026-10-05/film (toplanan).prproj', ...ek });

test('özet: dosya sayısı, boyut, eksik liste; 100 MB altı köprüyle gidebilir', () => {
  const s = pa.ozetSatirlari(ozet({ eksik: ['/V/gone.mov', 'C:\\W\\w.mov'] }), t).join('\n');
  assert.match(s, /Toplandı: 3 dosya, 5\.0 MB → \/H\/film-2026-10-05/);
  assert.match(s, /Eksik \(çevrimdışı\) medya: 2\n {2}\/V\/gone\.mov\n {2}C:\\W\\w\.mov/);
  assert.match(s, /100 MB\) altında/);
  assert.match(s, /Premiere'de açık/);
  assert.doesNotMatch(s, /köprüyle gitmez/);
  assert.match(pa.ozetSatirlari(ozet(), t).join('\n'), /Eksik medya yok\./);
});

test('özet: 100 MB üstü köprüyle gitmez; yalnız yol + öneri, Taildrop komutu yazdırılır', () => {
  const buyuk = ozet({ toplam: 100e6 + 1 });
  const s = pa.ozetSatirlari(buyuk, t, { tailscale: 'ditto -c -k --keepParent "/H/x" "/H/x.zip" && tailscale file cp "/H/x.zip" <cihaz>:' }).join('\n');
  assert.match(s, /100\.0 MB.*köprü sınırını \(100 MB\) aşıyor, köprüyle gitmez\. SMB, Taildrop ya da Drive ile alın: \/H\/film-2026-10-05/);
  assert.match(s, /Taildrop \(çalıştırılmadı.*\n {2}ditto .*tailscale file cp .*<cihaz>:/);
  assert.doesNotMatch(pa.ozetSatirlari(buyuk, t).join('\n'), /Taildrop \(çalıştırılmadı/); // tailscale yoksa komut yok
  assert.equal(pa.KOPRU_SINIRI, 100e6);
  const eşik = pa.ozetSatirlari(ozet({ toplam: 100e6 }), t).join('\n');
  assert.match(eşik, /altında/); // tam 100 MB hâlâ sınırda sayılır
});

test('özet: kuru, proxy, kullanılmayan, kayıtsız, uzun yol ve İngilizce', () => {
  const s = pa.ozetSatirlari(ozet({ kuru: true, proxyDosya: 2, proxyBoyut: 3e6, kullanilmayan: 4, kayitsiz: ['/V/y.mov'], uzunYol: 1 }), t).join('\n');
  assert.match(s, /Toplanacak: 3 dosya/);
  assert.match(s, /Proxy hariç tutuldu: 2 dosya, 3\.0 MB \(eklemek için --proxy\)/);
  assert.match(s, /Kullanılmayan 4 medya yolu toplanmadı/);
  assert.match(s, /Uyarı: kullanılan 1 medya diskteki proje kaydında yok .*\/V\/y\.mov/);
  assert.match(s, /yol sınırına \(260\)/);
  assert.match(s, /hiçbir şey kopyalanmadı/);
  assert.doesNotMatch(s, /Açılacak proje/);
  const en = pa.ozetSatirlari(ozet({ eksik: ['/x'] }), (k, d) => mt({ dil: 'en' }, k, d)).join('\n');
  assert.match(en, /Collected: 3 files, 5\.0 MB/);
  assert.match(en, /Missing \(offline\) media: 1/);
  assert.match(en, /Nothing was saved or changed/);
});

test('özet: yalnız proxy boyutları yan yana ve proxy olmayan medya raporu', () => {
  const s = pa.ozetSatirlari(ozet({ yalnizProxy: true, toplam: 4.2e9, tamToplam: 61e9, proxyYok: ['/V/b.mov'], proxyYokBoyut: 2e9 }), t).join('\n');
  assert.match(s, /proxy ile 4\.20 GB, tam 61\.00 GB/);
  assert.match(s, /proxy yok: 1 dosya, 2\.00 GB.*\/V\/b\.mov/);
});

test('tailscaleKomutu: macOS PATH ya da uygulama paketi; yoksa null; yalnız metin üretir', { skip: process.platform !== 'darwin' }, () => {
  assert.match(pa.tailscaleKomutu('/H/x', { varMi: y => y === '/b/tailscale', yollar: ['/a', '/b'] }), /^ditto -c -k --keepParent "\/H\/x" "\/H\/x\.zip" && tailscale file cp "\/H\/x\.zip" <cihaz>:$/);
  assert.match(pa.tailscaleKomutu('/H/x', { varMi: y => y.endsWith('MacOS/Tailscale'), yollar: [] }), /"\/Applications\/Tailscale\.app\/Contents\/MacOS\/Tailscale" file cp/);
  assert.equal(pa.tailscaleKomutu('/H/x', { varMi: () => false, yollar: [] }), null);
});

// Gerçek dosyalarla küçük bir proje: gzip'li .prproj XML'i, iki medya, bir proxy, bir kullanılmayan.
function kucukProje() {
  const kok = gecici();
  const med = path.join(kok, 'Medya-kaynak');
  yaz(path.join(med, 'a.mov'), 'A'.repeat(1000));
  yaz(path.join(med, 'Proxy', 'a_Proxy.mov'), 'P'.repeat(100));
  yaz(path.join(med, 'kullanilmayan.mov'), 'U'.repeat(300));
  yaz(path.join(med, 'ses-a.wav'), 'S'.repeat(50)); // Windows'ta geçersiz ad: temizlenir
  const medya = y => `<Media><ActualMediaFilePath>${y}</ActualMediaFilePath><RelativePath>../x/${path.basename(y)}</RelativePath></Media>`;
  const xml = `<?xml version="1.0"?><PremiereData>${[
    path.join(med, 'a.mov'), path.join(med, 'Proxy', 'a_Proxy.mov'), path.join(med, 'kullanilmayan.mov'), path.join(med, 'ses-a.wav'), '/yok/kayip.mov',
  ].map(medya).join('')}</PremiereData>`;
  const proje = yaz(path.join(kok, 'Proje', 'film.prproj'), zlib.gzipSync(Buffer.from(xml)));
  return { kok, med, proje, xml };
}
const acikOkuSahte = (kullanilan, yol) => async () => ({ durum: 'tamam', yol, ad: 'film.prproj', kullanilan });

test('toplama: açık projeden yalnız kullanılan medya, proxy hariç; gerçek kopya + yeni yollu proje; kaynak değişmez', async () => {
  const { kok, med, proje } = kucukProje();
  const once = fs.readFileSync(proje);
  const hedef = path.join(kok, 'cikti');
  const satirlar = [];
  const o = await pa.calistir(['--hedef', hedef], {
    t, log: l => satirlar.push(l), tailscale: () => null,
    acikOku: acikOkuSahte([
      { yol: path.join(med, 'a.mov'), cevrimdisi: false, proxy: path.join(med, 'Proxy', 'a_Proxy.mov') },
      { yol: path.join(med, 'ses-a.wav'), cevrimdisi: false, proxy: '' },
    ], proje),
  });
  assert.deepEqual(fs.readdirSync(hedef).sort(), ['Medya', 'film (toplanan).prproj', 'film.prproj', 'kopru-premiere.json']);
  assert.equal(fs.readFileSync(path.join(hedef, 'Medya', 'a.mov'), 'utf8'), 'A'.repeat(1000));
  assert.equal(fs.statSync(path.join(hedef, 'Medya', 'a.mov')).nlink, 1); // bağlantı değil kopya
  assert.deepEqual(fs.readdirSync(path.join(hedef, 'Medya')).sort(), ['a.mov', 'ses-a.wav']);
  assert.ok(!fs.existsSync(path.join(hedef, 'Medya', 'kullanilmayan.mov')));
  assert.deepEqual(fs.readFileSync(proje), once); // özgün proje dokunulmamış
  const xml = zlib.gunzipSync(fs.readFileSync(path.join(hedef, 'film (toplanan).prproj'))).toString();
  assert.ok(xml.includes(`<ActualMediaFilePath>${path.join(hedef, 'Medya', 'a.mov')}</ActualMediaFilePath><RelativePath>./Medya/a.mov</RelativePath>`));
  assert.ok(xml.includes(path.join(med, 'kullanilmayan.mov'))); // toplanmayan yol olduğu gibi
  assert.equal(o.dosyaSayisi, 3); // proje + 2 medya
  assert.equal(o.toplam, 1050 + once.length);
  assert.equal(o.proxyDosya, 1);
  assert.equal(o.kullanilmayan, 2); // kullanilmayan.mov + /yok/kayip.mov
  assert.deepEqual(o.eksik, []);
  const s = satirlar.join('\n');
  assert.match(s, /Toplandı: 3 dosya/);
  assert.match(s, /Proxy hariç tutuldu: 1 dosya, 0 KB/);
  assert.match(s, /altında/);
  // Aynı hedef doluyken ikinci toplama reddedilir.
  await assert.rejects(pa.calistir(['--hedef', hedef], { t, log() {}, acikOku: acikOkuSahte([], proje) }), /Hedef klasör boş değil/);
  fs.rmSync(kok, { recursive: true, force: true });
});

test('toplama: --proxy dahil eder; yalnız dosya yolu (Premiere kapalı) hepsini toplar; --kuru hiçbir şey yazmaz', async () => {
  const { kok, proje } = kucukProje();
  const kapali = async () => { throw new pa.PremiereHatasi('premiere_kapali'); };
  const hedef = path.join(kok, 'k1');
  const kuru = await pa.calistir([proje, '--hedef', hedef, '--proxy', '--kuru'], { t, log() {}, acikOku: kapali });
  assert.ok(!fs.existsSync(hedef));
  assert.equal(kuru.dosyaSayisi, 5); // proje + 4 medya (proxy dahil)
  assert.deepEqual(kuru.eksik, ['/yok/kayip.mov']);
  assert.equal(kuru.acik, false);
  const o = await pa.calistir([proje, '--hedef', hedef], { t, log() {}, acikOku: kapali });
  assert.equal(o.dosyaSayisi, 4); // proxy yok
  assert.deepEqual(fs.readdirSync(path.join(hedef, 'Medya')).sort(), ['a.mov', 'kullanilmayan.mov', 'ses-a.wav']);
  // Premiere açık ve aynı projeyi açmışsa dosya yoluyla da kullanım bilgisi alınır.
  const o2 = await pa.calistir([proje, '--hedef', path.join(kok, 'k2')], { t, log() {}, acikOku: acikOkuSahte([{ yol: path.join(kok, 'Medya-kaynak', 'a.mov'), cevrimdisi: false, proxy: '' }], proje) });
  assert.equal(o2.dosyaSayisi, 2);
  assert.equal(o2.acik, true);
  fs.rmSync(kok, { recursive: true, force: true });
});

test('toplama: --yalniz-proxy yalnız proxy ve proxy olmayan özgünleri alır; özgün yol korunur', async () => {
  const { kok, med, proje } = kucukProje();
  const proxy = path.join(med, 'Proxy', 'a_Proxy.mov');
  const xml0 = zlib.gunzipSync(fs.readFileSync(proje)).toString();
  const xmlProxy = xml0.replace(`<ActualMediaFilePath>${path.join(med, 'a.mov')}</ActualMediaFilePath>`, `<ActualMediaFilePath>${path.join(med, 'a.mov')}</ActualMediaFilePath><ProxyMediaFilePath>${proxy}</ProxyMediaFilePath>`);
  fs.writeFileSync(proje, zlib.gzipSync(Buffer.from(xmlProxy)));
  const hedef = path.join(kok, 'yalniz');
  const o = await pa.calistir([proje, '--yalniz-proxy', '--hedef', hedef], {
    t, log() {}, tailscale: () => null,
    acikOku: acikOkuSahte([
      { yol: path.join(med, 'a.mov'), cevrimdisi: true, proxy },
      { yol: path.join(med, 'ses-a.wav'), cevrimdisi: false, proxy: '' },
    ], proje),
  });
  const packed = zlib.gunzipSync(fs.readFileSync(path.join(hedef, 'film (toplanan).prproj'))).toString();
  assert.ok(packed.includes(`<ActualMediaFilePath>${path.join(med, 'a.mov')}</ActualMediaFilePath>`));
  assert.ok(packed.includes('<ProxyMediaFilePath>./Medya/Proxy/a_Proxy.mov</ProxyMediaFilePath>'));
  assert.deepEqual(fs.readdirSync(path.join(hedef, 'Medya')).sort(), ['Proxy', 'ses-a.wav']);
  assert.equal(fs.readFileSync(path.join(hedef, 'Medya', 'Proxy', 'a_Proxy.mov'), 'utf8'), 'P'.repeat(100));
  assert.deepEqual(o.proxyYok, [path.join(med, 'ses-a.wav')]);
  assert.deepEqual(o.eksik, []);
  assert.equal(o.toplam, 100 + 50 + fs.statSync(proje).size);
  assert.ok(o.tamToplam > o.toplam);
  fs.rmSync(kok, { recursive: true, force: true });
});

test('toplama: varsayılan hedef ~/Kopru-Gelen/premiere-al/<proje>-<tarih>; açık hatalar çevrilmiş metinle', async () => {
  const { kok, proje } = kucukProje();
  const o = await pa.calistir([proje, '--kuru'], { t, log() {}, kok: path.join(kok, 'K'), simdi: new Date(2026, 9, 5), acikOku: async () => { throw new pa.PremiereHatasi('premiere_kapali'); } });
  assert.equal(o.hedef, path.join(kok, 'K', 'film-2026-10-05'));
  const hata = k => pa.calistir([], { t, log() {}, acikOku: async () => { throw new pa.PremiereHatasi(k, { sn: 20 }); } });
  await assert.rejects(hata('premiere_kapali'), /Premiere Pro açık değil\. Projeyi açın ya da \.prproj yolunu verin/);
  await assert.rejects(hata('panel_yanit_yok'), /Köprü Render paneli 20 sn içinde yanıt vermedi/);
  await assert.rejects(hata('proje_kaydedilmemis'), /henüz kaydedilmemiş/);
  await assert.rejects(hata('acik_proje_yok'), /açık proje yok/);
  await assert.rejects(pa.calistir([path.join(kok, 'yok.prproj')], { t, log() {}, acikOku: async () => null }), /Proje dosyası yok/);
  await assert.rejects(pa.calistir([], { t, log() {}, acikOku: async () => { throw new Error('beklenmedik'); } }), /beklenmedik/);
  // Açık proje yolu diskte yoksa (silinmiş/taşınmış) açık hata.
  await assert.rejects(pa.calistir([], { t, log() {}, acikOku: acikOkuSahte([], path.join(kok, 'silindi.prproj')) }), /Proje dosyası yok/);
  fs.rmSync(kok, { recursive: true, force: true });
});
