const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { GorevAlici, baslatmaKarari, bildirildiMi, gorevKlasoru, ekYollari, gelenMi, kart, birlesik, YOKLAMA_MS } = require('../ana/gorev-alici');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gorev-sinir-'));
const bekle = () => new Promise(r => setImmediate(r));
const gorev = (id, o = {}) => ({ id, kimden: 'Win', kime: 'Mac', baslik: `Başlık ${id}`, metin: 'yap', durum: 'bekliyor', olusma: 1, guncel: 1, ...o });

function kur({ gorevler = {}, dosyalar = [], ayar = {}, otomatik = [], rutinOto = false, durumFn = null, gorevFn = null, sohbetHatasi = false, simdi } = {}) {
  const dizin = gecici();
  const a = { sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac', gelen: path.join(dizin, 'gelen'), ...ayar };
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify(a));
  const kayit = { durum: [], since: [], guncelle: [], nabiz: [], indir: [] };
  class Istemci {
    constructor(x) { this.ayar = x; this.cihaz = x.cihaz; }
    async durum(s) {
      kayit.durum.push(1);
      kayit.since.push(s);
      if (durumFn) return durumFn(s, kayit);
      return { simdi: 1000, gorevler: Object.values(gorevler).map(g => ({ ...g })), dosyalar };
    }
    async gorev(id) {
      if (gorevFn) return gorevFn(id, gorevler);
      if (!Object.prototype.hasOwnProperty.call(gorevler, id)) throw new Error('404 görev yok');
      return { ...gorevler[id] };
    }
    async gorevGuncelle(id, d, r) { kayit.guncelle.push([id, d, r]); if (gorevler[id]) gorevler[id].durum = d; return { ok: true }; }
    async gorevNabiz(id, i, o) { kayit.nabiz.push([id, o]); }
    async otomatikMi() { if (rutinOto === 'hata') throw new Error('x'); return rutinOto; }
    async kutuphaneMetinleri() { return null; }
    async dosyaIndir(f) { kayit.indir.push(f.id); return `/indi/${f.ad}`; }
  }
  const istemci = { Istemci, ayarOku: d => JSON.parse(fs.readFileSync(path.join(d, 'ayar.json'), 'utf8')), gelenKlasoru: x => x.gelen,
    gorevIstemi: (g, ekler) => `ISTEM ${g.id} ${ekler.join(',')}` };
  const ekip = { otomatikBaslasinMi: (_a, _d, g) => otomatik.includes(g.id) };
  const nabizlar = { basla: [], dur: [], gordu: [] };
  class Nabiz {
    basla(id) { nabizlar.basla.push(id); }
    dur(id) { nabizlar.dur.push(id); }
    durumGordu(g) { nabizlar.gordu.push(g?.id); }
    hepsiniDurdur() { nabizlar.hepsi = true; }
  }
  const isaretler = [];
  const isaret = { isaretYaz: (_d, o) => isaretler.push(['yaz', o.cihaz]), isaretSil: () => isaretler.push(['sil']) };
  const sohbetler = new Map();
  const acilan = [];
  const sohbetAc = o => {
    if (sohbetHatasi) throw new Error('pencere yok');
    const anahtar = `s${sohbetler.size + 1}`;
    const ot = new EventEmitter();
    ot.gonderilen = [];
    ot.gonder = m => ot.gonderilen.push(m);
    sohbetler.set(anahtar, { o: ot, baslik: o.baslik });
    acilan.push(o);
    return { anahtar };
  };
  const alici = new GorevAlici({ dizin, istemci, ekip, Nabiz, isaret, sohbetAc, sohbetBul: k => sohbetler.get(k),
    varsayilan: () => ({ model: 'opus', efor: 'high', kip: 'auto', cwd: dizin }), aralik: () => null, aralikIptal: () => {}, simdi });
  const olaylar = [];
  for (const tur of ['bildirim', 'liste', 'basladi', 'hata', 'durum']) alici.on(tur, v => olaylar.push([tur, v]));
  return { a: alici, dizin, kayit, nabizlar, isaretler, sohbetler, acilan, olaylar, gorevler };
}

test('gelenMi: null, eksik alan, boş cihaz ve gizli alanın sınırları', () => {
  assert.equal(gelenMi(null, 'Mac'), false);
  assert.equal(gelenMi(undefined, 'Mac'), false);
  assert.equal(gelenMi({}, 'Mac'), false);
  assert.equal(gelenMi(gorev('a'), null), false);
  assert.equal(gelenMi(gorev('a'), ''), false);
  assert.equal(gelenMi(gorev('a', { kime: '' }), ''), false);
  assert.equal(gelenMi(gorev('a', { durum: 'BEKLIYOR' }), 'Mac'), false);
  assert.equal(gelenMi(gorev('a', { gizli: 0 }), 'Mac'), true);
  assert.equal(gelenMi(gorev('a', { gizli: '' }), 'Mac'), true);
  assert.equal(gelenMi(gorev('a', { gizli: 'evet' }), 'Mac'), false);
  assert.equal(YOKLAMA_MS, 60000);
});

