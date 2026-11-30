// Duman testi (ana/duman.js iç yarısı, duman/calistir.js dış yarısı): sahte pencere, sahte süreç, sahte electron; gerçek Electron
// gerekmez (gerçek koşu: npm run duman).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { pikselCesitliligi, karar, bagla } = require('../ana/duman');
const { TURLAR, ortamKur, turHazirla, turCalistir, raporMetni } = require('../duman/calistir');

const izler = [];
const gecici = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-duman-test-')); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); }); // yalnız bu testin kendi geçici dizinleri

const doldur = (w, h, bgra) => { const b = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) b.set(bgra, i * 4); return b; };

test('pikselCesitliligi: siyah, tek renk ve boş görüntü "boş"; arayüz benzeri görüntü boş değil', () => {
  assert.equal(pikselCesitliligi(doldur(100, 80, [0, 0, 0, 255]), 100, 80).bos, true);
  assert.equal(pikselCesitliligi(doldur(100, 80, [11, 10, 10, 255]), 100, 80).bos, true, 'koyu zemin tek başına arayüz değildir');
  assert.equal(pikselCesitliligi(Buffer.alloc(0), 0, 0).bos, true);
  // Koyu zemin + menü şeridi + metin benzeri renkler.
  const w = 200, h = 100, b = doldur(w, h, [11, 10, 10, 255]);
  for (let y = 0; y < h; y++) for (let x = 0; x < 20; x++) b.set([40, 38, 38, 255], (y * w + x) * 4);
  for (let y = 30; y < 40; y++) for (let x = 60; x < 140; x++) b.set([(x * 7) % 256, 200 - (x % 50), 90 + (y % 40) * 3, 255], (y * w + x) * 4);
  const r = pikselCesitliligi(b, w, h);
  assert.equal(r.bos, false);
  assert.ok(r.renk >= 6 && r.baskinOran < 0.995);
  // Gürültü: çok renkli.
  const g = Buffer.alloc(w * h * 4); for (let i = 0; i < g.length; i++) g[i] = (i * 2654435761) >>> 24;
  assert.equal(pikselCesitliligi(g, w, h).bos, false);
});

const iyi = { hazirDeger: 'ana', beklenen: 'ana', hatalar: [], konsol: [], nabiz: true, piksel: { renk: 30, baskinOran: 0.7, bos: false }, url: 'bridg3://uygulama/index.html', cokme: '', yuklemeHatasi: '' };

test('karar: hepsi iyiyse geçer; her bozulma kendi denetimini düşürür', () => {
  const ad = g => karar({ ...iyi, ...g }).filter(d => !d.tamam).map(d => d.ad);
  assert.deepEqual(ad({}), []);
  assert.deepEqual(ad({ hazirDeger: null }), ['arayuz-hazir']);
  assert.deepEqual(ad({ hazirDeger: 'kilit' }), ['arayuz-hazir']);
  assert.deepEqual(ad({ hazirDeger: 'kilit', beklenen: 'kilit' }), []);
  assert.deepEqual(ad({ konsol: ['TypeError: x (a.js:1)'] }), ['konsol']);
  assert.deepEqual(ad({ nabiz: false }), ['nabiz']);
  assert.deepEqual(ad({ piksel: { renk: 1, baskinOran: 1, bos: true } }), ['piksel']);
  assert.deepEqual(ad({ piksel: null }), ['piksel']);
  assert.deepEqual(ad({ hatalar: ['Error: boom'] }), ['ana-surec']);
  assert.deepEqual(ad({ cokme: 'crashed' }), ['ana-surec']);
  assert.deepEqual(ad({ yuklemeHatasi: '-6 ERR_FILE_NOT_FOUND' }), ['ana-surec']);
  assert.deepEqual(ad({ url: 'bridg3://uygulama/guvenli.html' }), ['ana-surec']);
});

