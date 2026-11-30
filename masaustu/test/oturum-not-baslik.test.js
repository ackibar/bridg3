'use strict';
const test = require('node:test');
const assert = require('node:assert');
const not = require('../ana/oturum-not');

test('genel başlıklar reddedilir, somut başlık kabul edilir', () => {
  for (const b of ['Oturum notu', 'Devir notu', 'Önceki oturumdan devam', 'Bridg3 işleri', 'Genel çalışma', 'Hedef']) assert.ok(not.baslikGenelMi(b), b);
  for (const b of ['Yayın Merkezi: Google Ads bağlayıcısı ve para kapısı', 'Ornekmarka reklam metinleri, TR/EN']) assert.ok(!not.baslikGenelMi(b), b);
});

test('baslikCikar model çıktısından BAŞLIK satırını alır', () => {
  assert.equal(not.baslikCikar('BAŞLIK: Ornekmarka reklam metinleri, TR/EN\n## Hedef\n- x'), 'Ornekmarka reklam metinleri, TR/EN');
  assert.equal(not.baslikCikar('**Başlık:** Ornek Etiket kredi harcama ekranı\n## Hedef'), 'Ornek Etiket kredi harcama ekranı');
  assert.equal(not.baslikCikar('BAŞLIK: Oturum notu\n## Hedef'), null);
  assert.equal(not.baslikCikar('## Hedef\n- x'), null);
});

test('ISTEM başlık ister; zorunluBaslik açıkken başlıksız çıktı zayıf sayılır', async () => {
  assert.match(not.ISTEM, /BAŞLIK:/);
  const deger = { c: { kullanici: ['a'], yanit: [], dosyalar: [], arac: 0 }, kullaniciMesaji: 1, cwd: '/p' };
  const r = await not.notUret(deger, { modeller: ['m'], kimlik: 'k', baslik: 'ilk mesaj', zorunluBaslik: true, calistir: async () => ({ kod: 0, cikti: '## Hedef\n- bir şey' }) });
  assert.ok(r.zayif); assert.deepEqual(r.nedenler, ['baslik-genel']);
});
