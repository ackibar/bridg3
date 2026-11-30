// Açılır bildirim penceresi (ana/acilir.js) sınır testleri: kural sınırları (kapalı düzey, "Dene" (zorla), sessiz),
// zamanlayıcı sınırları (kalıcı kart, ara kartın 15 sn'lik ömrü, fare üstünde duraklama, altından çıkınca en az 3 sn),
// IPC güvenliği (başka pencerenin iletileri yok sayılır), cevap sınırları (eylemsiz kart, çift cevap, cevap hatası),
// cevap beklerken kartın kaldırılması), pencere yerleşimi ve ekranın çıkarılması.
// Electron, ağ ve süreç sahte; zamanlayıcılar node:test'in sahte saatleriyle.

process.env.YM_ANAHTAR = 'deneme-anahtar';
const test = require('node:test');
const assert = require('node:assert/strict');
const { kur, GEN } = require('../ana/acilir');
const kural = require('../ana/acilir-kural');

// Sahte Electron ortamı. pencereler[0].webContents, açılır pencerenin iletilerinin kaynağıdır (bizden kontrolü).
function sahte(ayar, ek = {}) {
  const gonderilen = [], dinleyici = {}, pencereler = [], odak = [], acilan = [];
  const ekranlar = { birincil: { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1050 } },
    imlecin: { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1050 } } };
  const screen = {
    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
    getDisplayNearestPoint: () => ekranlar.imlecin,
    getPrimaryDisplay: () => ekranlar.birincil,
    on: (k, fn) => { dinleyici[`screen:${k}`] = fn; },
  };
  class Pencere {
    constructor(o) {
      this.secenek = o; pencereler.push(this);
      this.webContents = { send: (k, d) => gonderilen.push([k, d]), once: (_e, fn) => setImmediate(fn), on() {}, setWindowOpenHandler() {} };
      this.gorunur = false; this.yok = false; this.sinir = null;
    }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} loadURL(u) { this.url = u; }
    on(e, fn) { if (e === 'closed') this.kapandiFn = fn; }
    isDestroyed() { return this.yok; }
    isVisible() { return this.gorunur; }
    hide() { this.gorunur = false; }
    showInactive() { this.gorunur = true; }
    setBounds(a) { this.sinir = a; }
    destroy() { this.yok = true; }
    kapandi() { this.kapandiFn?.(); }
  }
  const a = kur({
    BrowserWindow: Pencere, screen, ipcMain: { on: (k, fn) => { dinleyici[k] = fn; } },
    app: { focus: o => odak.push(o) }, MAC: false,
    ayar, durum: () => ({ pencereOdakta: false, gorunur: [] }), ac: h => acilan.push(h),
    metin: () => ({ fazla: n => `+${n}`, kapat: 'Kapat', daralt: 'Daralt', izinVer: 'İzin ver', baslat: 'Başlat',
      reddet: 'Reddet', bridg3te: "Bridg3'te", sonuc: x => `Sonuç: ${x}`, sessiziKapat: 'Sessiz kapat', birSaatSessiz: '1 saat sessiz' }),
    cevap: async () => null, ...ek,
  });
  return { a, gonderilen, dinleyici, pencereler, odak, acilan, ekranlar,
    bekle: () => new Promise(r => setImmediate(r)),
    durumlar: () => gonderilen.filter(([k]) => k === 'acilir-durum').map(([, d]) => d),
    gonderen: () => pencereler[0]?.webContents };
}

test('sınır: kapalı düzeyde olay kart açmaz, pencere bile kurulmaz', async () => {
  const s = sahte(() => ({ duzey: 'kapali', ses: false }));
  assert.equal(s.a.olay({ kimlik: 'x', tur: 'bitti' }), false);
  assert.equal(s.a.olay(null), false);
  assert.equal(s.a.olay(undefined), false);
  await s.bekle();
  assert.equal(s.pencereler.length, 0);
  assert.deepEqual(s.gonderilen, []);
});

test('sınır: "Dene" (zorla) kapalı düzeyde de kart çıkar ve 15 sn sonra kendiliğinden kapanır', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'kapali', ses: false }));
  assert.equal(s.a.olay({ kimlik: 'x', tur: 'bitti' }, { zorla: true }), true);
  await s.bekle();
  assert.equal(s.a.yigin.ogeler.length, 1);
  const kart = s.a.yigin.ogeler[0];
  assert.equal(kart.kalici, false);
  assert.equal(kart.sure, kural.SURE_MS);
  t.mock.timers.tick(kural.SURE_MS - 1);
  assert.equal(s.a.yigin.ogeler.length, 1, 'süre dolmadan kapanmaz');
  t.mock.timers.tick(1);
  assert.equal(s.a.yigin.ogeler.length, 0, 'süre dolunca kapanır');
  assert.deepEqual(s.durumlar().at(-1).ogeler, []);
});