// bagla() için sahte pencere: dataset.hazir sorgusu, konsol olayı, capturePage.
function sahteDuman({ hazir = () => 'ana', saglikli = true, piksel = doldur(100, 80, [0, 0, 0, 255]), sinir = 2000, baslangic = Date.now(), gunlukYolu } = {}) {
  const wc = new EventEmitter(); let sorgu = 0;
  Object.assign(wc, {
    executeJavaScript: async () => hazir(++sorgu), invalidate() {}, getURL: () => 'bridg3://uygulama/index.html',
    capturePage: async () => ({ getSize: () => ({ width: 100, height: 80 }), toBitmap: () => piksel }),
  });
  const cikis = [], surec = new EventEmitter(), dizin = gecici(), rapor = path.join(dizin, 'rapor.json');
  const app = { dock: { hide() { app.gizlendi = true; } }, exit: k => { cikis.push(k); app.bitti?.(); } };
  const bitti = new Promise(r => { app.bitti = r; });
  const d = bagla({ webContents: wc }, { app, bekci: () => ({ durum: { saglikli } }), rapor, beklenen: 'ana', sinir, baslangic, gunlukYolu, surec });
  return { wc, app, cikis, bitti, rapor, surec, d, oku: () => JSON.parse(fs.readFileSync(rapor, 'utf8')) };
}
const renkli = () => { const b = doldur(100, 80, [11, 10, 10, 255]); for (let i = 0; i < 2000; i++) b.set([(i * 37) % 256, (i * 11) % 256, (i * 5) % 256, 255], i * 4 + 8000); return b; };

test('bagla: arayüz hazır, konsol temiz, nabız var, piksel çeşitli → rapor tamam, çıkış kodu 0; Dock gizlenir', async () => {
  const k = sahteDuman({ hazir: n => (n > 2 ? 'ana' : null), piksel: renkli() });
  await k.bitti;
  assert.deepEqual(k.cikis, [0]);
  const r = k.oku();
  assert.equal(r.tamam, true);
  assert.deepEqual(r.denetimler.map(d => d.ad), ['ana-surec', 'arayuz-hazir', 'konsol', 'nabiz', 'piksel']);
  assert.equal(k.app.gizlendi, true);
});

test('bagla: konsolda error (hem yeni hem eski olay biçimi) → çıkış kodu 1, rapor ayrıntısı', async () => {
  const k = sahteDuman({ piksel: renkli() });
  k.wc.emit('console-message', { level: 'error', message: 'Uncaught TypeError: x is not a function', lineNumber: 12, sourceId: 'bridg3://uygulama/ekranlar/sohbet.js' });
  k.wc.emit('console-message', {}, 3, 'eski biçim hata', 5, 'bridg3://uygulama/a.js');
  k.wc.emit('console-message', { level: 'warning', message: 'uyarı sayılmaz' });
  await k.bitti;
  assert.deepEqual(k.cikis, [1]);
  const konsol = k.oku().denetimler.find(d => d.ad === 'konsol');
  assert.equal(konsol.tamam, false);
  assert.match(konsol.ayrinti, /sohbet\.js:12/);
  assert.match(konsol.ayrinti, /eski biçim hata/);
  assert.doesNotMatch(konsol.ayrinti, /uyarı/);
});

test('bagla: siyah pencere (piksel boş) ve yakalanmamış istisna ayrı ayrı yakalanır', async () => {
  const siyah = sahteDuman();
  await siyah.bitti;
  assert.deepEqual(siyah.cikis, [1]);
  assert.deepEqual(siyah.oku().denetimler.filter(d => !d.tamam).map(d => d.ad), ['piksel']);
  const hata = sahteDuman({ piksel: renkli() });
  hata.surec.emit('uncaughtException', new Error('ana surec patladi'));
  await hata.bitti;
  assert.deepEqual(hata.oku().denetimler.filter(d => !d.tamam).map(d => d.ad), ['ana-surec']);
});

test('bagla: arayüz hiç hazır olmazsa sınırda rapor yazılır, çıkış kodu 1 (donma yok)', async () => {
  const k = sahteDuman({ hazir: () => null, saglikli: false, sinir: 600, piksel: renkli() });
  const bas = Date.now();
  await k.bitti;
  assert.ok(Date.now() - bas < 3000);
  assert.deepEqual(k.cikis, [1]);
  const r = k.oku();
  assert.deepEqual(r.denetimler.filter(d => !d.tamam).map(d => d.ad).sort(), ['arayuz-hazir', 'nabiz']);
});

