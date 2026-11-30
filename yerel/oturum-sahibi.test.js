// Oturum sahibi (yerel/oturum-sahibi.js) ve makine tarafı kişi denetimlerinin kaldırılması:
// tek hesapta tüm oturumlar "yerel"ındır, eski kayıtlardaki (yerel.json, guvenilen.json) "sema" alanı yok sayılır,
// imza ve cihaz anahtarı denetimi aynen kalırken telefon reddedilmez. node --test yerel/oturum-sahibi.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const sahibi = require('./oturum-sahibi');
const yk = require('./yerel-kullanici');
const imza = require('./imza');

const semaWin = { kullanici: 'sema', ad: 'Sema' };

test('kayıt: tek hesap kuralı — tüm oturumlar "yerel" sayılır, eski kayıtlar temizlenir', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sahip-'));
  assert.equal(sahibi.kaydet(d, 'o-1', 'sema'), 'sema');
  assert.equal(sahibi.kaydet(d, 'o-1', 'yerel'), 'sema', 'ilk kayıt kalır');
  assert.equal(sahibi.oku(d, 'o-1'), 'sema');
  assert.equal(sahibi.sahibi(d, 'o-1', semaWin), 'yerel', 'sahip her zaman yerel');
  assert.equal(sahibi.kaydet(d, '../x', 'yerel'), null);
  assert.equal(sahibi.kaydet(d, 'o-2', 'Kötü Ad'), null);
  assert.equal(sahibi.sahibi(d, 'o-2', semaWin), 'yerel');
  assert.equal(sahibi.izinli('sema', 'yerel'), true);
  assert.equal(sahibi.izinli('yerel', 'sema'), true);
  assert.equal(sahibi.izinli('sema', 'sema'), true);
  const eski = Date.now() + 61 * 24 * 3600 * 1000;
  assert.equal(sahibi.temizle(d, eski), 1);
  assert.equal(sahibi.oku(d, 'o-1'), null);
});

test('komutReddiKodu ve yetkili: kişi ayrımı kalktı; geçerli imzalı hiçbir komut kullanıcı adı yüzünden reddedilmez', () => {
  for (const tur of ['surdur', 'kopya', 'ad', 'gecmis', 'sikistir', 'erisim', 'ekran', 'durdur', 'eklenti']) {
    assert.equal(yk.komutReddiKodu({ tur, oturum: 'o-yerel', kullanici: 'sema' }, semaWin), null, tur);
    assert.equal(yk.yetkili('sema', semaWin), true, `${tur} yetkili`);
  }
});

test('makineYereli: yerel.json içinde "sema" olsa bile kullanici "yerel" sayılır', () => {
  const ana = fs.mkdtempSync(path.join(os.tmpdir(), 'ana-')), ikinci = fs.mkdtempSync(path.join(os.tmpdir(), 'ikinci-'));
  yk.yaz(ana, { kullanici: 'sema', ad: 'Sema' });
  assert.equal(yk.makineYereli(ikinci, ana).kullanici, 'yerel');
  yk.yaz(ikinci, { kullanici: 'yerel', ad: 'Orhan' });
  assert.equal(yk.makineYereli(ikinci, ana).kullanici, 'yerel');
});

test('güven kaydında kullanici: "sema" olan telefon reddedilmez (imza ve cihaz anahtarı denetimi AYNEN kalır)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'guven-'));
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const acikB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');

  // Eski kayıtta kullanici: "sema" olan telefon eklenir
  imza.guvenEkle(d, 'tel-1', 'Sema Telefon', acikB64, 'sema');

  const g = imza.guvenilenler(d);
  assert.equal(g['tel-1'].kullanici, 'sema');
  // kayitKullanicisi eski kayıttaki kullaniciyi yok sayar ve tek hesabı ("yerel") döner
  assert.equal(imza.kayitKullanicisi(g['tel-1']), 'yerel');

  // Telefon v2 niyetinde kullanici: "sema" gönderse bile imza geçerli olduğunda reddedilmez
  const simdi = Date.now();
  const niyet = { v: 2, id: 'a'.repeat(16), telefon: 'tel-1', kullanici: 'sema', tur: 'terminal', zaman: simdi };
  const imzaMetni = `kopru-niyet-v1\n${imza.kanonik(niyet)}`;
  const imzaStr = crypto.sign('sha256', Buffer.from(imzaMetni), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');

  const sonuc = imza.dogrula(d, niyet, imzaStr);
  assert.equal(sonuc.telefon, 'tel-1');
  assert.equal(sonuc.kullanici, 'yerel');

  // Makine tarafı yerel kontrolü: yetkili true, komut reddi null
  assert.equal(yk.yetkili(sonuc.kullanici, yk.oku(d)), true);
  assert.equal(yk.komutReddiKodu({ tur: 'terminal', kullanici: sonuc.kullanici }, yk.oku(d)), null);
});