test('sınır: önemli kart kalıcıdır (süresi yok), dene kartı 15 sn sonra kapanır', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'k1', tur: 'bitti' });
  s.a.olay({ kimlik: 'a1', tur: 'bitti' }, { zorla: true });
  await s.bekle();
  const kartlar = Object.fromEntries(s.a.yigin.ogeler.map(k => [k.kimlik, k]));
  assert.equal(kartlar.k1.sure, null);
  assert.equal(kartlar.k1.kalici, true);
  assert.equal(kartlar.a1.sure, kural.SURE_MS);
  t.mock.timers.tick(kural.SURE_MS - 1);
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['k1', 'a1']);
  t.mock.timers.tick(1);
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['k1'], 'önemli kart kendiliğinden kapanmaz');
});

test('sınır: fare üstündeyken süre durur, altından çıkınca en az 3 saniye; kalıcı kart etkilenmez', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'k1', tur: 'bitti' });
  s.a.olay({ kimlik: 'a1', tur: 'bitti' }, { zorla: true });
  await s.bekle();
  t.mock.timers.tick(kural.SURE_MS - 1000); // 14 sn geçti, 1 sn kaldı
  s.dinleyici['acilir-fare']({ sender: s.gonderen() }, true);
  t.mock.timers.tick(60000);
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['k1', 'a1'], 'fare üstündeyken kart kapanmaz');
  s.dinleyici['acilir-fare']({ sender: s.gonderen() }, false);
  t.mock.timers.tick(2999);
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['k1', 'a1'], 'fare çıkınca en az 3 saniye beklenir');
  t.mock.timers.tick(1);
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['k1'], 'süre dolunca yalnız ara kart kapanır');
});

test('sınır: fare üstündeyken eklenen kart için zamanlayıcı hiç kurulmaz, çıkınca tam süre yeniden kurulur', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'a1', tur: 'bitti' }, { zorla: true });
  await s.bekle();
  s.dinleyici['acilir-fare']({ sender: s.gonderen() }, true);
  s.a.olay({ kimlik: 'a2', tur: 'bitti' }, { zorla: true });
  t.mock.timers.tick(5000);
  assert.equal(s.a.yigin.ogeler.length, 2, 'fare üstündeyken hiçbiri kapanmaz');
  s.dinleyici['acilir-fare']({ sender: s.gonderen() }, false);
  t.mock.timers.tick(kural.SURE_MS - 1);
  assert.equal(s.a.yigin.ogeler.length, 2, 'fare çıkınca süre baştan kurulur');
  t.mock.timers.tick(1);
  assert.equal(s.a.yigin.ogeler.length, 0);
});

test('sınır: başka pencerenin iletileri yok sayılır (kart kalmaz, pencere taşınmaz)', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'x', tur: 'bitti' });
  await s.bekle();
  const yabanci = { sender: {} };
  s.dinleyici['acilir-boy'](yabanci, 100);
  s.dinleyici['acilir-tikla'](yabanci, 'x');
  s.dinleyici['acilir-cevap'](yabanci, 'x', { karar: 'izin' });
  s.dinleyici['acilir-fazla'](yabanci);
  s.dinleyici['acilir-kapat'](yabanci, 'x');
  s.dinleyici['acilir-fare'](yabanci, true);
  s.dinleyici['acilir-sessiz'](yabanci);
  assert.equal(s.a.yigin.ogeler.length, 1, 'kart kalmalı');
  assert.equal(s.pencereler[0].sinir, null, 'pencere taşınmamalı');
  assert.equal(s.acilan.length, 0, 'hedefe gidilmemeli');
});

test('sınır: boy 4 pikselin altındaysa pencere gizlenir, üstündeyse çalışma alanının sağ altına yerleşir', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'x', tur: 'bitti' });
  await s.bekle();
  const p = s.pencereler[0];
  s.dinleyici['acilir-boy']({ sender: p.webContents }, 3);
  assert.equal(p.sinir, null);
  assert.equal(p.gorunur, false, 'gizli pencere');
  s.dinleyici['acilir-boy']({ sender: p.webContents }, 200);
  assert.deepEqual(p.sinir, { x: 1916 - GEN, y: 846, width: GEN, height: 200 });
  assert.equal(p.gorunur, true, 'pencere odak çalmadan görünür');
});

