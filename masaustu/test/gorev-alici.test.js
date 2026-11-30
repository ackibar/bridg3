// Gelen görev alıcısı (ana/gorev-alici.js): eklentinin kararı (sor / kendiliğinden / servis), Başlat (taze durum,
// istem, sohbet, nabız), Reddet, eklentiyle ortak bildirim kaydı ve masaüstü işareti. Sunucu, motor ve saat sahtedir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { GorevAlici, baslatmaKarari, bildirildiMi, gorevKlasoru, ekYollari, gelenMi, birlesik, ipcBagla } = require('../ana/gorev-alici');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gorev-alici-'));

// sunucu: { gorevler: { id: kayıt }, dosyalar: [] }; otomatik: imzalı sayılan görev kimlikleri.
function kur({ gorevler = {}, dosyalar = [], ayar = {}, otomatik = [], rutinOto = false, hesap, abonelikEki, hesapDolu = () => false } = {}) {
  const dizin = gecici();
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac', gelen: path.join(dizin, 'gelen'), ...ayar }));
  const kayit = { guncelle: [], nabiz: [], durum: 0, indir: [] };
  class Istemci {
    constructor(a) { this.ayar = a; this.cihaz = a.cihaz; }
    async durum() { kayit.durum++; return { simdi: 1000, gorevler: Object.values(gorevler).map(g => ({ ...g })), dosyalar, otomatik: true }; }
    async gorev(id) { if (!gorevler[id]) throw new Error('404 görev yok'); return { ...gorevler[id] }; }
    async gorevGuncelle(id, durum, rapor, ek) {
      kayit.guncelle.push(ek ? [id, durum, rapor, ek] : [id, durum, rapor]);
      if (durum === 'basladi' && ek && hesapDolu()) throw Object.assign(new Error('409 abonelik dolu'), { durum: 409, kod: 'abonelik_dolu' });
      gorevler[id].durum = durum; return { ok: true };
    }
    async gorevNabiz(id, ilerleme, oturum) { kayit.nabiz.push([id, oturum]); }
    async otomatikMi() { if (rutinOto === 'hata') throw new Error('x'); return rutinOto; }
    async kutuphaneMetinleri() { return null; }
    async dosyaIndir(f) { kayit.indir.push(f.id); return `/indi/${f.ad}`; }
  }
  const istemci = {
    Istemci, ayarOku: d => JSON.parse(fs.readFileSync(path.join(d, 'ayar.json'), 'utf8')),
    gelenKlasoru: a => a.gelen, gorevIstemi: (g, ekler) => `ISTEM ${g.id} ${ekler.join(',')}`,
  };
  const ekip = { otomatikBaslasinMi: (_a, _d, g) => otomatik.includes(g.id) };
  const nabizlar = { basla: [], dur: [] };
  class Nabiz { basla(id) { nabizlar.basla.push(id); } dur(id) { nabizlar.dur.push(id); } durumGordu() {} hepsiniDurdur() { nabizlar.hepsi = true; } }
  const isaretler = [];
  const isaret = { isaretYaz: (_d, o) => isaretler.push(['yaz', o.cihaz]), isaretSil: () => isaretler.push(['sil']) };
  const sohbetler = new Map();
  const acilan = [];
  const sohbetAc = o => {
    const anahtar = `s${sohbetler.size + 1}`;
    const ot = new EventEmitter();
    ot.gonderilen = [];
    ot.gonder = m => ot.gonderilen.push(m);
    sohbetler.set(anahtar, { o: ot, baslik: o.baslik });
    acilan.push(o);
    return { anahtar };
  };
  const a = new GorevAlici({ dizin, istemci, ekip, Nabiz, isaret, sohbetAc, sohbetBul: k => sohbetler.get(k), varsayilan: () => ({ model: 'opus', efor: 'high', kip: 'auto', cwd: dizin }),
    aralik: () => null, aralikIptal: () => {}, ...(hesap ? { hesap } : {}), ...(abonelikEki ? { abonelikEki } : {}) });
  const olaylar = [];
  for (const tur of ['bildirim', 'liste', 'basladi', 'hata']) a.on(tur, v => olaylar.push([tur, v]));
  return { a, dizin, kayit, nabizlar, isaretler, sohbetler, acilan, olaylar, gorevler };
}

const gorev = (id, o = {}) => ({ id, kimden: 'Win', kime: 'Mac', baslik: `Başlık ${id}`, metin: 'yap', durum: 'bekliyor', olusma: 1, guncel: 1, ...o });

