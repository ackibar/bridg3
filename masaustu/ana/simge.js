// Bridg3 logosu (iç içe geçmiş iki yuvarlak köşeli halka, simge/bridg3-on.svg) PNG olarak: Mac menü çubuğu şablon
// simgesi (tek renk) ve simge/bridg3-1024.png okunamazsa yedek pencere simgesi. Electron SVG yükleyemediği için halkalar
// burada piksel piksel çizilir (4×4 örnekleme ile yumuşatılır) ve zlib ile PNG'ye yazılır. Dosya gerekmez.

const zlib = require('zlib');

const GRI = [0xd2, 0xd2, 0xd2];
// 1024'lük SVG ölçüsünde: halkalar (sol üst köşe, 310×220, köşe 62, çizgi 34) ve kesişimdeki boşluklar (maske).
const HALKALAR = [
  { x: 257, y: 352, bosluk: [533, 419, 68, 66] },
  { x: 457, y: 452, bosluk: [423, 539, 68, 66] },
];
const G = 310, Y = 220, KOSE = 62, CIZGI = 34;
// Çizilen pencere: halkaların çevresi (224..800); küçük boyda (menü çubuğu) halkalar kareyi doldursun.
const PENCERE = { x: 224, y: 224, boy: 576 };

// Yuvarlak köşeli dikdörtgenin çevre çizgisine işaretli uzaklık.
function uzaklik(px, py, h) {
  const qx = Math.abs(px - (h.x + G / 2)) - G / 2 + KOSE, qy = Math.abs(py - (h.y + Y / 2)) - Y / 2 + KOSE;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - KOSE;
}
const boslukta = (px, py, [bx, by, bg, bh]) => px >= bx && px < bx + bg && py >= by && py < by + bh;

function ciz(boy, { tek = null } = {}) {
  const px = new Uint8Array(boy * boy * 4);
  const renk = tek || GRI, olcek = PENCERE.boy / boy;
  for (let y = 0; y < boy; y++) {
    for (let x = 0; x < boy; x++) {
      let kapsam = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const X = PENCERE.x + (x + (sx + 0.5) / 4) * olcek, Yy = PENCERE.y + (y + (sy + 0.5) / 4) * olcek;
          if (HALKALAR.some(h => !boslukta(X, Yy, h.bosluk) && Math.abs(uzaklik(X, Yy, h)) <= CIZGI / 2)) kapsam++;
        }
      }
      const i = (y * boy + x) * 4;
      px[i] = renk[0]; px[i + 1] = renk[1]; px[i + 2] = renk[2];
      px[i + 3] = Math.round(kapsam / 16 * 255);
    }
  }
  return png(boy, px);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = buf => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function parca(tur, veri) {
  const u = Buffer.alloc(4); u.writeUInt32BE(veri.length);
  const tv = Buffer.concat([Buffer.from(tur, 'ascii'), veri]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(tv));
  return Buffer.concat([u, tv, c]);
}
function png(boy, px) {
  const ham = Buffer.alloc((boy * 4 + 1) * boy);
  for (let y = 0; y < boy; y++) Buffer.from(px.buffer, y * boy * 4, boy * 4).copy(ham, y * (boy * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(boy, 0); ihdr.writeUInt32BE(boy, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), parca('IHDR', ihdr), parca('IDAT', zlib.deflateSync(ham)), parca('IEND', Buffer.alloc(0))]);
}

module.exports = { ciz };
