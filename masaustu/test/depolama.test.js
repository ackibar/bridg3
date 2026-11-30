require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Depolama sağlayıcı tablosu (ana/depolama.js + drive.kokBul geriye uyumu). Hepsi geçici dizinde, gerçek Drive'a dokunmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dp = require('../ana/depolama');
const drive = require('../ana/drive');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'depolama-'));
const mk = (...p) => { const y = path.join(...p); fs.mkdirSync(y, { recursive: true }); return y; };

test('depolama: Mac sağlayıcı kökleri sahte ev dizininde bulunur', async () => {
  const ev = gecici();
  const dbx = mk(ev, 'Library', 'CloudStorage', 'Dropbox');
  const od = mk(ev, 'Library', 'CloudStorage', 'OneDrive-Personal');
  const ic = mk(ev, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  assert.equal((await drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'dropbox' } })).kok, dbx);
  assert.equal((await drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'onedrive' } })).kok, od);
  assert.equal((await drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'icloud' } })).kok, ic);
  assert.deepEqual(dp.bulunanlar({ platform: 'darwin', ev, ortam: {} }).map(b => b.tur), ['icloud', 'dropbox', 'onedrive']);
});

test('depolama: eski Dropbox yolu ve bulunamayan sağlayıcı açık hata verir', async () => {
  const ev = gecici();
  assert.equal(dp.bulSaglayici('dropbox', { platform: 'darwin', ev, ortam: {} }), null);
  const eski = mk(ev, 'Dropbox');
  assert.equal(dp.bulSaglayici('dropbox', { platform: 'darwin', ev, ortam: {} }), eski);
  await assert.rejects(drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'onedrive' } }), e => e instanceof drive.DriveBulunamadi && /OneDrive/.test(e.message));
});

test('depolama: Windows kökleri (OneDrive ortam değişkeni, iCloudDrive, Dropbox) sahte fsx ile', () => {
  const dizinler = new Set(['C:\\Users\\k\\Dropbox', 'C:\\Users\\k\\iCloudDrive', 'D:\\OD']);
  const fsx = { statSync: y => { if (!dizinler.has(y)) throw new Error('yok'); return { isDirectory: () => true }; }, readdirSync: () => [] };
  const o = { platform: 'win32', ev: 'C:\\Users\\k', ortam: { OneDrive: 'D:\\OD' }, fsx };
  assert.equal(dp.bulSaglayici('dropbox', o), 'C:\\Users\\k\\Dropbox');
  assert.equal(dp.bulSaglayici('icloud', o), 'C:\\Users\\k\\iCloudDrive');
  assert.equal(dp.bulSaglayici('onedrive', o), 'D:\\OD');
});

test('depolama: düz klasör seçimi; olmayan klasör hata; temizle geçersizi atar', async () => {
  const ev = gecici(); const k = mk(ev, 'benim');
  const r = await drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'klasor', yol: k } });
  assert.equal(r.kok, k);
  assert.equal(drive.ortakDizini(r.kok), path.join(k, 'Bridg3', 'Ortak'));
  await assert.rejects(drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'klasor', yol: path.join(ev, 'yok') } }), e => e.kod === 'drive_yok');
  assert.equal(dp.temizle({ tur: 'klasor' }), null);
  assert.equal(dp.temizle({ tur: 'x' }), null);
  assert.equal(dp.temizle({ tur: 'klasor', yol: 'goreli' }), null);
  assert.deepEqual(dp.temizle({ tur: 'dropbox' }), { tur: 'dropbox' });
});

test('geriye uyum: depolama yoksa ya da google-drive ise Drive davranışı aynen; Ortak>Orhan>Sema sırası değişmez', async () => {
  const ev = gecici();
  const g = mk(ev, 'Library', 'CloudStorage', 'GoogleDrive-a@x.com', 'My Drive', 'Bridg3');
  const gok = path.dirname(g);
  mk(ev, 'Library', 'CloudStorage', 'Dropbox'); // Dropbox da olsa ayarsız Drive seçilir
  for (const depolama of [undefined, null, { tur: 'google-drive' }]) {
    const r = await drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama });
    assert.deepEqual(r, { kok: gok, kaynak: 'arama' });
  }
  assert.equal(drive.ortakDizini(gok), path.join(gok, 'Bridg3', 'Ortak'));
  // driveKok ve ortam değişkeni eskisi gibi öncelikli (depolama ayarı yokken).
  const elle = mk(ev, 'elle');
  assert.deepEqual(await drive.kokBul({ platform: 'darwin', ev, ortam: {}, ayarKok: elle }), { kok: elle, kaynak: 'ayar' });
  assert.deepEqual(await drive.kokBul({ platform: 'darwin', ev, ortam: { BRIDG3_DRIVE_KOK: elle } }), { kok: elle, kaynak: 'ortam' });
  assert.deepEqual(drive.okumaDizinleri(gok).map(y => path.basename(y)), ['Ortak', 'Orhan', 'Sema']);
  // google-drive + yol = yolu driveKok gibi kullanır.
  assert.equal((await drive.kokBul({ platform: 'darwin', ev, ortam: {}, depolama: { tur: 'google-drive', yol: elle } })).kok, elle);
});
