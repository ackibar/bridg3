// Mac kurulum paketi (paket/agac.js, ana/saglam.js paketKopyasi, baslatici saglamAl): paket ağacı depo düzeniyle içeri gömülür,
// test/deneme dosyaları girmez; sigorta paketli kipte de çalışır (kopya node_modules ile, ad paket.json'daki commit). Dmg üretilmez, uygulama açılmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { agacKur, commitAl, GIRDILER } = require('../paket/agac');
const saglam = require('../ana/saglam');
const { baslat } = require('../baslatici/baslatici');

const izler = [];
const gecici = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-paket-test-')); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); }); // yalnız bu testin kendi geçici dizinleri
const yaz = (yol, icerik = '') => { fs.mkdirSync(path.dirname(yol), { recursive: true }); fs.writeFileSync(yol, icerik); };

// Küçük sahte depo: agac.js'in beklediği tüm girdiler, test dosyaları ve node_modules.
function sahteDepo() {
  const d = gecici();
  yaz(path.join(d, 'masaustu', 'package.json'), '{"name":"x","version":"1.2.3"}');
  yaz(path.join(d, 'masaustu', 'ana', 'ana.js'), '// ana'); yaz(path.join(d, 'masaustu', 'ana', 'saglam.js'), '// saglam');
  yaz(path.join(d, 'masaustu', 'arayuz', 'index.html'), '<html>'); yaz(path.join(d, 'masaustu', 'arayuz', 'x.test.js'), 'test');
  yaz(path.join(d, 'ortak', 'dil.js'), '//'); yaz(path.join(d, 'ortak', 'dil.test.mjs'), 'test');
  yaz(path.join(d, 'mcp', 'istemci.js'), '//'); yaz(path.join(d, 'yerel', 'kopru.js'), '//'); yaz(path.join(d, 'yerel', 'a.test.js'), 'test');
  yaz(path.join(d, 'yerel', 'fixtures', 'f.json'), '{}'); yaz(path.join(d, 'sunucu', 'public', 'p.js'), '//'); for (const g of ['src/index.js', 'src/x.test.js', 'sema.sql', 'package.json']) yaz(path.join(d, 'sunucu', g), '//'); yaz(path.join(d, 'simge', 'bridg3-1024.png'), 'png');
  yaz(path.join(d, 'mac-sunucu', 'sunucu.mjs'), '//'); yaz(path.join(d, 'mac-sunucu', 'node_modules', 'x', 'i.js'), '//');
  for (const p of ['ws/package.json', 'ws/LICENSE', 'ws/index.js', 'ws/wrapper.mjs', 'ws/browser.js', 'ws/lib/websocket.js']) yaz(path.join(d, 'mac-sunucu', 'node_modules', p), 'x');
  const m = path.join(d, 'masaustu', 'node_modules');
  for (const [ad, p] of [['node-pty', 'package.json'], ['node-pty', 'lib/index.js'], ['node-pty', 'lib/index.js.map'], ['node-pty', 'prebuilds/darwin-arm64/pty.node'], ['node-pty', 'prebuilds/darwin-x64/pty.node'], ['node-pty', 'prebuilds/win32-x64/pty.node'],
    ['node-pty', 'LICENSE'], ['@xterm/xterm', 'package.json'], ['@xterm/xterm', 'LICENSE'], ['@xterm/xterm', 'lib/xterm.js'], ['@xterm/xterm', 'css/xterm.css'], ['@xterm/addon-fit', 'package.json'], ['@xterm/addon-fit', 'LICENSE'], ['@xterm/addon-fit', 'lib/f.js'],
    ['electron', 'package.json']]) yaz(path.join(m, ad, p), 'x');
  return d;
}

