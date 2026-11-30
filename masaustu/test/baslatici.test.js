// Bridg3 başlatıcısının son sağlam ana kod yedeği (baslatici/baslatici.js): sahte electron, sahte süreç, geçici dizinler.
// Gerçek paket kurulmaz; kur-bridg3-mac.sh ve kur-bridg3.ps1'in ürettiği index.js'in bu modülü çağırdığı da burada denetlenir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { baslat, varsayilanYollar, BAYRAK, ISARET_OMRU_MS } = require('../baslatici/baslatici');

const izler = [];
const gecici = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-baslatici-test-')); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); }); // yalnız bu testin kendi geçici dizinleri
const yaz = (yol, icerik = '') => { fs.mkdirSync(path.dirname(yol), { recursive: true }); fs.writeFileSync(yol, icerik); };

// Ortam: kaynak (masaustu), durum dizini, isteğe bağlı sağlam kopya (son.json + ana.js).
function ortam({ saglam = true, argv = ['/app/Bridg3', '--gizli'], isaret = null, simdi = 1_000_000, yukle = null, pid = 100, canliPidler = [] } = {}) {
  const kaynak = gecici(), durumDizini = gecici();
  yaz(path.join(kaynak, 'ana', 'ana.js'), '// kaynak ana');
  const sag = path.join(durumDizini, 'saglam', 'abc1234');
  if (saglam) { yaz(path.join(sag, 'masaustu', 'ana', 'ana.js'), '// saglam ana'); yaz(path.join(durumDizini, 'saglam', 'son.json'), JSON.stringify({ commit: 'abc1234', dizin: sag, zaman: 1 })); }
  if (isaret) yaz(path.join(durumDizini, 'acilis-isareti.json'), JSON.stringify(isaret));
  const app = new EventEmitter(); const cagrilar = [];
  app.relaunch = o => cagrilar.push(['relaunch', o.args]); app.exit = k => cagrilar.push(['exit', k]); app.kilit = true; app.hasSingleInstanceLock = () => app.kilit;
  const proc = Object.assign(new EventEmitter(), { argv, pid, kill: (p) => { if (!canliPidler.includes(p)) { const h = new Error('ESRCH'); h.code = 'ESRCH'; throw h; } return true; } });
  let t = simdi; const zamanlar = [];
  const zamanlayici = { kur: (fn, ms) => { const z = { fn, ms }; zamanlar.push(z); return z; }, kaldir: z => { z.iptal = true; } };
  const yuklenen = [], gunluk = [];
  const o = { electron: { app }, proc, kaynak, durumDizini, simdi: () => t, zamanlayici, gunluk: (...a) => gunluk.push(a.join(' ')),
    yukle: yukle ? (y => { yuklenen.push(y); return yukle(y); }) : (y => { yuklenen.push(y); }) };
  return { o, app, proc, kaynak, durumDizini, sag, cagrilar, yuklenen, gunluk, zamanlar, ilerle: ms => { t += ms; }, isaret: () => { try { return JSON.parse(fs.readFileSync(path.join(durumDizini, 'acilis-isareti.json'), 'utf8')); } catch { return null; } } };
}

test('normal açılış: ana kod kaynaktan; açılış işareti yazılır; 20 sn sonra işaret silinir ve istisna dinleyicisi kalkar', () => {
  const e = ortam();
  const r = baslat(e.o);
  assert.equal(r.mod, 'normal');
  assert.deepEqual(e.yuklenen, [path.join(e.kaynak, 'ana', 'ana.js')]);
  assert.equal(e.isaret().saglam, false);
  assert.equal(e.proc.listenerCount('uncaughtException'), 1);
  assert.deepEqual(e.cagrilar, []);
  e.zamanlar[0].fn(); // 20 sn doldu
  assert.equal(e.isaret(), null);
  assert.equal(e.proc.listenerCount('uncaughtException'), 0);
  assert.equal(e.zamanlar[0].ms, 20000);
});

test('ana.js yüklenirken senkron hata (sözdizimi / eksik modül): sağlam kopyayla yeniden açılır, bayrak eklenir', () => {
  const e = ortam({ yukle: () => { throw new SyntaxError('Unexpected token }'); } });
  const r = baslat(e.o);
  assert.equal(r.mod, 'yeniden-aciliyor');
  assert.deepEqual(e.cagrilar, [['relaunch', ['--gizli', BAYRAK]], ['exit', 0]]);
  assert.match(e.gunluk.join('\n'), /son saglam kopyayla yeniden aciliyor.*Unexpected token/);
});

