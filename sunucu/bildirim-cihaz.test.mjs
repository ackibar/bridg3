// Telefon başına "Bildirimler: Mac / Windows / İkisi" seçimi: süzme kuralı (Mac ailesi, Win ailesi, ikisi), acil ve arızanın
// her zaman gitmesi, seçimin sunucuda saklanması. node --test sunucu/bildirim-cihaz.test.mjs — geçici SQLite, ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cihazaGider, cihazAilesi, cihazSecimiAl } from './src/bildirim-kural.js';
import { herkeseBildir } from './src/push.js';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

test('cihaz ailesi: Mac ve Win önekli tüm işçiler; tanımsız adlar ailesiz', () => {
  for (const a of ['Mac', 'Mac-2', 'Mac-GM', 'Mac-OC']) assert.equal(cihazAilesi(a), 'mac', a);
  for (const a of ['Win', 'Win-2', 'Win-GM']) assert.equal(cihazAilesi(a), 'win', a);
  for (const a of [null, undefined, '', 'PC1', 'Studio']) assert.equal(cihazAilesi(a), null, String(a));
  assert.equal(cihazSecimiAl('win'), 'win');
  for (const s of [undefined, null, '', 'hepsi', 'MAC']) assert.equal(cihazSecimiAl(s), 'ikisi', String(s));
});

test('süzme kuralı: Mac seçiliyken Win kaynaklı gitmez, Windows seçiliyken Mac kaynaklı gitmez, ikisinde hepsi gider', () => {
  const izin = cihaz => ({ tur: 'izin', cihaz });
  assert.equal(cihazaGider(izin('Mac-2'), 'mac'), true);
  assert.equal(cihazaGider(izin('Win-GM'), 'mac'), false);
  assert.equal(cihazaGider(izin('Win'), 'win'), true);
  assert.equal(cihazaGider(izin('Mac-OC'), 'win'), false);
  for (const c of ['Mac', 'Win-2']) assert.equal(cihazaGider(izin(c), 'ikisi'), true);
  assert.equal(cihazaGider(izin('Win'), undefined), true, 'varsayılan ikisi');
  assert.equal(cihazaGider({ tur: 'yanit' }, 'mac'), true, 'kaynağı bilinmeyen süzülmez');
});

test('acil durdurma, güvenlik ve arıza seçimden bağımsız her zaman gider', () => {
  for (const tur of ['guvenlik', 'hata', 'komut', 'kapat', 'test', 'erisim']) {
    assert.equal(cihazaGider({ tur, cihaz: 'Win' }, 'mac'), true, tur);
    assert.equal(cihazaGider({ tur, cihaz: 'Mac' }, 'win'), true, tur);
  }
  // acil işaretli herhangi bir bildirim de seçimden bağımsız her zaman gider
  assert.equal(cihazaGider({ tur: 'izin', cihaz: 'Win', acil: true }, 'mac'), true, 'acil izin');
  assert.equal(cihazaGider({ tur: 'erisim', cihaz: 'Win', acil: true }, 'mac'), true, 'acil erisim');
});

test('uçtan uca: seçim sunucuda telefon başına saklanır, bildirimi sunucu süzer', async () => {
  const o = await kullaniciOrtami();
  try {
    const hepsi = await o.telefon('Hepsi'), mac = await o.telefon('Yalniz Mac'), win = await o.telefon('Yalniz Windows');
    assert.equal((await mac.api('POST', '/bildirim', { tercih: { cihaz: 'mac' } })).kod, 200);
    assert.equal((await win.api('POST', '/bildirim', { tercih: { cihaz: 'win' } })).kod, 200);
    assert.equal((await mac.api('POST', '/bildirim', { tercih: { cihaz: 'baska' } })).veri?.ok, true);
    assert.deepEqual((await mac.api('GET', '/ben')).veri.bildirim, {}, 'geçersiz seçim saklanmaz');
    await mac.api('POST', '/bildirim', { tercih: { cihaz: 'mac' } });
    assert.equal((await mac.api('GET', '/ben')).veri.bildirim.cihaz, 'mac', 'seçim saklandı');
    assert.equal((await hepsi.api('GET', '/ben')).veri.bildirim.cihaz, undefined);

    const gonder = async veri => { o.bildirimAl(); await herkeseBildir(o.env, veri); return o.bildirimAl().map(b => b.kime).sort(); };
    assert.deepEqual(await gonder({ tur: 'izin', cihaz: 'Mac-2', etiket: 'a1', baslik: 'Onay', govde: 'x' }), ['Hepsi', 'Yalniz Mac']);
    assert.deepEqual(await gonder({ tur: 'izin', cihaz: 'Win-GM', etiket: 'a2', baslik: 'Onay', govde: 'x' }), ['Hepsi', 'Yalniz Windows']);
    assert.deepEqual(await gonder({ tur: 'guvenlik', etiket: 'acil', baslik: 'Acil', govde: 'x' }), ['Hepsi', 'Yalniz Mac', 'Yalniz Windows']);
    assert.deepEqual(await gonder({ tur: 'hata', cihaz: 'Win', etiket: 'h1', baslik: 'Hata', govde: 'x' }), ['Hepsi', 'Yalniz Mac', 'Yalniz Windows']);
  } finally { o.kapat(); }
});
