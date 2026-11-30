require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// katman-mesaj sınır testleri: boş/eksik olaylar, AZAMI_MESAJ taşması, boş ve çok uzun metin,
// Türkçe karakterler ve ekler. Yalnız dışa açık yeniDurum / benEkle / olayUygula / AZAMI_MESAJ kullanılır.

const test = require('node:test');
const assert = require('node:assert/strict');
const mesaj = require('../ana/katman-mesaj');

const { yeniDurum, benEkle, olayUygula, AZAMI_MESAJ } = mesaj;

test('yeniDurum: boş döküm, mesgul false, izinler boş; her çağrı bağımsız', () => {
  const a = yeniDurum();
  assert.deepEqual(a, { mesajlar: [], mesgul: false, izinler: [] });
  a.mesajlar.push({ rol: 'ben', metin: 'x' });
  a.izinler.push({ id: 'i1' });
  assert.deepEqual(yeniDurum(), { mesajlar: [], mesgul: false, izinler: [] });
});

test('benEkle: rol "ben", metin dizeye çevrilir, mesgul true, ekler yalnız doluysa', () => {
  const d = yeniDurum();
  assert.equal(benEkle(d, 'merhaba'), undefined);
  assert.deepEqual(d.mesajlar, [{ rol: 'ben', metin: 'merhaba' }]);
  assert.equal(d.mesgul, true);
  benEkle(d, 'ekli', ['Pano', 'Ekran']);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'ben', metin: 'ekli', ekler: ['Pano', 'Ekran'] });
  benEkle(d, 'boş ek', []);
  assert.equal('ekler' in d.mesajlar.at(-1), false);
  benEkle(d, undefined);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'ben', metin: '' });
});

test('benEkle: akan "o" balonunu kapatır', () => {
  const d = yeniDurum();
  olayUygula(d, { tur: 'parca', metin: 'yarım' });
  assert.equal(d.mesajlar.at(-1).canli, true);
  benEkle(d, 'yeni');
  assert.equal(d.mesajlar[0].canli, false);
  assert.equal(d.mesajlar.at(-1).rol, 'ben');
});

test('olayUygula: null, undefined ve bilinmeyen tür durumu değiştirmez, false döner', () => {
  const olaylar = [null, undefined, {}, { tur: 'bilinmeyen' }, { tur: 'dusunuyor' }, { tur: '' }, { tur: null }, 0, 'parca', []];
  for (const e of olaylar) {
    const d = yeniDurum();
    benEkle(d, 'dokunma');
    olayUygula(d, { tur: 'parca', metin: 'akan' });
    const once = structuredClone(d);
    assert.equal(olayUygula(d, e), false, String(e));
    assert.deepEqual(d, once, JSON.stringify(e));
  }
});

test('AZAMI_MESAJ: 60 sınırı, taşınca en eski atılır, içerik kırpılmaz', () => {
  assert.equal(AZAMI_MESAJ, 60);
  const d = yeniDurum();
  for (let i = 0; i < AZAMI_MESAJ; i++) benEkle(d, `m${i}`);
  assert.equal(d.mesajlar.length, AZAMI_MESAJ);
  assert.equal(d.mesajlar[0].metin, 'm0');
  benEkle(d, 'yeni');
  assert.equal(d.mesajlar.length, AZAMI_MESAJ);
  assert.equal(d.mesajlar[0].metin, 'm1');
  assert.equal(d.mesajlar.at(-1).metin, 'yeni');
  const uzun = 'a'.repeat(5000);
  benEkle(d, uzun);
  assert.equal(d.mesajlar.length, AZAMI_MESAJ);
  assert.equal(d.mesajlar.at(-1).metin.length, 5000);

  for (let i = 0; i < 200; i++) benEkle(d, `fazla${i}`);
  assert.equal(d.mesajlar.length, AZAMI_MESAJ);
  assert.equal(d.mesajlar.at(-1).metin, 'fazla199');

  const b = yeniDurum();
  for (let i = 0; i < AZAMI_MESAJ; i++) olayUygula(b, { tur: 'bilgi', metin: `b${i}` });
  olayUygula(b, { tur: 'bilgi', metin: 'son' });
  assert.equal(b.mesajlar.length, AZAMI_MESAJ);
  assert.equal(b.mesajlar[0].metin, 'b1');
  assert.equal(b.mesajlar.at(-1).metin, 'son');
});

