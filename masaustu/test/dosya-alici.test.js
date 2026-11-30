// Gelen dosya alıcısı (ana/dosya-alici.js): kim indirir (terminal kipinde servis), bildirim (görev eki bildirilmez,
// eklentiyle ortak kayıt), Premiere paketi, aynı dosyanın iki kez indirilmemesi (Başlat'taki ek indirme) ve
// başarısız indirmenin bırakılması. Görev alıcısına bağlanma: "durum" olayı ve ortak indirilen tablosu.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DosyaAlici, alinacakMi, kullaniciGelen, ipcBagla, AZAMI_DENEME } = require('../ana/dosya-alici');
const { GorevAlici } = require('../ana/gorev-alici');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dosya-alici-'));

function kur({ ayar = {}, premiere = () => null, hata = new Set() } = {}) {
  const dizin = gecici();
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac', gelen: path.join(dizin, 'gelen'), ...ayar }));
  const istemci = { ayarOku: d => JSON.parse(fs.readFileSync(path.join(d, 'ayar.json'), 'utf8')), gelenKlasoru: a => a.gelen };
  const premiereCagri = [];
  const a = new DosyaAlici({ dizin, istemci, premiere: { gelenDosya: (y, k) => { premiereCagri.push([y, k]); return premiere(y); } } });
  const indirilen = [], hedefler = [];
  const ist = {
    cihaz: 'Mac',
    async dosyaIndir(f, kok) { indirilen.push(f.id); hedefler.push([f.id, kok]); await new Promise(r => setTimeout(r, 5)); if (hata.has(f.id)) throw new Error('HTTP 404'); return `/gelen/${f.ad}`; },
  };
  const olaylar = [];
  for (const o of ['alindi', 'bildirim', 'hata']) a.on(o, v => olaylar.push([o, v]));
  return { a, ist, dizin, indirilen, hedefler, olaylar, premiereCagri };
}

const dosya = (id, o = {}) => ({ id, kime: 'Mac', kimden: 'Windows', durum: 'bekliyor', ad: `${id}.txt`, ...o });

test('alinacakMi: yalnız bu yuvaya gelen, bekleyen dosya', () => {
  assert.equal(alinacakMi(dosya('a'), 'Mac'), true);
  assert.equal(alinacakMi(dosya('a', { kime: 'Mac-2' }), 'Mac'), false);
  assert.equal(alinacakMi(dosya('a', { durum: 'alindi' }), 'Mac'), false);
  assert.equal(alinacakMi(dosya('a'), null), false);
});

test('bekleyen dosyaları indirir; görev eki bildirilmez, tek dosya bildirilir ve bir kez', async () => {
  const { a, ist, indirilen, olaylar } = kur();
  await a.durumGordu(ist, { dosyalar: [dosya('1'), dosya('2', { gorev: 'g1' }), dosya('3', { kime: 'Mac-2' })] });
  assert.deepEqual(indirilen, ['1', '2']);
  assert.equal(a.indirilen.get('1'), '/gelen/1.txt');
  const bildirimler = olaylar.filter(o => o[0] === 'bildirim').map(o => o[1]);
  assert.deepEqual(bildirimler, [{ tur: 'dosya', kimden: 'Windows', ad: '1.txt', yol: '/gelen/1.txt', kullanici: 'yerel' }]);
  // Aynı kayıt yeniden görülünce indirilmez, bildirilmez.
  await a.durumGordu(ist, { dosyalar: [dosya('1')] });
  assert.deepEqual(indirilen, ['1', '2']);
});

test('grup: bildirim grup adıyla ve grup başına bir kez (eklentiyle ortak bildirilen.json)', async () => {
  const { a, ist, dizin, olaylar } = kur();
  await a.durumGordu(ist, { dosyalar: [dosya('1', { grup: 'Klasor' }), dosya('2', { grup: 'Klasor' })] });
  const b = olaylar.filter(o => o[0] === 'bildirim');
  assert.equal(b.length, 1);
  assert.equal(b[0][1].ad, 'Klasor');
  assert.ok(JSON.parse(fs.readFileSync(path.join(dizin, 'bildirilen.json'), 'utf8')).includes('dosya:Klasor'));
});

