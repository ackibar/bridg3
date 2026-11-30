require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Windows x64 kendi kurulumu paketi (paket/paket-win.sh) ve Windows yol düzeltmeleri. Ağ yok (sahte fetch), Windows makinesi yok,
// gerçek ayar/Drive'a yazılmaz: her şey geçici dizinde. Bizim kurulumun (paket.json yok) değerleri bugünküyle aynı kalır.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const izler = [];
const gecici = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-win-test-')); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); });
const yaz = (yol, icerik = '') => { fs.mkdirSync(path.dirname(yol), { recursive: true }); fs.writeFileSync(yol, icerik); };

// --- ortak/kimlik.cjs ---
const kimlik = require('../../ortak/kimlik.cjs');

test('kimlik: Windows servis betiği adı bizimde aynı, kendi paketinde ayrı', () => {
  assert.equal(kimlik.BIZIM_PAKET.winServisAdi, 'kopru-servis.vbs');
  assert.equal(kimlik.KENDI_PAKET.winServisAdi, 'bridg3-kopru-servis.vbs');
  assert.equal(kimlik.paketKimligi().winServisAdi, 'kopru-servis.vbs');
});

test('kimlik: bizim istasyon adresleri ayrı dosyadan; dosya yoksa boş', () => {
  const a = kimlik.bizimAdresleri();
  assert.match(a.yayin, /^https:\/\//);
  assert.match(a.tezgah, /^https:\/\//);
  assert.deepEqual({ ...kimlik.BIZIM_VERI.istasyonAdresleri }, { ...a });
  assert.deepEqual({ ...kimlik.bizimAdresleri(() => { throw new Error('yok'); }) }, { yayin: '', tezgah: '' });
  assert.deepEqual({ ...kimlik.bizimAdresleri(() => ({ istasyonAdresleri: { yayin: 3 } })) }, { yayin: '', tezgah: '' });
});

test('kimlik: bizim yerel model adı ayrı dosyadan; kendi paketinde (dosya yok) boş, yerel işçi zinciri ve sunucu modeli boş kalır', () => {
  const m = kimlik.bizimYerelModel();
  assert.ok(m.id && m.ad && m.kart, 'bizim kurulumda dolu');
  const arka = require('../../yerel/opencode-arka');
  assert.deepEqual(arka.VARSAYILAN_MODELLER_YEREL, [`yerel/${m.id}`], 'bizim zincir aynı');
  assert.ok(arka.YEREL_PROVIDER.yerel.models[m.id]);
  assert.ok(m.sunucu.arg.includes(m.id), 'sunucu tarifi model kimliğini taşır');
  assert.deepEqual({ ...kimlik.bizimYerelModel(() => { throw new Error('yok'); }) }, { id: '', ad: '', kart: '', baglam: 0, cikti: 0, sunucu: null });
});

test('kimlik chromeAraciAcikMi: Windows\'ta anahtar dosyası, Mac\'te soket aranır', () => {
  const ev = gecici();
  const depo = gecici();
  fs.writeFileSync(path.join(depo, 'paket.json'), JSON.stringify({ tur: 'kendi' }));
  const sor = (platform, dosya) => kimlik.chromeAraciAcikMi({}, { ev, depo, fsMod: fs, platform, varMi: f => f.endsWith(path.join('chrome', dosya)) });
  assert.equal(sor('win32', 'anahtar'), false); // bizim araç açık: kendi paketi başlatmaz
  assert.equal(sor('win32', 'arac.sock'), true); // Windows'ta soket dosyasına bakılmaz
  assert.equal(sor('darwin', 'arac.sock'), false);
  assert.equal(sor('darwin', 'anahtar'), true);
});

// --- yerel/kopru.js ---
const kopru = require('../../yerel/kopru');

test('kopru winSurecKosulu: bizim kurulumda bugünkü joker koşul birebir', () => {
  const k = kopru.winSurecKosulu(false);
  assert.equal(k.node, "$_.CommandLine -like '*yerel?servis.js*'");
  assert.equal(k.hepsi, "$_.CommandLine -like '*kopru-servis.vbs*' -or $_.CommandLine -like '*yerel?servis.js*'");
});

test('kopru winSurecKosulu: kendi paketinde yalnız kendi tam yolları, tek tırnak kaçırılır', () => {
  const k = kopru.winSurecKosulu(true, "C:\\Users\\O'Neil\\Bridg3\\resources\\app\\yerel\\servis.js", 'bridg3-kopru-servis.vbs');
  assert.equal(k.node, "$_.CommandLine -and $_.CommandLine.Contains('C:\\Users\\O''Neil\\Bridg3\\resources\\app\\yerel\\servis.js')");
  assert.match(k.hepsi, /Contains\('bridg3-kopru-servis\.vbs'\) -or/);
  assert.doesNotMatch(k.hepsi, /\*kopru-servis/);
});

test('kopru winKomutSec: .exe önce, sonra .cmd; uzantısız npm betiği alınmaz', () => {
  assert.equal(kopru.winKomutSec('C:\\npm\\claude\r\nC:\\npm\\claude.cmd\r\n'), 'C:\\npm\\claude.cmd');
  assert.equal(kopru.winKomutSec('C:\\npm\\claude.cmd\r\nC:\\u\\.local\\bin\\claude.exe\r\n'), 'C:\\u\\.local\\bin\\claude.exe');
  assert.equal(kopru.winKomutSec('C:\\npm\\claude\r\n'), null);
  assert.equal(kopru.winKomutSec(''), null);
});

// --- masaustu/ana/kurulum.js ---
const kurulum = require('../ana/kurulum');

test('kurulum winKomutSec ve claudeBul: Windows\'ta npm claude.cmd adaydır', () => {
  assert.equal(kurulum.winKomutSec('C:\\a\\claude\nC:\\a\\claude.cmd'), 'C:\\a\\claude.cmd');
  assert.equal(kurulum.winKomutSec('C:\\a\\claude'), '');
  const cmd = 'C:\\Users\\x\\AppData\\Roaming\\npm\\claude.cmd';
  const y = kurulum.claudeBul({ platform: 'win32', ev: 'C:\\Users\\x', env: { APPDATA: 'C:\\Users\\x\\AppData\\Roaming' }, varMi: f => f === cmd, kabuk: () => '' });
  assert.equal(y, cmd);
});

test('kurulum komutHazirla: Mac\'te ve .exe\'de dokunmaz', () => {
  assert.deepEqual(kurulum.komutHazirla('/usr/local/bin/claude', ['a'], { platform: 'darwin' }), { komut: '/usr/local/bin/claude', arglar: ['a'], secenek: {} });
  assert.deepEqual(kurulum.komutHazirla('C:\\c\\claude.exe', ['a'], { platform: 'win32' }), { komut: 'C:\\c\\claude.exe', arglar: ['a'], secenek: {} });
});

test('kurulum komutHazirla: claude.cmd yanında cli.js varsa node ile çalışır', () => {
  const cli = 'C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js';
  const h = kurulum.komutHazirla('C:\\npm\\claude.cmd', ['mcp', 'add-json', '{"a":"b c"}'], { platform: 'win32', node: 'C:\\node\\node.exe', varMi: f => f === cli });
  assert.deepEqual(h, { komut: 'C:\\node\\node.exe', arglar: [cli, 'mcp', 'add-json', '{"a":"b c"}'], secenek: {} });
});

test('kurulum komutHazirla: cli.js yoksa cmd.exe /d /s /c, JSON tırnakları ve özel karakterler kaçırılır', () => {
  const h = kurulum.komutHazirla('C:\\Program Files\\npm\\claude.cmd', ['mcp', 'add-json', '{"a":"x & y"}'], { platform: 'win32', node: 'n', varMi: () => false, comspec: 'C:\\Windows\\system32\\cmd.exe' });
  assert.equal(h.komut, 'C:\\Windows\\system32\\cmd.exe');
  assert.deepEqual(h.arglar.slice(0, 3), ['/d', '/s', '/c']);
  assert.equal(h.secenek.windowsVerbatimArguments, true);
  const satir = h.arglar[3];
  assert.ok(satir.startsWith('"C:\\Program^ Files\\npm\\claude.cmd '));
  assert.ok(satir.endsWith('"'));
  assert.doesNotMatch(satir.replace(/\^\^\^[&"]/g, ''), /[^^]&/); // & hep kaçırılmış
  assert.equal(kurulum.winArguman('a"b', false), '^"a\\^"b^"');
  assert.equal(kurulum.winArguman('x\\', false), '^"x\\\\^"');
  assert.equal(kurulum.winArguman('a b', true), '^^^"a^^^ b^^^"');
});

test('kurulum kurVeKaydet: Windows claude.cmd kabuksuz ve cli.js ile çağrılır; Mac\'te eskisi gibi', async () => {
  const cagri = [];
  const { EventEmitter } = require('events');
  const calistirici = (komut, arglar, sec) => {
    cagri.push({ komut, arglar, sec });
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    setImmediate(() => c.emit('close', 0));
    return c;
  };
  const cli = 'C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js';
  const r = await kurulum.kurVeKaydet({ depo: 'C:\\b', dizin: 'C:\\b', claude: 'C:\\npm\\claude.cmd', node: 'C:\\node\\node.exe', calistirici, platform: 'win32', varMi: f => f === cli });
  assert.equal(r.tamam, true);
  const mcp = cagri.filter(c => c.arglar.includes('mcp'));
  assert.equal(mcp.length, 2);
  for (const c of mcp) { assert.equal(c.komut, 'C:\\node\\node.exe'); assert.equal(c.arglar[0], cli); assert.equal(c.sec.shell, false); }
  assert.doesNotThrow(() => JSON.parse(mcp[1].arglar.at(-1)));
  cagri.length = 0;
  await kurulum.kurVeKaydet({ depo: '/b', dizin: '/b', claude: '/usr/local/bin/claude', node: '/usr/local/bin/node', calistirici, platform: 'darwin' });
  const mac = cagri.filter(c => c.arglar.includes('mcp'));
  assert.equal(mac[1].komut, '/usr/local/bin/claude');
  assert.equal(mac[1].sec.shell, false);
  assert.equal(mac[1].sec.windowsVerbatimArguments, undefined);
});

// --- masaustu/ana/ilk-kurulum.js ---
const ilk = require('../ana/ilk-kurulum');

test('ilk-kurulum konumUygun: zip içinden (Temp) çalışan Windows uygulaması reddedilir', () => {
  assert.equal(ilk.konumUygun('C:\\Users\\x\\AppData\\Local\\Temp\\Temp1_Bridg3-0.1.0-kendi-win-x64.zip\\Bridg3\\Bridg3.exe'), false);
  assert.equal(ilk.konumUygun('D:\\Temp2_paket.zip\\Bridg3\\Bridg3.exe'), false);
  assert.equal(ilk.konumUygun('C:\\Windows\\Temp\\Bridg3\\Bridg3.exe'), false);
  assert.equal(ilk.konumUygun('C:\\Users\\x\\Documents\\Bridg3\\Bridg3.exe'), true);
  assert.equal(ilk.konumKodu('win32'), 'konum_win');
  assert.equal(ilk.konumKodu('darwin'), 'konum');
});

test('ilk-kurulum calistir: uygunsuz konumda Windows hata kodu konum_win', async () => {
  const satirlar = [];
  const r = await ilk.calistir({ appYolu: 'C:\\Users\\x\\AppData\\Local\\Temp\\Temp1_a.zip\\Bridg3\\Bridg3.exe', platform: 'win32', satir: (m, t) => satirlar.push([m, t]) });
  assert.equal(r.hata, 'konum_win');
  assert.deepEqual(satirlar, [['konum_win', 'hata']]);
});

test('sözlük: konum_win iki dilde de var', () => {
  for (const dil of ['tr', 'en']) {
    const s = fs.readFileSync(path.join(__dirname, '..', '..', 'ortak', 'dil', `${dil}.js`), 'utf8');
    assert.match(s, /masaustu\.ilk\.hata\.konum_win/);
  }
});

// --- masaustu/ana/drive.js ---
const drive = require('../ana/drive');

test('drive windowsAdaylari: ev dizinindeki My Drive ve Google Drive da aday', () => {
  const ev = 'C:\\Users\\x';
  const var1 = new Set([path.win32.join(ev, 'My Drive')]);
  const fsx = { statSync: f => { if (!var1.has(f)) throw new Error('yok'); return { isDirectory: () => true }; }, readdirSync: () => { throw new Error('yok'); } };
  const a = drive.windowsAdaylari('', { fsx, harfler: '', ev });
  assert.ok(a.includes(path.win32.join(ev, 'My Drive')));
  assert.deepEqual(drive.windowsAdaylari('', { fsx, harfler: '' }), []);
});

test('drive googleKokuBulAsync: Windows\'ta kayıt defteri/harf/ev taraması, Mac\'te eşzamanlı yol', async () => {
  const ev = 'C:\\Users\\x';
  const hedef = 'G:\\My Drive';
  const fsx = { statSync: f => { if (f !== hedef) throw new Error('yok'); return { isDirectory: () => true }; }, readdirSync: () => { throw new Error('yok'); } };
  const y = await drive.googleKokuBulAsync({ ev, fsx, platform: 'win32', kayit: async () => '' });
  assert.equal(y, hedef);
  const yok = await drive.googleKokuBulAsync({ ev, fsx: { statSync: () => { throw new Error('yok'); }, readdirSync: () => [] }, platform: 'win32', kayit: async () => '' });
  assert.equal(yok, null);
  const mac = gecici();
  assert.equal(await drive.googleKokuBulAsync({ ev: mac, platform: 'darwin' }), drive.googleKokuBul({ ev: mac, platform: 'darwin' }));
});

// --- masaustu/ana/tunel.js ---
const tunel = require('../ana/tunel');

test('tunel ikiliBul: Windows paketinde resources\\bin\\cloudflared.exe bulunur; Mac adı değişmez', () => {
  const kaynak = gecici();
  const kul = gecici();
  assert.equal(tunel.ikiliBul({ kaynakDizini: kaynak, ikiliDizini: kul, platform: 'win32', arch: 'x64' }), null);
  yaz(path.join(kaynak, 'bin', 'cloudflared.exe'), 'x');
  assert.equal(tunel.ikiliBul({ kaynakDizini: kaynak, ikiliDizini: kul, platform: 'win32', arch: 'x64' }), path.join(kaynak, 'bin', 'cloudflared.exe'));
  assert.equal(tunel.ikiliBul({ kaynakDizini: kaynak, ikiliDizini: kul, platform: 'darwin', arch: 'arm64' }), null);
});

// --- paket/electron-x64-al.js (win32) ---
const electronAl = require('../paket/electron-x64-al');

test('electron-al win32: iki özet kaynağı da tutmalı; electron.exe olan klasörü döndürür', async () => {
  const onb = gecici();
  const govde = Buffer.from('win-zip');
  const ozet = crypto.createHash('sha256').update(govde).digest('hex');
  const ad = 'electron-v9.9.9-win32-x64.zip';
  assert.equal(electronAl.zipAdi('9.9.9', 'win32'), ad);
  assert.equal(electronAl.zipAdi('9.9.9'), 'electron-v9.9.9-darwin-x64.zip');
  const f = async url => ({ ok: true, status: 200, arrayBuffer: async () => (url.endsWith('SHASUMS256.txt') ? Buffer.from(`${ozet} *${ad}\n`) : govde) });
  const ac = (z, h) => fs.writeFileSync(path.join(h, 'electron.exe'), 'MZ');
  await assert.rejects(electronAl.al({ surum: '9.9.9', platform: 'win32', onbellek: onb, fetch: f, gunluk() {}, ac, ikinciOzet: () => null }), /checksums\.json icinde zip yok/);
  await assert.rejects(electronAl.al({ surum: '9.9.9', platform: 'win32', onbellek: onb, fetch: f, gunluk() {}, ac, ikinciOzet: () => 'f'.repeat(64) }), /farkli/);
  const y = await electronAl.al({ surum: '9.9.9', platform: 'win32', onbellek: onb, fetch: f, gunluk() {}, ac, ikinciOzet: () => ozet });
  assert.equal(y, path.join(onb, 'electron-v9.9.9-win32-x64'));
  assert.ok(fs.existsSync(path.join(y, 'electron.exe')));
  // ikinci çağrı önbellekten (fetch çağrılmaz)
  assert.equal(await electronAl.al({ surum: '9.9.9', platform: 'win32', onbellek: onb, fetch: () => { throw new Error('ag'); }, ikinciOzet: () => ozet }), y);
  await assert.rejects(electronAl.al({ surum: '9.9.9', platform: 'linux', onbellek: onb }), /desteklenmeyen/);
});

test('electron-al yerelOzet: kurulu electron checksums.json win32-x64 özetini verir', { skip: !(() => { try { return require.resolve('electron/package.json'); } catch { return ''; } })() && 'electron kurulu değil (npm install)' }, () => {
  const s = require('electron/package.json').version;
  assert.match(electronAl.yerelOzet(`electron-v${s}-win32-x64.zip`) || '', /^[0-9a-f]{64}$/);
  assert.equal(electronAl.yerelOzet('yok.zip'), null);
});

// --- paket/node-pty-al.js ---
const ptyAl = require('../paket/node-pty-al');

// Küçük ustar tar üreticisi (yalnız test için).
function tarYap(girdiler) {
  const parcalar = [];
  for (const [ad, veri, tur = '0'] of girdiler) {
    const b = Buffer.alloc(512);
    b.write(ad, 0, 100, 'utf8');
    b.write('0000644\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116);
    b.write(veri.length.toString(8).padStart(11, '0') + '\0', 124);
    b.write('00000000000\0', 136);
    b.write(tur, 156);
    b.write('ustar\0', 257); b.write('00', 263);
    b.write('        ', 148);
    let t = 0; for (const x of b) t += x;
    b.write(t.toString(8).padStart(6, '0') + '\0 ', 148);
    parcalar.push(b, veri, Buffer.alloc((512 - (veri.length % 512)) % 512));
  }
  parcalar.push(Buffer.alloc(1024));
  return Buffer.concat(parcalar);
}
const pax = yol => { const k = ` path=${yol}\n`; let n = k.length; n += String(n + 2).length; return Buffer.from(`${n}${k}`); };

test('node-pty-al kilitBilgisi: package-lock kaydı ve yalnız npm adresi', () => {
  const kilit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));
  const b = ptyAl.kilitBilgisi(kilit);
  assert.match(b.adres, /^https:\/\/registry\.npmjs\.org\/node-pty\//);
  assert.match(b.integrity, /^sha512-/);
  assert.throws(() => ptyAl.kilitBilgisi({ packages: {} }), /eksik/);
  assert.throws(() => ptyAl.kilitBilgisi({ packages: { 'node_modules/node-pty': { version: '1', resolved: 'https://kotu.example/x.tgz', integrity: 'sha512-x' } } }), /beklenmeyen/);
});

test('node-pty-al: özet tutmazsa reddeder; tutarsa yalnız win32-x64 (pdb hariç) önbelleğe açılır', async () => {
  const tar = tarYap([
    ['package/package.json', Buffer.from('{}')],
    ['package/prebuilds/darwin-arm64/pty.node', Buffer.from('mac')],
    ['package/prebuilds/win32-x64/pty.node', Buffer.from('MZpty')],
    ['package/prebuilds/win32-x64/conpty.node', Buffer.from('MZconpty')],
    ['package/prebuilds/win32-x64/pty.pdb', Buffer.from('pdb')],
    ['pax', pax('package/prebuilds/win32-x64/conpty/OpenConsole.exe'), 'x'],
    ['package/prebuilds/win32-x64/conpty/kisa', Buffer.from('MZopen')],
  ]);
  const tgz = zlib.gzipSync(tar);
  const integrity = `sha512-${crypto.createHash('sha512').update(tgz).digest('base64')}`;
  const kilit = { packages: { 'node_modules/node-pty': { version: '9.9.9', resolved: 'https://registry.npmjs.org/node-pty/-/node-pty-9.9.9.tgz', integrity } } };
  const f = async () => ({ ok: true, status: 200, arrayBuffer: async () => tgz });
  const onb = gecici();
  await assert.rejects(ptyAl.al({ kilit: { packages: { 'node_modules/node-pty': { ...kilit.packages['node_modules/node-pty'], integrity: `sha512-${Buffer.alloc(64).toString('base64')}` } } }, onbellek: onb, fetch: f, gunluk() {} }), /tutmadi/);
  const d = await ptyAl.al({ kilit, onbellek: onb, fetch: f, gunluk() {} });
  assert.equal(d, path.join(onb, 'node-pty-9.9.9-win32-x64'));
  assert.equal(fs.readFileSync(path.join(d, 'pty.node'), 'utf8'), 'MZpty');
  assert.equal(fs.readFileSync(path.join(d, 'conpty', 'OpenConsole.exe'), 'utf8'), 'MZopen');
  assert.equal(fs.existsSync(path.join(d, 'pty.pdb')), false);
  assert.equal(fs.existsSync(path.join(d, 'darwin-arm64')), false);
  assert.equal(await ptyAl.al({ kilit, onbellek: onb, fetch: () => { throw new Error('ag'); } }), d);
});

test('node-pty-al: win32-x64 ön derlemesi yoksa ya da ad güvensizse uydurmaz, hata verir', () => {
  assert.throws(() => ptyAl.onDerlemeleriAyikla(zlib.gzipSync(tarYap([['package/package.json', Buffer.from('{}')]]))), /on derlemesi yok/);
  assert.throws(() => ptyAl.onDerlemeleriAyikla(zlib.gzipSync(tarYap([['package/prebuilds/win32-x64/../../x', Buffer.from('k')]]))), /guvensiz/);
  assert.equal(ptyAl.integrityTutar(Buffer.from('a'), `sha512-${crypto.createHash('sha512').update('a').digest('base64')}`), true);
  assert.throws(() => ptyAl.integrityTutar(Buffer.from('a'), 'sha1-abc'), /sha512/);
});

// --- paket/agac.js (win32) ---
const { agacKur, KENDI_DISI, KENDI_YERINE } = require('../paket/agac');

function sahteDepo() {
  const d = gecici();
  yaz(path.join(d, 'masaustu', 'package.json'), '{"name":"x","version":"1.2.3"}');
  for (const g of ['masaustu/ana/a.js', 'masaustu/arayuz/i.html', 'ortak/kimlik.cjs', 'ortak/kimlik-bizim.json', 'mcp/m.js', 'yerel/k.js', 'sunucu/public/p.js', 'sunucu/src/index.js', 'sunucu/src/istasyon-adres.js', 'sunucu/sema.sql', 'sunucu/package.json', 'simge/s.png', 'mac-sunucu/s.mjs', 'masaustu/ana/oturum-kategori-sozluk.json']) yaz(path.join(d, g), '//');
  const m = path.join(d, 'masaustu', 'node_modules');
  for (const p of ['node-pty/package.json', 'node-pty/LICENSE', 'node-pty/lib/index.js', 'node-pty/prebuilds/darwin-arm64/pty.node', 'node-pty/prebuilds/darwin-x64/pty.node',
    '@xterm/xterm/package.json', '@xterm/xterm/LICENSE', '@xterm/xterm/lib/x.js', '@xterm/xterm/css/x.css', '@xterm/addon-fit/package.json', '@xterm/addon-fit/LICENSE', '@xterm/addon-fit/lib/f.js']) yaz(path.join(m, p), 'x');
  for (const p of ['ws/package.json', 'ws/LICENSE', 'ws/index.js', 'ws/wrapper.mjs', 'ws/browser.js', 'ws/lib/websocket.js']) yaz(path.join(d, 'mac-sunucu', 'node_modules', p), 'x');
  return d;
}

test('agac win32: Mac ön derlemeleri girmez, doğrulanmış win32-x64 girer (pdb yok), paket.json platform win32', () => {
  const depo = sahteDepo();
  const pty = gecici();
  for (const f of ['pty.node', 'conpty.node', 'pty.pdb', '.tamam', 'conpty/OpenConsole.exe']) yaz(path.join(pty, f), 'MZ');
  const hedef = path.join(gecici(), 'app');
  const b = agacKur({ depo, hedef, simdi: () => 1, commit: 'abc1234', mimari: 'x64', tur: 'kendi', platform: 'win32', pty });
  assert.deepEqual(b, { surum: '1.2.3', commit: 'abc1234', zaman: 1, mimari: 'x64', tur: 'kendi', platform: 'win32' });
  const pb = path.join(hedef, 'masaustu', 'node_modules', 'node-pty', 'prebuilds');
  assert.deepEqual(fs.readdirSync(pb), ['win32-x64']);
  assert.deepEqual(fs.readdirSync(path.join(pb, 'win32-x64')).sort(), ['conpty', 'conpty.node', 'pty.node']);
  for (const g of KENDI_DISI) {
    const yer = path.join(hedef, g);
    if (KENDI_YERINE[g] !== undefined) assert.equal(fs.readFileSync(yer, 'utf8'), KENDI_YERINE[g], g); // içe alınan dosya: yalın karşılığı yazılır
    else assert.equal(fs.existsSync(yer), false, g);
  }
  assert.ok(fs.existsSync(path.join(hedef, 'ortak', 'kimlik.cjs')));
});

test('agac win32: x64 dışı ya da ön derlemesiz reddedilir; Mac çağrısı platform yazmaz', () => {
  const depo = sahteDepo();
  assert.throws(() => agacKur({ depo, hedef: path.join(gecici(), 'a'), commit: null, mimari: 'arm64', tur: 'kendi', platform: 'win32', pty: gecici() }), /yalnız x64/);
  assert.throws(() => agacKur({ depo, hedef: path.join(gecici(), 'a'), commit: null, mimari: 'x64', tur: 'kendi', platform: 'win32', pty: gecici() }), /eksik/);
  assert.throws(() => agacKur({ depo, hedef: path.join(gecici(), 'a'), commit: null, platform: 'linux' }), /bilinmeyen platform/);
  const b = agacKur({ depo, hedef: path.join(gecici(), 'a'), simdi: () => 1, commit: null, mimari: 'arm64' });
  assert.equal(b.platform, undefined);
});

// --- paket/giris.js ---
test('giris: Windows dalı ; ayırıcı ve LOCALAPPDATA günlüğü kullanır, Mac dalı korunur', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'paket', 'giris.js'), 'utf8');
  assert.match(s, /process\.platform === 'win32'/);
  assert.match(s, /LOCALAPPDATA/);
  assert.match(s, /path\.delimiter/);
});

test('paket-win.sh: npm betiği, çıktı adı ve kurulum notu yerinde', () => {
  const pk = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pk.scripts['paket:kendi:win'], 'zsh paket/paket-win.sh');
  const s = fs.readFileSync(path.join(__dirname, '..', 'paket', 'paket-win.sh'), 'utf8');
  assert.match(s, /kendi-win-x64\.zip/);
  assert.match(s, /Bridg3\.exe/);
  assert.match(s, /resources\/bin\/cloudflared\.exe/);
  assert.doesNotMatch(s.split('\n').filter(l => !l.trim().startsWith('#')).join('\n'), /rm -rf/);
  const not = fs.readFileSync(path.join(__dirname, '..', 'paket', 'KURULUM-WINDOWS.md'), 'utf8');
  assert.match(not, /Yine de çalıştır/);
  assert.match(not, /QR/);
  for (const b of ['https://nodejs.org', 'https://git-scm.com/download/win', 'irm https://claude.ai/install.ps1 | iex']) assert.ok(not.includes(b), b);
});

test('paket-mac.sh kendi: KURULUM.md çıktıya kopyalanır; önkoşullar bağlantılı, iki mimari anlatılır', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'paket', 'paket-mac.sh'), 'utf8');
  assert.match(s, /cp "\$DEPO\/masaustu\/paket\/KURULUM\.md" "\$CIKTI\/KURULUM\.md"/);
  const not = fs.readFileSync(path.join(__dirname, '..', 'paket', 'KURULUM.md'), 'utf8');
  for (const b of ['https://nodejs.org', 'curl -fsSL https://claude.ai/install.sh | bash', 'arm64', 'x64']) assert.ok(not.includes(b), b);
  assert.doesNotMatch(not, /ornek|\/Users\/kullanici|workers\.dev/i);
});

