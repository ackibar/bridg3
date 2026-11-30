import test from 'node:test';
import assert from 'node:assert/strict';
import { gorevleriAyir } from './public/gorev-mantik.js';

test('telefon görevleri: giden, takılan ve bu cihaza gelen işler ayrılır', () => {
  const gorev = (id, durum, guncel, ek = {}) => ({ id, durum, guncel, ...ek });
  const sonuc = gorevleriAyir({ cihazlar: [{ ad: 'Mac' }], gorevler: [
    gorev('g1', 'basladi', 2), gorev('t1', 'basladi', 3, { takili: true }),
    gorev('i1', 'bekliyor', 4, { kime: 'Mac' }), gorev('i2', 'bekliyor', 5, { kime: 'Win' }),
    gorev('gizli', 'bitti', 9, { gizli: true }),
  ] });
  assert.deepEqual(sonuc.giden.map(g => g.id), ['i2', 'g1']);
  assert.deepEqual(sonuc.takilan.map(g => g.id), ['t1']);
  assert.deepEqual(sonuc.gelen.map(g => g.id), ['i1']);
  assert.deepEqual(gorevleriAyir(null), { giden: [], takilan: [], gelen: [] });
});