test('gelenMi: yalnız bu yuvaya gelen, bekleyen, içeriği görünen görev', () => {
  assert.equal(gelenMi(gorev('a'), 'Mac'), true);
  assert.equal(gelenMi(gorev('a'), 'Win'), false);
  assert.equal(gelenMi(gorev('a', { durum: 'basladi' }), 'Mac'), false);
  assert.equal(gelenMi(gorev('a', { gizli: true }), 'Mac'), false);
});

test('baslatmaKarari eklentiyle aynı: terminal → yok, rutin → otomatikMi, öbürü → otomatikBaslasinMi', async () => {
  const ekip = { otomatikBaslasinMi: (_a, _d, g) => g.id === 'imzali' };
  const ist = { ayar: {}, otomatikMi: async g => g.id === 'r1' };
  const k = (g, ayar = {}) => baslatmaKarari({ ist, ayar, dizin: '/x', g, durum: {}, ekip });
  assert.equal(await k(gorev('imzali'), { gorev_yeri: 'terminal' }), 'yok');
  assert.equal(await k(gorev('imzali')), 'otomatik');
  assert.equal(await k(gorev('baska')), 'sor');
  assert.equal(await k(gorev('r1', { rutin: '{"id":"x"}' })), 'otomatik');
  assert.equal(await k(gorev('r2', { rutin: '{"id":"x"}' })), 'sor');
  const hatali = { ayar: {}, otomatikMi: async () => { throw new Error('ağ'); } };
  assert.equal(await baslatmaKarari({ ist: hatali, ayar: {}, dizin: '/x', g: gorev('r', { rutin: '{}' }), durum: {}, ekip }), 'sor');
});

test('bildirildiMi eklentinin bildirilen.json biçimini paylaşır', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'bildirilen.json'), JSON.stringify(['x:bekliyor']));
  assert.equal(bildirildiMi(d, 'x:bekliyor'), true);
  assert.equal(bildirildiMi(d, 'y:bekliyor'), false);
  assert.equal(bildirildiMi(d, 'y:bekliyor'), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'bildirilen.json'), 'utf8')), ['x:bekliyor', 'y:bekliyor']);
});

test('gorevKlasoru: ev altındaki gerçek klasör, yoksa aday, yoksa ev', () => {
  const ev = fs.realpathSync(gecici());
  fs.mkdirSync(path.join(ev, 'proje'));
  fs.mkdirSync(path.join(ev, 'yedek'));
  assert.equal(gorevKlasoru(path.join(ev, 'proje'), [], ev), path.join(ev, 'proje'));
  assert.equal(gorevKlasoru('proje', [path.join(ev, 'yedek')], ev), path.join(ev, 'yedek'));
  assert.equal(gorevKlasoru(os.tmpdir(), [], ev), ev);
  assert.equal(gorevKlasoru(path.join(ev, 'yok'), [null], ev), ev);
});

test('ekYollari: indirilen yol, yoksa eklentinin yerleşimi; yol dışına çıkılmaz', () => {
  const dosyalar = [{ id: 'f1', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: 'x.txt' }, { id: 'f2', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: '../k/y.txt' },
    { id: 'f3', gorev: 'b', kime: 'Mac', kimden: 'Win', ad: 'z' }];
  assert.deepEqual(ekYollari(dosyalar, { id: 'a' }, 'Mac', '/gelen', new Map([['f1', '/indi/x.txt']])), ['/indi/x.txt', path.join('/gelen', 'Win', 'gorev-a', 'k', 'y.txt')]);
});

test('sorulacak görev: kart ve tek bildirim; işaret yazılır', async () => {
  const s = kur({ gorevler: { a: gorev('a') } });
  await s.a.tik();
  assert.deepEqual(s.isaretler[0], ['yaz', 'Mac']);
  assert.deepEqual(s.olaylar.filter(o => o[0] === 'bildirim').map(o => [o[1].tur, o[1].g.id]), [['sor', 'a']]);
  assert.deepEqual(s.a.liste().map(g => g.id), ['a']);
  assert.equal(s.a.liste()[0].metin, 'yap');
  await s.a.yokla();
  assert.equal(s.olaylar.filter(o => o[0] === 'bildirim').length, 1, 'ikinci yoklamada yeniden bildirilmez');
  assert.equal(s.kayit.guncelle.length, 0);
});