test('boş metin: ben, metin, bilgi, araç ve hata balonlarında "" olur', () => {
  const d = yeniDurum();
  benEkle(d, '');
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'ben', metin: '' });
  assert.equal(olayUygula(d, { tur: 'metin', metin: '' }), true);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'o', metin: '' });
  assert.equal(olayUygula(d, { tur: 'bilgi' }), true);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'bilgi', metin: '' });
  assert.equal(olayUygula(d, { tur: 'arac' }), true);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'arac', metin: '' });
  assert.equal(olayUygula(d, { tur: 'bitti', hata: true }), true);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'hata', metin: '' });

  const p = yeniDurum();
  benEkle(p, 'soru');
  olayUygula(p, { tur: 'parca', metin: '' });
  assert.deepEqual(p.mesajlar.at(-1), { rol: 'o', metin: '', canli: true });
  olayUygula(p, { tur: 'parca', metin: '' });
  assert.equal(p.mesajlar.at(-1).metin, '');
});

test('çok uzun metin kırpılmadan saklanır (akan ve tam metin)', () => {
  const parca = 'uzun '.repeat(50000);
  const d = yeniDurum();
  benEkle(d, parca);
  assert.equal(d.mesajlar.at(-1).metin, parca);
  olayUygula(d, { tur: 'parca', metin: parca });
  olayUygula(d, { tur: 'parca', metin: parca });
  assert.equal(d.mesajlar.at(-1).metin, parca + parca);
  olayUygula(d, { tur: 'metin', metin: parca });
  assert.equal(d.mesajlar.at(-1).metin, parca);
  assert.equal(d.mesajlar.at(-1).canli, false);
  assert.equal(d.mesajlar.length, 2);
});

test('Türkçe karakterler bozulmadan korunur (ıİşŞğĞüÜöÖçÇ ve emoji)', () => {
  const s = 'İğdır’da çok şaşırtıcı: “Ölçüm” — çĞüİıŞÖ 😀';
  const d = yeniDurum();
  benEkle(d, s);
  assert.equal(d.mesajlar.at(-1).metin, s);
  olayUygula(d, { tur: 'parca', metin: 'Ölç' });
  olayUygula(d, { tur: 'parca', metin: 'üm ✓' });
  assert.equal(d.mesajlar.at(-1).metin, 'Ölçüm ✓');
  olayUygula(d, { tur: 'metin', metin: s });
  assert.equal(d.mesajlar.at(-1).metin, s);
  olayUygula(d, { tur: 'bilgi', metin: s });
  assert.equal(d.mesajlar.at(-1).metin, s);
  olayUygula(d, { tur: 'arac', ozet: s });
  assert.equal(d.mesajlar.at(-1).metin, s);
});

test('ekler: dizi olduğu gibi korunur, boş dizi ve undefined ekler alanı üretmez', () => {
  const d = yeniDurum();
  const ekler = ['Pano', 'Ekran'];
  benEkle(d, 'a', ekler);
  assert.deepEqual(d.mesajlar.at(-1).ekler, ekler);
  assert.equal(d.mesajlar.at(-1).ekler, ekler);
  benEkle(d, 'b', []);
  assert.equal('ekler' in d.mesajlar.at(-1), false);
  benEkle(d, 'c');
  assert.equal('ekler' in d.mesajlar.at(-1), false);
});