test('sınır: imlecin ekranı çıkarılınca pencere birincil ekrana düşer, başka ekran çıkarsa yer değiştirmez', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'x', tur: 'bitti' });
  await s.bekle();
  s.dinleyici['acilir-boy']({ sender: s.gonderen() }, 200);
  const ilk = s.pencereler[0].sinir;
  s.ekranlar.birincil = { id: 3, workArea: { x: 0, y: 0, width: 1024, height: 768 } };
  s.dinleyici['screen:display-removed'](null, { id: 9 });
  assert.deepEqual(s.pencereler[0].sinir, ilk, 'başka ekran çıktıysa yer değişmez');
  s.dinleyici['screen:display-removed'](null, { id: 1 });
  assert.deepEqual(s.pencereler[0].sinir, { x: 1020 - GEN, y: 564, width: GEN, height: 200 });
});

test('sınır: karta tıklanınca hedefe gidilir, hedef yoksa sohbet açılır; Mac\'te uygulama öne gelir', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { MAC: true });
  s.a.olay({ kimlik: 'x', tur: 'bitti', hedef: { bolum: 'tezgah' } });
  s.a.olay({ kimlik: 'y', tur: 'bitti' });
  await s.bekle();
  s.dinleyici['acilir-tikla']({ sender: s.gonderen() }, 'x');
  assert.deepEqual(s.acilan, [{ bolum: 'tezgah' }]);
  assert.deepEqual(s.odak, [{ steal: true }], 'panel etkinleşmez: Bridg3 öne gelir');
  s.dinleyici['acilir-tikla']({ sender: s.gonderen() }, 'y');
  assert.deepEqual(s.acilan[1], { bolum: 'sohbet' });
  s.dinleyici['acilir-tikla']({ sender: s.gonderen() }, 'yok');
  assert.equal(s.acilan.length, 2, 'olmayan kart tıklanamaz');
});

test('sınır: Mac\'te panel, Windows\'ta araç çubuğu; pencere odak çalmaz, görev çubuğunda görünmez', async () => {
  const mac = sahte(() => ({ duzey: 'onemli', ses: false }), { MAC: true });
  mac.a.olay({ kimlik: 'x', tur: 'bitti' });
  await mac.bekle();
  const o = mac.pencereler[0].secenek;
  assert.equal(o.type, 'panel');
  assert.equal(o.skipTaskbar, true);
  assert.equal(o.focusable, false);
  assert.equal(o.alwaysOnTop, true);
  assert.equal(o.transparent, true);
  assert.equal(o.frame, false);
  assert.equal(o.acceptFirstMouse, true);
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.nodeIntegration, false);
  assert.equal(o.webPreferences.sandbox, true);
  const win = sahte(() => ({ duzey: 'onemli', ses: false }), { MAC: false });
  win.a.olay({ kimlik: 'x', tur: 'bitti' });
  await win.bekle();
  assert.equal(win.pencereler[0].secenek.type, 'toolbar');
});

test('sınır: karttan cevap sonucu gösterir, eylemi kapatır ve 2 saniyede kartı kaldırır', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { cevap: async () => 'izin' });
  s.a.olay({ kimlik: 'i1', tur: 'izin', eylem: { tur: 'izin' }, izinId: 'r1' });
  await s.bekle();
  await s.dinleyici['acilir-cevap']({ sender: s.gonderen() }, 'i1', { karar: 'izin' });
  const kart = s.a.yigin.bul('i1');
  assert.equal(kart.sonuc, 'izin');
  assert.equal(kart.eylem, null, 'eylem düşer, ikinci cevap engellenir');
  assert.equal(kart.baslik, 'Sonuç: izin');
  assert.equal(s.durumlar().at(-1).ogeler[0].baslik, 'Sonuç: izin');
  t.mock.timers.tick(kural.CEVAP_KAPANIS_MS - 1);
  assert.ok(s.a.yigin.bul('i1'), 'sonuç 2 saniye görünür');
  t.mock.timers.tick(1);
  assert.equal(s.a.yigin.bul('i1'), null);
});

test('sınır: eylemsiz ya da olmayan kart cevaplanamaz, ikinci cevap gönderilmez', async () => {
  let sayac = 0;
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { cevap: async () => { sayac++; return 'izin'; } });
  s.a.olay({ kimlik: 'x', tur: 'bitti' });
  s.a.olay({ kimlik: 'i1', tur: 'izin', eylem: { tur: 'izin' }, izinId: 'r1' });
  await s.bekle();
  await s.dinleyici['acilir-cevap']({ sender: s.gonderen() }, 'x', { karar: 'izin' });
  await s.dinleyici['acilir-cevap']({ sender: s.gonderen() }, 'yok', { karar: 'izin' });
  assert.equal(s.a.yigin.bul('x').sonuc, null, 'eylemsiz kart cevaplanamaz');
  assert.equal(s.a.yigin.bul('x').eylem, null);
  assert.equal(sayac, 0, 'cevap hiç gönderilmedi');
  await s.dinleyici['acilir-cevap']({ sender: s.gonderen() }, 'i1', { karar: 'izin' });
  await s.dinleyici['acilir-cevap']({ sender: s.gonderen() }, 'i1', { karar: 'red' });
  assert.equal(sayac, 1, 'cevap bir kez gönderilir');
  assert.equal(s.a.yigin.bul('i1').sonuc, 'izin');
});

