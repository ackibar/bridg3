'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { gorevCocukSayisi, gorevBittiMi, gorevBostaMi, kapat } = require('./oturum-kapama');

test('eşzamanlılık sayımı yalnız bitmemiş görev çocuklarını sayar', () => {
  const cocuklar = new Map([['a', { gorev: 'a' }], ['b', { gorev: 'b', gorevBitti: true }], ['c', {}]]);
  assert.equal(gorevCocukSayisi(cocuklar), 1);
  assert.equal(gorevBittiMi({ durum: 'bitti' }), true);
  assert.equal(gorevBittiMi({ durum: 'reddedildi' }), true);
  assert.equal(gorevBittiMi({ durum: 'basladi' }), false);
  assert.equal(gorevBostaMi({ durum: 'bitti' }, 1000, 601000), true);
  assert.equal(gorevBostaMi({ durum: 'basladi' }, 1000, 601000), false);
});

test('görev bittiğinde stdin kapanır, sonuç beklenir ve gerekirse nazik sinyalden zorla sinyale geçer', async () => {
  const s = [], gunluk = [];
  let exitResolve;
  const cikis = new Promise(r => { exitResolve = r; });
  const c = { surec: { exitCode: null, stdin: { end: () => s.push('stdin-end') }, kill: x => s.push(x) } };
  const bitti = await kapat(c, { id: 'fake', gunluk: (...x) => gunluk.push(x), bekleSonuc: () => Promise.resolve(), bekleCikis: () => cikis }, { sonuc: 2, term: 2 });
  assert.equal(bitti, true);
  assert.deepEqual(s, ['stdin-end', 'SIGTERM', 'SIGKILL']);
  assert.deepEqual(gunluk.map(x => x[0]), ['görev oturumu SIGTERM', 'görev oturumu SIGKILL']);
  exitResolve();
});

test('sonuç olayı gelene kadar kapanış sürecine SIGTERM göndermez', async () => {
  const s = []; let sonucResolve;
  const sonuc = new Promise(r => { sonucResolve = r; });
  const c = { surec: { exitCode: 0, stdin: { end: () => s.push('stdin-end') }, kill: x => s.push(x) } };
  await kapat(c, { bekleSonuc: () => sonuc }, { sonuc: 100, term: 1 });
  assert.deepEqual(s, ['stdin-end']);
  sonucResolve();
});