test('agacKur: depo düzeni gömülür; test/fixture/node_modules dışarıda; yalnız Mac ön derlemeleri; paket.json yazılır', () => {
  const depo = sahteDepo(), hedef = path.join(gecici(), 'app');
  const b = agacKur({ depo, hedef, simdi: () => 1700000000000, commit: 'abc1234def56', mimari: 'arm64' });
  assert.deepEqual(b, { surum: '1.2.3', commit: 'abc1234def56', zaman: 1700000000000, mimari: 'arm64' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(hedef, 'paket.json'), 'utf8')), b);
  for (const g of ['masaustu/ana/ana.js', 'masaustu/arayuz/index.html', 'masaustu/package.json', 'ortak/dil.js', 'mcp/istemci.js', 'yerel/kopru.js', 'sunucu/public/p.js', 'sunucu/src/index.js', 'sunucu/sema.sql', 'sunucu/package.json', 'simge/bridg3-1024.png', 'mac-sunucu/sunucu.mjs',
    'masaustu/node_modules/node-pty/lib/index.js', 'masaustu/node_modules/node-pty/prebuilds/darwin-arm64/pty.node', 'masaustu/node_modules/node-pty/prebuilds/darwin-x64/pty.node',
    'masaustu/node_modules/@xterm/xterm/css/xterm.css', 'masaustu/node_modules/@xterm/addon-fit/lib/f.js', 'mac-sunucu/node_modules/ws/wrapper.mjs', 'mac-sunucu/node_modules/ws/lib/websocket.js']) assert.ok(fs.existsSync(path.join(hedef, g)), `eksik: ${g}`);
  for (const g of ['masaustu/arayuz/x.test.js', 'ortak/dil.test.mjs', 'yerel/a.test.js', 'yerel/fixtures', 'mac-sunucu/node_modules/x', 'sunucu/src/x.test.js', 'masaustu/node_modules/node-pty/prebuilds/win32-x64', 'masaustu/node_modules/node-pty/lib/index.js.map',
    'masaustu/node_modules/electron']) assert.ok(!fs.existsSync(path.join(hedef, g)), `fazla: ${g}`);
  assert.equal(GIRDILER.length, 12);
});

test('agacKur: dolu hedefe yazmaz; eksik girdi ve eksik bağımlılık açık hata verir', () => {
  const depo = sahteDepo(), dolu = gecici();
  yaz(path.join(dolu, 'x'), '1');
  assert.throws(() => agacKur({ depo, hedef: dolu }), /boş değil/);
  assert.throws(() => agacKur({ depo }), /hedef dizin gerekli/);
  fs.rmSync(path.join(depo, 'yerel'), { recursive: true });
  assert.throws(() => agacKur({ depo, hedef: path.join(gecici(), 'a'), commit: null }), /paketlenecek yok: yerel/);
  const depo2 = sahteDepo();
  fs.rmSync(path.join(depo2, 'masaustu', 'node_modules', 'node-pty', 'prebuilds', 'darwin-arm64'), { recursive: true });
  assert.throws(() => agacKur({ depo: depo2, hedef: path.join(gecici(), 'a'), commit: null }), /bağımlılık eksik: node-pty\/prebuilds\/darwin-arm64/);
  // Yerel sunucunun ws bağımlılığı yoksa paket kurulmaz (eskiden sessizce eksik kalıyor, sunucu açılmıyordu).
  const depo3 = sahteDepo();
  fs.rmSync(path.join(depo3, 'mac-sunucu', 'node_modules', 'ws'), { recursive: true });
  assert.throws(() => agacKur({ depo: depo3, hedef: path.join(gecici(), 'a'), commit: null }), /bağımlılık eksik: ws\/package.json/);
});

test('commitAl: git yoksa null; değişiklik varsa -kirli eki', () => {
  const cagrilar = [];
  const sahte = (kirli) => (k, a) => { cagrilar.push(a); return a.includes('rev-parse') ? 'abc1234def56\n' : kirli; };
  assert.equal(commitAl('/d', sahte('')), 'abc1234def56');
  assert.equal(commitAl('/d', sahte(' M yerel/x.js\n')), 'abc1234def56-kirli');
  assert.equal(commitAl('/d', () => { throw new Error('git yok'); }), null);
  assert.ok(cagrilar.some(a => a.includes('status') && GIRDILER.every(g => a.includes(g))));
});