test('bagla: render çökmesi ve yükleme hatası beklemeden başarısız sayılır', async () => {
  const k = sahteDuman({ hazir: () => null, saglikli: false, sinir: 5000 });
  k.wc.emit('render-process-gone', {}, { reason: 'crashed' });
  const bas = Date.now();
  await k.bitti;
  assert.ok(Date.now() - bas < 3000, 'çöken sayfada sınırın dolması beklenmez');
  assert.equal(k.oku().denetimler[0].ad, 'ana-surec');
  assert.equal(k.oku().denetimler[0].tamam, false);
});

test('bagla: iç eşik süreç başlangıcına dayanır; açılışta süre geçtiyse bekletmeden rapor yazar', async () => {
  const k = sahteDuman({ hazir: () => null, saglikli: false, sinir: 25000, baslangic: Date.now() - 26000 });
  const bas = Date.now();
  await k.bitti;
  assert.ok(Date.now() - bas < 3000, 'süreç başlangıcındaki gecikme iç eşikten düşülür');
  assert.deepEqual(k.oku().denetimler.filter(d => !d.tamam).map(d => d.ad).sort(), ['arayuz-hazir', 'nabiz', 'piksel']);
});

test('bagla: takılmada rapora son acilis.log satırı yazılır', async () => {
  const dizin = gecici(), gunluk = path.join(dizin, 'acilis.log');
  fs.writeFileSync(gunluk, '2026-01-01T00:00:00.000Z uygulama-hazir\n2026-01-01T00:00:01.000Z kilit-kur-basla\n');
  const k = sahteDuman({ hazir: () => null, saglikli: false, sinir: 300, gunlukYolu: gunluk });
  await k.bitti;
  assert.match(k.oku().sonGunluk, /kilit-kur-basla$/);
});

test('ortamKur: kullanıcının BRIDG3_/KOPRU_/CLAUDE_ değişkenleri sızmaz; hepsi geçici dizine işaret eder', () => {
  const taban = { PATH: '/usr/bin', HOME: '/Users/x', BRIDG3_USERDATA: '/gercek', BRIDG3_PROFIL: '2', KOPRU_DIZIN: '/gercek/kopru', KOPRU_DIZIN_2: '/gercek/kopru2', CLAUDE_CONFIG_DIR: '/gercek/claude', ELECTRON_RUN_AS_NODE: '1' };
  const e = ortamKur({ taban, tur: TURLAR[1], dizin: '/tmp/tur' });
  assert.equal(e.PATH, '/usr/bin'); assert.equal(e.HOME, '/Users/x');
  assert.equal(e.BRIDG3_KANCASIZ, '1');
  assert.equal(e.BRIDG3_USERDATA, '/tmp/tur/userdata');
  assert.equal(e.KOPRU_DIZIN, '/tmp/tur/kopru');
  assert.equal(e.CLAUDE_CONFIG_DIR, '/tmp/tur/claude');
  assert.equal(e.KOPRU_DIZIN_2, undefined);
  assert.equal(e.BRIDG3_PROFIL, undefined);
  assert.equal(e.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(e.BRIDG3_DUMAN_BEKLENEN, 'kilit');
  assert.equal(e.BRIDG3_SAHTE_SUNUCU, '1');
  assert.equal(e.BRIDG3_DRIVE_KOK, '/tmp/tur/sahte-drive');
  for (const k of ['BRIDG3_USERDATA', 'BRIDG3_DRIVE_KOK', 'BRIDG3_DENEME', 'BRIDG3_DUMAN', 'KOPRU_DIZIN', 'CLAUDE_CONFIG_DIR']) assert.ok(e[k].startsWith('/tmp/tur/'), k);
});

test('turlar: açık ve kilitli (kilit.json ile bilerek konmuş kilit)', () => {
  assert.deepEqual(TURLAR.map(t => [t.ad, t.beklenen]), [['tek', 'ana'], ['kilitli', 'kilit']]);
  const kok = gecici();
  const d = turHazirla(TURLAR[1], kok);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'userdata', 'kilit.json'), 'utf8')), { pinler: {}, kilitli: true });
  assert.equal(fs.readFileSync(path.join(d, 'adimlar.json'), 'utf8'), '[]');
  assert.ok(!fs.existsSync(path.join(turHazirla(TURLAR[0], kok), 'userdata', 'kilit.json')));
});