test('kart: eksik alanlar güvenli varsayılanlarla döner', () => {
  assert.deepEqual(kart({ id: 'x' }), { id: 'x', baslik: undefined, kimden: undefined, proje: null, olusma: undefined,
    guncel: undefined, rutin: false, metin: '', rapor: null, durum: undefined, model: null, efor: null });
  assert.equal(kart({ id: 'y', rutin: '{}', proje: '', metin: 0, rapor: '' }).rutin, true);
  assert.equal(kart({ id: 'y', proje: '' }).proje, null);
});

test('bildirildiMi: bozuk/nesne dosya, olmayan dizin, 500 kayıt sınırı', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'bildirilen.json'), '{bozuk');
  assert.equal(bildirildiMi(d, 'a:bekliyor'), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'bildirilen.json'), 'utf8')), ['a:bekliyor']);

  fs.writeFileSync(path.join(d, 'bildirilen.json'), '{"a":1}');
  assert.equal(bildirildiMi(d, 'b:bekliyor'), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'bildirilen.json'), 'utf8')), ['b:bekliyor']);

  const yok = path.join(gecici(), 'alt', 'dizin');
  assert.equal(bildirildiMi(yok, 'x:bekliyor'), false);
  assert.equal(bildirildiMi(yok, 'x:bekliyor'), true);

  const dolu = Array.from({ length: 500 }, (_, i) => `t${i}:bekliyor`);
  fs.writeFileSync(path.join(d, 'bildirilen.json'), JSON.stringify(dolu));
  assert.equal(bildirildiMi(d, 'yeni:bekliyor'), false);
  const son = JSON.parse(fs.readFileSync(path.join(d, 'bildirilen.json'), 'utf8'));
  assert.equal(son.length, 500);
  assert.equal(son.at(-1), 'yeni:bekliyor');
  assert.equal(son.includes('t0:bekliyor'), false);
});

test('baslatmaKarari: terminal görevden önce, eksik ayar, rutin hatası, boş rutin', async () => {
  const ekip = { otomatikBaslasinMi: (_a, _d, g) => g?.id === 'imzali' };
  const ist = { ayar: {}, otomatikMi: async g => g.id === 'r' };
  const k = (g, ayar, i = ist, e = ekip) => baslatmaKarari({ ist: i, ayar, dizin: '/x', g, durum: {}, ekip: e });
  assert.equal(await k(null, { gorev_yeri: 'terminal' }), 'yok');
  assert.equal(await k(gorev('imzali'), null), 'otomatik');
  assert.equal(await k(gorev('imzali'), undefined), 'otomatik');
  assert.equal(await k(gorev('baska'), {}), 'sor');
  assert.equal(await k(gorev('r', { rutin: '{}' })), 'otomatik');
  assert.equal(await k(gorev('r', { rutin: '' })), 'sor');
  assert.equal(await k(gorev('r', { rutin: 0 })), 'sor');
  const hatali = { ayar: {}, otomatikMi: async () => { throw new Error('ağ'); } };
  assert.equal(await k(gorev('r', { rutin: '{}' }), {}, hatali), 'sor');
  const dönüş = { ayar: {}, otomatikMi: async () => 'evet' };
  assert.equal(await k(gorev('r', { rutin: '{}' }), {}, dönüş), 'otomatik');
});

test('baslatmaKarari: ekip.otomatikBaslasinMi hata verirse karar "sor"a düşer', async () => {
  const ist = { ayar: {}, otomatikMi: async () => false };
  const ekip = { otomatikBaslasinMi: () => { throw new Error('bozuk'); } };
  assert.equal(await baslatmaKarari({ ist, ayar: {}, dizin: '/x', g: gorev('a'), durum: {}, ekip }), 'sor');
});

