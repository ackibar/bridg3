// Dil kullanım denetimi testi: tr/en anahtarları eşit ve kodda çağrılan her statik anahtar sözlükte var.
// Kullanılmayan anahtarlar silinmez; kullanim-denetim.mjs raporunda listelenir.
// node --test ortak/dil/kullanim.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { denetle } from './kullanim-denetim.mjs';

const r = denetle();

test('tr.js ve en.js aynı anahtar kümesini taşır', () => {
  assert.deepEqual(r.enEksik, [], 'en.js eksik anahtar');
  assert.deepEqual(r.trEksik, [], 'tr.js eksik anahtar');
  assert.equal(r.tr, r.en);
});

test('masaustu/, sunucu/public/, yerel/ kodunda çağrılan statik anahtarlar sözlükte var', () => {
  assert.deepEqual(r.eksik, [], `${r.eksik.length} anahtar sözlükte yok`);
});

test('kullanılmayan anahtar taraması liste döndürür (silme yok)', () => {
  assert.ok(Array.isArray(r.kullanilmayan));
  assert.ok(r.kullanilmayan.every(k => typeof k === 'string' && k.includes('.')));
});