test('kendi paketi: otomatik oturum arşivi varsayılan kapalı, bizim kurulumda açık kalır (ana.js VARSAYILAN)', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  const m = /^const VARSAYILAN = (\{[\s\S]*?\}); \/\/ otomatik devir/m.exec(s);
  assert.ok(m, 'VARSAYILAN bulunamadı');
  const os = require('os');
  const kur = tur => new Function('PAKET_KIMLIGI', 'os', `return ${m[1]};`)({ tur }, os);
  assert.equal(kur('kendi').oturumArsivAcik, false);
  assert.equal('oturumArsivAcik' in kur('bizim'), false);
});

test('kendi paketi: oturum özetleri (dış model) kapalı ve hazır SSH hedefi yok; bizim kurulum aynı kalır', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  const m = /^const VARSAYILAN = (\{[\s\S]*?\}); \/\/ otomatik devir/m.exec(s);
  const os = require('os');
  const kur = tur => new Function('PAKET_KIMLIGI', 'os', `return ${m[1]};`)({ tur }, os);
  assert.equal(kur('kendi').oturumDiziniAcik, false);
  assert.deepEqual(kur('kendi').ssh, []);
  const b = kur('bizim');
  assert.equal('oturumDiziniAcik' in b, false, 'bizimde dizin açık kalır (ayar yok = açık)');
  assert.deepEqual(b.ssh, [{ ad: 'Mac', ssh: 'mac' }]);
  assert.match(s, /acik: \(\) => ayarAl\(\)\.oturumDiziniAcik !== false/);
  const ayar = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ayar.js'), 'utf8');
  assert.match(ayar, /'oturumDiziniAcik'/);
});