// Paketli ağaç gibi: saglam.js ve paket.json'lu küçük depo (kopyaya girecek tüm yollar var).
function paketliAgac(commit = 'abc1234def56') {
  const d = gecici();
  for (const g of ['masaustu/ana/ana.js', 'masaustu/arayuz/index.html', 'masaustu/package.json', 'ortak/a.js', 'mcp/b.js', 'yerel/c.js', 'sunucu/public/d.js', 'simge/e.png']) yaz(path.join(d, g), g);
  yaz(path.join(d, 'masaustu', 'node_modules', 'node-pty', 'lib', 'index.js'), 'pty');
  yaz(path.join(d, 'paket.json'), JSON.stringify({ surum: '1.2.3', commit, zaman: 1700000000000, mimari: 'arm64' }));
  return d;
}

test('paketKopyasi: kopya paket.json commit adıyla alınır; node_modules bağ değil gerçek kopya; paket.json dahil; son.json yazılır', () => {
  const depo = paketliAgac(), kok = path.join(gecici(), 'saglam');
  const k = saglam.paketKopyasi({ depo, kok, simdi: () => 5 });
  assert.equal(k.commit, 'abc1234def56');
  const nm = path.join(k.hedef, 'masaustu', 'node_modules');
  assert.equal(fs.lstatSync(nm).isSymbolicLink(), false);
  assert.equal(fs.readFileSync(path.join(nm, 'node-pty', 'lib', 'index.js'), 'utf8'), 'pty');
  assert.ok(fs.existsSync(path.join(k.hedef, 'paket.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8')).commit, 'abc1234def56');
  assert.equal(saglam.sonSaglam({ kok }).commit, 'abc1234def56');
});

test('paketKopyasi: aynı sürümün sonraki açılışı kopyayı yeniden yazmaz (yalnız son.json); yeni sürüm yeni kopya, en çok 3 tutulur', () => {
  const kok = path.join(gecici(), 'saglam');
  const a = paketliAgac('aaaaaaa1111');
  const k1 = saglam.paketKopyasi({ depo: a, kok, simdi: () => 10 });
  const iz = path.join(k1.hedef, 'iz'); fs.writeFileSync(iz, '1');
  const k2 = saglam.paketKopyasi({ depo: a, kok, simdi: () => 20 });
  assert.equal(k2.atlandi, true);
  assert.ok(fs.existsSync(iz), 'kopya yeniden yazılmadı');
  for (const [i, c] of ['bbbbbbb2222', 'ccccccc3333', 'ddddddd4444'].entries()) saglam.paketKopyasi({ depo: paketliAgac(c), kok, simdi: () => 30 + i });
  const l = saglam.liste({ kok });
  assert.equal(l.length, 3);
  assert.equal(l[0].commit, 'ddddddd4444');
  assert.equal(JSON.parse(fs.readFileSync(path.join(kok, 'son.json'), 'utf8')).commit, 'ddddddd4444');
});

test('paketKopyasi: paket.json commit yoksa derleme zamanından ad (zaman-<ms>) verilir', () => {
  const depo = paketliAgac(null), kok = path.join(gecici(), 'saglam');
  assert.equal(saglam.paketKopyasi({ depo, kok }).commit, 'zaman-1700000000000');
});

test('kaynak (paketsiz) kopyaAl hâlâ node_modules bağı koyar ve paket.json aramaz', () => {
  const depo = paketliAgac(), kok = path.join(gecici(), 'saglam');
  fs.rmSync(path.join(depo, 'paket.json'));
  const k = saglam.kopyaAl({ depo, kok, commit: 'abc1234def56' });
  assert.equal(fs.lstatSync(path.join(k.hedef, 'masaustu', 'node_modules')).isSymbolicLink(), true);
  assert.equal(fs.existsSync(path.join(k.hedef, 'paket.json')), false);
});

