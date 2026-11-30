// Canlı bağlantı (ana/canli.js) ve arayüzdeki dağıtım (arayuz/canli.js): olay → ekran eşlemesi, yeniden bağlanma
// süreleri, kullanıcı geçişinde yeniden kurma. WebSocket ve saat sahtedir; ağ yok.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('url');
const { CanliBaglanti, bekleme, wsAdresi, AZAMI_BEKLEME } = require('../ana/canli');

// Arayüz modülleri /ortak/ yolundan (bridg3:// → sunucu/public) içe aktarır; Node'da aynı klasöre çevrilir.
const ORTAK = path.join(__dirname, '..', '..', 'sunucu', 'public');
registerHooks({ resolve: (s, b, sonraki) => (s.startsWith('/ortak/') ? { url: pathToFileURL(path.join(ORTAK, s.slice(7))).href, shortCircuit: true } : sonraki(s, b)) });
const arayuz = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'canli.js')).href);

// --- Sahte WebSocket ve saat ---
function sahteOrtam() {
  const o = { soketler: [], zamanlar: [], simdi: 1_000_000 };
  o.WS = class {
    constructor(url, secenek) { Object.assign(this, { url, secenek, gonderilen: [], kapandi: false }); o.soketler.push(this); }
    send(v) { this.gonderilen.push(v); }
    close() { if (this.kapandi) return; this.kapandi = true; this.onclose?.(); }
    // denemeden: sunucu tarafı
    ac() { this.onopen?.(); }
    mesaj(v) { this.onmessage?.({ data: typeof v === 'string' ? v : JSON.stringify(v) }); }
    dus() { this.kapandi = true; this.onclose?.(); }
  };
  o.zamanla = (f, ms) => { const z = { f, ms, iptal: false }; o.zamanlar.push(z); return z; };
  o.iptal = z => { if (z) z.iptal = true; };
  // Sıradaki (iptal edilmemiş) zamanlayıcıyı çalıştırır; süresini döner.
  o.ilerle = () => { const z = o.zamanlar.find(x => !x.iptal && !x.calisti); if (!z) return null; z.calisti = true; o.simdi += z.ms; z.f(); return z.ms; };
  o.son = () => o.soketler[o.soketler.length - 1];
  return o;
}
function baglanti(o, { ayar = { sunucu: 'https://kopru.deneme/', anahtar: 'm'.repeat(64), cihaz: 'Win' }, belirtec = () => null } = {}) {
  const olaylar = [];
  const c = new CanliBaglanti({
    ayarOku: () => ayar, belirtec, erisimBasliklari: a => ({ 'x-kopru-kapi-id': a.kapi || 'k' }), olay: x => olaylar.push(x),
    WebSocket: o.WS, zamanla: o.zamanla, iptal: o.iptal, aralik: () => ({}), aralikIptal: () => {}, simdi: () => o.simdi,
  });
  return { c, olaylar };
}

test('yeniden bağlanma: 1, 2, 4 sn ve üst sınır 4 sn; açılınca baştan', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 10].map(bekleme), [1000, 2000, 4000, 4000, 4000, 4000]);
  assert.equal(AZAMI_BEKLEME, 4000);
  const o = sahteOrtam();
  const { c } = baglanti(o);
  c.baslat();
  const sureler = [];
  for (let i = 0; i < 5; i++) { o.son().dus(); sureler.push(o.ilerle()); }
  assert.deepEqual(sureler, [1000, 2000, 4000, 4000, 4000]);
  assert.equal(o.soketler.length, 6);
  o.son().ac();
  o.son().dus();
  assert.equal(o.ilerle(), 1000, 'açılmış bağlantı kopunca bekleme baştan');
});

test('kimlik: makine anahtarıyla servis gibi bağlanır (alt protokol, kapı başlığı, ws adresi)', () => {
  assert.equal(wsAdresi('https://a.b/'), 'wss://a.b/canli');
  assert.equal(wsAdresi('http://127.0.0.1:8787'), 'ws://127.0.0.1:8787/canli');
  const o = sahteOrtam();
  const { c, olaylar } = baglanti(o);
  c.baslat();
  const ws = o.son();
  assert.equal(ws.url, 'wss://kopru.deneme/canli');
  assert.deepEqual(ws.secenek.protocols, ['kopru', 'm'.repeat(64)]);
  assert.equal(ws.secenek.headers['x-kopru-kapi-id'], 'k');
  ws.ac();
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: true, terminal: false });
  ws.mesaj('pong');
  ws.mesaj('bozuk{');
  ws.mesaj({ tur: 'degisti', yol: '/gorev', kaynak: 'gorev', id: 'g1' });
  assert.deepEqual(olaylar, [{ tur: 'degisti', yol: '/gorev', kaynak: 'gorev', id: 'g1' }]);
  ws.dus();
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: false, terminal: false });
});

