// Windows ad süzgeci (mcp/dosya-adi.js) ve gelen dosyanın yolu (istemci.js gelenYolu): Windows'ta NTFS akışı, aygıt
// adı, sonda nokta/boşluk ve 8.3 kısa adlı parça alınmaz. node --test mcp/dosya-adi.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { windowsKorunanAdMi, kisaAdMi, adNorm } = require('./dosya-adi');
const { gelenYolu } = require('./istemci');

test('windowsKorunanAdMi ve kisaAdMi', () => {
  for (const ad of ['a.txt:gizli', 'CON', 'nul.txt', 'com1', 'LPT9.log', 'a.exe.', 'a.exe ', 'a<b', 'soru?.txt']) assert.equal(windowsKorunanAdMi(ad), true, ad);
  for (const ad of ['rapor.pdf', 'Ekran Resmi 2026-10-18 12.00.00.png', 'console.txt', 'com10']) assert.equal(windowsKorunanAdMi(ad), false, ad);
  assert.equal(kisaAdMi('PROGRA~1'), true);
  assert.equal(kisaAdMi('a~b.txt'), false);
  assert.equal(adNorm('A.TXT:akış'), 'a.txt');
});

test('gelenYolu: Windows\'ta korunan ad reddedilir, başka platformda ad olduğu gibi; ters bölü Windows\'ta ayraç', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'gelen-'));
  const kayit = ad => ({ kimden: 'Mac', gorev: null, ad, ek: 'x1' });
  for (const ad of ['belge.txt:akis', 'klasor/CON', 'nul.txt', 'a.exe.', 'PROGRA~1/a.txt', 'klasor\\..\\..\\a.txt\\CON'])
    assert.throws(() => gelenYolu(kok, kayit(ad), 'win32'), /dosya adı geçersiz/, ad);
  // Gönderen adı da süzülür (klasör adı olur).
  for (const kimden of ['CON', 'nul', 'COM1', 'Lpt9'])
    assert.throws(() => gelenYolu(kok, { kimden, gorev: null, ad: 'a.txt', ek: 'x1' }, 'win32'), /dosya adı geçersiz/, kimden);
  assert.ok(gelenYolu(kok, { kimden: 'CON', gorev: null, ad: 'a.txt', ek: 'x1' }, 'darwin').includes(`${path.sep}CON${path.sep}`), 'Mac\'te aygıt adı yok');
  const tamam = gelenYolu(kok, kayit('alt/rapor.pdf'), 'win32');
  assert.equal(tamam, path.join(kok, 'Mac', 'alt', 'rapor.pdf'));
  // Windows'ta ters bölü klasör ayırır: ".." parçaları düşer, kök dışına çıkılmaz.
  assert.equal(gelenYolu(kok, kayit('a\\..\\b.txt'), 'win32'), path.join(kok, 'Mac', 'a', 'b.txt'));
  assert.equal(path.basename(gelenYolu(kok, kayit('soru?.txt'), 'darwin')), 'soru?.txt', 'Mac\'te geçerli ad');
});