test('terminal kipinde servis indirir: masaüstü karışmaz', async () => {
  const { a, ist, indirilen } = kur({ ayar: { gorev_yeri: 'terminal' } });
  await a.durumGordu(ist, { dosyalar: [dosya('1')] });
  assert.deepEqual(indirilen, []);
});

test('Premiere paketi tamamlanınca proje kopyası bildirilir (gelen klasörüyle)', async () => {
  const { a, ist, dizin, olaylar, premiereCagri } = kur({ premiere: y => (y.endsWith('son.txt') ? '/gelen/Proje (bu makine).prproj' : null) });
  await a.durumGordu(ist, { dosyalar: [dosya('son', { gorev: 'g' })] });
  assert.deepEqual(premiereCagri, [['/gelen/son.txt', path.join(dizin, 'gelen')]]);
  assert.deepEqual(olaylar.filter(o => o[0] === 'bildirim').map(o => o[1]), [{ tur: 'premiere', yol: '/gelen/Proje (bu makine).prproj', kullanici: 'yerel' }]);
});

test('aynı dosya aynı anda iki kez istenirse bir kez indirilir', async () => {
  const { a, ist, indirilen } = kur();
  const [y1, y2] = await Promise.all([a.indir(ist, dosya('1')), a.indir(ist, dosya('1'))]);
  assert.equal(y1, y2);
  assert.deepEqual(indirilen, ['1']);
});

test('başarısız indirme (eklenti almış: 404) birkaç denemeden sonra bırakılır', async () => {
  const { a, ist, indirilen, olaylar } = kur({ hata: new Set(['1']) });
  for (let i = 0; i < AZAMI_DENEME + 2; i++) await a.durumGordu(ist, { dosyalar: [dosya('1')] });
  assert.equal(indirilen.length, AZAMI_DENEME);
  assert.equal(olaylar.filter(o => o[0] === 'hata').length, AZAMI_DENEME);
  assert.equal(a.indirilen.has('1'), false);
});

test('görev alıcısına bağlı: yoklama "durum" ile gelir, Başlat eki dosya alıcısının sözüyle indirir', async () => {
  const { a, ist, dizin, indirilen } = kur();
  const gorevler = { g1: { id: 'g1', kime: 'Mac', kimden: 'Windows', durum: 'bekliyor', baslik: 'B', metin: 'm' } };
  const dosyalar = [dosya('e1', { gorev: 'g1' })];
  class Istemci {
    constructor(x) { this.ayar = x; this.cihaz = x.cihaz; }
    async durum() { return { simdi: 1, gorevler: Object.values(gorevler), dosyalar }; }
    async gorev(id) { return { ...gorevler[id] }; }
    async gorevGuncelle(id, d) { gorevler[id].durum = d; }
    async kutuphaneMetinleri() { return null; }
    dosyaIndir(f) { return ist.dosyaIndir(f); }
  }
  const istemci = { Istemci, ayarOku: d => JSON.parse(fs.readFileSync(path.join(d, 'ayar.json'), 'utf8')), gelenKlasoru: x => x.gelen, gorevIstemi: (g, ekler) => ekler.join(',') };
  const sohbetler = new Map();
  const g = new GorevAlici({ dizin, istemci, ekip: { otomatikBaslasinMi: () => false }, Nabiz: class { basla() {} dur() {} durumGordu() {} hepsiniDurdur() {} },
    isaret: { isaretYaz() {}, isaretSil() {} }, sohbetAc: () => { sohbetler.set('s', { o: { on() {}, gonder() {} } }); return { anahtar: 's' }; }, sohbetBul: k => sohbetler.get(k) });
  // ipcBagla'nın yaptığı bağlama (Electron'suz).
  a.indirilen = g.indirilen;
  const gorulen = [];
  g.on('durum', (i, d) => { gorulen.push(d.dosyalar.length); a.durumGordu(i, d); });
  g.indir = (i, f) => a.indir(i, f);
  await g.yokla();
  assert.deepEqual(gorulen, [1]);
  const istem = [];
  g.on('basladi', b => istem.push(b));
  await g.baslatGorev('g1');
  assert.deepEqual(indirilen, ['e1'], 'yoklamadaki indirme ile Başlat aynı sözü bekler');
  assert.equal(g.indirilen.get('e1'), '/gelen/e1.txt');
});

