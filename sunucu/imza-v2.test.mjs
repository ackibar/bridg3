// Niyet imzası: sunucu niyet v1 ve v2'yi kabul eder; v2'de imzalı kullanıcı (eski veride 'yerel')
// telefon satırınınkiyle aynı olmalı, değilse istek kuyruğa girmez. node --test sunucu/imza-v2.test.mjs
// Worker kodu geçici SQLite ile Node'da çalışır (terminal-ortam.mjs); ağ yok, gerçek sunucuya yazılmaz.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ortamKur } from './terminal-ortam.mjs';

test('v1 ve v2 niyet kuyruğa girer; v2 başka kullanıcı adına yazılmışsa 403, kuyrukta iz yok', async () => {
  const o = await ortamKur();
  const tel = await o.telefon('Orhan iPhone');
  const ben = await tel.api('GET', '/ben');
  assert.ok(ben.veri.id && !('kullanici' in ben.veri), 'tek kullanıcı: /ben kullanıcı döndürmez');

  const v1 = await tel.api('POST', '/ekran', { cihaz: 'Mac', imzali: await tel.imzala({ tur: 'ekran', cihaz: 'Mac' }) });
  assert.equal(v1.kod, 200, v1.veri.hata);
  const v2 = await tel.api('POST', '/ekran', { cihaz: 'Mac', imzali: await tel.imzala({ tur: 'ekran', cihaz: 'Mac' }, { v: 2, kullanici: 'yerel' }) });
  assert.equal(v2.kod, 200, v2.veri.hata);
  const kotu = await tel.api('POST', '/ekran', { cihaz: 'Mac', imzali: await tel.imzala({ tur: 'ekran', cihaz: 'Mac' }, { v: 2, kullanici: 'sema' }) });
  assert.equal(kotu.kod, 403);
  assert.match(kotu.veri.hata, /başka kullanıcı/);
  const eksik = await tel.api('POST', '/ekran', { cihaz: 'Mac', imzali: await tel.imzala({ tur: 'ekran', cihaz: 'Mac' }, { v: 2, kullanici: null }) });
  assert.equal(eksik.kod, 403);
  const v3 = await tel.api('POST', '/ekran', { cihaz: 'Mac', imzali: await tel.imzala({ tur: 'ekran', cihaz: 'Mac' }, { v: 3 }) });
  assert.equal(v3.kod, 400);
  // Yalnız iki geçerli istek kuyrukta; komut kimliği imzalı niyetinki.
  const komutlar = o.sql('SELECT id, niyet FROM komutlar');
  assert.equal(komutlar.length, 2);
  for (const k of komutlar) assert.equal(JSON.parse(k.niyet).id, k.id);
  assert.deepEqual(komutlar.map(k => JSON.parse(k.niyet).v).sort(), [1, 2]);
});