test('ekler null: boş dizi gibi davranmalı', { todo: 'benEkle(d, metin, null) ekler.length okurken TypeError atıyor; üretim kodu ekler null için korumalı değil.' }, () => {
  const d = yeniDurum();
  assert.doesNotThrow(() => benEkle(d, 'x', null));
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'ben', metin: 'x' });
});

test('parca metni yoksa akan balona "undefined" yazılmamalı', { todo: 'Akan "o" balonu varken { tur: "parca" } olayı metinsiz gelirse s.metin += undefined ile "undefined" ekliyor.' }, () => {
  const d = yeniDurum();
  olayUygula(d, { tur: 'parca', metin: 'a' });
  olayUygula(d, { tur: 'parca' });
  assert.equal(d.mesajlar.at(-1).metin, 'a');
});

test('izin: sorular dizi mi bilgisi; iptal/karar yalnız eşleşen izni siler', () => {
  const d = yeniDurum();
  assert.equal(olayUygula(d, { tur: 'izin', id: 'i1', ozet: 'Bash', sorular: [] }), true);
  assert.deepEqual(d.izinler, [{ id: 'i1', ozet: 'Bash', soru: true }]);
  olayUygula(d, { tur: 'izin', id: 'i2', arac: 'Read', sorular: null });
  assert.deepEqual(d.izinler.at(-1), { id: 'i2', ozet: 'Read', soru: false });
  assert.equal(olayUygula(d, { tur: 'izin-iptal', id: 'yok' }), false);
  assert.equal(d.izinler.length, 2);
  assert.equal(olayUygula(d, { tur: 'izin-karar', id: 'i1' }), true);
  assert.deepEqual(d.izinler.map(i => i.id), ['i2']);
});

test('bitti ve kapandi: akan balonu bitirir, mesgul false, izinleri temizler', () => {
  const d = yeniDurum();
  olayUygula(d, { tur: 'izin', id: 'i1' });
  olayUygula(d, { tur: 'parca', metin: 'x' });
  assert.equal(olayUygula(d, { tur: 'bitti' }), true);
  assert.equal(d.mesgul, false);
  assert.deepEqual(d.izinler, []);
  assert.equal(d.mesajlar.at(-1).canli, false);
  assert.equal(d.mesajlar.length, 1);
  assert.equal(d.mesajlar.some(m => m.rol === 'hata'), false);

  olayUygula(d, { tur: 'parca', metin: 'y' });
  assert.equal(olayUygula(d, { tur: 'kapandi' }), true);
  assert.equal(d.mesgul, false);
  assert.equal(d.mesajlar.at(-1).canli, false);

  const b = yeniDurum();
  assert.equal(olayUygula(b, { tur: 'bitti' }), true);
  assert.equal(olayUygula(b, { tur: 'kapandi' }), true);
  assert.deepEqual(b.mesajlar, []);
});

test('akan metin: parça birleşir, tam metin yerine geçer, bitmiş balon yeniden açılmaz', () => {
  const d = yeniDurum();
  benEkle(d, 'soru');
  olayUygula(d, { tur: 'parca', metin: 'Mer' });
  olayUygula(d, { tur: 'parca', metin: 'haba' });
  assert.equal(d.mesajlar.length, 2);
  assert.equal(d.mesajlar.at(-1).metin, 'Merhaba');
  assert.equal(d.mesajlar.at(-1).canli, true);
  olayUygula(d, { tur: 'metin', metin: 'Merhaba!' });
  assert.equal(d.mesajlar.length, 2);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'o', metin: 'Merhaba!', canli: false });
  olayUygula(d, { tur: 'parca', metin: 'Yeni' });
  assert.equal(d.mesajlar.length, 3);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'o', metin: 'Yeni', canli: true });
  olayUygula(d, { tur: 'metin', metin: 'Tek' });
  assert.equal(d.mesajlar.length, 3);
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'o', metin: 'Tek', canli: false });
  assert.equal(olayUygula(d, { tur: 'bilgi', metin: 'bilgi' }), true);
  assert.equal(d.mesajlar.length, 4);
});