test('terminal kaydı varsa belirteçle bağlanır; açılamazsa bir süre makine anahtarına döner', () => {
  const o = sahteOrtam();
  const { c, olaylar } = baglanti(o, { belirtec: () => 'b'.repeat(64) });
  c.baslat();
  assert.equal(o.son().secenek.protocols[1], 'b'.repeat(64));
  o.son().dus(); // hiç açılmadı (iptal edilmiş kayıt gibi)
  o.ilerle();
  assert.equal(o.son().secenek.protocols[1], 'm'.repeat(64));
  o.son().ac();
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: true, terminal: false });
  // Ceza süresi geçince nabız belirtece döner.
  o.simdi += 6 * 60 * 1000;
  c._nabiz();
  assert.equal(o.son().secenek.protocols[1], 'b'.repeat(64));
  o.son().ac();
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: true, terminal: true });
});

test('kullanıcı geçişi: eski bağlantı kapanır, yenisi beklemeden yeni kullanıcının belirteciyle kurulur', () => {
  const o = sahteOrtam();
  const belirtecler = { yerel: 'c'.repeat(64), sema: 'r'.repeat(64) };
  let etkin = 'yerel';
  const { c, olaylar } = baglanti(o, { belirtec: () => belirtecler[etkin] });
  c.baslat();
  const eski = o.son();
  eski.ac();
  assert.equal(eski.secenek.protocols[1], belirtecler.yerel);
  olaylar.length = 0;
  etkin = 'sema';
  c.yenidenKur();
  assert.equal(eski.kapandi, true);
  assert.equal(o.soketler.length, 2, 'beklemeden yeni bağlantı');
  assert.equal(o.son().secenek.protocols[1], belirtecler.sema);
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: false, terminal: false });
  // Eski bağlantının geç gelen haberi yeni kullanıcıya gitmez.
  eski.onmessage?.({ data: JSON.stringify({ tur: 'degisti', kaynak: 'gorev' }) });
  assert.equal(olaylar.length, 0);
  o.son().ac();
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: true, terminal: true });
  // Kaydı olmayan kullanıcıya geçiş: makine anahtarı.
  etkin = 'yok';
  c.yenidenKur();
  assert.equal(o.son().secenek.protocols[1], 'm'.repeat(64));
  assert.equal(o.zamanlar.filter(z => !z.iptal && !z.calisti).length, 0, 'bekleyen yeniden bağlanma kalmaz');
});

test('nabız: terminal kaydı sonradan yapılırsa bağlantı belirteçle yenilenir; yoksa ping', () => {
  const o = sahteOrtam();
  let b = null;
  const { c } = baglanti(o, { belirtec: () => b });
  c.baslat();
  o.son().ac();
  c._nabiz();
  assert.deepEqual(o.son().gonderilen, ['ping']);
  b = 'd'.repeat(64);
  c._nabiz();
  assert.equal(o.soketler.length, 2);
  assert.equal(o.son().secenek.protocols[1], b);
});

test('kurulum yoksa bağlanmaz, 4 sn içinde yeniden bakar; kapat her şeyi durdurur', () => {
  const o = sahteOrtam();
  const ayar = {};
  const { c } = baglanti(o, { ayar });
  c.baslat();
  assert.equal(o.soketler.length, 0);
  assert.ok(o.ilerle() <= 4000);
  Object.assign(ayar, { sunucu: 'https://x', anahtar: 'a'.repeat(64) });
  o.ilerle();
  assert.equal(o.soketler.length, 1);
  c.kapat();
  assert.equal(o.son().kapandi, true);
  assert.equal(o.ilerle(), null);
});

// --- Arayüz: olay → ekran ---