// Sahte electron süreci: komutu çalıştırmaz; rapor yazıp kapanır, hiç kapanmaz ya da rapor yazmadan ölür.
function sahteSurec(davranis) {
  return (electron, argv, secenek) => {
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.killed = false;
    c.kill = () => { c.killed = true; setImmediate(() => c.emit('close', null)); };
    c.argv = argv; c.env = secenek.env;
    setImmediate(() => davranis(c, secenek.env));
    return c;
  };
}

test('turCalistir: rapor tamam + çıkış 0 → geçti; rapor kaldı → kaldı; rapor yok ya da çıkış ≠ 0 → kaldı; sınırda öldürülür', async () => {
  const kok = gecici();
  const gec = await turCalistir(TURLAR[0], { kok, electron: 'sahte', baslat: sahteSurec((c, env) => { fs.writeFileSync(env.BRIDG3_DUMAN, JSON.stringify({ tamam: true, denetimler: [{ ad: 'konsol', tamam: true, ayrinti: 'error yok' }] })); c.emit('close', 0); }) });
  assert.equal(gec.tamam, true);
  const kal = await turCalistir(TURLAR[0], { kok, electron: 'sahte', baslat: sahteSurec((c, env) => { fs.writeFileSync(env.BRIDG3_DUMAN, JSON.stringify({ tamam: false, denetimler: [{ ad: 'konsol', tamam: false, ayrinti: 'TypeError' }] })); c.stderr.emit('data', 'satir bir\nsatir iki\n'); c.emit('close', 1); }) });
  assert.equal(kal.tamam, false);
  assert.deepEqual(kal.sonSatirlar, ['satir bir', 'satir iki']);
  const rapors = await turCalistir(TURLAR[0], { kok, electron: 'sahte', baslat: sahteSurec(c => c.emit('close', 0)) });
  assert.equal(rapors.tamam, false);
  assert.match(rapors.denetimler[0].ayrinti, /rapor yok/);
  const cikis = await turCalistir(TURLAR[0], { kok, electron: 'sahte', baslat: sahteSurec((c, env) => { fs.writeFileSync(env.BRIDG3_DUMAN, JSON.stringify({ tamam: true, denetimler: [] })); c.emit('close', 3); }) });
  assert.equal(cikis.tamam, false, 'rapor tamam dese de çıkış kodu 0 değilse geçmez');
  const donuk = await turCalistir(TURLAR[0], { kok, electron: 'sahte', sinir: 50, baslat: sahteSurec(() => {}) });
  assert.equal(donuk.tamam, false);
  assert.match(donuk.denetimler[0].ayrinti, /olduruldu/);
});

test('raporMetni: kısa özet; kalan turda denetimler ve son satırlar, sonda GECTI/KALDI sayısı', () => {
  const tur = TURLAR[0];
  const m = raporMetni([{ tur, tamam: true, sureMs: 2200, denetimler: [{ ad: 'konsol', tamam: true, ayrinti: 'error yok' }], sonSatirlar: [] },
    { tur: TURLAR[1], tamam: false, sureMs: 30000, denetimler: [{ ad: 'konsol', tamam: false, ayrinti: 'TypeError: x' }], sonSatirlar: ['log satiri'] }]);
  assert.match(m, /GECTI {2}tek/);
  assert.match(m, /KALDI {2}kilitli/);
  assert.match(m, /- konsol +TypeError: x/);
  assert.match(m, /\| log satiri/);
  assert.match(m, /DUMAN TESTI KALDI \(1\/2\)$/);
  assert.match(raporMetni([{ tur, tamam: true, sureMs: 1, denetimler: [], sonSatirlar: [] }]), /DUMAN TESTI GECTI \(1\/1\)$/);
});

