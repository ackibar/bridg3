// Hap: sürükleme eşiği, kenara yapışma, içeri alma, kalıcı konum, panelin hapın yanında açılması ve pencere akışı (sahte Electron).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const hap = require('../ana/katman-hap');
const kip = require('../ana/katman-kip');
const { t } = require('../ana/dil');

const ALAN = { x: 0, y: 25, width: 1440, height: 875 };
const B = kip.HAP.genislik;
const kutu = (x, y) => ({ x, y, width: B, height: B });
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hap-'));

test('sürükleme eşiği: eşik içinde tıklama, dışında sürükleme', () => {
  assert.equal(hap.suruklemeMi({ x: 100, y: 100 }, { x: 100, y: 100 }), false);
  assert.equal(hap.suruklemeMi({ x: 100, y: 100 }, { x: 103, y: 104 }), false); // 5 px tam eşik: hâlâ tıklama
  assert.equal(hap.suruklemeMi({ x: 100, y: 100 }, { x: 106, y: 100 }), true);
  assert.equal(hap.suruklemeMi({ x: 0, y: 0 }, { x: 4, y: 4 }, 3), true);
});

test('içeri alma: ekran dışına taşan hap alana döner, boyu değişmez', () => {
  assert.deepEqual(hap.hapIceriAl(kutu(-50, -50), ALAN), kutu(0, 25));
  assert.deepEqual(hap.hapIceriAl(kutu(5000, 5000), ALAN), kutu(1440 - B, 25 + 875 - B));
  assert.deepEqual(hap.hapIceriAl(kutu(300, 300), ALAN), kutu(300, 300));
});

test('kenara yapışma: eşik içindeki en yakın kenara oturur, uzaktaki serbest kalır', () => {
  assert.deepEqual(hap.kenaraYapis(kutu(10, 400), ALAN), { ...kutu(0, 400), kenar: 'sol' });
  assert.deepEqual(hap.kenaraYapis(kutu(1440 - B - 12, 400), ALAN), { ...kutu(1440 - B, 400), kenar: 'sag' });
  assert.deepEqual(hap.kenaraYapis(kutu(600, 25 + 7), ALAN), { ...kutu(600, 25), kenar: 'ust' });
  assert.deepEqual(hap.kenaraYapis(kutu(600, 25 + 875 - B - 3), ALAN), { ...kutu(600, 25 + 875 - B), kenar: 'alt' });
  assert.deepEqual(hap.kenaraYapis(kutu(600, 400), ALAN), { ...kutu(600, 400), kenar: null });
  assert.equal(hap.kenaraYapis(kutu(-200, 400), ALAN).kenar, 'sol', 'ekran dışına bırakılan da yapışır');
  const kose = hap.kenaraYapis(kutu(20, 25 + 5), ALAN); // sol 20, üst 5: üst daha yakın
  assert.equal(kose.kenar, 'ust'); assert.equal(kose.y, 25); assert.equal(kose.x, 20);
});

test('kalıcı konum: ekran başına kaydedilir, okununca içeri alınır, yapışık kenar yeni alana oturur', () => {
  const depo = new kip.KonumDeposu(path.join(gecici(), 'k.json'));
  const e1 = { id: 1, workArea: ALAN }, e2 = { id: 2, workArea: { x: 1440, y: 0, width: 1920, height: 1080 } };
  assert.deepEqual(kip.hapYeri(depo, e1), { ...kip.hapSinirlari(ALAN), kenar: null }, 'kayıt yoksa üst orta');
  depo.yaz(hap.anahtar(1), { ...kutu(300, 200), kenar: null });
  assert.deepEqual(kip.hapYeri(depo, e1), { ...kutu(300, 200), kenar: null });
  assert.deepEqual(kip.hapYeri(depo, e2), { ...kip.hapSinirlari(e2.workArea), kenar: null }, 'başka ekran varsayılan');
  depo.yaz(hap.anahtar(1), { ...kutu(1440 - B, 300), kenar: 'sag' });
  const kucuk = { id: 1, workArea: { x: 0, y: 0, width: 1024, height: 700 } }; // çözünürlük düştü
  assert.deepEqual(kip.hapYeri(depo, kucuk), { ...kutu(1024 - B, 300), kenar: 'sag' });
  const buyuk = { id: 1, workArea: { x: 0, y: 0, width: 2560, height: 1400 } }; // çözünürlük büyüdü: yine sağ kenarda
  assert.equal(kip.hapYeri(depo, buyuk).x, 2560 - B);
  depo.yaz(hap.anahtar(1), kutu(9000, 9000));
  assert.deepEqual(kip.hapYeri(depo, e1), { ...kutu(1440 - B, 25 + 875 - B), kenar: null }, 'ekran dışı kayıt içeri alınır');
  assert.ok(depo.al(1) === null, 'panel kaydı ayrı anahtarda');
  depo.yaz(1, { x: 1, y: 2, width: 430, height: 820 });
  assert.deepEqual(depo.al('hap:1').x, 9000);
});

test('panel hapın bulunduğu yarıda açılır ve ekrana sığar', () => {
  const boy = { width: 430, height: 500 };
  const solUst = hap.panelHapYaninda(kutu(20, 40), ALAN, boy);
  assert.equal(solUst.x, 20); assert.equal(solUst.y, 40 + B + 8);
  const sagUst = hap.panelHapYaninda(kutu(1440 - B - 20, 40), ALAN, boy);
  assert.equal(sagUst.x + sagUst.width, 1440 - 20);
  const sagAlt = hap.panelHapYaninda(kutu(1440 - B, 25 + 875 - B), ALAN, { width: 430, height: 400 });
  assert.equal(sagAlt.y + sagAlt.height, 25 + 875 - B - 8); assert.equal(sagAlt.x + sagAlt.width, 1440);
  for (const p of [solUst, sagUst, sagAlt]) assert.ok(p.x >= 0 && p.y >= 25 && p.x + p.width <= 1440 && p.y + p.height <= 900);
  assert.deepEqual(hap.hapYari(kutu(10, 30), ALAN), { solda: true, ustte: true });
});

