const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'arac-grup.js')).href);

test('grupOzeti: adım sayısı ve araç başına sayım, ilk görülme sırasıyla', async () => {
  const { grupOzeti } = await yukle();
  const l = [['Bash', 'bitti'], ['Edit', 'bitti'], ['Bash', 'bitti'], ['Edit', 'bitti'], ['Bash', 'bitti'], ['Edit', 'bitti'], ['Bash', 'bitti'], ['Edit', 'bitti']]
    .map(([ad, durum]) => ({ ad, durum }));
  assert.deepEqual(grupOzeti(l), { adim: 8, sayim: 'Bash 4, Edit 4', suren: false, hata: 0 });
});

test('grupOzeti: süren adım ve hata sayısı', async () => {
  const { grupOzeti } = await yukle();
  const r = grupOzeti([{ ad: 'Read', durum: 'hata' }, { ad: 'Bash', durum: 'bitti' }, { ad: 'Bash', durum: 'bekliyor' }]);
  assert.equal(r.adim, 3);
  assert.equal(r.sayim, 'Read 1, Bash 2');
  assert.equal(r.suren, true);
  assert.equal(r.hata, 1);
});
