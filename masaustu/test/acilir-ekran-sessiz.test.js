const test = require('node:test');
const assert = require('node:assert/strict');
const { alan, ekranYerlestir } = require('../ana/acilir-konum');
const sessiz = require('../ana/sessiz-sure');

test('pencere imlecin ekranının sağ alt çalışma alanına yerleşir', () => {
  const displays = [
    { id: 1, workArea: { x: 0, y: 0, width: 1440, height: 900 } },
    { id: 2, workArea: { x: 1440, y: -200, width: 1920, height: 1080 } },
  ];
  const screen = {
    getCursorScreenPoint: () => ({ x: 1900, y: 40 }),
    getDisplayNearestPoint: () => displays[1],
    getPrimaryDisplay: () => displays[0],
  };
  assert.deepEqual(ekranYerlestir(screen, 360, 300), { x: 2996, y: 576, width: 360, height: 300 });
});

test('çıkarılan ekran için birincil ekrana düşer ve küçük ekrana sığdırır', () => {
  const screen = {
    getCursorScreenPoint: () => ({ x: 9, y: 9 }),
    getDisplayNearestPoint: () => null,
    getPrimaryDisplay: () => ({ workArea: { x: -800, y: 40, width: 320, height: 180 } }),
  };
  assert.deepEqual(ekranYerlestir(screen, 360, 300), { x: -800, y: 44, width: 316, height: 172 });
  assert.deepEqual(alan({ workArea: { x: 0, y: 0, width: 500, height: 400 } }, 200, 100), { x: 296, y: 296, width: 200, height: 100 });
  assert.deepEqual(alan({ workArea: { x: 120, y: -60, width: 500, height: 400 } }, 200, 1000), { x: 416, y: -56, width: 200, height: 392 });
  const birincil = { id: 1, workArea: { x: -800, y: 40, width: 320, height: 180 } };
  const ekran = { ...screen, getPrimaryDisplay: () => birincil, getDisplayNearestPoint: () => ({ id: 2, workArea: { x: 0, y: 0, width: 900, height: 600 } }) };
  assert.deepEqual(ekranYerlestir(ekran, 360, 300, true), { x: -800, y: 44, width: 316, height: 172 });
});

test('sessiz bitiş zamanı bir saat sonrasını saklar ve kalan süreyi yeniden açılışta hesaplar', () => {
  const baslangic = 1_000_000;
  const bitis = sessiz.bitisHesapla(baslangic);
  assert.equal(bitis, baslangic + 60 * 60 * 1000);
  assert.equal(sessiz.kalan(bitis, baslangic + 15 * 60 * 1000), 45 * 60 * 1000);
  assert.equal(sessiz.etkinMi(bitis, bitis - 1), true);
  assert.equal(sessiz.etkinMi(bitis, bitis), false);
  assert.equal(sessiz.kalan('geçersiz', baslangic), 0);
});
