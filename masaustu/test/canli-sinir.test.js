// canli.js sınır testleri: geri çekilme, kimlik/ceza, mesaj ayrıştırma, nabız ve IPC bağlama.
// WebSocket, zamanlayıcılar ve IPC sahtedir; gerçek ağ ya da Electron yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  CanliBaglanti, ipcBagla, bekleme, wsAdresi,
  ILK_BEKLEME, AZAMI_BEKLEME, NABIZ_MS,
} = require('../ana/canli');

const ANAHTAR = 'm'.repeat(64);
const BELIRTEC = 'b'.repeat(64);
const SUNUCU = 'https://kopru.deneme';
const CEZA_MS = 5 * 60 * 1000;

function ortam() {
  const o = {
    soketler: [], zamanlar: [], araliklar: [], simdi: 5_000_000,
    wsHatasi: false, gonderHatasi: false, baslikHatasi: false,
  };
  o.WS = class {
    constructor(url, secenek) {
      if (o.wsHatasi) throw new Error('ws yok');
      Object.assign(this, { url, secenek, gonderilen: [], kapandi: false });
      o.soketler.push(this);
    }
    send(v) { if (o.gonderHatasi) throw new Error('gönderilemedi'); this.gonderilen.push(v); }
    close() { if (this.kapandi) return; this.kapandi = true; this.onclose?.(); }
    ac() { this.onopen?.(); }
    mesaj(v) { this.onmessage?.({ data: typeof v === 'string' ? v : JSON.stringify(v) }); }
    dus() { if (this.kapandi) return; this.kapandi = true; this.onclose?.(); }
  };
  o.zamanla = (f, ms) => { const z = { f, ms, iptal: false, calisti: false }; o.zamanlar.push(z); return z; };
  o.iptal = z => { if (z) z.iptal = true; };
  o.aralik = (f, ms) => { const a = { f, ms, iptal: false }; o.araliklar.push(a); return a; };
  o.aralikIptal = a => { if (a) a.iptal = true; };
  o.son = () => o.soketler[o.soketler.length - 1];
  o.etkin = () => o.zamanlar.filter(z => !z.iptal && !z.calisti);
  o.ilerle = () => {
    const z = o.etkin()[0];
    if (!z) return null;
    z.calisti = true;
    o.simdi += z.ms;
    z.f();
    return z.ms;
  };
  return o;
}

function kur(o, secenek = {}) {
  const ayar = secenek.ayar === undefined ? { sunucu: SUNUCU, anahtar: ANAHTAR } : secenek.ayar;
  const olaylar = [];
  const c = new CanliBaglanti({
    ayarOku: secenek.ayarOku || (() => ayar),
    belirtec: secenek.belirtec || (() => null),
    erisimBasliklari: secenek.basliklar || (a => {
      if (o.baslikHatasi) throw new Error('başlık yok');
      return { 'x-kopru-kapi-id': a?.kapi || 'k' };
    }),
    olay: secenek.olay || (x => olaylar.push(x)),
    WebSocket: secenek.WebSocket === undefined ? o.WS : secenek.WebSocket,
    zamanla: o.zamanla, iptal: o.iptal, aralik: o.aralik, aralikIptal: o.aralikIptal,
    simdi: () => o.simdi,
  });
  return { c, olaylar, ayar };
}

function geciciDepo() {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'canli-sinir-'));
  fs.mkdirSync(path.join(dizin, 'mcp'));
  fs.writeFileSync(path.join(dizin, 'mcp', 'istemci.js'),
    "module.exports = { erisimBasliklari: a => ({ 'x-kopru-kapi-id': String(a && a.kapi) }) };\n");
  return dizin;
}
function depoSil(dizin) {
  fs.rmSync(path.join(dizin, 'mcp', 'istemci.js'), { force: true });
  fs.rmdirSync(path.join(dizin, 'mcp'));
  fs.rmdirSync(dizin);
}