// Başlatıcı: paketli giriş saglamAl verir; yalnız normal açılışta, 20 sn dolunca çağrılır.
function baslatOrtami({ saglamVar = false, argv = ['/app/Bridg3'] } = {}) {
  const kaynak = gecici(), durumDizini = gecici();
  yaz(path.join(kaynak, 'ana', 'ana.js'), '// ana');
  const sag = path.join(durumDizini, 'saglam', 'abc1234');
  if (saglamVar) { yaz(path.join(sag, 'masaustu', 'ana', 'ana.js'), '// s'); yaz(path.join(durumDizini, 'saglam', 'son.json'), JSON.stringify({ commit: 'abc1234', dizin: sag, zaman: 1 })); }
  const app = new EventEmitter(); app.relaunch = () => {}; app.exit = () => {}; app.hasSingleInstanceLock = () => true;
  const proc = Object.assign(new EventEmitter(), { argv, pid: 7, kill: () => { const h = new Error('ESRCH'); h.code = 'ESRCH'; throw h; } });
  const zamanlar = [];
  const zamanlayici = { kur: (fn, ms) => { const z = { fn, ms }; zamanlar.push(z); return z; }, kaldir: () => {} };
  const gunluk = [];
  return { o: { electron: { app }, proc, kaynak, durumDizini, simdi: () => 1_000_000, zamanlayici, gunluk: (...a) => gunluk.push(a.join(' ')), yukle: () => {} }, zamanlar, gunluk };
}

test('baslatici saglamAl: normal açılışta 20 sn dolunca bir kez çağrılır; hatası uygulamayı düşürmez, günlüğe yazılır', () => {
  const e = baslatOrtami();
  let n = 0;
  baslat({ ...e.o, saglamAl: () => { n++; } });
  assert.equal(n, 0, '20 sn dolmadan alınmaz');
  e.zamanlar[0].fn();
  assert.equal(n, 1);
  const f = baslatOrtami();
  baslat({ ...f.o, saglamAl: () => { throw new Error('disk dolu'); } });
  assert.doesNotThrow(() => f.zamanlar[0].fn());
  assert.match(f.gunluk.join('\n'), /saglam kopya alinamadi: disk dolu/);
});

test('baslatici saglamAl: sağlam kopyayla açılmış oturumda ve saglamAl verilmemişse çağrılmaz', () => {
  const e = baslatOrtami({ saglamVar: true, argv: ['/app/Bridg3', '--saglam-ana'] });
  let n = 0;
  baslat({ ...e.o, saglamAl: () => { n++; } });
  e.zamanlar[0].fn();
  assert.equal(n, 0);
  const f = baslatOrtami();
  baslat(f.o);
  assert.doesNotThrow(() => f.zamanlar[0].fn());
});

test('electron-x64-al: SHASUMS256 satırından özet bulunur', () => {
  const { ozetBul } = require('../paket/electron-x64-al');
  const o = 'a'.repeat(64);
  assert.equal(ozetBul(`${'b'.repeat(64)} *electron-v1.0.0-darwin-arm64.zip\n${o} *electron-v1.0.0-darwin-x64.zip\n`, 'electron-v1.0.0-darwin-x64.zip'), o);
  assert.equal(ozetBul('', 'x.zip'), null);
});

test('electron-x64-al: özet tutmazsa reddeder, tutarsa önbelleğe açar', async () => {
  const { al } = require('../paket/electron-x64-al');
  const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
  const onb = fs.mkdtempSync(path.join(os.tmpdir(), 'x64-onb-'));
  const govde = Buffer.from('zip-icerigi');
  const ozet = crypto.createHash('sha256').update(govde).digest('hex');
  const mk = o => async url => ({ ok: true, status: 200, arrayBuffer: async () => (url.endsWith('SHASUMS256.txt') ? Buffer.from(`${o} *electron-v9.9.9-darwin-x64.zip\n`) : govde) });
  await assert.rejects(al({ surum: '9.9.9', onbellek: onb, fetch: mk('0'.repeat(64)), gunluk() {}, ac() {} }), /ozeti tutmadi/);
  const y = await al({ surum: '9.9.9', onbellek: onb, fetch: mk(ozet), gunluk() {}, ac: (z, h) => fs.mkdirSync(path.join(h, 'Electron.app')) });
  assert.ok(y.endsWith('electron-v9.9.9-darwin-x64/Electron.app') && fs.existsSync(y));
  await assert.rejects(al({ surum: 'x', onbellek: onb }), /gecersiz/);
});