test('kurulum ekranı: davet alanı yoksa davetsiz açıklama; MCP adım etiketi gerçek MCP adını taşır', async () => {
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'arayuz', 'bilesen', 'ilk-kurulum.js'), 'utf8');
  assert.match(kaynak, /davetGerek \? 'masaustu\.ilk\.aciklama' : 'masaustu\.ilk\.aciklama_davetsiz'/);
  const { pathToFileURL } = require('url');
  for (const d of ['tr', 'en']) {
    const s = (await import(pathToFileURL(path.join(__dirname, '..', '..', 'ortak', 'dil', `${d}.js`)).href)).default;
    assert.ok(s['masaustu.ilk.aciklama_davetsiz']);
    assert.doesNotMatch(s['masaustu.ilk.aciklama_davetsiz'], /davet|invite/i);
    assert.match(s['masaustu.kurulum.adim.mcp'], /\{ad\}/);
    assert.match(s['masaustu.kurulum.bitti'], /\{ad\}/);
    assert.doesNotMatch(s['masaustu.kurulum.adim.mcp'] + s['masaustu.kurulum.bitti'], /cihaz-koprusu/);
  }
  const ayarlar = fs.readFileSync(path.join(__dirname, '..', 'arayuz', 'ekranlar', 'ayarlar.js'), 'utf8');
  assert.match(ayarlar, /adimMetni\(metin\)/);
});

test('kimlik: bizimYerelModel yeni alanları (bağlam, çıktı, sunucu tarifi) iç içe dondurulmuş verir', () => {
  const m = kimlik.bizimYerelModel();
  assert.equal(m.id, 'mlx-mtp');
  assert.equal(m.baglam, 32768);
  assert.equal(m.cikti, 8192);
  assert.equal(m.sunucu.port, 8090);
  assert.equal(m.sunucu.hazir_sn, 300);
  assert.equal(m.sunucu.ortam.LAMQ_GLOBAL_KV, 'q4');
  assert.ok(m.sunucu.arg.includes('--port') && m.sunucu.arg.includes('8090'));
  assert.equal(m.sunucu.gerekli.length, 4);
  for (const o of [m, m.sunucu, m.sunucu.arg, m.sunucu.ortam, m.sunucu.gerekli]) assert.ok(Object.isFrozen(o));
  assert.deepEqual({ ...kimlik.bizimYerelModel(() => ({})) }, { id: '', ad: '', kart: '', baglam: 0, cikti: 0, sunucu: null });
});