test('imzalı görev sormadan başlar: basladi, sohbet, istem, nabız', async () => {
  const s = kur({ gorevler: { a: gorev('a', { model: 'sonnet' }) }, otomatik: ['a'], dosyalar: [{ id: 'f1', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: 'ek.txt', durum: 'bekliyor' }] });
  await s.a.yokla();
  assert.deepEqual(s.kayit.guncelle, [['a', 'basladi', undefined]]);
  assert.deepEqual(s.kayit.indir, ['f1']);
  assert.equal(s.acilan[0].baslik, 'Başlık a');
  assert.equal(s.acilan[0].model, 'sonnet');
  assert.equal(s.acilan[0].efor, 'high');
  const so = s.sohbetler.get('s1');
  assert.deepEqual(so.o.gonderilen, ['ISTEM a /indi/ek.txt']);
  assert.equal(so.gorev, 'a');
  assert.deepEqual(s.nabizlar.basla, ['a']);
  const b = s.olaylar.find(o => o[0] === 'basladi')[1];
  assert.deepEqual({ id: b.id, anahtar: b.anahtar, elle: b.elle }, { id: 'a', anahtar: 's1', elle: false });
  assert.deepEqual(s.olaylar.filter(o => o[0] === 'bildirim').map(o => o[1].tur), ['otomatik']);
  assert.deepEqual(s.a.liste(), []);
  assert.equal(s.a.oturumAnahtari('a'), 's1');
});

test('daha önce bildirilen görev kendiliğinden başlamaz, yalnız kart olur', async () => {
  const s = kur({ gorevler: { a: gorev('a') }, otomatik: ['a'] });
  fs.writeFileSync(path.join(s.dizin, 'bildirilen.json'), JSON.stringify(['a:bekliyor']));
  await s.a.yokla();
  assert.equal(s.kayit.guncelle.length, 0);
  assert.equal(s.olaylar.filter(o => o[0] === 'bildirim').length, 0);
  assert.deepEqual(s.a.liste().map(g => g.id), ['a']);
});

test('terminal kipinde (servis yürütür) masaüstü karışmaz, işaret silinir', async () => {
  const s = kur({ gorevler: { a: gorev('a') }, otomatik: ['a'], ayar: { gorev_yeri: 'terminal' } });
  await s.a.tik();
  assert.deepEqual(s.isaretler, [['sil']]);
  assert.equal(s.kayit.guncelle.length, 0);
  assert.deepEqual(s.a.liste(), []);
  assert.equal(fs.existsSync(path.join(s.dizin, 'bildirilen.json')), false);
});

test('Başlat: sunucuda başka kopya başlatmışsa ikinci kez başlatılmaz', async () => {
  const s = kur({ gorevler: { a: gorev('a') } });
  await s.a.yokla();
  s.gorevler.a.durum = 'basladi';
  await assert.rejects(s.a.baslatGorev('a'), /zaten/);
  assert.equal(s.kayit.guncelle.length, 0);
  assert.equal(s.acilan.length, 0);
});

test('Başlat (elle): arayüz sohbete geçsin diye elle işaretli', async () => {
  const s = kur({ gorevler: { a: gorev('a') } });
  await s.a.yokla();
  const r = await s.a.baslatGorev('a');
  assert.deepEqual(r, { anahtar: 's1' });
  assert.equal(s.olaylar.find(o => o[0] === 'basladi')[1].elle, true);
  assert.equal(await s.a.baslatGorev('a').catch(e => e.message).then(m => /zaten/.test(m)), true);
});

test('Reddet: neden ya da varsayılan metin; başlamış görev reddedilmez', async () => {
  const s = kur({ gorevler: { a: gorev('a'), b: gorev('b'), c: gorev('c', { durum: 'basladi' }) } });
  await s.a.yokla();
  await s.a.reddet('a', '  gerek yok ');
  await s.a.reddet('b', '');
  await assert.rejects(s.a.reddet('c', 'x'), /zaten/);
  assert.deepEqual(s.kayit.guncelle, [['a', 'reddedildi', 'gerek yok'], ['b', 'reddedildi', 'Kullanıcı reddetti.']]);
  assert.deepEqual(s.a.liste(), []);
});

