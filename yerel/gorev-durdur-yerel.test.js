// Hızlı yerel tur: iptal denetimi yalnız Mac içi (y- kimlikli) görevlere bakar, sunucu görevleri için sunucuya gitmez.
// node --test yerel/gorev-durdur-yerel.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { turIptalDenetle } = require('./gorev-durdur');

test('sadeceYerel: sunucu görevi sorulmaz, yerel görev iptalse durdurulur', async () => {
  const sorulan = [];
  const ist = { gorev: async id => { sorulan.push(id); return { durum: 'iptal' }; } };
  const olenler = [];
  const cocuk = gorev => ({ dizin: 'd', gorev, surec: { exitCode: 0, kill: () => olenler.push(gorev) } });
  const cocuklar = new Map([['c1', cocuk('y-0123456789abcdef')], ['c2', cocuk('abc123')]]);
  await turIptalDenetle({ ist, cocuklar, codex: null, gmBaslat: null, opencodeArka: null, sadeceYerel: true, sinyalMs: 1, zamanlayici: () => 0 }).catch(() => {});
  assert.deepEqual(sorulan, ['y-0123456789abcdef']);
  assert.deepEqual(olenler, ['y-0123456789abcdef']);
});
