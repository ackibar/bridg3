// Hafiflik: sürekli yoklamaların seyreltildiği aralıklar (oturum devri, onay kartı, komut kuyruğu).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const oturumDevir = require('../ana/oturum-devir');
const { izleyici: onayIzleyici } = require('../ana/onay-izleyici');
const { izleyici: komutIzleyici } = require('../ana/komut-kuyrugu');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hafiflik-'));

test('oturum devri 15 sn yerine 60 sn tarar', () => {
  assert.equal(oturumDevir.TARAMA_ARALIK_MS, 60000);
  let ms = null;
  const d = oturumDevir.oturumDevriKur({
    sohbetler: new Map(), ayar: () => ({}), devirDizini: gecici(),
    zamanlayici: (_f, x) => { ms = x; return { unref() {} }; },
  });
  d.baslat();
  assert.equal(ms, 60000);
  d.durdur();
});

test('onay kartı yedek yoklaması 15 sn, işaret tazeleme 60 sn', () => {
  const d = gecici();
  const araliklar = [];
  const onay = {
    klasor: () => d, temizlik() {}, bekleyenler: () => [], cevapOku: () => false,
    isaretYaz() {}, isaretSil() {},
  };
  const i = onayIzleyici({
    dizin: d, onay, goster: () => true, kaldir() {}, izle: () => null,
    aralik: (_f, ms) => { araliklar.push(ms); return { unref() {} }; },
  });
  assert.deepEqual(araliklar, [15000, 60000]);
  i.durdur();
});

test('komut kuyruğu yedek yoklaması 2 sn yerine 15 sn', () => {
  const d = gecici();
  let ms = null;
  const kuyruk = {
    klasor: () => d, bekleyenler: () => [], bayatTemizle() {}, oku: () => null,
    kullaniciUygun: () => true, sahiplen: () => null,
  };
  const i = komutIzleyici({
    dizin: d, kuyruk, durum: () => ({}), yurut: async () => {}, izle: () => null,
    aralik: (_f, x) => { ms = x; return { unref() {} }; },
  });
  assert.equal(ms, 15000);
  i.durdur();
});
