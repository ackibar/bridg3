// Boşta süresi önbelleği: servis her yoklama turunda ioreg çalıştırmasın (yerel/bosta.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { bostaSuresiOlustur, VARSAYILAN_TTL_MS } = require('./bosta');

test('ölçüm 10 dakika önbellekte; süre dolunca yeniden okunur', () => {
  let an = 1_000_000, olcum = 0, cagri = 0;
  const f = bostaSuresiOlustur({ olc: () => { cagri++; return olcum; }, simdi: () => an });
  assert.equal(VARSAYILAN_TTL_MS, 600000);
  olcum = 120;
  assert.equal(f(), 120);
  assert.equal(cagri, 1);
  olcum = 300;
  assert.equal(f(), 120, 'önbellekten');
  an += VARSAYILAN_TTL_MS - 1;
  assert.equal(f(), 120);
  assert.equal(cagri, 1);
  an += 1;
  assert.equal(f(), 300, 'süre dolunca yeni ölçüm');
  assert.equal(cagri, 2);
});

test('ölçüm hatası 0 döner ve önbelleğe yazılır', () => {
  let cagri = 0;
  const f = bostaSuresiOlustur({ olc: () => { cagri++; throw new Error('ioreg yok'); }, simdi: () => 5 });
  assert.equal(f(), 0);
  assert.equal(f(), 0);
  assert.equal(cagri, 1);
});