test('gorevKlasoru: kök dışı, kardeş klasör, dosya, göreli aday ve boş adaylar', () => {
  const ev = fs.realpathSync(gecici());
  const proje = path.join(ev, 'proje');
  const dosya = path.join(ev, 'dosya.txt');
  fs.mkdirSync(proje);
  fs.writeFileSync(dosya, 'x');
  fs.mkdirSync(`${ev}x`);
  assert.equal(gorevKlasoru(proje, [], ev), proje);
  assert.equal(gorevKlasoru(ev, [], ev), ev);
  assert.equal(gorevKlasoru(`${ev}x`, [], ev), ev);
  assert.equal(gorevKlasoru(dosya, [], ev), ev);
  assert.equal(gorevKlasoru('proje', [], ev), ev);
  assert.equal(gorevKlasoru(path.join(ev, 'yok'), [null, '', 'proje', proje], ev), proje);
  assert.equal(gorevKlasoru(undefined, [], ev), ev);
});

test('gorevKlasoru: ev boş/geçersizken mutlak her klasör kabul edilmez, ev dizinine düşer', () => {
  assert.equal(gorevKlasoru('/tmp', [], ''), fs.realpathSync(os.homedir()));
});

test('ekYollari: yol dışına çıkma, boş/eksik ad, boş liste', () => {
  const dosyalar = [
    { id: 'f1', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: 'x.txt' },
    { id: 'f2', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: '../../etc/passwd' },
    { id: 'f3', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: 'a/./b/../c.txt' },
    { id: 'f4', gorev: 'a', kime: 'Mac', kimden: 'Win', ad: '' },
    { id: 'f5', gorev: 'a', kime: 'Win', kimden: 'Win', ad: 'baska.txt' },
    { id: 'f6', gorev: 'b', kime: 'Mac', kimden: 'Win', ad: 'baska.txt' },
  ];
  assert.deepEqual(ekYollari(dosyalar, { id: 'a' }, 'Mac', '/gelen', new Map([['f1', '/indi/x.txt']])), [
    '/indi/x.txt',
    path.join('/gelen', 'Win', 'gorev-a', 'etc', 'passwd'),
    path.join('/gelen', 'Win', 'gorev-a', 'a', 'b', 'c.txt'),
    path.join('/gelen', 'Win', 'gorev-a'),
  ]);
  assert.deepEqual(ekYollari([], { id: 'a' }, 'Mac', '/gelen'), []);
});

test('ekYollari: kimliksiz görev/dosya ve null girdi güvenli şekilde işlenir', () => {
  assert.deepEqual(ekYollari([{ kime: 'Mac', kimden: 'Win' }], {}, 'Mac', '/gelen'), []);
  assert.deepEqual(ekYollari(null, { id: 'a' }, 'Mac', '/gelen'), []);
  assert.deepEqual(ekYollari([], null, 'Mac', '/gelen'), []);
  assert.deepEqual(ekYollari([{ gorev: 'a', kime: 'Mac', kimden: 'Win' }], { id: 'a' }, 'Mac', '/gelen'), [path.join('/gelen', 'Win', 'gorev-a')]);
});

test('yokla: eksik alanlı kayıtlar çökmeden işlenir, biten görev saklanmaz', async () => {
  const s = kur({ durumFn: () => ({ simdi: 5, gorevler: [
    { id: 'b', kime: 'Mac', durum: 'bekliyor' },
    { id: 'c', durum: 'bekliyor' },
    { id: 'd', kime: 'Mac', durum: 'bitti' },
  ], dosyalar: [{}] }) });
  await s.a.yokla();
  assert.equal(s.a.hata, null);
  assert.equal(s.a.calisiyor, false);
  assert.equal(s.a.gorevler.has('d'), false);
  assert.equal(s.a.dosyalar.size, 0);
  const b = s.a.liste().find(k => k.id === 'b');
  assert.ok(b);
  assert.equal(b.metin, '');
  assert.equal(b.baslik, undefined);
  assert.equal(s.a.liste().some(k => k.id === 'c'), false);
});

test('yokla: dizi içindeki null ve kimliksiz görev kayıtları güvenli şekilde atlanır', async () => {
  const s = kur({ durumFn: () => ({ simdi: 5, gorevler: [null, { kime: 'Mac', durum: 'bekliyor' }, gorev('gecerli')], dosyalar: [null, {}] }) });
  await s.a.yokla();
  assert.deepEqual(s.a.liste().map(k => k.id), ['gecerli']);
});

test('yokla: aynı kimlik iki kez gelirse tek karar/bildirim, son kayıt geçerli', async () => {
  const s = kur({ durumFn: () => ({ simdi: 1, gorevler: [gorev('a'), gorev('a', { baslik: 'ikinci' })] }) });
  await s.a.yokla();
  assert.equal(s.olaylar.filter(o => o[0] === 'bildirim').length, 1);
  assert.equal(s.a.gorevler.get('a').baslik, 'ikinci');
  assert.deepEqual(s.a.liste().map(k => k.baslik), ['ikinci']);
});

