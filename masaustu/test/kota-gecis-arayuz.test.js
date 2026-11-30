'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const oku = d => fs.readFileSync(path.join(__dirname, '..', d), 'utf8');

function sahte() {
  const dugme = { dataset: { kotaGec: 'gemini' }, disabled: false };
  const kart = { querySelector: () => dugme, remove() { this.silindi = true; } };
  let eklenen = 0;
  return { dugme, kart, ekle: () => { eklenen++; return kart; }, sayi: () => eklenen };
}

test('kota-gecis olayı gelince tek kart çıkar, ikincisi açılmaz', async () => {
  const { kotaKartiBagla } = await import('../arayuz/bilesen/kota-gecis-bagla.mjs');
  const s = sahte(), g = { anahtar: 'a1' };
  const d = { ekle: s.ekle, kopru: {}, html: () => '<div></div>' };
  assert.ok(kotaKartiBagla(g, { tur: 'kota-gecis', saglayici: 'gemini', ad: 'Gemini' }, d));
  assert.equal(kotaKartiBagla(g, { tur: 'kota-gecis', saglayici: 'gemini', ad: 'Gemini' }, d), null);
  assert.equal(s.sayi(), 1);
});

test('düğme tıklayınca geçiş isteği gider, kart kalkar', async () => {
  const { kotaKartiBagla } = await import('../arayuz/bilesen/kota-gecis-bagla.mjs');
  const s = sahte(), g = { anahtar: 'a1' }, istek = [];
  kotaKartiBagla(g, {}, { ekle: s.ekle, html: () => 'x', kopru: { kotaGec: async (...p) => { istek.push(p); return { ok: true }; } } });
  await s.dugme.onclick();
  assert.deepEqual(istek, [['a1', 'gemini']]);
  assert.ok(s.kart.silindi);
  assert.equal(g.kotaKarti, null);
});

test('bağlantılar: sohbet.js olayı işler, onyukle kanalı var, kart sağlayıcıyı taşır', () => {
  assert.match(oku('arayuz/ekranlar/sohbet.js'), /case 'kota-gecis': kotaKartiEkle\(/);
  assert.match(oku('ana/onyukle.js'), /kotaGec: .*cagir\('kota-gec'/);
  assert.match(oku('arayuz/bilesen/kota-gecis-karti.js'), /data-kota-gec="\$\{esc\(String\(e\.saglayici/);
});
