// Bekçi (ana/bekci.js): nabız, çökme, yeniden yükleme sayacı ve güvenli kip. Sahte pencere ve sahte saat; gerçek Electron gerekmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { bekciKur } = require('../ana/bekci');
const { izle } = require('../ana/acilis-teshis');

// Elle ilerletilen saat: simdi, zamanlayıcı (kur/kaldir) ve aralık.
function saat() {
  let simdi = 1000, no = 0; const isler = new Map();
  const z = {
    simdi: () => simdi,
    zamanlayici: {
      kur: (fn, ms) => { const k = { id: ++no }; isler.set(k, { fn, zaman: simdi + ms }); return k; },
      kaldir: k => isler.delete(k),
      aralik: (fn, ms) => { const k = { id: ++no }; isler.set(k, { fn, zaman: simdi + ms, ms }); return k; },
      aralikKaldir: k => isler.delete(k),
    },
    ilerle(ms) {
      const hedef = simdi + ms;
      for (;;) {
        const s = [...isler.entries()].filter(([, j]) => j.zaman <= hedef).sort((a, b) => a[1].zaman - b[1].zaman)[0];
        if (!s) break;
        simdi = s[1].zaman;
        if (s[1].ms) s[1].zaman += s[1].ms; else isler.delete(s[0]);
        s[1].fn();
      }
      simdi = hedef;
    },
  };
  return z;
}

function sahtePencere({ gorunur = true } = {}) {
  const p = new EventEmitter();
  p.gorunur = gorunur;
  p.isVisible = () => p.gorunur;
  p.isMinimized = () => false;
  p.isDestroyed = () => false;
  p.webContents = Object.assign(new EventEmitter(), { yeniden: 0, reload() { this.yeniden++; }, isDestroyed: () => false });
  return p;
}

function kur(ayar = {}, pencereAyari) {
  const s = saat(), pencere = sahtePencere(pencereAyari), satirlar = [], guvenli = [];
  const b = bekciKur(pencere, { yaz: (o, a) => satirlar.push(a === undefined ? o : `${o} ${a}`), guvenliAc: n => guvenli.push(n), simdi: s.simdi, zamanlayici: s.zamanlayici, ...ayar });
  return { s, pencere, wc: pencere.webContents, b, satirlar, guvenli, metin: () => satirlar.join('\n') };
}

test('sağlıklı arayüz: 10 sn aralıklı nabızla saatlerce yeniden yükleme ve güvenli kip yok', () => {
  const k = kur();
  for (let i = 0; i < 360; i++) { k.s.ilerle(10000); k.b.nabiz({ cizildi: true }); } // bir saat
  assert.equal(k.wc.yeniden, 0);
  assert.equal(k.b.durum.guvenli, false);
  assert.equal(k.b.durum.saglikli, true);
});

test('30 sn nabız yoksa yeniden yükler; 29 sn içinde yüklemez', () => {
  const k = kur();
  k.s.ilerle(30000);
  assert.equal(k.wc.yeniden, 0, '30 sn dolmadı (sınır aşılınca)');
  k.s.ilerle(5000);
  assert.equal(k.wc.yeniden, 1);
  assert.match(k.metin(), /nabiz-yok/);
  assert.match(k.metin(), /bekci-yeniden-yukleme nabiz yok \(deneme 1\/2\)/);
});

test('art arda 2 başarısız yükleme → güvenli kip (üçüncü yükleme denenmez)', () => {
  const k = kur();
  k.s.ilerle(40000); // 1. yeniden yükleme
  assert.equal(k.wc.yeniden, 1);
  k.s.ilerle(40000); // sağlıklı nabız gelmedi: 2. yeniden yükleme
  assert.equal(k.wc.yeniden, 2);
  assert.deepEqual(k.guvenli, []);
  k.s.ilerle(40000); // 2. de sonuçsuz → güvenli kip
  assert.equal(k.wc.yeniden, 2);
  assert.equal(k.guvenli.length, 1);
  assert.match(k.guvenli[0], /2 yeniden yukleme sonuc vermedi/);
  assert.equal(k.b.durum.guvenli, true);
  // Güvenli kipte bekçi susar: daha fazla yükleme ya da bildirim yok.
  k.s.ilerle(300000);
  assert.equal(k.wc.yeniden, 2);
  assert.equal(k.guvenli.length, 1);
});

test('yeniden yüklemeden sonra çizilmiş sayfa nabız verirse iyileşir; 60 sn sağlam kalırsa sayaç sıfırlanır', () => {
  const k = kur();
  k.s.ilerle(40000);
  assert.equal(k.b.durum.deneme, 1);
  k.b.nabiz({ cizildi: true });
  assert.match(k.metin(), /bekci-iyilesti/);
  assert.equal(k.b.durum.deneme, 1, 'hemen sıfırlanmaz: 40 sn sonra yine çökerse 2. deneme sayılır');
  for (let i = 0; i < 7; i++) { k.s.ilerle(10000); k.b.nabiz({ cizildi: true }); }
  assert.equal(k.b.durum.deneme, 0);
  assert.match(k.metin(), /bekci-sayac-sifir/);
  assert.equal(k.guvenli.length, 0);
});