test('görsel denetim: adımlar çalışır ve her adım için png yazılır; ortam yoksa hiçbir şey yapılmaz', async () => {
  const { kareler } = require('../ana/duman');
  const yazilan = {}, calisan = [];
  const fsMod = { readFileSync: () => JSON.stringify([{ ad: 'a', js: 'x()' }, { ad: 'b' }]), mkdirSync: () => {}, writeFileSync: (y, v) => { yazilan[y] = v; } };
  const wc = { executeJavaScript: async j => calisan.push(j), capturePage: async () => ({ toPNG: () => 'png' }) };
  await kareler(wc, async () => {}, { BRIDG3_DUMAN_KARE: '/k', BRIDG3_DUMAN_ADIM: '/a.json' }, fsMod);
  assert.deepEqual(calisan, ['x()']);
  assert.deepEqual(Object.keys(yazilan).sort(), ['/k/a.png', '/k/b.png']);
  await kareler(wc, async () => {}, {}, { ...fsMod, writeFileSync: () => assert.fail('yazmamali') });
});

test('bellekOzeti: app.getAppMetrics çıktısını ana, GPU ve renderer süreçlerine göre MB olarak toplar', () => {
  const { bellekOzeti } = require('../ana/duman');
  assert.equal(bellekOzeti(null), null);
  const b = bellekOzeti({
    getAppMetrics: () => [
      { type: 'Browser', memory: { workingSetSize: 204800 } },
      { type: 'GPU', memory: { workingSetSize: 92160 } },
      { type: 'Tab', memory: { workingSetSize: 153600 } },
      { type: 'Tab', memory: { workingSetSize: 102400 } },
    ],
  }, {}, { private: 184320 });
  assert.deepEqual(b, { anaMb: 200, anaOzelMb: 180, gpuMb: 90, rendererMb: 250, rendererSayi: 2, toplamMb: 540, surecSayi: 4 });
});

test('duman Drive yalıtımı: ortamdaki BRIDG3_DRIVE_KOK gerçek Drive yerine sahte köke gider, gerçek Drive taranmaz', async () => {
  const drive = require('../ana/drive');
  const d = gecici();
  const sahteDrive = path.join(d, 'sahte-drive');
  fs.mkdirSync(sahteDrive, { recursive: true });
  const env = ortamKur({ tur: TURLAR[0], dizin: d });
  assert.equal(env.BRIDG3_DRIVE_KOK, sahteDrive);

  // kokBul bu sahte ortamla çağrıldığında doğrudan sahte dizini döndürmeli
  const sonuc = await drive.kokBul({ ortam: env });
  assert.equal(sonuc.kok, sahteDrive);
  assert.equal(sonuc.kaynak, 'ortam');

  // Gerçek CloudStorage klasöründe Bridg3/Ortak oluşmadığı doğrulanır
  const gercekDriveAdayi = path.join(os.homedir(), 'Library', 'CloudStorage');
  if (fs.existsSync(gercekDriveAdayi)) {
    // Gerçek kök altında Bridg3/Ortak olmamalı
    const icerik = fs.readdirSync(gercekDriveAdayi);
    for (const ad of icerik) {
      const ortak = path.join(gercekDriveAdayi, ad, 'Bridg3', 'Ortak');
      assert.equal(fs.existsSync(ortak), false, `Gerçek Drive'da Ortak oluşmamalı: ${ortak}`);
    }
  }
});

test('duman bittiğinde kapanis geri çağrılır ve yardımcı süreçler (drive-isci) kapatılır', async () => {
  let kapanisCagrildi = false;
  let isciKapatildi = false;
  const sahteKopru = { kapat() { isciKapatildi = true; } };

  const wc = new EventEmitter();
  Object.assign(wc, {
    executeJavaScript: async () => 'ana',
    invalidate() {},
    getURL: () => 'bridg3://uygulama/index.html',
    capturePage: async () => ({ getSize: () => ({ width: 100, height: 80 }), toBitmap: () => renkli() }),
  });
  const d = gecici();
  const rapor = path.join(d, 'rapor.json');
  const app = {
    dock: { hide() {} },
    exit: () => { app.bitti?.(); },
  };
  const bitti = new Promise(r => { app.bitti = r; });

  bagla({ webContents: wc }, {
    app,
    bekci: () => ({ durum: { saglikli: true } }),
    rapor,
    beklenen: 'ana',
    sinir: 2000,
    kapanis: async () => {
      kapanisCagrildi = true;
      sahteKopru.kapat();
    },
  });

  await bitti;
  assert.equal(kapanisCagrildi, true, 'duman kapanis geri çağrısını çalıştırmalı');
  assert.equal(isciKapatildi, true, 'yardımcı süreç köprüsü kapatılmalı');
});