test('nabız oturumla birlikte: süreç açılınca sürer ve oturum bir kez bildirilir, kapanınca durur', async () => {
  const s = kur({ gorevler: { a: gorev('a') }, otomatik: ['a'] });
  await s.a.yokla();
  const o = s.sohbetler.get('s1').o;
  o.emit('olay', { tur: 'basladi', oturum: 'ot-1' });
  o.emit('olay', { tur: 'basladi', oturum: 'ot-1' });
  assert.deepEqual(s.kayit.nabiz, [['a', 'ot-1']]);
  o.emit('olay', { tur: 'kapandi' });
  assert.deepEqual(s.nabizlar.dur, ['a']);
  // Sohbet kapatıldıysa (süreç hiç açılmadan) yokta nabız durur.
  s.sohbetler.delete('s1');
  await s.a.tik();
  assert.deepEqual(s.nabizlar.dur, ['a', 'a']);
  assert.equal(s.a.oturumAnahtari('a'), null);
  s.a.kapat();
  assert.equal(s.nabizlar.hepsi, true);
  assert.deepEqual(s.isaretler.at(-1), ['sil']);
});

test('canlı haber: görev haberi ve yeniden bağlanma yoklatır; başka makinenin ve ilgisiz kaynağın haberi yoklatmaz', async () => {
  const s = kur();
  await s.a.yokla();
  const once = s.kayit.durum;
  s.a.canliOlay({ tur: 'degisti', kaynak: 'kutuphane' });
  s.a.canliOlay({ tur: 'degisti', kaynak: 'gorev', cihaz: 'Win' });
  s.a.canliOlay({ tur: 'baglanti', acik: false });
  await new Promise(r => setImmediate(r));
  assert.equal(s.kayit.durum, once);
  s.a.canliOlay({ tur: 'degisti', kaynak: 'gorev' });
  await new Promise(r => setImmediate(r));
  s.a.canliOlay({ tur: 'baglanti', acik: true });
  await new Promise(r => setImmediate(r));
  assert.equal(s.kayit.durum, once + 2);
});

test('özet yoklaması: bilinmeyen bekleyen görev görünürse yoklanır', async () => {
  const s = kur();
  await s.a.yokla();
  const once = s.kayit.durum;
  s.a.ozetGordu({ cihaz: 'Mac', gorevler: [{ id: 'x', kime: 'Win', durum: 'bekliyor' }] });
  await new Promise(r => setImmediate(r));
  assert.equal(s.kayit.durum, once);
  s.a.ozetGordu({ cihaz: 'Mac', gorevler: [{ id: 'x', kime: 'Mac', durum: 'bekliyor' }] });
  await new Promise(r => setImmediate(r));
  assert.equal(s.kayit.durum, once + 1);
});

// --- İki yerel hesap tek uygulamada (ana/hesaplar.js): hesap başına alıcı, kartlar birleşik ---

test('kart hangi hesaba geldiğini taşır (hesap no ve yuvanın cihazı); varsayılan Hesap 1', async () => {
  const b = kur({ gorevler: { g1: gorev('g1') } });
  await b.a.yokla();
  assert.deepEqual(b.a.liste().map(k => [k.id, k.hesap, k.cihaz]), [['g1', 1, 'Mac']]);
  const c = kur({ gorevler: { g2: gorev('g2', { kime: 'Mac-2' }) }, ayar: { cihaz: 'Mac-2' }, hesap: 2 });
  await c.a.tik();
  assert.deepEqual(c.a.liste().map(k => [k.id, k.hesap, k.cihaz]), [['g2', 2, 'Mac-2']]);
  assert.equal(c.olaylar.find(([t]) => t === 'bildirim')[1].g.hesap, 2);
  assert.deepEqual(c.isaretler, [['yaz', 'Mac-2']]); // işaret kendi dizinine, kendi cihazıyla
});

test('birlesik: liste iki hesabın kartları (yeni üstte); Başlat ve Reddet görevi tanıyan alıcıya gider', async () => {
  const h1 = kur({ gorevler: { a: gorev('a', { olusma: 1 }) } });
  const h2 = kur({ gorevler: { b: gorev('b', { kime: 'Mac-2', olusma: 5 }), c: gorev('c', { kime: 'Mac-2', olusma: 3 }) }, ayar: { cihaz: 'Mac-2' }, hesap: 2 });
  await h1.a.yokla(); await h2.a.yokla();
  const tum = birlesik([h1.a, h2.a]);
  assert.deepEqual(tum.liste().map(k => [k.id, k.hesap]), [['b', 2], ['c', 2], ['a', 1]]);
  await tum.baslatGorev('b');
  assert.deepEqual(h2.kayit.guncelle[0].slice(0, 2), ['b', 'basladi']);
  assert.equal(h1.kayit.guncelle.length, 0);
  assert.equal(h2.acilan.length, 1);
  await tum.reddet('a', 'yok');
  assert.deepEqual(h1.kayit.guncelle[0].slice(0, 2), ['a', 'reddedildi']);
  assert.equal((await tum.oku('c')).hesap, 2);
});

