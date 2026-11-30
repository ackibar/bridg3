// Pencereyi öne getirme yardımcısı (ana/one-getir.js): küçültülmüşse restore, ekran dışındaysa ana ekrana taşıma,
// gizliyse show, macOS'ta app.show + app.focus({ steal: true }) + pencere.focus, Windows'ta odakta değilse
// setAlwaysOnTop(true) → focus → setAlwaysOnTop(false) çağrı sırası ve ready-to-show (--gizli) davranışı.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { oneGetir, ekranaSigdir, gorunurMu, ilkGosterimBagla } = require('../ana/one-getir');

const ANA_EKRAN = { id: 1, workArea: { x: 0, y: 25, width: 1920, height: 1055 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
const IKINCI_EKRAN = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1440 }, bounds: { x: 1920, y: 0, width: 2560, height: 1440 } };

function sahteKur({
  gorunur = true, kucuk = false, odakta = false, ustte = false, yikildi = false,
  bounds = { x: 200, y: 100, width: 1280, height: 820 },
  eslesen = ANA_EKRAN, anaEkran = ANA_EKRAN, ekranlar = [ANA_EKRAN],
} = {}) {
  const cagrilar = [];
  let simdikiBounds = { ...bounds };
  let simdikiGorunur = gorunur;
  let simdikiKucuk = kucuk;
  const verici = new EventEmitter();
  const pencere = {
    once: (olay, fn) => verici.once(olay, fn),
    emit: (olay, ...a) => verici.emit(olay, ...a),
    isDestroyed: () => yikildi,
    isMinimized: () => simdikiKucuk,
    isVisible: () => simdikiGorunur,
    isFocused: () => odakta,
    isAlwaysOnTop: () => ustte,
    getBounds: () => ({ ...simdikiBounds }),
    setBounds: b => { simdikiBounds = { ...b }; cagrilar.push(['pencere.setBounds', b]); },
    center: () => cagrilar.push(['pencere.center']),
    restore: () => { simdikiKucuk = false; cagrilar.push(['pencere.restore']); },
    show: () => { simdikiGorunur = true; cagrilar.push(['pencere.show']); },
    focus: () => cagrilar.push(['pencere.focus']),
    setAlwaysOnTop: v => cagrilar.push(['pencere.setAlwaysOnTop', v]),
  };
  const app = {
    show: () => cagrilar.push(['app.show']),
    focus: o => cagrilar.push(['app.focus', o]),
  };
  const screen = {
    getDisplayMatching: b => { cagrilar.push(['screen.getDisplayMatching', b]); return typeof eslesen === 'function' ? eslesen(b) : eslesen; },
    getPrimaryDisplay: () => anaEkran,
    getAllDisplays: () => ekranlar,
  };
  return { pencere, app, screen, cagrilar, boundsAl: () => simdikiBounds };
}

test('macOS: görünür ama öbür uygulamaların arkasındaki pencere app.show + app.focus({ steal: true }) + pencere.focus ile öne gelir', () => {
  const { pencere, app, screen, cagrilar } = sahteKur({ gorunur: true, kucuk: false });
  const sonuc = oneGetir(pencere, { app, screen, platform: 'darwin' });
  assert.equal(sonuc, pencere);
  assert.deepEqual(cagrilar, [
    ['screen.getDisplayMatching', { x: 200, y: 100, width: 1280, height: 820 }],
    ['app.show'],
    ['app.focus', { steal: true }],
    ['pencere.focus'],
  ]);
});

test('macOS: küçültülmüş ve gizli pencere sırasıyla restore → show → app.show → app.focus({ steal: true }) → pencere.focus çağırır', () => {
  const { pencere, app, screen, cagrilar } = sahteKur({ gorunur: false, kucuk: true });
  oneGetir(pencere, { app, screen, platform: 'darwin' });
  assert.deepEqual(cagrilar, [
    ['pencere.restore'],
    ['screen.getDisplayMatching', { x: 200, y: 100, width: 1280, height: 820 }],
    ['pencere.show'],
    ['app.show'],
    ['app.focus', { steal: true }],
    ['pencere.focus'],
  ]);
});

test('Windows: odakta olmayan pencere setAlwaysOnTop(true) → focus → setAlwaysOnTop(false) kalıbıyla öne gelir; odaktaysa yalnız focus', () => {
  const arkada = sahteKur({ gorunur: false, kucuk: true, odakta: false });
  oneGetir(arkada.pencere, { app: arkada.app, screen: arkada.screen, platform: 'win32' });
  assert.deepEqual(arkada.cagrilar, [
    ['pencere.restore'],
    ['screen.getDisplayMatching', { x: 200, y: 100, width: 1280, height: 820 }],
    ['pencere.show'],
    ['pencere.setAlwaysOnTop', true],
    ['pencere.focus'],
    ['pencere.setAlwaysOnTop', false],
  ]);

  const odakta = sahteKur({ gorunur: true, kucuk: false, odakta: true });
  oneGetir(odakta.pencere, { app: odakta.app, screen: odakta.screen, platform: 'win32' });
  assert.deepEqual(odakta.cagrilar, [
    ['screen.getDisplayMatching', { x: 200, y: 100, width: 1280, height: 820 }],
    ['pencere.focus'],
  ]);
});

