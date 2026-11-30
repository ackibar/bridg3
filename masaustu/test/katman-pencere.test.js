// Üst katman penceresi (ana/katman.js) sahte Electron nesneleriyle: kısayol kaydı, kip geçişleri, sınırlar, odak, konum kaydı, IPC kapısı.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const kip = require('../ana/katman-kip');
const { t } = require('../ana/dil');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'katman-'));
const ALAN = { x: 0, y: 25, width: 1440, height: 875 };

function sahtePencere() {
  const ipc = new Map(), kayit = [], kisayollar = new Map(), uyarilar = [];
  class Pencere {
    constructor(o) { this.o = o; this.gorunur = false; this.sinir = { x: 0, y: 0, width: o.width, height: o.height }; this.focusable = true; this.olaylar = {}; this.wc = { send() {}, focus() {}, setWindowOpenHandler() {}, on() {}, once: (_n, f) => f(), }; this.webContents = this.wc; kayit.push(this); }
    setAlwaysOnTop(...a) { this.ustte = a; } setVisibleOnAllWorkspaces(...a) { this.tum = a; } setBackgroundMaterial(m) { this.malzeme = m; }
    on(n, f) { this.olaylar[n] = f; } loadURL(u) { this.url = u; } setResizable(v) { this.resizable = v; } setMinimumSize() {} setFocusable(v) { this.focusable = v; }
    setBounds(b) { this.sinir = { ...b }; } getBounds() { return this.sinir; } show() { this.gorunur = true; this.odakta = true; } showInactive() { this.gorunur = true; }
    blur() { this.odakta = false; } hide() { this.gorunur = false; } isVisible() { return this.gorunur; } isDestroyed() { return !!this.yikildi; } destroy() { this.yikildi = true; } setOpacity() {}
  }
  const ekran = { id: 7, workArea: ALAN, size: { width: 1440, height: 900 }, scaleFactor: 2 };
  const dizin = gecici();
  const ayar = {};
  const bagimlilik = {
    BrowserWindow: Pencere, MAC: true, WIN: false, platform: 'darwin', t, ayarAl: () => ayar, ayarYaz: y => Object.assign(ayar, y), kilitli: () => false,
    screen: { getDisplayNearestPoint: () => ekran, getDisplayMatching: () => ekran, getCursorScreenPoint: () => ({ x: 1, y: 1 }), on() {} },
    globalShortcut: { register: (k, f) => { if (k === 'Alt+Space' && bagimlilik.dolu) return false; kisayollar.set(k, f); return true; }, unregister: k => kisayollar.delete(k) },
    ipcMain: { handle: (k, f) => ipc.set(k, f) }, uyar: m => uyarilar.push(m), konumYolu: path.join(dizin, 'konum.json'), oturumYolu: path.join(dizin, 'o.json'), tmpDizin: path.join(dizin, 'tmp'),
    hesaplar: () => [{ no: 1 }], sohbet: {}, ekIzni() {}, ac() {}, gorevAc() {}, clipboard: {}, desktopCapturer: {}, calistir: async () => ({ stdout: 'Notes\tNot\n' }), degisti: k => kayit.push(`kip:${k}`),
  };
  return { bagimlilik, kayit, kisayollar, uyarilar, ipc, ekran };
}

test('hap akışta aynı çalışma durumunu tekrar yayınlamaz; panel güncel dökümü alır', async () => {
  const s = sahtePencere();
  s.bagimlilik.sohbet = { ac: () => ({ anahtar: 's1' }), gonder() {} };
  const k = require('../ana/katman').kur(s.bagimlilik);
  const bekle = () => new Promise(r => setTimeout(r, 45));
  await k.degistir('ac');
  const w = s.kayit.find(x => x.o), yayinlar = [];
  w.webContents.send = (kanal, d) => { if (kanal === 'katman-durum') yayinlar.push(structuredClone(d)); };
  await s.ipc.get('katman-gonder')({ sender: w.webContents }, 'soru');
  await k.degistir('esc'); await bekle();
  k.sohbetOlayi('s1', { tur: 'parca', metin: 'bir' }); await bekle();
  const once = yayinlar.length;
  for (let i = 0; i < 3; i++) { k.sohbetOlayi('s1', { tur: 'parca', metin: 'iki' }); await bekle(); }
  assert.equal(yayinlar.length, once, 'hap görünümü değişmedi');
  k.sohbetOlayi('s1', { tur: 'bitti' }); await bekle();
  assert.equal(yayinlar.length, once + 1, 'çalışma bittiği hemen yayınlanır');
  assert.equal(yayinlar.at(-1).mesgul, false);
  await s.ipc.get('katman-tema')({ sender: w.webContents }); await bekle();
  assert.equal(yayinlar.at(-1).tema, 'acik', 'hap tema değişimi akış süzgecine takılmaz');
  await k.degistir('tikla'); await bekle();
  assert.equal(yayinlar.at(-1).kip, 'panel');
  assert.ok(yayinlar.at(-1).mesajlar.some(m => m.metin === 'birikiikiiki'));
  k.kapat();
});

