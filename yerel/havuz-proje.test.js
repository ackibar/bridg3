'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const havuzTur = require('./havuz-tur');

test('havuz ekle proje alanını saklar', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-proje-ekle-'));
  const kayit = havuz.ekle(d, { baslik: 'projeli', metin: 'metin', proje: '/Users/kullanici/proje' }, '2026-01-02');
  assert.equal(kayit.proje, '/Users/kullanici/proje');
  assert.equal(havuz.listele(d)[0].proje, '/Users/kullanici/proje');
});

test('havuz ekle proje verilmezse alanı yazmaz', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-proje-yok-'));
  const kayit = havuz.ekle(d, { baslik: 'projesiz', metin: 'metin' }, '2026-01-02');
  assert.equal(Object.hasOwn(kayit, 'proje'), false);
  assert.equal(Object.hasOwn(havuz.listele(d)[0], 'proje'), false);
});

test('havuz kuyruğunda proje alanı korunur (sonraki/isaretle)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-proje-kuyruk-'));
  const k = havuz.ekle(d, { baslik: 'iş', metin: 'metin', proje: '/Users/kullanici/proje' }, '2026-01-02');
  assert.equal(havuz.sonraki(d)[0].proje, '/Users/kullanici/proje');
  assert.equal(havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-1' }).proje, '/Users/kullanici/proje');
  assert.equal(havuz.listele(d)[0].proje, '/Users/kullanici/proje');
});

test('havuz turu gönderilen göreve proje alanını taşır', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-proje-tur-'));
  havuz.ekle(d, { baslik: 'iş', metin: 'metin', proje: '/Users/kullanici/cihaz-koprusu-wt/oc-proje-test' });
  let gonderilen;
  await havuzTur.tur({ ayar: { havuz_otomatik: true }, dizin: d,
    kararlar: [{ hesap: 'Mac-2', vites: 'ucuz', eszamanli: 1 }],
    durum: async () => ({ yerel: 'sema', cihazlar: [{ ad: 'Mac-2', hesap: 'hesap-2', makine: 'Mac' }], kullanim: {} }),
    gonder: async g => { gonderilen = g; return { id: 'g-1' }; } });
  assert.equal(gonderilen.proje, '/Users/kullanici/cihaz-koprusu-wt/oc-proje-test');
});

test('havuz turu projesiz kayıtta proje alanı göndermez', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-proje-tur-yok-'));
  havuz.ekle(d, { baslik: 'iş', metin: 'metin' });
  let gonderilen;
  await havuzTur.tur({ ayar: { havuz_otomatik: true }, dizin: d,
    kararlar: [{ hesap: 'Mac-2', vites: 'ucuz', eszamanli: 1 }],
    durum: async () => ({ yerel: 'sema', cihazlar: [{ ad: 'Mac-2', hesap: 'hesap-2', makine: 'Mac' }], kullanim: {} }),
    gonder: async g => { gonderilen = g; return { id: 'g-1' }; } });
  assert.equal(gonderilen.proje, undefined);
});

// 3) gorevKlasoru (servis.js:413): görevin çalışma klasörü — yalnız ev dizini altındaki gerçek bir klasör kabul edilir,
// başka yerdeyse ev dizini. Bu görevde üretim koduna dokunulmadığından ve servis.js bu fonksiyonu dışa aktarmadığından
// (servis.js içe aktarıldığında servisi başlatır; izole test edilemiyor) madde atlandı.
// Dışa aktarım yapılırsa beklentiler: ev altındaki gerçek klasör → o; /tmp → ev; var olmayan yol → ev;
// göreli yol → ev; ev dışına işaret eden sembolik bağ → ev.
// DİKKAT: etkinleştirilirse servis.js içe aktarımının yan etkileri (servisi başlatması) yönetilmelidir.
test.skip('gorevKlasoru dışa aktarılmadığı için atlandı (servis.js yalnız iç kullanımda)', () => {
  const { gorevKlasoru } = require('./servis');
  const ev = fs.realpathSync(os.homedir());
  assert.equal(gorevKlasoru({}, path.join(ev, 'proje')), path.join(ev, 'proje'));
  assert.equal(gorevKlasoru({}, os.tmpdir()), ev);
  assert.equal(gorevKlasoru({}, path.join(ev, 'olmayan-klasor')), ev);
  assert.equal(gorevKlasoru({}, 'proje'), ev);
});
