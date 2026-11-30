const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { bellekKur } = require('../ana/gecmis-bellek');
const oturumlar = require('../ana/oturumlar');

function kur(o = {}) {
  const st = { size: 100, mtimeMs: 1, ctimeMs: 1, ino: 1, dev: 1 };
  let okuma = 0;
  const b = bellekKur({ fsm: { statSync: () => ({ ...st }) }, ...o });
  const oku = (yol = 'a', dil = 'tr') => b.oku(yol, dil, () => { okuma++; return [{ metin: 'ilk', alt: { ad: 'özgün' } }]; });
  return { b, st, oku, okuma: () => okuma };
}

test('tekrar okuma ayrıştırmaz; dönen iç içe nesnelerin değişimi belleğe bulaşmaz', () => {
  const s = kur();
  s.oku()[0].alt.ad = 'değişti';
  const ikinci = s.oku();
  assert.equal(ikinci[0].alt.ad, 'özgün');
  ikinci.push({ metin: 'ek' }); ikinci[0].metin = 'yeni';
  assert.equal(s.oku().length, 1);
  assert.equal(s.oku()[0].metin, 'ilk');
  assert.equal(s.okuma(), 1);
});

test('append, truncate, aynı boyutta yazma, dosya değişimi ve dil değişimi yeniler', () => {
  const s = kur(); s.oku();
  for (const [alan, deger] of [['size', 101], ['size', 10], ['mtimeMs', 2], ['ctimeMs', 3], ['ino', 2], ['dev', 2]]) {
    const n = s.okuma(); s.st[alan] = deger; s.oku(); assert.equal(s.okuma(), n + 1, alan);
  }
  const n = s.okuma(); s.oku('a', 'en'); assert.equal(s.okuma(), n + 1);
});

test('LRU adet ve bayt bütçeleri sınırlıdır; büyük döküm tutulmaz', () => {
  const s = kur({ adet: 2 });
  s.oku('a'); s.oku('b'); s.oku('a'); s.oku('c'); s.oku('a');
  assert.equal(s.okuma(), 3);
  s.oku('b'); assert.equal(s.okuma(), 4);
  const k = kur({ azami: 1000 }); // bir kayıt 712, ikisi sığmaz
  k.oku('a'); k.oku('b'); k.oku('a'); assert.equal(k.okuma(), 3);
  const buyuk = kur({ azami: 100 }); buyuk.oku(); buyuk.oku(); assert.equal(buyuk.okuma(), 2);
});

test('okuma sırasında değişen dosya belleğe alınmaz', () => {
  const s = kur();
  s.b.oku('a', 'tr', () => { s.st.size++; return []; });
  s.oku(); assert.equal(s.okuma(), 1);
});

test('gerçek JSONL tekrarında içerik, eklenen satır ve yeniden adlandırma güncel kalır', () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'gecmis-bellek-'));
  fs.mkdirSync(path.join(dizin, 'p'));
  const yol = path.join(dizin, 'p', 'oturum.jsonl');
  const satir = m => JSON.stringify({ type: 'user', message: { content: m } }) + '\n';
  fs.writeFileSync(yol, satir('ilk'));
  const ilk = oturumlar.gecmis('oturum', { dizin });
  assert.deepEqual(oturumlar.gecmis('oturum', { dizin }), ilk);
  ilk.olaylar[0].metin = 'bozuldu';
  assert.equal(oturumlar.gecmis('oturum', { dizin }).olaylar[0].metin, 'ilk');
  fs.appendFileSync(yol, satir('son'));
  assert.equal(oturumlar.gecmis('oturum', { dizin }).olaylar.at(-1).metin, 'son');
  oturumlar.adYaz('oturum', 'Yeni başlık', { dizin });
  assert.equal(oturumlar.gecmis('oturum', { dizin }).baslik, 'Yeni başlık');
  fs.writeFileSync(yol, satir('az'));
  assert.equal(oturumlar.gecmis('oturum', { dizin }).olaylar.length, 1);
});
