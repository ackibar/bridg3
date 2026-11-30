const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'gorev-mantik.js')).href);

test('görevler: etkin (bekleyen önce, sonra en yeni) ve son biten ayrılır; gizli ve bu makineye gelen bekleyen girmez', async () => {
  const { gorevleriAyir } = await yukle();
  const g = (id, durum, guncel, ek = {}) => ({ id, durum, guncel, kime: 'Win', ...ek });
  const ozet = {
    cihaz: 'Mac',
    gorevler: [
      g('a', 'basladi', 10), g('b', 'bekliyor', 5), g('c', 'bitti', 50), g('d', 'basladi', 30, { takili: true }),
      g('e', 'hata', 40), g('f', 'bitti', 1, { gizli: true }), g('g', 'bekliyor', 99, { kime: 'Mac' }),
      g('h', 'bitti', 3), g('i', 'bitti', 2), g('j', 'reddedildi', 1),
    ],
  };
  const r = gorevleriAyir(ozet);
  assert.deepEqual(r.etkin.map(x => x.id), ['b', 'd', 'a']);
  assert.equal(r.takili, 1);
  assert.deepEqual(r.biten.map(x => x.id), ['c', 'e', 'h', 'i'], 'ilk dört biten, sunucunun verdiği sırayla');
  assert.deepEqual(gorevleriAyir(null), { etkin: [], biten: [], takili: 0 });
});

test('makineler: aynı makinedeki yuvalar tek kayıt, açık hesaplar tekrarsız', async () => {
  const { makineleriTopla } = await yukle();
  const l = makineleriTopla([
    { ad: 'Mac', makine: 'Mac', hesap: 'Hesap 1', cevrimici: true, son: 5, platform: 'darwin', ben: true },
    { ad: 'Mac-2', makine: 'Mac', hesap: 'Hesap 2', cevrimici: true, son: 9 },
    { ad: 'Mac-3', makine: 'Mac', hesap: 'Hesap 2', cevrimici: true, son: 7 },
    { ad: 'Win', hesap: 'Hesap 1', cevrimici: false, son: 3, platform: 'win32' },
  ]);
  assert.deepEqual(l.map(m => [m.ad, m.acik, m.ben, m.son, m.hesaplar]), [['Mac', true, true, 9, ['Hesap 1', 'Hesap 2']], ['Win', false, false, 3, []]]);
  assert.deepEqual(makineleriTopla(undefined), []);
});