test('sağlam kopya yoksa senkron hata olduğu gibi yukarı çıkar (sessiz yutulmaz), yeniden açılış denenmez', () => {
  const e = ortam({ saglam: false, yukle: () => { throw new Error('modul yok'); } });
  assert.throws(() => baslat(e.o), /modul yok/);
  assert.deepEqual(e.cagrilar, []);
  assert.match(e.gunluk.join('\n'), /son saglam kopya yok/);
});

test('ilk 20 sn içinde yakalanmamış istisna: sağlam kopyayla yeniden açılır; 20 sn sonrası dokunulmaz', () => {
  const e = ortam();
  baslat(e.o);
  e.ilerle(5000);
  e.proc.emit('uncaughtException', new Error('whenReady patladi'));
  assert.deepEqual(e.cagrilar, [['relaunch', ['--gizli', BAYRAK]], ['exit', 0]]);
  // 20 sn sonra (dinleyici hâlâ bağlıysa bile) yeniden açılış yok.
  const e2 = ortam();
  baslat(e2.o);
  e2.ilerle(21000);
  e2.proc.emit('uncaughtException', new Error('gec hata'));
  assert.deepEqual(e2.cagrilar, []);
});

test('sağlam bayrağıyla açılış: ana kod sağlam kopyadan; bir daha yedeğe geçmez (döngü yok); istisna dinleyicisi yok', () => {
  const e = ortam({ argv: ['/app/Bridg3', BAYRAK] });
  const r = baslat(e.o);
  assert.equal(r.mod, 'saglam');
  assert.deepEqual(e.yuklenen, [path.join(e.sag, 'masaustu', 'ana', 'ana.js')]);
  assert.equal(e.isaret().saglam, true);
  assert.equal(e.proc.listenerCount('uncaughtException'), 0);
  const e2 = ortam({ argv: ['/app/Bridg3', BAYRAK], yukle: () => { throw new Error('saglam da bozuk'); } });
  assert.throws(() => baslat(e2.o), /saglam da bozuk/);
  assert.deepEqual(e2.cagrilar, []);
});

test('sağlam bayrağı var ama sağlam kopya yoksa kaynaktan açılır', () => {
  const e = ortam({ saglam: false, argv: ['/app/Bridg3', BAYRAK] });
  assert.equal(baslat(e.o).mod, 'normal');
  assert.deepEqual(e.yuklenen, [path.join(e.kaynak, 'ana', 'ana.js')]);
});

test('önceki açılış 20 sn dolmadan öldüyse (işaret kalmış, süreç ölü, 30 dk içinde) sonraki açılış sağlam kopyayla', () => {
  const e = ortam({ isaret: { pid: 555, zaman: 1_000_000 - 60_000, saglam: false } });
  const r = baslat(e.o);
  assert.equal(r.mod, 'saglam');
  assert.match(e.gunluk.join('\n'), /onceki acilis 20 sn icinde olmus/);
});

test("ölü işaret sayılmaz: süreç hâlâ yaşıyorsa, 30 dk'dan eskiyse, önceki açılış zaten sağlamdaysa kaynaktan açılır", () => {
  const canli = ortam({ isaret: { pid: 555, zaman: 1_000_000 - 5_000, saglam: false }, canliPidler: [555] });
  assert.equal(baslat(canli.o).mod, 'normal');
  const eski = ortam({ isaret: { pid: 555, zaman: 1_000_000 - ISARET_OMRU_MS - 1, saglam: false } });
  assert.equal(baslat(eski.o).mod, 'normal');
  const saglamdi = ortam({ isaret: { pid: 555, zaman: 1_000_000 - 5_000, saglam: true } });
  assert.equal(baslat(saglamdi.o).mod, 'normal');
});

test('temiz çıkış (before-quit) işareti siler; ikinci açılış (tek kopya kilidi alınamadı) işaret yazmaz', () => {
  const e = ortam();
  baslat(e.o);
  assert.notEqual(e.isaret(), null);
  e.app.emit('before-quit');
  assert.equal(e.isaret(), null);
  assert.equal(e.proc.listenerCount('uncaughtException'), 0);
  const ikinci = ortam();
  ikinci.app.kilit = false;
  baslat(ikinci.o);
  assert.equal(ikinci.isaret(), null);
});

