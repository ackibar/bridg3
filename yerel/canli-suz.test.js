// Servisin canlı haber süzgeci: node --test yerel/canli-suz.test.js
// Her türde haber uyandırır; başka makinenin işi ve kendi yazdığının yankısı yoklamaya gitmeden atlanır.

const test = require('node:test');
const assert = require('node:assert/strict');
const { ilgiliMi, mesajIlgiliMi } = require('./canli-suz');

const BEN = ['Mac', 'Mac-Gemini'];
const h = (ek = {}) => ({ tur: 'degisti', yol: '/t/x', zaman: 1, ...ek });

test('her kaynak türü uyandırır (cihaz/kim yoksa)', () => {
  for (const kaynak of ['gorev', 'terminal', 'dosya_is', 'kutuphane', 'acil', 'erisim', 'kilit', 'oturum', 'rutin', 'ayar', 'dosya', 'diger']) {
    assert.equal(ilgiliMi(h({ kaynak }), BEN), true, kaynak);
  }
});

test('başka makinenin işi atlanır; kendi yuvalarından birinin işi uyandırır', () => {
  assert.equal(ilgiliMi(h({ kaynak: 'terminal', id: 'a', cihaz: 'Windows' }), BEN), false);
  assert.equal(ilgiliMi(h({ kaynak: 'dosya_is', id: 'a', cihaz: 'Windows' }), BEN), false);
  assert.equal(ilgiliMi(h({ kaynak: 'terminal', id: 'a', cihaz: 'Mac' }), BEN), true);
  assert.equal(ilgiliMi(h({ kaynak: 'gorev', cihaz: 'Mac-Gemini' }), BEN), true);
});

test('kendi yazdığının yankısı atlanır; görev, dosya ve acil yankıda da uyandırır (aynı makinedeki başka yuvaya gidebilir)', () => {
  for (const kaynak of ['oturum', 'kutuphane', 'diger', 'erisim', 'terminal']) assert.equal(ilgiliMi(h({ kaynak, kim: 'Mac' }), BEN), false, kaynak);
  for (const kaynak of ['gorev', 'dosya', 'acil']) assert.equal(ilgiliMi(h({ kaynak, kim: 'Mac' }), BEN), true, kaynak);
  assert.equal(ilgiliMi(h({ kaynak: 'oturum', kim: 'Windows' }), BEN), true, 'başka makinenin yazdığı');
});

test('acil her zaman uyandırır (başka makine adına bile)', () => {
  assert.equal(ilgiliMi(h({ kaynak: 'acil', cihaz: 'Windows', kim: 'Mac' }), BEN), true);
});

test('eski sunucu (kaynak yok): yola bakılır; artık /olay, /terminal ve /kutuphane de uyandırır', () => {
  for (const yol of ['/t/gorev', '/gorev/x', '/dosya', '/acil', '/olay', '/terminal/x/cikti', '/kutuphane', '/erisim/durum']) assert.equal(ilgiliMi({ tur: 'degisti', yol }, BEN), true, yol);
  assert.equal(ilgiliMi({ tur: 'degisti', yol: '/nabiz' }, BEN), false);
});

test('ham mesaj: pong, bozuk JSON ve başka tür atlanır', () => {
  assert.equal(mesajIlgiliMi('pong', BEN), false);
  assert.equal(mesajIlgiliMi('{bozuk', BEN), false);
  assert.equal(mesajIlgiliMi(JSON.stringify({ tur: 'baska', kaynak: 'gorev' }), BEN), false);
  assert.equal(mesajIlgiliMi(JSON.stringify(h({ kaynak: 'gorev' })), BEN), true);
  assert.equal(mesajIlgiliMi(Buffer.from(JSON.stringify(h({ kaynak: 'terminal', cihaz: 'Windows' }))), BEN), false);
});
