// Gizli işçiler (ayar.gizli_isciler): kartlarda görünmez, boşaltılınca geri gelir; Win-GM, Mac-GM kartının ikinci yuvasıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-mantik.js')).href);
const SIMDI = Date.UTC(2026, 9, 25, 12, 0, 0);
const cihaz = ad => ({ ad, cevrimici: true, son: SIMDI });

test('Codex varsayılan gizli, ayar boşalınca kart geri gelir', async () => {
  const { isciKartlari, isciSatirlari } = await yukle();
  const ids = g => isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac-CX')], ...g }).isciler.map(k => k.id);
  assert.ok(!ids().includes('Mac-CX'));
  assert.ok(!isciSatirlari({ simdi: SIMDI, cihazlar: [cihaz('Mac-CX')] }).some(k => k.id === 'Mac-CX'));
  assert.ok(ids({ gizliIsciler: [] }).includes('Mac-CX'));
  assert.ok(!ids({ gizliIsciler: ['Mac-OC'] }).includes('Mac-OC'));
  assert.ok(ids({ gizliIsciler: ['Mac-OC'] }).includes('Mac-CX'));
  ids({ gizliIsciler: ['Mac-CX'] });
});

test('Win-GM, Mac-GM kartının ikinci yuvası; çevrimiçiyse kart açık sayılır; Mac-GC kartı yok', async () => {
  const { isciKartlari } = await yukle();
  const kartlar = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Win-GM')] }).isciler;
  assert.ok(!kartlar.some(x => x.id === 'Mac-GC'));
  const k = kartlar.find(x => x.id === 'Mac-GM');
  assert.deepEqual(k.yuvalar, ['Mac-GM', 'Win-GM']);
  assert.notEqual(k.durum, 'cevrimdisi');
  assert.deepEqual(k.acikMakineler, ['Win']);
});

test('ana süreç verisi gizli işçiyi içermez', () => {
  const g = require('../../yerel/gizli-isci');
  assert.deepEqual(g.nesneSuz({ 'Mac-CX': 1, 'Mac-2': 2 }, g.gizliListe({})), { 'Mac-2': 2 });
});
