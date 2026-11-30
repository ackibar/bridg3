// Çizilen logo (ana/simge.js): simge/bridg3-on.svg'deki iki halka; Mac menü çubuğu şablonu tek renk.
// PNG açılıp piksellere bakılır: halka çizgisi dolu, ortası boş, kesişimdeki boşluk (halka altından geçer) boş.

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { ciz } = require('../ana/simge');

function ac(png) {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const boy = png.readUInt32BE(16);
  const idat = [];
  for (let i = 8; i < png.length;) {
    const n = png.readUInt32BE(i), tur = png.toString('ascii', i + 4, i + 8);
    if (tur === 'IDAT') idat.push(png.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const ham = zlib.inflateSync(Buffer.concat(idat));
  return { boy, px: (x, y) => [...ham.subarray(y * (boy * 4 + 1) + 1 + x * 4, y * (boy * 4 + 1) + 1 + x * 4 + 4)] };
}

// 576 px'te çizim penceresi (224..800) bire bir: SVG noktası (x, y) → piksel (x-224, y-224).
const nokta = (r, x, y) => r.px(x - 224, y - 224);

test('simge: halkalar çizilir, ortası ve kesişim boşluğu saydam', () => {
  const r = ac(ciz(576));
  assert.equal(r.boy, 576);
  assert.equal(nokta(r, 412, 352)[3], 255); // 1. halkanın üst kenarı
  assert.equal(nokta(r, 612, 672)[3], 255); // 2. halkanın alt kenarı
  assert.equal(nokta(r, 512, 512)[3], 0); // halkaların içi
  assert.equal(nokta(r, 567, 425)[3], 0); // 1. halka 2.'nin altından geçer: boşluk
  assert.equal(nokta(r, 567, 520)[3], 255); // boşluğun dışında 1. halkanın sağ kenarı
});

test('simge: şablon tek renk (menü çubuğu), varsayılan gri', () => {
  const s = ac(ciz(32, { tek: [0, 0, 0] }));
  assert.equal(s.boy, 32);
  let dolu = 0;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const [r, g, b, a] = s.px(x, y); assert.deepEqual([r, g, b], [0, 0, 0]); if (a) dolu++; }
  assert.ok(dolu > 60 && dolu < 600, String(dolu));
  assert.deepEqual(nokta(ac(ciz(576)), 412, 352).slice(0, 3), [0xd2, 0xd2, 0xd2]);
});