test('olay → yenilenecek ekranlar', async () => {
  const { ekranlarIcin, EKRANLAR } = await arayuz();
  const h = kaynak => ekranlarIcin({ tur: 'degisti', yol: '/x', kaynak }).sort();
  assert.deepEqual(h('gorev'), ['isciler', 'sohbet']);
  assert.deepEqual(h('ayar'), ['ayarlar', 'sohbet']);
  assert.deepEqual(h('diger'), ['ayarlar', 'isciler', 'sohbet']);
  for (const k of ['acil', 'erisim', 'kilit']) assert.deepEqual(h(k), [], `${k}: Ana kalktı, Diğer menüsü açılışta okur`);
  assert.deepEqual(h('kutuphane'), ['kutuphane']);
  assert.deepEqual(h('terminal'), ['terminal']);
  for (const k of ['dosya', 'dosya_is', 'oturum', 'rutin']) assert.deepEqual(h(k), [], k);
  assert.deepEqual(ekranlarIcin({ tur: 'degisti', yol: '/gorev' }), EKRANLAR, 'eski sunucu: kaynaksız haber her şeyi');
  assert.deepEqual(ekranlarIcin({ tur: 'baglanti', acik: true }), []);
  assert.deepEqual(ekranlarIcin(null), []);
});

test('dağıtım: ekran başına birleşir, gizli pencerede bekler, yeniden bağlanınca hepsi bir kez; terminal bekleyeni hemen uyanır', async () => {
  const { canliKur, canliBagli, terminalCanli } = await arayuz();
  const { degisimBekleyici } = await import(pathToFileURL(path.join(ORTAK, 'canli.js')).href);
  let dinleyici, gorunurluk;
  const kopru = { onCanli: f => { dinleyici = f; return () => {}; }, canliDurum: async () => ({ acik: true, terminal: true }) };
  const belge = { hidden: false, addEventListener: (ad, f) => { gorunurluk = f; } };
  const cagri = [];
  const ekran = ad => ({ canli: o => cagri.push([ad, o]), canliDurum: a => cagri.push([ad, 'durum', a]) });
  const ekranlar = { sohbet: ekran('sohbet'), kutuphane: ekran('kutuphane'), ayarlar: ekran('ayarlar') };
  const zamanlar = [];
  canliKur({ kopru, ekranlar: () => ekranlar, belge, zamanla: f => zamanlar.push(f) });
  await new Promise(r => setImmediate(r));
  assert.equal(canliBagli(), true);
  assert.equal(terminalCanli(), true);
  assert.equal(cagri.filter(c => c[1] !== 'durum').length, 0, 'açılışta tazeleme yok');
  cagri.length = 0;

  dinleyici({ tur: 'degisti', kaynak: 'gorev', id: 'a' });
  dinleyici({ tur: 'degisti', kaynak: 'gorev', id: 'b' });
  dinleyici({ tur: 'degisti', kaynak: 'kutuphane', id: 'k1' });
  assert.equal(zamanlar.length, 1, 'tek zamanlayıcı');
  zamanlar.shift()();
  assert.deepEqual(cagri.map(c => c[0]).sort(), ['kutuphane', 'sohbet']);
  assert.equal(cagri.find(c => c[0] === 'sohbet')[1].id, undefined, 'farklı kayıtlar birleşince kimliksiz');
  assert.equal(cagri.find(c => c[0] === 'kutuphane')[1].id, 'k1');
  cagri.length = 0;

  // Uzak terminal: kendi işinin haberiyle bekleme hemen biter.
  const b = degisimBekleyici('terminal', 't1', () => (terminalCanli() ? 3000 : 700));
  const bas = Date.now(), p = b.bekle();
  dinleyici({ tur: 'degisti', kaynak: 'terminal', id: 't1' });
  assert.equal(await p, true);
  assert.ok(Date.now() - bas < 100);
  b.kapat();
  zamanlar.shift()(); // terminal ekranının canli işlevi yok: çağrı olmaz
  assert.deepEqual(cagri, []);

  // Pencere gizliyken uygulanmaz; görününce bir kez.
  belge.hidden = true;
  dinleyici({ tur: 'degisti', kaynak: 'ayar' });
  assert.equal(zamanlar.length, 0);
  belge.hidden = false;
  gorunurluk();
  zamanlar.shift()();
  assert.deepEqual(cagri.map(c => c[0]).sort(), ['ayarlar', 'sohbet']);
  cagri.length = 0;

  // Kopuş ve yeniden bağlanma.
  dinleyici({ tur: 'baglanti', acik: false, terminal: false });
  assert.equal(canliBagli(), false);
  assert.equal(zamanlar.length, 0);
  dinleyici({ tur: 'baglanti', acik: true, terminal: false });
  assert.equal(terminalCanli(), false);
  zamanlar.shift()();
  assert.deepEqual(cagri.filter(c => c[1] !== 'durum').map(c => c[0]).sort(), ['ayarlar', 'kutuphane', 'sohbet']);
});
