'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { kotaHatasiMi, kayitTuru, siradakiSaglayici, kayanNotKur } = require('../ana/kota-gecis');

test('kota hatası metni tanınır', () => {
  assert.ok(kotaHatasiMi('Claude usage limit reached'));
  assert.ok(kotaHatasiMi('429 RESOURCE_EXHAUSTED quota'));
  assert.ok(!kotaHatasiMi('dosya bulunamadı'));
});

test('kayıt türü hesap adından', () => {
  assert.equal(kayitTuru({ hesap: 'Mac-CX' }), 'codex');
  assert.equal(kayitTuru({ hesap: 'Mac-GM' }), 'gemini');
  assert.equal(kayitTuru({ hesap: 'Mac-2' }), 'claude');
});

test('sıradaki sağlayıcı: kotası olan, mevcut atlanır', () => {
  const k = [{ hesap: 'Mac', yuzde: 100 }, { hesap: 'Mac-CX', yuzde: 100 }, { hesap: 'Mac-GM', yuzde: 40 }, { hesap: 'Mac-GM', yuzde: 10 }];
  assert.equal(siradakiSaglayici(k, 'claude').tur, 'gemini');
  assert.equal(siradakiSaglayici([{ hesap: 'Mac-CX', yuzde: 100 }], 'claude'), null);
  assert.equal(siradakiSaglayici([{ hesap: 'Mac-CX', yuzde: 10, hata: 'x' }], 'claude'), null);
});

test('kayan not: her 20 mesajda bir, aynı içerik tekrar yaptırılmaz', async () => {
  let cagri = 0;
  const n = kayanNotKur({ ozetle: async () => { cagri++; return 'not'; }, aralik: 20 });
  for (let i = 0; i < 19; i++) n.mesaj('a', 'ben', 'm' + i);
  assert.equal(cagri, 0);
  n.mesaj('a', 'ben', 'm19');
  await n.hazirla('a');
  assert.equal(cagri, 1);
  assert.equal(n.sonNot('a'), 'not');
  await n.hazirla('a');
  assert.equal(cagri, 1);
});

test('kayan not: şerit uygun değilse modelsiz not', async () => {
  let cagri = 0;
  const n = kayanNotKur({ ozetle: async () => { cagri++; return 'x'; }, uygunMu: () => false });
  n.mesaj('a', 'ben', 'merhaba');
  assert.match(await n.hazirla('a'), /merhaba/);
  assert.equal(cagri, 0);
});
