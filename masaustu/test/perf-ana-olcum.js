// node masaustu/test/perf-ana-olcum.js [önceki-commit]
// Yalnız sahte JSONL ve sahte zamanlayıcı kullanır; Electron, ağ veya gerçek kullanıcı dökümü açmaz.
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const { performance } = require('perf_hooks');

function oncekiModul(ad, surum) {
  const dosya = path.join(__dirname, '..', 'ana', `${ad}.js`);
  const kaynak = execFileSync('git', ['show', `${surum}:masaustu/ana/${ad}.js`], { cwd: __dirname, encoding: 'utf8' });
  const m = new Module(dosya, module);
  m.filename = dosya; m.paths = Module._nodeModulePaths(path.dirname(dosya));
  m._compile(kaynak, dosya);
  return m.exports;
}

function gecmisOlc(eski) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-ana-olcum-'));
  fs.mkdirSync(path.join(dizin, 'p'));
  const dosya = path.join(dizin, 'p', 'olcum.jsonl');
  const metin = 'örnek içerik '.repeat(140);
  const satirlar = [JSON.stringify({ type: 'user', message: { content: 'Ölçüm' } })];
  for (let i = 0; i < 6000; i++) satirlar.push(JSON.stringify({ type: 'assistant',
    message: { content: [{ type: 'text', text: `${i}: ${metin}` }] } }));
  fs.writeFileSync(dosya, satirlar.join('\n') + '\n');
  const yeni = require('../ana/oturumlar');
  function olc(mod, n) {
    const sureler = [];
    let okunan = 0, sonuc;
    const oku = fs.readSync;
    fs.readSync = (...a) => { const n = oku(...a); okunan += n; return n; };
    try {
      for (let i = 0; i < n; i++) {
        const bas = performance.now(); sonuc = mod.gecmis('olcum', { dizin }); sureler.push(performance.now() - bas);
      }
    } finally { fs.readSync = oku; }
    return { sonuc, medyanMs: sureler.sort((a, b) => a - b)[Math.floor(n / 2)], okunanBayt: okunan / n };
  }
  const onceIlk = olc(eski, 1), sonraIlk = olc(yeni, 1);
  assert.deepEqual(onceIlk.sonuc, sonraIlk.sonuc);
  const once = olc(eski, 9), sonra = olc(yeni, 9);
  assert.deepEqual(once.sonuc, sonra.sonuc);
  const kisa = ({ medyanMs, okunanBayt }) => ({ medyanMs: +medyanMs.toFixed(2), okunanBayt });
  return { boyut: fs.statSync(dosya).size, olay: once.sonuc.olaylar.length, ilkOnce: kisa(onceIlk), ilkSonra: kisa(sonraIlk),
    tekrarOnce: kisa(once), tekrarSonra: kisa(sonra), sahteDizin: dizin };
}

function akisOlc() {
  const { akisKur } = require('../ana/sohbet-akis');
  let saat = 0, sayac = 0, once = 0, sonra = 0, gelen = '';
  const zamanlar = new Map();
  const a = akisKur({ gonder: (_k, e) => { sonra++; if (e.tur === 'parca') gelen += e.metin; },
    zamanla: (f, ms) => { zamanlar.set(++sayac, { f, bitis: saat + ms }); return sayac; }, iptal: id => zamanlar.delete(id) });
  for (saat = 0; saat < 1000; saat++) {
    for (const z of [...zamanlar.values()]) if (z.bitis <= saat) z.f();
    once++; a.olay('s1', { tur: 'parca', metin: 'x' });
  }
  once++; a.olay('s1', { tur: 'bitti' });
  assert.equal(gelen, 'x'.repeat(1000)); assert.equal(zamanlar.size, 0);
  return { sureMs: 1000, parca: 1000, onceIpc: once, sonraIpc: sonra };
}

async function hapOlc(mod) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-hap-'));
  const ipc = new Map(), ekran = { id: 1, workArea: { x: 0, y: 0, width: 1400, height: 900 } };
  let win, adet = 0, bayt = 0;
  class Pencere {
    constructor(o) { win = this; this.sinir = o; this.webContents = { send: (k, d) => {
      if (k === 'katman-durum') { adet++; bayt += Buffer.byteLength(JSON.stringify(d)); }
    }, on() {}, once: (_k, f) => f(), setWindowOpenHandler() {}, focus() {}, setBackgroundThrottling() {} }; }
    isDestroyed() { return false; } isVisible() { return true; }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} on() {} loadURL() {} setResizable() {}
    setMinimumSize() {} setFocusable() {} setBounds(b) { this.sinir = b; } getBounds() { return this.sinir; }
    show() {} showInactive() {} blur() {} destroy() {}
  }
  const k = mod.kur({ BrowserWindow: Pencere, platform: 'darwin', MAC: true,
    screen: { getDisplayNearestPoint: () => ekran, getDisplayMatching: () => ekran, getCursorScreenPoint: () => ({ x: 0, y: 0 }), on() {} },
    globalShortcut: {}, ipcMain: { handle: (ad, f) => ipc.set(ad, f) }, t: require('../ana/dil').t, ayarAl: () => ({}),
    konumYolu: path.join(dizin, 'konum.json'), oturumYolu: path.join(dizin, 'oturum.json'), tmpDizin: path.join(dizin, 'tmp'),
    hesaplar: () => [{ no: 1 }], sohbet: { ac: () => ({ anahtar: 's1' }), gonder() {} }, calistir: async () => ({ stdout: '' }) });
  const bekle = () => new Promise(r => setTimeout(r, 40));
  try {
    await k.degistir('ac'); await ipc.get('katman-gonder')({ sender: win.webContents }, 'sahte soru');
    await k.degistir('esc'); await bekle();
    adet = 0; bayt = 0;
    for (let i = 0; i < 25; i++) { k.sohbetOlayi('s1', { tur: 'parca', metin: 'x'.repeat(100) }); await bekle(); }
    return { parca: 25, ipc: adet, bayt };
  } finally { k.kapat(); }
}

async function main() {
  const surum = process.argv[2] || '8f8c3934eae964422f8619c43f20ca1d05bab2b1';
  const gecmis = gecmisOlc(oncekiModul('oturumlar', surum));
  const akis = akisOlc();
  const hapOnce = await hapOlc(oncekiModul('katman', surum)), hapSonra = await hapOlc(require('../ana/katman'));
  console.log(JSON.stringify({ node: process.version, surum, gecmis, akis, hapOnce, hapSonra }, null, 2));
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