test('ekran dışı pencere: sökülmüş ikinci ekranda kalan pencere gösterilmeden önce ana ekrana ortalanır', () => {
  // İkinci ekran söküldü: getDisplayMatching en yakın bağlı ekranı (ANA_EKRAN) döner ama pencere x=2800'de kalmıştır.
  const { pencere, app, screen, cagrilar, boundsAl } = sahteKur({
    gorunur: false,
    bounds: { x: 2800, y: 120, width: 1280, height: 820 },
    eslesen: ANA_EKRAN,
    ekranlar: [ANA_EKRAN],
  });
  oneGetir(pencere, { app, screen, platform: 'darwin' });
  assert.deepEqual(boundsAl(), { x: 320, y: 143, width: 1280, height: 820 });
  assert.deepEqual(cagrilar, [
    ['screen.getDisplayMatching', { x: 2800, y: 120, width: 1280, height: 820 }],
    ['pencere.setBounds', { x: 320, y: 143, width: 1280, height: 820 }],
    ['pencere.show'],
    ['app.show'],
    ['app.focus', { steal: true }],
    ['pencere.focus'],
  ]);
});

test('bağlı ikinci ekrandaki pencere yerinde kalır; bağlı olmayan ekran kimliğinde ana ekrana taşınır', () => {
  const bagli = sahteKur({
    bounds: { x: 2100, y: 100, width: 1280, height: 820 },
    eslesen: IKINCI_EKRAN,
    ekranlar: [ANA_EKRAN, IKINCI_EKRAN],
  });
  assert.equal(ekranaSigdir(bagli.pencere, bagli.screen), false);
  assert.deepEqual(bagli.boundsAl(), { x: 2100, y: 100, width: 1280, height: 820 });

  const kopuk = sahteKur({
    bounds: { x: 2100, y: 100, width: 1280, height: 820 },
    eslesen: IKINCI_EKRAN,
    ekranlar: [ANA_EKRAN],
  });
  assert.equal(ekranaSigdir(kopuk.pencere, kopuk.screen), true);
  assert.deepEqual(kopuk.boundsAl(), { x: 320, y: 143, width: 1280, height: 820 });
  assert.equal(gorunurMu({ x: 1880, y: 100, width: 1280, height: 820 }, ANA_EKRAN.workArea), false, 'yalnız 40px kesişim görünür sayılmaz');
});

test('ilk açılış ready-to-show: normalde öne getirir, --gizli ile gizli kalır ve sonradan activate/second-instance ile öne gelir', () => {
  const acik = sahteKur({ gorunur: false });
  ilkGosterimBagla(acik.pencere, { app: acik.app, screen: acik.screen, platform: 'darwin', argv: ['electron', '.'] });
  acik.pencere.emit('ready-to-show');
  assert.deepEqual(acik.cagrilar, [
    ['screen.getDisplayMatching', { x: 200, y: 100, width: 1280, height: 820 }],
    ['pencere.show'],
    ['app.show'],
    ['app.focus', { steal: true }],
    ['pencere.focus'],
  ]);

  const gizli = sahteKur({ gorunur: false });
  ilkGosterimBagla(gizli.pencere, { app: gizli.app, screen: gizli.screen, platform: 'darwin', argv: ['electron', '.', '--gizli'] });
  gizli.pencere.emit('ready-to-show');
  assert.deepEqual(gizli.cagrilar, [], '--gizli ile açılışta pencere gösterilmez');

  // Dock'tan (activate) ya da Finder'dan (second-instance) tekrar açılınca öne gelir:
  oneGetir(gizli.pencere, { app: gizli.app, screen: gizli.screen, platform: 'darwin' });
  assert.deepEqual(gizli.cagrilar, [
    ['screen.getDisplayMatching', { x: 200, y: 100, width: 1280, height: 820 }],
    ['pencere.show'],
    ['app.show'],
    ['app.focus', { steal: true }],
    ['pencere.focus'],
  ]);
});

test('yıkılmış ya da boş pencere güvenle yok sayılır', () => {
  const { pencere, app, screen, cagrilar } = sahteKur({ yikildi: true });
  assert.equal(oneGetir(null, { app, screen }), null);
  assert.equal(oneGetir(pencere, { app, screen }), null);
  assert.deepEqual(cagrilar, []);
});