// --- Çok kullanıcı: Sema'nın dosyası kendi klasörüne iner, Orhan'a bildirilmez; gelen klasörü etkin kişininki ---
test('kullaniciGelen: yöneticinin kökü ortak, öbür kişinin "-<kimlik>" kardeş klasörü', () => {
  assert.equal(kullaniciGelen('/ev/Kopru-Gelen', 'yerel'), '/ev/Kopru-Gelen');
  assert.equal(kullaniciGelen('/ev/Kopru-Gelen/', 'sema'), '/ev/Kopru-Gelen-sema');
  assert.equal(kullaniciGelen('/ev/Kopru-Gelen', '../x'), '/ev/Kopru-Gelen', 'geçersiz kimlik yöneticinin klasörü sayılır (yol kaçmaz)');
  assert.equal(kullaniciGelen('/ev/Kopru-Gelen', null), '/ev/Kopru-Gelen');
});

test('dosya sahibinin klasörüne iner; bildirim olayı sahibi taşır', async () => {
  const { a, ist, dizin, hedefler, olaylar } = kur();
  await a.durumGordu(ist, { dosyalar: [dosya('c'), dosya('r', { kullanici: 'sema' })] });
  assert.deepEqual(hedefler, [['c', path.join(dizin, 'gelen')], ['r', `${path.join(dizin, 'gelen')}-sema`]]);
  assert.deepEqual(olaylar.filter(o => o[0] === 'bildirim').map(o => [o[1].ad, o[1].kullanici]), [['c.txt', 'yerel'], ['r.txt', 'sema']]);
});

test('ipcBagla: dosya geldiğinde sistem bildirimi çıkmaz (KESİN kural); gelen klasörü etkin kişininki', async () => {
  const dizin = gecici();
  const gelen = path.join(dizin, 'gelen');
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ cihaz: 'Mac', gelen }));
  const gosterilen = [], acilan = [], kanallar = {};
  class N { constructor(o) { this.o = o; } static isSupported() { return true; } on() {} show() { gosterilen.push(this.o.body); } }
  let etkin = 'yerel';
  const [a] = ipcBagla({ ipcMain: { handle: (k, fn) => { kanallar[k] = fn; } }, hesaplar: [{ no: 1, dizin, kapali: true }], shell: { openPath: async y => { acilan.push(y); return ''; } },
    kullanici: () => etkin, Notification: N });
  a.emit('bildirim', { tur: 'dosya', kimden: 'Telefon', ad: 'sema.pdf', yol: '/x', kullanici: 'sema' });
  a.emit('bildirim', { tur: 'dosya', kimden: 'Telefon', ad: 'yerel.pdf', yol: '/y', kullanici: 'yerel' });
  assert.deepEqual(gosterilen, [], 'dosya geldi bildirimi üretilmez');
  etkin = 'sema';
  a.emit('bildirim', { tur: 'dosya', kimden: 'Telefon', ad: 'yerel2.pdf', yol: '/z', kullanici: 'yerel' });
  assert.deepEqual(gosterilen, [], 'dosya geldi bildirimi üretilmez');
  await kanallar['gelen-klasoru-ac']({}, 1);
  assert.deepEqual(acilan, [`${gelen}-sema`]);
});