test('birlesik: terminal kipindeki hesap karışmaz, öbürü kart verir; canlı haber ve kapatma hepsine', async () => {
  const h1 = kur({ gorevler: { a: gorev('a') } });
  const h2 = kur({ gorevler: { b: gorev('b', { kime: 'Mac-2' }) }, ayar: { cihaz: 'Mac-2', gorev_yeri: 'terminal' }, hesap: 2 });
  await h1.a.tik(); await h2.a.tik();
  const tum = birlesik([h1.a, h2.a]);
  assert.deepEqual(tum.liste().map(k => k.id), ['a']);
  assert.deepEqual(h2.isaretler, [['sil']]);
  const once = [h1.kayit.durum, h2.kayit.durum];
  tum.canliOlay({ tur: 'degisti', kaynak: 'gorev', cihaz: 'Mac-2' });
  await new Promise(r => setImmediate(r));
  assert.deepEqual([h1.kayit.durum - once[0], h2.kayit.durum - once[1]], [0, 1]);
  tum.kapat();
  assert.ok(h1.nabizlar.hepsi && h2.nabizlar.hepsi);
});

test('ipcBagla: hesap başına alıcı (kendi dizini, kapalı bayrağı, sohbetAc hesap no ile); kanallar birleşik listeyi verir', async () => {
  const kanallar = {}, giden = [], kurulan = [], acilanHesap = [];
  class SahteAlici extends EventEmitter {
    constructor(o) { super(); kurulan.push(o); this.hesap = o.hesap; this.gorevler = new Map(); this.o = o; }
    baslat() { return this; }
    liste() { return [{ id: `k${this.hesap}`, hesap: this.hesap, olusma: this.hesap }]; }
  }
  const tum = ipcBagla({ ipcMain: { handle: (k, f) => { kanallar[k] = f; } }, hesaplar: [{ no: 1, dizin: '/k1' }, { no: 2, dizin: '/k2', kapali: true }],
    sohbetAc: (o, no) => { acilanHesap.push(no); return { anahtar: 's1' }; }, sohbetBul: () => null, varsayilan: () => ({}), gonder: (k, v) => giden.push([k, v]), pencereAc: () => {},
    Notification: null, GorevAlici_: SahteAlici });
  assert.deepEqual(kurulan.map(o => [o.dizin, o.kapali, o.hesap]), [['/k1', false, 1], ['/k2', true, 2]]);
  kurulan[1].sohbetAc({});
  assert.deepEqual(acilanHesap, [2]);
  assert.deepEqual((await kanallar['gelen-gorevler']()).map(k => k.id), ['k2', 'k1']);
  tum.alicilar[0].emit('liste');
  assert.deepEqual(giden.at(-1)[1].map(k => k.hesap), [2, 1]);
});


test('kural E1 (kendi kipi): Başlat "basladi" isteğine abonelik hesabını ekler; hesap tüm bilgisayarlarda doluysa sohbet açılmaz, görev bekler', async () => {
  let dolu = true;
  const ek = { abonelik: 'anthropic:claude', sinir: 1 };
  const { a, kayit, acilan, gorevler } = kur({ gorevler: { g1: gorev('g1') }, abonelikEki: () => ek, hesapDolu: () => dolu });
  await assert.rejects(a.baslatGorev('g1'), /abonelik dolu/);
  assert.deepEqual(kayit.guncelle, [['g1', 'basladi', undefined, ek]]);
  assert.equal(acilan.length, 0, 'hesap doluyken sohbet açılmaz');
  assert.equal(gorevler.g1.durum, 'bekliyor');
  dolu = false;
  const r = await a.baslatGorev('g1');
  assert.ok(r?.anahtar);
  assert.equal(gorevler.g1.durum, 'basladi');
});

test('kural E1: abonelikEki null (bizim kipi, API) ise "basladi" isteği eskisi gibi ek alansız', async () => {
  const { a, kayit } = kur({ gorevler: { g1: gorev('g1') }, abonelikEki: () => null });
  await a.baslatGorev('g1');
  assert.deepEqual(kayit.guncelle[0], ['g1', 'basladi', undefined]);
});
