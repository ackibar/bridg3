const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'akis-kaydirma.js')).href);

test('alta yakınlık 120 px eşiğini kullanır', async () => {
  const { alttaMi } = await yukle();
  assert.equal(alttaMi({ scrollHeight: 1000, scrollTop: 780, clientHeight: 100 }), true);
  assert.equal(alttaMi({ scrollHeight: 1000, scrollTop: 779, clientHeight: 100 }), false);
});

test('boyut değişince alta sabitlenir; yukarıdaysa önceki konumu korur', async () => {
  const { kaydirmaYenile } = await yukle();
  assert.equal(kaydirmaYenile({ sabitAltta: true, oncekiTop: 400, scrollHeight: 1400, clientHeight: 300 }), 1100);
  assert.equal(kaydirmaYenile({ sabitAltta: false, oncekiTop: 400, scrollHeight: 1400, clientHeight: 300 }), 400);
});