test('iyileşip kısa sürede yine bozulan sayfa döngüye girmez: iki yükleme sonra güvenli kip', () => {
  const k = kur();
  k.s.ilerle(40000); k.b.nabiz({ cizildi: true }); // 1. yükleme, iyileşti
  k.s.ilerle(20000); k.b.nabiz({ cizildi: true }); k.s.ilerle(40000); // 20 sn sonra yine sustu: 2. yükleme
  assert.equal(k.wc.yeniden, 2);
  k.b.nabiz({ cizildi: true });
  k.s.ilerle(40000);
  assert.equal(k.guvenli.length, 1);
});

test('nabız var ama arayüz çizilmiyor (cizildi false) → 30 sn sonra yeniden yükler', () => {
  const k = kur();
  k.wc.emit('did-start-loading');
  for (let i = 0; i < 4; i++) { k.s.ilerle(10000); k.b.nabiz({ cizildi: false }); }
  assert.equal(k.wc.yeniden, 1);
  assert.match(k.metin(), /cizim-yok/);
  assert.equal(k.b.durum.saglikli, false);
});

test('render-process-gone (çökme) hemen yeniden yükler; clean-exit yüklemez; çökme + yükleme hatası tek hata sayılır', () => {
  const k = kur();
  k.wc.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
  assert.equal(k.wc.yeniden, 0);
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 11 });
  assert.equal(k.wc.yeniden, 1);
  k.wc.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'bridg3://uygulama/index.html', true);
  assert.equal(k.wc.yeniden, 1, 'aynı bozulmanın ikinci olayı birleşir');
  assert.equal(k.b.durum.deneme, 1);
  assert.match(k.metin(), /bekci-birlesti/);
});

test('did-fail-load: ana çerçeve yeniden yükletir; alt çerçeve ve ERR_ABORTED (-3) yüklemez', () => {
  const k = kur();
  k.wc.emit('did-fail-load', {}, -2, 'ERR_FAILED', 'bridg3://x/alt', false);
  k.wc.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'bridg3://uygulama/index.html', true);
  assert.equal(k.wc.yeniden, 0);
  k.wc.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'bridg3://uygulama/index.html', true);
  assert.equal(k.wc.yeniden, 1);
});

test('unresponsive 10 sn sürerse yeniden yükler; araya responsive girerse yüklemez', () => {
  const k = kur();
  k.wc.emit('unresponsive'); k.s.ilerle(5000); k.wc.emit('responsive'); k.s.ilerle(20000);
  assert.equal(k.wc.yeniden, 0);
  k.b.nabiz({ cizildi: true });
  k.wc.emit('unresponsive'); k.s.ilerle(10000);
  assert.equal(k.wc.yeniden, 1);
  assert.match(k.metin(), /unresponsive/);
});

test('pencere gizliyken (tepside) nabız aranmaz; görününce süre baştan sayılır', () => {
  const k = kur({}, { gorunur: false });
  k.s.ilerle(600000);
  assert.equal(k.wc.yeniden, 0, 'gizli sayfa zamanlayıcıları kısılır: hata sayılmaz');
  k.pencere.gorunur = true; k.pencere.emit('show');
  k.s.ilerle(25000);
  assert.equal(k.wc.yeniden, 0);
  k.s.ilerle(10000);
  assert.equal(k.wc.yeniden, 1);
});

test('uyanma: bilgisayar uykudan dönünce gecikmiş süre hata sayılmaz', () => {
  const k = kur();
  k.s.ilerle(20000); k.b.nabiz({ cizildi: true });
  k.s.ilerle(25000); k.b.uyandi(); // 8 saatlik uyku simülasyonu: saat atladı
  k.s.ilerle(10000);
  assert.equal(k.wc.yeniden, 0);
});

test('sifirla(): güvenli kipten "Yeniden yükle" sayaçları sıfırlar, bekçi yeniden çalışır', () => {
  const k = kur();
  k.s.ilerle(130000);
  assert.equal(k.b.durum.guvenli, true);
  k.b.sifirla();
  assert.equal(k.b.durum.guvenli, false);
  assert.equal(k.b.durum.deneme, 0);
  k.s.ilerle(40000);
  assert.equal(k.wc.yeniden, 3, 'sayaç sıfırlandığı için yeniden yükleme hakkı yenilendi');
});

test('pencere kapanınca bekçi durur', () => {
  const k = kur();
  k.pencere.emit('closed');
  k.s.ilerle(300000);
  assert.equal(k.wc.yeniden, 0);
});

test('acilis-teshis izle(kurtar): yeniden yükleme kararı bekçiye bırakılır (tek hak yerine sayaç)', () => {
  const k = kur();
  const zamanlayici = { kur: () => ({}), kaldir: () => {} };
  izle(k.pencere, { yaz: () => {}, goster: () => {}, zamanlayici, kurtar: n => k.b.yenile(n) });
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.equal(k.wc.yeniden, 1, 'izle ve bekçi aynı olayda tek yükleme yapar');
  k.s.ilerle(5000);
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.equal(k.wc.yeniden, 2);
  k.s.ilerle(5000);
  k.wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.equal(k.wc.yeniden, 2);
  assert.equal(k.guvenli.length, 1);
});