test('sınır: cevap hatası ya da boş cevap kartı "geçersiz" ile kapatır', async () => {
  const hatali = sahte(() => ({ duzey: 'onemli', ses: false }), { cevap: async () => { throw new Error('çöktü'); } });
  hatali.a.olay({ kimlik: 'i1', tur: 'izin', eylem: { tur: 'izin' }, izinId: 'r1' });
  await hatali.bekle();
  await hatali.dinleyici['acilir-cevap']({ sender: hatali.gonderen() }, 'i1', { karar: 'izin' });
  assert.equal(hatali.a.yigin.bul('i1').sonuc, 'gecersiz');
  const bos = sahte(() => ({ duzey: 'onemli', ses: false }), { cevap: async () => null });
  bos.a.olay({ kimlik: 'i1', tur: 'izin', eylem: { tur: 'izin' }, izinId: 'r1' });
  await bos.bekle();
  await bos.dinleyici['acilir-cevap']({ sender: bos.gonderen() }, 'i1', { karar: 'izin' });
  assert.equal(bos.a.yigin.bul('i1').sonuc, 'gecersiz');
});

test('sınır: cevap beklerken kart kaldırılırsa sonuç gösterilmez, kart geri gelmez', async () => {
  let bitti;
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { cevap: () => new Promise(r => { bitti = r; }) });
  s.a.olay({ kimlik: 'i1', tur: 'izin', eylem: { tur: 'izin' }, izinId: 'r1' });
  await s.bekle();
  const is = s.dinleyici['acilir-cevap']({ sender: s.gonderen() }, 'i1', { karar: 'izin' });
  s.a.kaldir('i1');
  const sayi = s.durumlar().length;
  bitti('izin');
  await is;
  assert.equal(s.a.yigin.bul('i1'), null);
  assert.deepEqual(s.durumlar().at(-1).ogeler, []);
  assert.equal(s.durumlar().length, sayi, 'kaldırılmış kart için yeni durum gönderilmez');
});

test('sınır: sessiz modda kart gösterilmez, sessizde bildirilir', async () => {
  const cevrilen = [];
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { sessiz: () => true, sessizdeBildirim: b => cevrilen.push(b) });
  assert.equal(s.a.olay({ kimlik: 'x', tur: 'bitti' }), true);
  await s.bekle();
  assert.equal(cevrilen.length, 1);
  assert.equal(s.a.yigin.ogeler.length, 0);
  assert.equal(s.pencereler.length, 0, 'pencere açılmaz');
});

test('sınır: sessiz durumunun metni arayüze doğru gider, sessiz düğmesi durumu değiştirir', async () => {
  let sessiz = false, sayac = 0;
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { sessiz: () => sessiz, sessiziDegistir: () => { sayac++; } });
  s.a.olay({ kimlik: 'x', tur: 'bitti' });
  await s.bekle();
  let son = s.durumlar().at(-1);
  assert.equal(son.sessiz, false);
  assert.equal(son.sessizMetni, '1 saat sessiz');
  sessiz = true;
  s.a.yenile();
  son = s.durumlar().at(-1);
  assert.equal(son.sessiz, true);
  assert.equal(son.sessizMetni, 'Sessiz kapat');
  s.dinleyici['acilir-sessiz']({ sender: s.gonderen() });
  assert.equal(sayac, 1);
});

test('sınır: aynı kimlikle gelen ikinci kart yeni kart açmaz, yerinde güncellenir', async () => {
  const s = sahte(() => ({ duzey: 'hepsi', ses: false }));
  s.a.olay({ kimlik: 's1', tur: 'ara', baslik: 'Ara' });
  s.a.olay({ kimlik: 's1', tur: 'bitti', baslik: 'İş bitti' });
  await s.bekle();
  assert.equal(s.a.yigin.ogeler.length, 1);
  const kart = s.a.yigin.ogeler[0];
  assert.equal(kart.tur, 'bitti');
  assert.equal(kart.baslik, 'İş bitti');
});