test('yokla: çalışırken gelen çağrı tekrar bayrağı bırakır, bitince bir kez daha yoklar', async () => {
  let coz;
  const bekleyen = new Promise(r => { coz = r; });
  const s = kur({ durumFn: () => bekleyen });
  const ilk = s.a.yokla();
  await bekle();
  assert.equal(s.kayit.durum.length, 1);
  assert.equal(await s.a.yokla(), undefined);
  assert.equal(s.a.tekrar, true);
  assert.equal(s.kayit.durum.length, 1);
  coz({ simdi: 1, gorevler: [] });
  await ilk;
  assert.equal(s.kayit.durum.length, 2);
  assert.equal(s.a.tekrar, false);
  assert.equal(s.a.calisiyor, false);
});

test('yokla: sunucu hatası hata alanında kalır, sonraki başarılı yoklama temizler', async () => {
  let kez = 0;
  const s = kur({ durumFn: () => { kez += 1; if (kez === 1) throw new Error('ağ koptu'); return { simdi: 2, gorevler: [gorev('a')] }; } });
  await s.a.yokla();
  assert.equal(s.a.hata, 'ağ koptu');
  assert.equal(s.a.calisiyor, false);
  assert.deepEqual(s.a.liste(), []);
  await s.a.yokla();
  assert.equal(s.a.hata, null);
  assert.deepEqual(s.a.liste().map(k => k.id), ['a']);
});

test('yokla: since geri payı sıfırın altına inmez, d.simdi yoksa yerel saat kullanılır', async () => {
  const s = kur({ simdi: () => 7777, durumFn: () => ({ simdi: 0, gorevler: [] }) });
  await s.a.yokla();
  assert.deepEqual(s.kayit.since, [0]);
  assert.equal(s.a.since, 7777);
  await s.a.yokla();
  assert.deepEqual(s.kayit.since, [0, 2777]);
  assert.equal(s.a.since, 7777);
});

test('baslatGorev: kurulum yoksa reddeder, eşzamanlı ikinci çağrı null döner', async () => {
  const bos = kur({ ayar: { cihaz: '' } });
  await assert.rejects(bos.a.baslatGorev('a'), /kurulu değil/);

  let coz;
  const s = kur({ gorevler: { a: gorev('a') }, gorevFn: () => new Promise(r => { coz = () => r({ ...gorev('a') }); }) });
  const birinci = s.a.baslatGorev('a');
  const ikinci = s.a.baslatGorev('a');
  assert.equal(await ikinci, null);
  coz();
  assert.deepEqual(await birinci, { anahtar: 's1' });
  assert.equal(s.kayit.guncelle.length, 1);
  assert.equal(s.a.basliyor.size, 0);
});

test('baslatGorev: başkasının görevi başlatılmaz; sohbet açılamazsa durum bekliyor\'a geri alınır', async () => {
  const baska = kur({ gorevler: { a: gorev('a', { kime: 'Win' }) } });
  await assert.rejects(baska.a.baslatGorev('a'), /gelmemiş/);
  assert.equal(baska.kayit.guncelle.length, 0);

  const s = kur({ gorevler: { a: gorev('a') }, sohbetHatasi: true });
  await s.a.yokla();
  await assert.rejects(s.a.baslatGorev('a'), /pencere yok/);
  assert.deepEqual(s.kayit.guncelle.map(g => g.slice(0, 2)), [['a', 'basladi'], ['a', 'bekliyor']]);
  assert.equal(s.a.basliyor.size, 0);
  assert.equal(s.gorevler.a.durum, 'bekliyor');
});

test('baslatGorev: sayısal kimlik metne çevrilir', async () => {
  const s = kur({ gorevler: { 5: gorev('5') } });
  await s.a.yokla();
  const r = await s.a.baslatGorev(5);
  assert.deepEqual(r, { anahtar: 's1' });
  assert.deepEqual(s.kayit.guncelle[0], ['5', 'basladi', undefined]);
});

test('baslatGorev ve reddet: sunucu null gövde dönerse veya sohbetBul boşsa güvenli hata verir ve durumu geri alır', async () => {
  const bos = kur({ gorevFn: async () => null });
  await assert.rejects(bos.a.baslatGorev('a'), /Görev/);
  await assert.rejects(bos.a.reddet('a', 'x'), /Görev/);
  const s = kur({ gorevler: { a: gorev('a') } });
  s.a.sohbetBul = () => null;
  await assert.rejects(s.a.baslatGorev('a'), /kapalı|closed/i);
  assert.deepEqual(s.kayit.guncelle.map(g => g.slice(0, 2)), [['a', 'basladi'], ['a', 'bekliyor']]);
});

