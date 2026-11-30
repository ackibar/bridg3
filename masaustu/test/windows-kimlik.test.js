require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { KIMLIK, kur } = require('../ana/windows-kimlik');

test('Windows adı ve sabit AppUserModelID ayarlanır', () => {
  const cagrilar = [];
  kur({ app: { setName: x => cagrilar.push(['ad', x]), setAppUserModelId: x => cagrilar.push(['kimlik', x]) }, platform: 'win32' });
  assert.deepEqual(cagrilar, [['ad', 'Bridg3'], ['kimlik', KIMLIK]]);
  assert.equal(KIMLIK, 'com.bridg3.app');
});

test('Windows dışı platformda yalnız uygulama adı ayarlanır', () => {
  const cagrilar = [];
  kur({ app: { setName: x => cagrilar.push(['ad', x]), setAppUserModelId: x => cagrilar.push(['kimlik', x]) }, platform: 'darwin' });
  assert.deepEqual(cagrilar, [['ad', 'Bridg3']]);
});
