// "Bridg3 masaüstü açık" işareti: eklenti işaret geçerliyken görev başlatmaz. node --test mcp/masaustu-isaret.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { masaustuAcikMi, isaretYaz, isaretSil, isaretOku, pidYasiyor, TAZE_MS } = require('./masaustu-isaret');

const dizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-isaret-'));

test('işaret yoksa masaüstü kapalı sayılır', () => {
  assert.equal(masaustuAcikMi(dizin()), false);
});

test('yaşayan süreç ve taze işaret: açık', () => {
  const d = dizin();
  isaretYaz(d, { cihaz: 'Mac' });
  assert.deepEqual({ ...isaretOku(d), zaman: 0 }, { pid: process.pid, cihaz: 'Mac', zaman: 0 });
  assert.equal(masaustuAcikMi(d), true);
});

test('süreç ölmüşse ya da işaret bayatsa kapalı (çöken uygulama eklentiyi kilitlemez)', () => {
  const d = dizin();
  isaretYaz(d, { pid: 4242, simdi: 1000 });
  assert.equal(masaustuAcikMi(d, { simdi: 2000, yasiyor: () => false }), false);
  assert.equal(masaustuAcikMi(d, { simdi: 2000, yasiyor: () => true }), true);
  assert.equal(masaustuAcikMi(d, { simdi: 1000 + TAZE_MS + 1, yasiyor: () => true }), false);
});

test('bozuk işaret dosyası kapalı sayılır', () => {
  const d = dizin();
  fs.writeFileSync(path.join(d, 'masaustu-acik'), 'bozuk');
  assert.equal(masaustuAcikMi(d), false);
});

test('yalnız kendi işaretini siler', () => {
  const d = dizin();
  isaretYaz(d, { pid: 4242 });
  assert.equal(isaretSil(d, 1), false);
  assert.ok(isaretOku(d));
  assert.equal(isaretSil(d, 4242), true);
  assert.equal(isaretOku(d), null);
});

test('pidYasiyor: bu süreç yaşıyor, geçersiz pid değil', () => {
  assert.equal(pidYasiyor(process.pid), true);
  assert.equal(pidYasiyor(0), false);
  assert.equal(pidYasiyor('12'), false);
});
