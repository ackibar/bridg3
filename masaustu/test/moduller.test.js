require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Ek bölümler (modül bayrakları): bizim kurulumda (sunucu_modu yerel değil) her şey açık; yerel modda kapalı; ayarla açılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('url');
const modul = require('../../ortak/moduller.cjs');
const { ayarDeposu } = require('../ana/ayar');
const { IstasyonOzeti } = require('../ana/istasyon-ozet');
const { izle } = require('../ana/acilir-izle');

const ORTAK = path.join(__dirname, '..', '..', 'sunucu', 'public');
registerHooks({ resolve: (s, b, sonraki) => (s.startsWith('/ortak/') ? { url: pathToFileURL(path.join(ORTAK, s.slice(7))).href, shortCircuit: true } : sonraki(s, b)) });

const gecici = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-modul-')), 'ayar.json');
const HEPSI = modul.MODULLER;

test('modulAcik: bayraksız ve sunucu_modu yerel değilken her modül açık (bizim kurulum)', () => {
  for (const ayar of [undefined, {}, { sunucu_modu: 'bulut' }, { sunucu_modu: 'merkez' }, { moduller: {} }]) {
    for (const m of HEPSI) assert.equal(modul.modulAcik(m, ayar), true, `${m} ${JSON.stringify(ayar)}`);
  }
  assert.equal(modul.modulAcik('yayin', {}), true); // istasyon kimliği de çözülür
  assert.equal(modul.modulAcik('sohbet', { sunucu_modu: 'yerel' }), true); // çekirdek bölüm hep açık
  // Bizim modda bile açıkça kapatılabilir.
  assert.equal(modul.modulAcik('finans', { moduller: { finans: false } }), false);
});

test('modulAcik: sunucu_modu yerel iken varsayılan kapalı, ayarla açılır', () => {
  for (const m of HEPSI) assert.equal(modul.modulAcik(m, { sunucu_modu: 'yerel' }), false);
  const a = { sunucu_modu: 'yerel', moduller: { tezgah: true, bilinmeyen: true, finans: 'evet' } };
  assert.equal(modul.modulAcik('tezgah', a), true);
  assert.equal(modul.modulAcik('yayin', a), false);
  assert.equal(modul.modulAcik('finans', a), false);
});

test('ayarDeposu: bizim modda ayarlar tüm modülleri açık verir; dosyada seçim yoksa alan yazılmaz', () => {
  const yol = gecici();
  const depo = ayarDeposu({ yol: () => yol, varsayilan: {}, kopruAyari: () => ({ sunucu: 'x', cihaz: 'Mac' }) });
  assert.deepEqual(depo.al().moduller, { tezgah: true, yayin_merkezi: true, finans: true, premiere: true });
  assert.deepEqual(depo.tercihlerAl().moduller, undefined);
  assert.equal(fs.existsSync(yol), false);
});

test('ayarDeposu: yerel modda kapalı; guncelle ile açılır, kapanır, geçersiz değer yok sayılır', () => {
  const yol = gecici();
  const depo = ayarDeposu({ yol: () => yol, varsayilan: {}, kopruAyari: () => ({ sunucu_modu: 'yerel' }) });
  assert.deepEqual(depo.al().moduller, { tezgah: false, yayin_merkezi: false, finans: false, premiere: false });
  assert.deepEqual(depo.tercihlerAl().moduller, depo.al().moduller); // telefon etkin değerleri okur
  let a = depo.guncelle({ moduller: { tezgah: true } });
  assert.equal(a.moduller.tezgah, true);
  assert.equal(a.moduller.finans, false);
  a = depo.guncelle({ moduller: { finans: true, tezgah: 'x', bilinmeyen: true } });
  assert.equal(a.moduller.finans, true);
  assert.equal(a.moduller.tezgah, true); // geçersiz değer eskiyi bozmaz
  assert.deepEqual(JSON.parse(fs.readFileSync(yol, 'utf8')).moduller, { tezgah: true, finans: true });
  a = depo.guncelle({ moduller: { tezgah: false } });
  assert.equal(a.moduller.tezgah, false);
  a = depo.guncelle({ moduller: null });
  assert.equal(a.moduller.finans, false); // seçim silinince varsayılana döner
});

test('menü: kapalı istasyon sol menüde ve Ayarlar > Menü listesinde görünmez; bayrak yoksa ikisi de görünür', async () => {
  const m = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'menu-ayari.js')).href);
  assert.deepEqual(m.gorunurIstasyonlar({}), ['yayin', 'tezgah']);
  assert.deepEqual(m.gorunurIstasyonlar({ moduller: { tezgah: true, yayin_merkezi: true, finans: true, premiere: true } }), ['yayin', 'tezgah']);
  assert.deepEqual(m.gorunurIstasyonlar({ moduller: { tezgah: true, yayin_merkezi: false } }), ['tezgah']);
  assert.deepEqual(m.gorunurIstasyonlar({ moduller: { tezgah: false, yayin_merkezi: false } }), []);
  assert.deepEqual(m.MODULLER, HEPSI);
});

test('arka plan: kapalı modülün istasyonu ne özet raporuna girer ne ölçülür', async () => {
  const yollanan = [];
  const fetchFn = async (_u, o) => { yollanan.push(JSON.parse(o.body).istasyonlar.map(i => i.ad)); return { ok: true, status: 200 }; };
  const modullerim = { tezgah: { AD: 'tezgah', ozet: async () => ({}) }, yayin: { AD: 'yayin', ozet: async () => ({}) } };
  const kur = aktif => new IstasyonOzeti({ istasyonlar: modullerim, aktif, ayarOku: () => ({ sunucu: 'http://x', anahtar: 'k', cihaz: 'Mac' }), fetchFn });
  const oku = i => i.tur().catch(() => {});
  yollanan.length = 0;
  await oku(kur(() => true));
  const varsayilanSatir = yollanan.length;
  await oku(kur(ad => ad === 'tezgah'));
  await oku(kur(() => false));
  assert.equal(yollanan.length, varsayilanSatir + (varsayilanSatir ? 1 : 0)); // hepsi kapalıyken istek yok
  if (varsayilanSatir) assert.deepEqual(yollanan[yollanan.length - 1], ['tezgah']);

  const olculen = [];
  const mk = ad => ({ ad, olcum: async () => { olculen.push(ad); return {}; }, olaylar: () => [] });
  const z = izle({ istasyonlar: [mk('tezgah'), mk('yayin')], aktif: ad => ad !== 'yayin', olay: () => {}, zamanla: () => 0, iptal: () => {} });
  await new Promise(r => setImmediate(r));
  z.kapat();
  assert.deepEqual(olculen, ['tezgah']);
  const hepsi = [];
  const z2 = izle({ istasyonlar: [{ ad: 'tezgah', olcum: async () => { hepsi.push('tezgah'); return {}; }, olaylar: () => [] }, { ad: 'yayin', olcum: async () => { hepsi.push('yayin'); return {}; }, olaylar: () => [] }], olay: () => {}, zamanla: () => 0, iptal: () => {} });
  await new Promise(r => setImmediate(r));
  z2.kapat();
  assert.deepEqual(hepsi, ['tezgah', 'yayin']); // aktif verilmezse bugünkü davranış
});