test('sınır: kimlik metne, başlık ve özet metne çevrilir; eksik alanlar boş kalır', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 42, tur: 'bitti' });
  await s.bekle();
  const kart = s.a.yigin.ogeler[0];
  assert.equal(kart.kimlik, '42');
  assert.equal(kart.baslik, '');
  assert.equal(kart.ozet, '');
  assert.deepEqual(kart.kaynak, {});
  for (const alan of ['hedef', 'anahtar', 'istasyon', 'eylem', 'izinId', 'sonuc']) assert.equal(kart[alan], null, alan);
});

test('sınır: "+N" açılınca bekleyenler görünür, kapanınca daralır', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  for (const kimlik of ['a', 'b', 'c', 'd', 'e']) s.a.olay({ kimlik, tur: 'bitti' });
  await s.bekle();
  const ilk = s.durumlar().at(-1);
  assert.equal(ilk.ogeler.length, 3);
  assert.equal(ilk.fazla, 2);
  assert.equal(ilk.fazlaMetni, '+2');
  s.dinleyici['acilir-fazla']({ sender: s.gonderen() });
  const genis = s.durumlar().at(-1);
  assert.equal(genis.ogeler.length, 5);
  assert.equal(genis.fazla, 0);
  assert.equal(genis.fazlaMetni, 'Daralt');
  s.dinleyici['acilir-fazla']({ sender: s.gonderen() });
  assert.equal(s.a.yigin.genis, false);
  assert.equal(s.durumlar().at(-1).ogeler.length, 3);
});

test('sınır: koşula uyan kartlar topluca kaldırılır, son kart kalkınca pencere gizlenir', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'a', tur: 'bitti' });
  s.a.olay({ kimlik: 'b', tur: 'bitti' });
  await s.bekle();
  s.dinleyici['acilir-boy']({ sender: s.gonderen() }, 200);
  assert.equal(s.pencereler[0].gorunur, true, 'pencere görünür');
  assert.deepEqual(s.a.kaldirSuz(x => x.kimlik === 'a'), ['a']);
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['b']);
  assert.deepEqual(s.a.kaldirSuz(x => x.kimlik === 'yok'), []);
  s.a.kaldir('b');
  assert.deepEqual(s.durumlar().at(-1).ogeler, []);
  assert.equal(s.pencereler[0].gorunur, false, 'son kart kalkınca pencere gizlenir');
});

test('sınır: kullanıcının baktığı sohbetin kartı görünür yer değişince kapanır', async () => {
  let gorunur = [];
  const s = sahte(() => ({ duzey: 'onemli', ses: false }), { durum: () => ({ pencereOdakta: true, gorunur }) });
  s.a.olay({ kimlik: 'c1', tur: 'bitti', anahtar: 's1' });
  s.a.olay({ kimlik: 'c2', tur: 'bitti', anahtar: 's2' });
  await s.bekle();
  assert.equal(s.a.yigin.ogeler.length, 2);
  gorunur = ['s:s1'];
  s.a.gorunurDegisti();
  assert.deepEqual(s.a.yigin.ogeler.map(k => k.kimlik), ['c2']);
});

test('sınır: sessize geçince tüm kartlar kapanır, zamanlayıcılar durur, pencere gizlenir', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'a1', tur: 'izin' });
  s.a.olay({ kimlik: 'k1', tur: 'bitti' });
  await s.bekle();
  s.a.sessizeGec();
  assert.equal(s.a.yigin.ogeler.length, 0);
  assert.equal(s.a.yigin.genis, false);
  assert.equal(s.pencereler[0].gorunur, false);
  t.mock.timers.tick(60000);
  assert.equal(s.a.yigin.ogeler.length, 0);
});

test('sınır: pencere kapandıktan sonra yeni kart yeni pencere açar', async () => {
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'x', tur: 'bitti' });
  await s.bekle();
  s.pencereler[0].kapandi();
  s.a.olay({ kimlik: 'y', tur: 'bitti' });
  await s.bekle();
  assert.equal(s.pencereler.length, 2);
  assert.equal(s.a.yigin.ogeler.length, 2);
});

test('sınır: kapatma pencereyi yok eder, kartları silmez, zamanlayıcılar durur', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = sahte(() => ({ duzey: 'onemli', ses: false }));
  s.a.olay({ kimlik: 'a1', tur: 'bitti' }, { zorla: true });
  await s.bekle();
  s.a.kapat();
  assert.equal(s.pencereler[0].isDestroyed(), true);
  t.mock.timers.tick(60000);
  assert.equal(s.a.yigin.ogeler.length, 1, 'kapatma kartı silmez');
});