test('son.json güvenliği: saglam kökü dışına işaret eden ya da ana.js olmayan kayıt yok sayılır', () => {
  const e = ortam({ saglam: false, argv: ['/app/Bridg3', BAYRAK] });
  const dis = gecici(); yaz(path.join(dis, 'masaustu', 'ana', 'ana.js'), '// dis');
  yaz(path.join(e.durumDizini, 'saglam', 'son.json'), JSON.stringify({ commit: 'x', dizin: dis }));
  assert.equal(baslat(e.o).mod, 'normal');
  const e2 = ortam({ saglam: false, argv: ['/app/Bridg3', BAYRAK] });
  yaz(path.join(e2.durumDizini, 'saglam', 'son.json'), JSON.stringify({ commit: 'x', dizin: path.join(e2.durumDizini, 'saglam', 'yok') }));
  assert.equal(baslat(e2.o).mod, 'normal');
});

test('win32 yol durumları (sahte platform): KAYNAK, günlük, ~/.cihaz-koprusu-masaustu/saglam ve yeniden açılış argümanları', () => {
  const ev = 'C:\\Users\\kullanici2';
  const y = varsayilanYollar({ ev, platform: 'win32' });
  assert.equal(y.kaynak, 'C:\\Users\\kullanici2\\cihaz-koprusu\\masaustu');
  assert.equal(y.durumDizini, 'C:\\Users\\kullanici2\\.cihaz-koprusu-masaustu');
  assert.equal(y.saglamDizini, 'C:\\Users\\kullanici2\\.cihaz-koprusu-masaustu\\saglam');
  assert.equal(y.gunlukYolu, 'C:\\Users\\kullanici2\\cihaz-koprusu-yedek\\masaustu-calisma.log');

  const dosyalar = new Map();
  const anahtar = p => path.win32.resolve(p).toLowerCase();
  const sahteFs = {
    existsSync: p => dosyalar.has(anahtar(p)),
    readFileSync: p => { if (!dosyalar.has(anahtar(p))) throw new Error('ENOENT'); return dosyalar.get(anahtar(p)); },
    writeFileSync: (p, v) => dosyalar.set(anahtar(p), String(v)),
    mkdirSync: () => {},
    unlinkSync: p => dosyalar.delete(anahtar(p)),
  };
  const winSag = 'C:\\Users\\kullanici2\\.cihaz-koprusu-masaustu\\saglam\\abc1234';
  sahteFs.writeFileSync(`${y.kaynak}\\ana\\ana.js`, '// win kaynak');
  sahteFs.writeFileSync(`${winSag}\\masaustu\\ana\\ana.js`, '// win saglam');
  // Sürücü harfi küçük olsa da (c:\...) Windows'ta aynı kök altında sayılmalı.
  sahteFs.writeFileSync(`${y.saglamDizini}\\son.json`, JSON.stringify({ commit: 'abc1234', dizin: winSag.replace(/^C:/, 'c:') }));

  const baslaticiDir = 'C:\\Users\\kullanici2\\AppData\\Local\\Programs\\Bridg3';
  const winOrtam = ({ argv = ['C:\\electron.exe', baslaticiDir], yukle = null } = {}) => {
    const app = new EventEmitter(); const cagrilar = [];
    app.relaunch = o => cagrilar.push(['relaunch', o.args]); app.exit = k => cagrilar.push(['exit', k]); app.hasSingleInstanceLock = () => true;
    const proc = Object.assign(new EventEmitter(), { platform: 'win32', argv, pid: 200, kill: () => { const h = new Error('ESRCH'); h.code = 'ESRCH'; throw h; } });
    const yuklenen = [], gunluk = [];
    const r = baslat({ electron: { app }, fs: sahteFs, proc, osMod: { homedir: () => ev }, simdi: () => 5000,
      zamanlayici: { kur: () => ({}), kaldir: () => {} }, gunluk: (...a) => gunluk.push(a.join(' ')),
      yukle: yukle || (p => yuklenen.push(p)) });
    return { r, cagrilar, yuklenen, gunluk };
  };

  // 1) Normal açılış: os.homedir + path.win32 ile varsayılan KAYNAK ve durumDizini çözülür.
  const n = winOrtam();
  assert.equal(n.r.mod, 'normal');
  assert.equal(n.r.ana, 'C:\\Users\\kullanici2\\cihaz-koprusu\\masaustu\\ana\\ana.js');
  assert.equal(n.r.gunlukYolu, 'C:\\Users\\kullanici2\\cihaz-koprusu-yedek\\masaustu-calisma.log');
  assert.equal(JSON.parse(sahteFs.readFileSync(`${y.durumDizini}\\acilis-isareti.json`)).saglam, false);

  // 2) Çökme (\r\n yığın iziyle): relaunch argümanlarında Windows başlatıcı klasörü korunur ve --saglam-ana eklenir.
  sahteFs.unlinkSync(`${y.durumDizini}\\acilis-isareti.json`);
  const coken = winOrtam({ yukle: () => { const h = new Error('win patladi'); h.stack = 'Error: win patladi\r\n    at ana.js:1:1'; throw h; } });
  assert.equal(coken.r.mod, 'yeniden-aciliyor');
  assert.deepEqual(coken.cagrilar, [['relaunch', [baslaticiDir, BAYRAK]], ['exit', 0]]);

  // 3) --saglam-ana ile açılış: sağlam kopyadan yükler.
  const s = winOrtam({ argv: ['C:\\electron.exe', baslaticiDir, BAYRAK] });
  assert.equal(s.r.mod, 'saglam');
  assert.deepEqual(s.yuklenen, ['c:\\Users\\kullanici2\\.cihaz-koprusu-masaustu\\saglam\\abc1234\\masaustu\\ana\\ana.js']);

  // 4) Güvenlik: saglam kökü dışına çıkan Windows yolu (.. ya da başka klasör) reddedilir.
  sahteFs.writeFileSync(`${y.saglamDizini}\\son.json`, JSON.stringify({ commit: 'x', dizin: 'C:\\Users\\kullanici2\\.cihaz-koprusu-masaustu\\saglam\\..\\dis' }));
  sahteFs.writeFileSync('C:\\Users\\kullanici2\\.cihaz-koprusu-masaustu\\dis\\masaustu\\ana\\ana.js', '// dis');
  const dis = winOrtam({ argv: ['C:\\electron.exe', baslaticiDir, BAYRAK] });
  assert.equal(dis.r.mod, 'normal');
});

