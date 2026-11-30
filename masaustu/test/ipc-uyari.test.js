const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { surumDegisti } = require('../ana/ipc-uyari-mantik');

const arayuzMantik = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'ipc-uyari-mantik.js')).href);

test('IPC eksik handler hatasını tanır, diğer hataları eşlemez ve kopruSarmala uyarıyı tetikler', async () => {
  const { eksikHandler, kopruSarmala } = await arayuzMantik();
  assert.equal(eksikHandler(new Error("No handler registered for 'studyo-yeni'")), true);
  assert.equal(eksikHandler(new Error('Kullanıcı iptal etti')), false);

  let uyarildi = 0;
  const k = kopruSarmala({
    platform: 'darwin',
    senkron: x => x + 1,
    eksik: () => Promise.reject(new Error("Error invoking remote method 'studyo-yeni': No handler registered for 'studyo-yeni'")),
    normalHata: () => Promise.reject(new Error('Kullanıcı iptal etti')),
  }, () => { uyarildi++; });

  assert.equal(k.platform, 'darwin');
  assert.equal(k.senkron(2), 3);
  await assert.rejects(() => k.normalHata(), /Kullanıcı iptal etti/);
  assert.equal(uyarildi, 0);
  await assert.rejects(() => k.eksik(), /No handler registered/);
  assert.equal(uyarildi, 1);
});

test('ana süreç kod sürümü yalnız açılıştan sonra ilerlediyse değişmiştir', () => {
  assert.equal(surumDegisti(10, 11), true);
  assert.equal(surumDegisti(10, 10), false);
  assert.equal(surumDegisti(11, 10), false);
  assert.equal(surumDegisti(null, 11), false);
});

test('onyukle.js sandbox uyumu: electron dışında require içermez', () => {
  const kod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'onyukle.js'), 'utf8');
  const eslesmeler = [...kod.matchAll(/\brequire\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g)].map(m => m[2]);
  const tumRequire = [...kod.matchAll(/(?:^|[^\w.$])require\s*\(/gm)];
  assert.equal(tumRequire.length, eslesmeler.length, 'dinamik require olmamalı');
  assert.deepEqual(eslesmeler, ['electron']);
});