test('pencere: kısayol kaydı, kip geçişleri, sınırlar, odak ve her zaman üstte ayarları', async () => {
  const s = sahtePencere();
  const k = require('../ana/katman').kur(s.bagimlilik);
  assert.deepEqual(k.kisayolKur(), { kisayol: 'Alt+Space', kayitli: true });
  assert.equal(k.kip(), 'gizli');
  await s.kisayollar.get('Alt+Space')(); // ⌥Boşluk → panel
  await new Promise(r => setTimeout(r, 5));
  const w = s.kayit.find(x => x.o);
  assert.equal(k.kip(), 'panel');
  assert.equal(w.o.transparent, true); assert.equal(w.o.frame, false); assert.equal(w.o.vibrancy, 'hud'); assert.equal(w.o.visualEffectState, 'active'); assert.equal(w.o.type, 'panel');
  assert.deepEqual(w.ustte, [true, 'floating']);
  assert.equal(w.tum[0], true); assert.equal(w.tum[1].visibleOnFullScreen, true);
  assert.deepEqual(w.sinir, kip.varsayilanPanel(ALAN));
  assert.equal(w.focusable, true); assert.equal(w.gorunur, true);
  assert.equal(w.url, 'bridg3://uygulama/katman/katman.html');
  await k.degistir('esc'); // Esc → hap, odak geri verilir
  assert.equal(k.kip(), 'hap');
  assert.deepEqual(w.sinir, kip.hapSinirlari(ALAN));
  assert.equal(w.focusable, false); assert.equal(w.odakta, false);
  await k.degistir('tikla');
  assert.equal(k.kip(), 'panel');
  assert.equal(w.focusable, true);
  await k.degistir('kapat');
  assert.equal(k.kip(), 'gizli'); assert.equal(w.gorunur, false); assert.equal(w.yikildi, true);
  assert.ok(s.kayit.includes('kip:panel') && s.kayit.includes('kip:hap') && s.kayit.includes('kip:gizli'));
});

test('pencere: panel konumu taşınınca o ekran için kaydedilir; hap boyutu kaydedilmez; kilitliyken açılmaz', async () => {
  const s = sahtePencere();
  const k = require('../ana/katman').kur(s.bagimlilik);
  await k.degistir('ac');
  const w = s.kayit.find(x => x.o);
  await new Promise(r => setTimeout(r, 450)); // kodun kendi yerleştirmesi kaydedilmez
  assert.equal(new kip.KonumDeposu(s.bagimlilik.konumYolu).al(7), null);
  w.sinir = { x: 300, y: 80, width: 460, height: 700 };
  w.olaylar.moved();
  await new Promise(r => setTimeout(r, 450));
  assert.deepEqual(new kip.KonumDeposu(s.bagimlilik.konumYolu).al(7), { x: 300, y: 80, width: 460, height: 700 });
  await k.degistir('esc');
  w.olaylar.resized();
  await new Promise(r => setTimeout(r, 450));
  assert.deepEqual(new kip.KonumDeposu(s.bagimlilik.konumYolu).al(7), { x: 300, y: 80, width: 460, height: 700 }, 'hap konum olarak yazılmaz');
  await k.degistir('kapat');
  await k.degistir('ac'); // hapten değil, gizliden açılış: kayıtlı konum (hapten açılış hapın yanında: katman-hap.test.js)
  const w2 = s.kayit.filter(x => x.o).pop();
  assert.deepEqual(w2.sinir, { x: 300, y: 80, width: 460, height: 700 }, 'sonraki açılışta kayıtlı konum');
  await k.degistir('kapat');
  s.bagimlilik.kilitli = () => true;
  assert.equal(await k.degistir('ac'), 'gizli');
});

test('pencere: kısayol alınamazsa ve ayardaki kısayol geçersizse kullanıcıya uyarı', () => {
  const s = sahtePencere();
  s.bagimlilik.dolu = true;
  const k = require('../ana/katman').kur(s.bagimlilik);
  assert.equal(k.kisayolKur().kayitli, false);
  assert.ok(s.uyarilar[0].includes('Alt+Space') && s.uyarilar[0].includes('başka bir uygulama'));
  s.bagimlilik.dolu = false;
  s.bagimlilik.ayarAl().katmanKisayol = 'zzz';
  const r = k.kisayolKur();
  assert.deepEqual(r, { kisayol: 'Alt+Space', kayitli: true });
  assert.ok(s.uyarilar[1].includes('geçersiz'));
});

test('pencere: IPC yalnız katmanın kendi penceresinden kabul edilir', async () => {
  const s = sahtePencere();
  const k = require('../ana/katman').kur(s.bagimlilik);
  await k.degistir('ac');
  const w = s.kayit.find(x => x.o);
  assert.equal((await s.ipc.get('katman-durum')({ sender: w.webContents })).kip, 'panel');
  await assert.rejects(s.ipc.get('katman-durum')({ sender: {} }), /izin yok/);
  await assert.rejects(s.ipc.get('katman-gonder')({ sender: {} }, 'x'), /izin yok/);
  s.bagimlilik.kilitli = () => true;
  await assert.rejects(s.ipc.get('katman-durum')({ sender: w.webContents }), /izin yok/, 'kilitliyken çalışmaz');
});