test('kur-bridg3-mac.sh ve kur-bridg3.ps1: başlatıcıyı pakete kopyalar, index.js onu çağırır; deneme ortamı değişkenleri (BRIDG3_DUMAN) temizlenir', () => {
  const sh = fs.readFileSync(path.join(__dirname, '..', '..', 'kur-bridg3-mac.sh'), 'utf8');
  assert.match(sh, /cp "\$DEPO\/masaustu\/baslatici\/baslatici\.js" "\$PAKET\/Contents\/Resources\/app\/baslatici\.js"/);
  assert.match(sh, /require\('\.\/baslatici'\)\.baslat\(\{ electron: require\('electron'\), kaynak: KAYNAK, durumDizini: path\.join\(ev, '\.cihaz-koprusu-masaustu'\) \}\)/);
  assert.match(sh, /'BRIDG3_DUMAN', 'BRIDG3_DUMAN_BEKLENEN'/);
  assert.doesNotMatch(sh, /^require\(path\.join\(KAYNAK, 'ana', 'ana\.js'\)\);/m, 'doğrudan ana.js yüklemesi kalmamalı');

  const ps1 = fs.readFileSync(path.join(__dirname, '..', '..', 'kur-bridg3.ps1'), 'utf8');
  assert.match(ps1, /baslatici\\baslatici\.js/);
  assert.match(ps1, /Copy-Item -Force \$baslaticiKaynak \$baslaticiHedef/);
  assert.match(ps1, /path\.join\(ev, 'cihaz-koprusu', 'masaustu'\)/);
  assert.match(ps1, /path\.join\(ev, 'cihaz-koprusu-yedek', 'masaustu-calisma\.log'\)/);
  assert.match(ps1, /require\('\.\/baslatici'\)\.baslat\(\{ electron: require\('electron'\), kaynak: KAYNAK, durumDizini: path\.join\(ev, '\.cihaz-koprusu-masaustu'\) \}\)/);
  assert.match(ps1, /'BRIDG3_DUMAN', 'BRIDG3_DUMAN_BEKLENEN'/);
  assert.match(ps1, /k\.Run """\$electron"" ""\$hedef""\$argumanlar"/);
});

