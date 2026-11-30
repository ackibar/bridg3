// Açılış teşhisi ve kurtarma (ana/acilis-teshis.js): sahte pencere ve sahte zamanlayıcıyla; gerçek Electron gerekmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { gunlukYazici, izle, temizle, uygulamayiIzle } = require('../ana/acilis-teshis');

// Elle ilerletilen zamanlayıcı.
function sahteZaman() {
  let simdi = 0, no = 0; const isler = new Map();
  return {
    kur: (fn, ms) => { const z = { id: ++no }; isler.set(z, { fn, zaman: simdi + ms }); return z; },
    kaldir: z => isler.delete(z),
    async ilerle(ms) {
      const hedef = simdi + ms;
      for (;;) {
        const siradaki = [...isler.entries()].filter(([, j]) => j.zaman <= hedef).sort((a, b) => a[1].zaman - b[1].zaman)[0];
        if (!siradaki) break;
        simdi = siradaki[1].zaman; isler.delete(siradaki[0]); await siradaki[1].fn();
      }
      simdi = hedef;
    },
    bekleyen: () => isler.size,
  };
}

function sahtePencere({ cizildi = true } = {}) {
  const p = new EventEmitter();
  p.webContents = Object.assign(new EventEmitter(), {
    yeniden: 0, sorgular: 0,
    reload() { this.yeniden++; },
    isDestroyed: () => false,
    async executeJavaScript() { this.sorgular++; return typeof cizildi === 'function' ? cizildi(this.sorgular) : cizildi; },
  });
  p.isDestroyed = () => false;
  return p;
}

function kur(ayar = {}, pencereAyari) {
  const satirlar = [], zaman = sahteZaman(), pencere = sahtePencere(pencereAyari);
  let gosterilen = 0;
  const yaz = (o, a) => satirlar.push(a === undefined ? o : `${o} ${a}`);
  const t = izle(pencere, { yaz, goster: () => { gosterilen++; }, zamanlayici: zaman, ...ayar });
  return { satirlar, zaman, pencere, wc: pencere.webContents, t, gosterilen: () => gosterilen, metin: () => satirlar.join('\n') };
}

test('normal açılış: pencere-olustu → ready-to-show (gösterilir) → did-finish-load → ilk-cizim, yeniden yükleme yok', async () => {
  const k = kur();
  k.pencere.emit('ready-to-show');
  k.wc.emit('did-finish-load');
  await k.zaman.ilerle(6000);
  assert.deepEqual(k.satirlar.map(s => s.split(' ')[0]), ['pencere-olustu', 'ready-to-show', 'did-finish-load', 'ilk-cizim']);
  assert.equal(k.gosterilen(), 1);
  assert.equal(k.wc.yeniden, 0);
  // ready-to-show geldiği için 8 sn bekçisi kalktı.
  await k.zaman.ilerle(20000);
  assert.ok(!k.metin().includes('ready-to-show-gecikti'));
  assert.equal(k.gosterilen(), 1);
});

test('ready-to-show 8 sn içinde gelmezse pencere yine gösterilir ve günlüğe yazılır; sonradan gelirse bir kez daha gösterilmesi zararsız', async () => {
  const k = kur();
  await k.zaman.ilerle(7999);
  assert.equal(k.gosterilen(), 0);
  await k.zaman.ilerle(1);
  assert.equal(k.gosterilen(), 1);
  assert.match(k.metin(), /ready-to-show-gecikti 8000 ms icinde gelmedi/);
});

test('--gizli: gecikse de pencere gösterilmez ama günlüğe yazılır', async () => {
  const k = kur({ gizli: true });
  await k.zaman.ilerle(9000);
  assert.equal(k.gosterilen(), 0);
  assert.match(k.metin(), /ready-to-show-gecikti/);
  k.pencere.emit('ready-to-show');
  assert.equal(k.gosterilen(), 0);
});

test('render-process-gone: günlüğe yazılır ve bir kez yeniden yüklenir; ikinci çöküş yeniden yüklemez', () => {
  const k = kur();
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 });
  assert.equal(k.wc.yeniden, 1);
  assert.match(k.metin(), /render-process-gone neden=crashed cikis=11/);
  assert.match(k.metin(), /yeniden-yukleme render-process-gone: crashed/);
  k.wc.emit('render-process-gone', {}, { reason: 'oom', exitCode: 9 });
  assert.equal(k.wc.yeniden, 1);
  assert.match(k.metin(), /yeniden-yukleme-atlandi/);
});

test('render-process-gone clean-exit yeniden yüklemeyi tetiklemez', () => {
  const k = kur();
  k.wc.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
  assert.equal(k.wc.yeniden, 0);
});

test('did-fail-load: ana çerçevede bir kez yeniden yükler; iptal (-3) ve alt çerçeve yoksayılır', () => {
  const k = kur();
  k.wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'bridg3://uygulama/index.html', true);
  k.wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://x', false);
  assert.equal(k.wc.yeniden, 0);
  k.wc.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'bridg3://uygulama/index.html', true);
  assert.equal(k.wc.yeniden, 1);
  k.wc.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'bridg3://uygulama/index.html', true);
  assert.equal(k.wc.yeniden, 1);
  assert.match(k.metin(), /did-fail-load -6 ERR_FILE_NOT_FOUND/);
});