test('bekleme: negatif ve taşan deneme sayıları üst sınırı aşmaz', () => {
  assert.equal(ILK_BEKLEME, 1000);
  assert.equal(AZAMI_BEKLEME, 4000);
  assert.equal(NABIZ_MS, 25000);
  assert.deepEqual([-Infinity, -1, -0.5, 0].map(bekleme), [1000, 1000, 1000, 1000]);
  assert.equal(bekleme(1), 2000);
  assert.equal(bekleme(2), 4000);
  assert.equal(bekleme(2.1), 4000);
  assert.equal(bekleme(Number.MAX_SAFE_INTEGER), 4000);
  assert.equal(bekleme(Infinity), 4000);
});
test.todo('bekleme(NaN) NaN döndürüyor; deneme sayısı sayı değilse zamanlayıcıya NaN süre geçiyor');
test('wsAdresi: http/https şeması, sondaki eğik çizgiler ve boş sunucu', () => {
  assert.equal(wsAdresi('https://kopru.deneme/'), 'wss://kopru.deneme/canli');
  assert.equal(wsAdresi('http://127.0.0.1:8787'), 'ws://127.0.0.1:8787/canli');
  assert.equal(wsAdresi('http://a/b///'), 'ws://a/b/canli');
  assert.equal(wsAdresi('ws://a'), 'ws://a/canli');
  assert.equal(wsAdresi('wss://a/'), 'wss://a/canli');
  assert.equal(wsAdresi(''), '/canli');
  assert.equal(wsAdresi(null), 'null/canli');
  assert.equal(wsAdresi(undefined), 'undefined/canli');
});
test('kimlikSec: eksik sunucu/anahtar ve fırlatan belirteç makine anahtarına döner', () => {
  const o = ortam();
  assert.equal(kur(o, { ayar: {} }).c.kimlikSec(), null);
  const eksikler = [
    { sunucu: '' }, { sunucu: null }, { anahtar: ANAHTAR },
    { sunucu: SUNUCU, anahtar: '' }, { sunucu: SUNUCU, anahtar: 0 },
  ];
  for (const ayar of eksikler) {
    assert.equal(kur(o, { ayar }).c.kimlikSec(), null, JSON.stringify(ayar));
  }
  const makine = kur(o).c.kimlikSec();
  assert.deepEqual([makine.sunucu, makine.anahtar, makine.terminal], [SUNUCU, ANAHTAR, false]);
  const kim = kur(o, { belirtec: () => BELIRTEC }).c.kimlikSec();
  assert.deepEqual([kim.anahtar, kim.terminal], [BELIRTEC, true]);
  const firla = kur(o, { belirtec: () => { throw new Error('belirteç yok'); } }).c.kimlikSec();
  assert.deepEqual([firla.anahtar, firla.terminal], [ANAHTAR, false]);
  for (const b of ['', 0, false, null, undefined]) {
    assert.equal(kur(o, { belirtec: () => b }).c.kimlikSec().anahtar, ANAHTAR, String(b));
  }
});
test.todo('ayarOku fırlatırsa kimlikSec ve baslat da fırlatıyor; doğrudan kullanan çağıran için bağlantı döngüsü kurulmuyor');
test('kimlikSec: ceza bitiş anında biter, farklı anahtarı etkilemez', () => {
  const o = ortam();
  const { c } = kur(o, { belirtec: () => BELIRTEC });
  c.cezali = { anahtar: BELIRTEC, bitis: o.simdi + 1000 };
  assert.equal(c.kimlikSec().anahtar, ANAHTAR);
  o.simdi += 999;
  assert.equal(c.kimlikSec().anahtar, ANAHTAR);
  o.simdi += 1;
  assert.equal(c.kimlikSec().anahtar, BELIRTEC);
  c.cezali = { anahtar: 'x'.repeat(64), bitis: o.simdi + 1000 };
  assert.equal(c.kimlikSec().anahtar, BELIRTEC);
  c.cezali = { anahtar: BELIRTEC };
  assert.equal(c.kimlikSec().anahtar, BELIRTEC);
});
test('_ac: WS kurulamazsa bekleme 1→2→4 sn artar; başlık hatası da düşürür', () => {
  const o = ortam();
  o.wsHatasi = true;
  const { c } = kur(o);
  assert.equal(c.baslat(), c);
  assert.equal(o.soketler.length, 0);
  assert.deepEqual([o.ilerle(), o.ilerle(), o.ilerle()], [1000, 2000, 4000]);
  o.wsHatasi = false;
  o.ilerle();
  assert.equal(o.soketler.length, 1);
  c.kapat();
  const o2 = ortam();
  o2.baslikHatasi = true;
  const { c: c2 } = kur(o2);
  c2.baslat();
  assert.equal(o2.soketler.length, 0);
  assert.equal(o2.etkin()[0].ms, 1000);
  o2.baslikHatasi = false;
  o2.ilerle();
  assert.equal(o2.soketler.length, 1);
  c2.kapat();
  const c3 = kur(o2, { WebSocket: null }).c;
  c3.baslat();
  assert.equal(o2.etkin().length, 1);
  c3.kapat();
  assert.equal(o2.ilerle(), null);
});
test('onmessage: pong, bozuk JSON ve ilkel değerler yok sayılır; nesne/dizi olay olur', () => {
  const o = ortam();
  const { c, olaylar } = kur(o);
  c.baslat();
  o.son().ac();
  olaylar.length = 0;
  for (const v of ['pong', 'bozuk{', '', 'null', 'true', '42', '"metin"', ' ', '{']) o.son().mesaj(v);
  assert.deepEqual(olaylar, []);
  o.son().mesaj({ tur: 'degisti', yol: '/gorev', kaynak: 'gorev', id: 'g1' });
  assert.deepEqual(olaylar, [{ tur: 'degisti', yol: '/gorev', kaynak: 'gorev', id: 'g1' }]);
  olaylar.length = 0;
  o.son().mesaj([{ tur: 'degisti' }]);
  assert.deepEqual(olaylar, [[{ tur: 'degisti' }]]);
  olaylar.length = 0;
  const haber = { tur: 'degisti', kaynak: 'gorev', ek: { derin: [1, 2] } };
  o.son().mesaj(haber);
  assert.deepEqual(olaylar, [haber]);
});
test('eski soket: mesaj, açılış ve kapanış yeni bağlantıyı etkilemez', () => {
  const o = ortam();
  const { c, olaylar } = kur(o);
  c.baslat();
  const eski = o.son();
  eski.ac();
  c.yenidenKur();
  const yeni = o.son();
  assert.notEqual(yeni, eski);
  assert.equal(eski.kapandi, true);
  olaylar.length = 0;
  eski.ac();
  eski.mesaj({ tur: 'degisti', id: 'eski' });
  eski.dus();
  assert.deepEqual(olaylar, []);
  assert.equal(o.etkin().length, 0, 'eski soketin kapanışı yeniden bağlanma planlamaz');
  assert.equal(c.durum().acik, false);
  yeni.ac();
  assert.deepEqual(olaylar.pop(), { tur: 'baglanti', acik: true, terminal: false });
  assert.equal(o.araliklar.filter(a => !a.iptal).length, 1);
  c.kapat();
});
test('onclose: açılmadan kapanan belirteç cezalanır; makine anahtarı ve açılmış bağlantı cezalanmaz', () => {
  const o = ortam();
  const { c } = kur(o, { belirtec: () => BELIRTEC });
  c.baslat();
  o.son().dus();
  assert.deepEqual(c.cezali, { anahtar: BELIRTEC, bitis: o.simdi + CEZA_MS });
  assert.equal(o.ilerle(), 1000);
  assert.equal(o.son().secenek.protocols[1], ANAHTAR);
  c.kapat();
  const o2 = ortam();
  const { c: c2 } = kur(o2, { belirtec: () => BELIRTEC });
  c2.baslat();
  o2.son().ac();
  o2.son().dus();
  assert.equal(c2.cezali, null);
  assert.equal(o2.ilerle(), 1000);
  assert.equal(o2.son().secenek.protocols[1], BELIRTEC);
  const o3 = ortam();
  const { c: c3 } = kur(o3);
  c3.baslat();
  o3.son().dus();
  assert.equal(c3.cezali, null);
  assert.equal(o3.ilerle(), 1000);
  assert.equal(o3.son().secenek.protocols[1], ANAHTAR);
});
test('nabız: aralık açılışta kurulur, kapanışta temizlenir; gönderim hatası yutulur', () => {
  const o = ortam();
  const { c } = kur(o);
  c.baslat();
  assert.equal(o.araliklar.length, 0);
  o.son().ac();
  assert.equal(o.araliklar.length, 1);
  const a = o.araliklar[0];
  assert.equal(a.ms, NABIZ_MS);
  a.f();
  assert.deepEqual(o.son().gonderilen, ['ping']);
  o.gonderHatasi = true;
  assert.doesNotThrow(() => a.f());
  o.gonderHatasi = false;
  o.son().dus();
  assert.equal(a.iptal, true);
  assert.equal(c.nabiz, null);
  c.kapat();
});
test('nabız: anahtar eklenince/silinince yeniden kurar, sunucu yoksa ping sürer', () => {
  const o = ortam();
  let b = null;
  const { c } = kur(o, { belirtec: () => b });
  c.baslat();
  const makine = o.son();
  makine.ac();
  b = BELIRTEC;
  c._nabiz();
  assert.equal(o.soketler.length, 2);
  assert.equal(makine.kapandi, true);
  assert.equal(o.son().secenek.protocols[1], BELIRTEC);
  o.son().ac();
  b = null;
  c._nabiz();
  assert.equal(o.soketler.length, 3);
  assert.equal(o.son().secenek.protocols[1], ANAHTAR);
  c.kapat();
  const o2 = ortam();
  const ayar = { sunucu: SUNUCU, anahtar: ANAHTAR };
  const { c: c2 } = kur(o2, { ayar });
  c2.baslat();
  o2.son().ac();
  ayar.sunucu = '';
  c2._nabiz();
  assert.equal(o2.soketler.length, 1);
  assert.deepEqual(o2.son().gonderilen, ['ping']);
  c2.kapat();
});
test('durum/kapat: açık değilken terminal false; iki kez kapatma güvenli, bekleyenler durur', () => {
  const o = ortam();
  const { c, olaylar } = kur(o, { belirtec: () => BELIRTEC });
  assert.deepEqual(c.durum(), { acik: false, terminal: false });
  c.baslat();
  o.son().ac();
  assert.deepEqual(c.durum(), { acik: true, terminal: true });
  assert.deepEqual(olaylar, [{ tur: 'baglanti', acik: true, terminal: true }]);
  const a = o.araliklar.at(-1);
  c.kapat();
  assert.deepEqual(c.durum(), { acik: false, terminal: false });
  assert.equal(o.son().kapandi, true);
  assert.equal(a.iptal, true);
  assert.deepEqual(olaylar, [{ tur: 'baglanti', acik: true, terminal: true }], 'kapatınca kapanış olayı yok');
  assert.doesNotThrow(() => c.kapat());
  assert.equal(o.soketler.length, 1);
  const o2 = ortam();
  const { c: c2 } = kur(o2);
  o2.wsHatasi = true;
  c2.baslat();
  assert.equal(o2.etkin().length, 1);
  c2.kapat();
  assert.equal(o2.etkin().length, 0);
  assert.equal(o2.ilerle(), null);
  o2.wsHatasi = false;
  c2.baslat();
  assert.equal(o2.soketler.length, 1);
  c2.kapat();
});
test('yenidenKur: art arda çağrıda tek canlı soket kalır, deneme sayacı sıfırlanır', () => {
  const o = ortam();
  const { c } = kur(o);
  o.wsHatasi = true;
  c.baslat();
  o.ilerle();
  o.ilerle();
  o.wsHatasi = false;
  o.ilerle();
  c.yenidenKur();
  c.yenidenKur();
  const canli = o.son();
  assert.equal(o.soketler.length, 3);
  assert.equal(o.soketler.filter(s => !s.kapandi).length, 1);
  assert.equal(canli.kapandi, false);
  assert.equal(o.etkin().length, 0);
  assert.equal(c.deneme, 0);
  canli.dus();
  assert.equal(o.ilerle(), 1000, 'sayaç sıfırlandığı için ilk bekleme');
});
test('yenidenKur: kapatılmış bağlantıyı da yeniden açar', () => {
  const o = ortam();
  const { c } = kur(o);
  c.baslat();
  o.son().ac();
  c.kapat();
  assert.equal(c.kapali, true);
  c.yenidenKur();
  assert.equal(c.kapali, false);
  assert.equal(o.soketler.length, 2);
  c.kapat();
});
test.todo('baslat() ikinci kez çağrılınca eski açık soket kapatılmıyor; bağlantı sızıyor');
test('ipcBagla: belirteç sunucuya göre seçilir, durum kanalı ve gonder bağlanır', () => {
  const o = ortam();
  const depo = geciciDepo();
  const kanallar = {};
  const ipcMain = { handle: (ad, f) => { kanallar[ad] = f; } };
  const ayar = { sunucu: SUNUCU, anahtar: ANAHTAR, kapi: 'k1' };
  const gonder = [];
  const veri = { DEPO: depo, ayarOku: () => ayar };
  let kayit = { sunucu: SUNUCU + '//' };
  const uzakTerminal = { kayit: () => kayit, _belirtec: () => BELIRTEC };
  const terminal = () => uzakTerminal;
  const eskiWS = globalThis.WebSocket;
  globalThis.WebSocket = o.WS;
  try {
    const c = ipcBagla({ ipcMain, veri, uzakTerminal: terminal, gonder: (...a) => gonder.push(a) });
    assert.deepEqual(o.son().secenek.protocols, ['kopru', BELIRTEC]);
    assert.deepEqual(o.son().secenek.headers, { 'x-kopru-kapi-id': 'k1' });
    assert.deepEqual(kanallar['canli-durum'](), { acik: false, terminal: false });
    o.son().ac();
    assert.deepEqual(kanallar['canli-durum'](), { acik: true, terminal: true });
    assert.deepEqual(gonder, [['canli-olay', { tur: 'baglanti', acik: true, terminal: true }]]);
    o.son().mesaj({ tur: 'degisti', kaynak: 'gorev', id: 'g1' });
    assert.deepEqual(gonder.at(-1), ['canli-olay', { tur: 'degisti', kaynak: 'gorev', id: 'g1' }]);
    c.kapat();
    kayit = { sunucu: 'https://baska.deneme' };
    const c2 = ipcBagla({ ipcMain, veri, uzakTerminal: terminal, gonder: (...a) => gonder.push(a) });
    assert.deepEqual(o.son().secenek.protocols, ['kopru', ANAHTAR]);
    c2.kapat();
    kayit = { sunucu: SUNUCU };
    uzakTerminal._belirtec = () => { throw new Error('belirteç yok'); };
    const c3 = ipcBagla({ ipcMain, veri, uzakTerminal: terminal, gonder: (...a) => gonder.push(a) });
    assert.deepEqual(o.son().secenek.protocols, ['kopru', ANAHTAR]);
    c3.kapat();
  } finally {
    globalThis.WebSocket = eskiWS;
    depoSil(depo);
  }
});
test('ipcBagla: ayar okuma hatasında çağrı fırlatmaz, bağlantı kurulmaz', () => {
  const o = ortam();
  const depo = geciciDepo();
  const eskiWS = globalThis.WebSocket;
  globalThis.WebSocket = o.WS;
  try {
    const c = ipcBagla({
      ipcMain: { handle: () => {} },
      veri: { DEPO: depo, ayarOku: () => { throw new Error('ayar yok'); } },
      gonder: () => {},
    });
    assert.equal(o.soketler.length, 0);
    assert.deepEqual(c.durum(), { acik: false, terminal: false });
    c.kapat();
  } finally {
    globalThis.WebSocket = eskiWS;
    depoSil(depo);
  }
});
