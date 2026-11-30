// Bekleyen onaylar listesinin arayüz modeli (arayuz/bilesen/onay-mantik.js): satırlar, bekleme süresi, canlı durum deposu. DOM yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'onay-mantik.js')).href);
const DK = 60000;
const SIMDI = Date.UTC(2026, 9, 20, 12, 0, 0);
const istek = (id, ek = {}) => ({ id, kimden: 'Mac', kime: 'Mac-GM', baslik: `iş ${id}`, metin: 'metin', zaman: SIMDI - 5 * DK, ...ek });

test('satırlar: eskiden yeniye, bekleme süresi, metin 300 karakterle sınırlı, bozuk kayıt atılır', async () => {
  const { onaySatirlari, onaySayisi, METIN_AZAMI } = await yukle();
  assert.equal(METIN_AZAMI, 300);
  const l = onaySatirlari({ simdi: SIMDI, liste: [istek('b', { zaman: SIMDI - 2 * DK }), null, { baslik: 'kimliksiz' }, istek('a', { zaman: SIMDI - 9 * DK, metin: 'x'.repeat(500) })] }, SIMDI);
  assert.deepEqual(l.map(x => x.id), ['a', 'b']);
  assert.equal(l[0].bekleyenMs, 9 * DK);
  assert.equal(l[1].bekleyenMs, 2 * DK);
  assert.equal(l[0].metin.length, 300);
  assert.equal(onaySayisi([istek('a'), istek('b'), istek('c')], SIMDI), 3);
});

test('satırlar: boş / geçersiz veri boş liste verir; gelecekteki zaman (saat sapması) eksi süre vermez', async () => {
  const { onaySatirlari } = await yukle();
  for (const v of [null, undefined, {}, { liste: 'x' }, []]) assert.deepEqual(onaySatirlari(v, SIMDI), []);
  assert.equal(onaySatirlari([istek('a', { zaman: SIMDI + 10 * DK })], SIMDI)[0].bekleyenMs, 0);
  assert.equal(onaySatirlari([istek('a', { zaman: undefined })], SIMDI)[0].bekleyenMs, 0, 'zamansız kayıt');
});

test('depo: ilk abone listeyi okur ve olayı dinler; olay aboneleri günceller; son abone ayrılınca dinleme ve yoklama durur', async () => {
  const { onayDeposu } = await yukle();
  let olayFn = null, birakildi = 0, okuma = 0, yoklama = null, silinen = 0;
  const kopru = { onayListe: async () => { okuma++; return { simdi: SIMDI, liste: [istek('a')] }; }, onOnaylar: fn => { olayFn = fn; return () => { birakildi++; olayFn = null; }; } };
  const depo = onayDeposu(kopru, { aralik: f => { yoklama = f; return { unref() {} }; }, aralikSil: () => { silinen++; } });
  const alinan = [];
  const birak1 = depo.abone(l => alinan.push(l.map(x => x.id)));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(alinan, [['a']], 'ilk okuma');
  olayFn({ simdi: SIMDI, liste: [istek('a'), istek('b')] });
  assert.deepEqual(alinan.at(-1), ['a', 'b'], 'canlı olay');
  assert.deepEqual(depo.son().map(x => x.id), ['a', 'b']);
  // İkinci abone hemen son durumu alır, ikinci dinleme açılmaz.
  const ikinci = [];
  const birak2 = depo.abone(l => ikinci.push(l.length));
  assert.deepEqual(ikinci, [2]);
  assert.equal(okuma, 1);
  olayFn({ simdi: SIMDI, liste: [] });
  assert.deepEqual(alinan.at(-1), [], 'liste boşaldı: bölüm gizlenir');
  assert.deepEqual(ikinci.at(-1), 0);
  yoklama(); await new Promise(r => setImmediate(r));
  assert.equal(okuma, 2, 'yoklama listeyi yeniden okur (olay kaçmışsa)');
  birak1();
  assert.equal(birakildi, 0, 'bir abone kaldı');
  birak2();
  assert.equal(birakildi, 1);
  assert.equal(silinen, 1);
});

test('depo: okuma hatası aboneleri bozmaz; gizliyken yoklama okumaz', async () => {
  const { onayDeposu } = await yukle();
  let yoklama = null, gorunur = true, okuma = 0;
  const kopru = { onayListe: async () => { okuma++; throw new Error('IPC yok'); }, onOnaylar: () => null };
  const depo = onayDeposu(kopru, { aralik: f => { yoklama = f; return null; }, aralikSil() {}, gorunur: () => gorunur });
  const alinan = [];
  depo.abone(l => alinan.push(l.length));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(alinan, [], 'hata: abone çağrılmaz, çökme yok');
  gorunur = false; yoklama();
  assert.equal(okuma, 1, 'pencere gizli: yoklama atlanır');
  gorunur = true; yoklama();
  assert.equal(okuma, 2);
});