function sahte() {
  const ipc = new Map(), pencereler = [];
  let imlec = { x: 700, y: 40 };
  class Pencere {
    constructor(o) { this.o = o; this.gorunur = false; this.sinir = { x: o.x, y: o.y, width: o.width, height: o.height }; this.log = []; this.wc = { send() {}, focus() {}, setWindowOpenHandler() {}, on() {}, once: (_n, f) => f() }; this.webContents = this.wc; pencereler.push(this); }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} on() {} loadURL() {} setResizable() {} setMinimumSize() {} setFocusable() {} blur() {}
    setVibrancy(v) { this.log.push(`vib:${v}`); } setHasShadow(v) { this.log.push(`golge:${v}`); }
    setBounds(b) { this.sinir = { ...b }; } getBounds() { return this.sinir; } show() { this.gorunur = true; } showInactive() { this.gorunur = true; }
    hide() { this.gorunur = false; } isVisible() { return this.gorunur; } isDestroyed() { return !!this.yikildi; } destroy() { this.yikildi = true; }
  }
  const ekran = { id: 7, workArea: ALAN };
  const dizin = gecici();
  const b = {
    BrowserWindow: Pencere, MAC: true, WIN: false, platform: 'darwin', t, ayarAl: () => ({}), ayarYaz() {}, kilitli: () => false,
    screen: { getDisplayNearestPoint: () => ekran, getDisplayMatching: () => ekran, getCursorScreenPoint: () => imlec, on() {} },
    globalShortcut: { register: () => true, unregister() {} }, ipcMain: { handle: (k, f) => ipc.set(k, f) }, uyar() {}, konumYolu: path.join(dizin, 'konum.json'),
    oturumYolu: path.join(dizin, 'o.json'), tmpDizin: path.join(dizin, 'tmp'), hesaplar: () => [{ no: 1 }], sohbet: {}, ekIzni() {}, ac() {}, gorevAc() {}, clipboard: {}, desktopCapturer: {},
    calistir: async () => ({ stdout: '' }), degisti() {},
  };
  const cagir = (k, ...a) => ipc.get(k)({ sender: pencereler[0].webContents }, ...a);
  return { b, pencereler, cagir, imlec: p => { imlec = p; }, dizin };
}

test('pencere akışı: eşiği geçmeyen basış tıklamadır (panel), geçen sürükleme taşır, yapıştırır ve kaydeder', async () => {
  const s = sahte();
  const k = require('../ana/katman').kur(s.b);
  await k.degistir('ac'); await k.degistir('esc'); // panel → hap
  const w = s.pencereler[0];
  assert.equal(k.kip(), 'hap');
  assert.ok(w.log.includes('vib:null') && w.log.includes('golge:false'), 'hap: vibrancy ve gölge kapalı');
  const ilk = { ...w.sinir };
  // tıklama: kıpırdamadan bırak → panel
  s.imlec({ x: 700, y: 40 }); await s.cagir('katman-hap-bas'); s.imlec({ x: 702, y: 41 }); await s.cagir('katman-hap-git'); await s.cagir('katman-hap-birak');
  assert.equal(k.kip(), 'panel');
  assert.ok(w.log.includes('vib:hud') && w.log.includes('golge:true'), 'panel: vibrancy ve gölge geri');
  await k.degistir('esc');
  assert.deepEqual(w.sinir, ilk, 'tıklama hapı oynatmaz');
  // sürükleme: 500 px sağa, 300 px aşağı → serbest bırakılır, panel açılmaz
  s.imlec({ x: 700, y: 40 }); await s.cagir('katman-hap-bas');
  s.imlec({ x: 1200, y: 340 }); await s.cagir('katman-hap-git');
  assert.deepEqual([w.sinir.x, w.sinir.y], [ilk.x + 500, ilk.y + 300]);
  await s.cagir('katman-hap-birak');
  assert.equal(k.kip(), 'hap'); assert.deepEqual([w.sinir.x, w.sinir.y], [ilk.x + 500, ilk.y + 300]);
  // yeniden aç/kapa: konum kalıcı
  await k.degistir('ac'); await k.degistir('esc');
  assert.deepEqual([w.sinir.x, w.sinir.y], [ilk.x + 500, ilk.y + 300]);
  // sağ kenara sürükle: yapışır, kenar durumda yayınlanır, kayıtta kenar var
  s.imlec({ x: 1200, y: 340 }); await s.cagir('katman-hap-bas'); s.imlec({ x: 1439, y: 340 }); await s.cagir('katman-hap-git');
  assert.ok(w.sinir.x + B <= 1440, 'ekran dışına taşmaz');
  await s.cagir('katman-hap-birak');
  assert.equal(w.sinir.x, 1440 - B);
  assert.equal((await s.cagir('katman-durum')).hapKenar, 'sag');
  assert.equal(JSON.parse(fs.readFileSync(s.b.konumYolu, 'utf8'))['hap:7'].kenar, 'sag');
  // panel hapın olduğu (sağ) yarıda açılır
  await s.cagir('katman-hap-bas'); await s.cagir('katman-hap-birak');
  assert.equal(k.kip(), 'panel'); assert.equal(w.sinir.x + w.sinir.width, 1440);
  assert.equal((await s.cagir('katman-durum')).panelKok.split(' ')[0], '100%');
});