test('reddet: boş/boşluk neden varsayılana, uzun neden 2000\'e kırpılır, sayı metne çevrilir', async () => {
  const s = kur({ gorevler: { a: gorev('a'), b: gorev('b'), c: gorev('c'), d: gorev('d') } });
  await s.a.yokla();
  await s.a.reddet('a', '   ');
  await s.a.reddet('b', 'x'.repeat(2500));
  await s.a.reddet('c', 123);
  await s.a.reddet('d', null);
  assert.deepEqual(s.kayit.guncelle, [
    ['a', 'reddedildi', 'Kullanıcı reddetti.'],
    ['b', 'reddedildi', 'x'.repeat(2000)],
    ['c', 'reddedildi', '123'],
    ['d', 'reddedildi', 'Kullanıcı reddetti.'],
  ]);
  assert.equal(s.a.gorevler.size, 0);
});

test('oku: haritada yoksa sunucudan tazeler, kurulum yoksa null', async () => {
  const s = kur({ gorevler: { a: gorev('a') } });
  assert.equal((await s.a.oku('a')).id, 'a');
  await s.a.yokla();
  s.a.gorevler.delete('a');
  assert.equal((await s.a.oku('a')).metin, 'yap');
  await assert.rejects(s.a.oku(5), /404/);
  const bos = kur({ ayar: { cihaz: '' } });
  assert.equal(await bos.a.oku('a'), null);
});

test('liste: olusma yoksa dibe, başlayan görev gizlenir, sıralama yeniden üstte', async () => {
  const s = kur({ gorevler: { a: gorev('a', { olusma: 1 }), b: gorev('b', { olusma: 5 }), c: gorev('c', { olusma: undefined }) } });
  await s.a.yokla();
  assert.deepEqual(s.a.liste().map(k => k.id), ['b', 'a', 'c']);
  s.a.basliyor.add('b');
  assert.deepEqual(s.a.liste().map(k => k.id), ['a', 'c']);
  s.a.basliyor.delete('b');
  assert.deepEqual(s.a.liste().map(k => k.id), ['b', 'a', 'c']);
});

test('canliOlay/ozetGordu: bozuk ya da ilgisiz girdi yoklatmaz', async () => {
  const s = kur();
  await s.a.yokla();
  const once = s.kayit.durum.length;
  for (const o of [null, undefined, 5, 'x', {}, { tur: 'baska' }, { tur: 'degisti', kaynak: 'kutuphane' },
    { tur: 'degisti', kaynak: 'gorev', cihaz: 'Win' }, { tur: 'baglanti', acik: false }]) s.a.canliOlay(o);
  for (const oz of [null, {}, { gorevler: [] }, { cihaz: 'Mac', gorevler: [{ id: 'x', kime: 'Mac' }] }]) s.a.ozetGordu(oz);
  await bekle();
  assert.equal(s.kayit.durum.length, once);
  s.a.canliOlay({ tur: 'degisti', kaynak: 'gorev', cihaz: 'Mac' });
  await bekle();
  assert.equal(s.kayit.durum.length, once + 1);
  s.a.ozetGordu({ cihaz: 'Mac', gorevler: [{ id: 'y', kime: 'Mac', durum: 'bekliyor' }] });
  await bekle();
  assert.equal(s.kayit.durum.length, once + 2);
});

test('ozetGordu: gorevler içindeki null kayıt ve dizi olmayan gorevler hata fırlatmaz', () => {
  const s = kur();
  assert.doesNotThrow(() => s.a.ozetGordu({ cihaz: 'Mac', gorevler: 'bozuk' }));
  assert.doesNotThrow(() => s.a.ozetGordu({ cihaz: 'Mac', gorevler: [null, undefined, {}] }));
});

test('birlesik: boş alıcı listesi ve iki hesapta aynı kimlik ilk alıcıya gider', async () => {
  const bos = birlesik([]);
  assert.deepEqual(bos.liste(), []);
  const h1 = kur({ gorevler: { a: gorev('a', { olusma: 1 }) } });
  const h2 = kur({ gorevler: { a: gorev('a', { olusma: 9, kime: 'Mac-2' }) }, ayar: { cihaz: 'Mac-2' } });
  await h1.a.yokla();
  await h2.a.yokla();
  const tum = birlesik([h1.a, h2.a]);
  assert.deepEqual(tum.liste().map(k => [k.id, k.cihaz]), [['a', 'Mac-2'], ['a', 'Mac']]);
  await tum.baslatGorev('a');
  assert.equal(h1.kayit.guncelle.length, 1);
  assert.equal(h2.kayit.guncelle.length, 0);
});