test('kurtarma hakkı sayfa 60 sn ayakta kalınca yenilenir', async () => {
  const k = kur();
  k.wc.emit('did-finish-load');
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.equal(k.wc.yeniden, 1);
  await k.zaman.ilerle(60000);
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.equal(k.wc.yeniden, 2);
});

test('konsol hatası: yeni (details.level) ve eski (level 3) imza günlüğe yazılır, bilgi satırı yazılmaz; sır maskelenir', () => {
  const konsol = [];
  const k = kur({ yaz: gunlukYazici({ konsol: s => konsol.push(s) }) });
  k.wc.emit('console-message', { level: 'error', message: 'TypeError: x is undefined', lineNumber: 12, sourceId: 'bridg3://uygulama/ekranlar/sohbet.js' });
  k.wc.emit('console-message', { level: 'info', message: 'merhaba', lineNumber: 1, sourceId: 'a.js' });
  k.wc.emit('console-message', {}, 3, 'Authorization: Bearer abcdefghijklmnop1234', 5, 'b.js');
  k.wc.emit('console-message', {}, 1, 'bilgi', 5, 'b.js');
  const m = konsol.join('\n');
  assert.match(m, /konsol-hatasi TypeError: x is undefined \(sohbet\.js:12\)/);
  assert.ok(!m.includes('merhaba') && !m.includes('bilgi'));
  assert.ok(!m.includes('abcdefghijklmnop1234'));
  assert.match(m, /konsol-hatasi Authorization: \*\*\*/);
});

test('unresponsive / responsive / preload-error günlüğe yazılır', () => {
  const k = kur();
  k.wc.emit('unresponsive'); k.wc.emit('responsive'); k.wc.emit('preload-error', {}, '/x/onyukle.js', new Error('boom'));
  assert.match(k.metin(), /unresponsive[\s\S]*responsive[\s\S]*preload-error \/x\/onyukle\.js boom/);
});

test('ilk çizim boş kalırsa günlüğe yazılır, 15. sn\'de bir kez yeniden yüklenir', async () => {
  const k = kur({}, { cizildi: false });
  k.wc.emit('did-finish-load');
  await k.zaman.ilerle(5000);
  assert.match(k.metin(), /ilk-cizim-bos henuz bos/);
  assert.equal(k.wc.yeniden, 0);
  await k.zaman.ilerle(10000);
  assert.match(k.metin(), /ilk-cizim-bos hala bos/);
  assert.equal(k.wc.yeniden, 1);
});

test('ilk çizim sonradan gelirse (ikinci kontrol) yeniden yükleme olmaz', async () => {
  const k = kur({}, { cizildi: n => n >= 2 });
  k.wc.emit('did-finish-load');
  await k.zaman.ilerle(20000);
  assert.match(k.metin(), /ilk-cizim-bos henuz bos[\s\S]*ilk-cizim arayuz cizildi/);
  assert.equal(k.wc.yeniden, 0);
});

test('pencere kapanınca bekleyen zamanlayıcılar temizlenir', async () => {
  const k = kur();
  k.wc.emit('did-finish-load');
  assert.ok(k.zaman.bekleyen() > 0);
  k.pencere.emit('closed');
  assert.equal(k.zaman.bekleyen(), 0);
});

test('gunlukYazici: zaman damgalı satır, dosya + konsol; boyut aşınca .1\'e döner; yazılamayan dizin açılışı bozmaz', () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'acilis-'));
  const konsol = [];
  const yaz = gunlukYazici({ dizin: path.join(dizin, 'alt'), simdi: () => new Date('2026-10-19T19:06:00.000Z'), konsol: s => konsol.push(s) });
  yaz('uygulama-hazir', 'electron 44');
  const dosya = path.join(dizin, 'alt', 'acilis.log');
  assert.equal(fs.readFileSync(dosya, 'utf8'), '2026-10-19T19:06:00.000Z uygulama-hazir electron 44\n');
  assert.deepEqual(konsol, ['[acilis] 2026-10-19T19:06:00.000Z uygulama-hazir electron 44']);
  fs.writeFileSync(dosya, 'x'.repeat(300 * 1024));
  yaz('yeni');
  assert.ok(fs.existsSync(`${dosya}.1`));
  assert.equal(fs.readFileSync(dosya, 'utf8').split('\n').length, 2);
  // Dizin yerine dosya konmuş: yazamaz ama atmaz.
  const bozuk = gunlukYazici({ dizin: dosya, konsol: () => {} });
  assert.doesNotThrow(() => bozuk('x'));
  fs.rmSync(dizin, { recursive: true });
});

test('temizle: boşluk toplanır, uzun satır kırpılır, belirteç / anahtar maskelenir', () => {
  assert.equal(temizle('a\n  b'), 'a b');
  assert.ok(temizle('x'.repeat(1000)).length <= 401);
  assert.equal(temizle('token=abc123def'), 'token=***');
  assert.equal(temizle('sk-test-xxxxxxxxxxx'), '***');
});

test('uygulamayiIzle: child-process-gone (GPU çöküşü) günlüğe yazılır', () => {
  const app = new EventEmitter(), satirlar = [];
  uygulamayiIzle(app, (o, a) => satirlar.push(`${o} ${a}`));
  app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: 5 });
  assert.deepEqual(satirlar, ['child-process-gone tur=GPU neden=crashed cikis=5']);
});
