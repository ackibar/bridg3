// Tezgâh ürün görselleri: görüntü işleme (ana süreç). 1:1 kare kırpma, parlaklık, beyaz zemin (kenardan taşma ile,
// model indirmeden). Kurulu sharp ile çalışır (önce masaustu, sonra ~/tezgah/node_modules/sharp); yoksa dosyayı kopyalar.

const fs = require('fs');
const os = require('os');
const path = require('path');

const VARSAYILAN_KIRPMA = { x: 0.5, y: 0.5, boy: 1 };
const sayi = v => typeof v === 'number' && Number.isFinite(v);
const sinirla = (v, alt, ust, yedek) => (sayi(Number(v)) ? Math.min(ust, Math.max(alt, Number(v))) : yedek);
function sharpYukle(ev = os.homedir()) {
  for (const yol of ['sharp', path.join(ev, 'tezgah', 'node_modules', 'sharp')]) {
    try { return require(yol); } catch {}
  }
  return null;
}

function aracDurumu({ ev = os.homedir() } = {}) {
  const varMi = p => { try { return fs.existsSync(p); } catch { return false; } };
  return {
    sharp: { kurulu: Boolean(sharpYukle(ev)), kaynak: path.join(ev, 'tezgah', 'node_modules', 'sharp') },
    sips: { kurulu: varMi('/usr/bin/sips'), kaynak: '/usr/bin/sips' },
    rembg: {
      kurulu: varMi('/opt/homebrew/bin/rembg') || varMi(path.join(ev, '3d-istasyon', 'venv', 'bin', 'rembg')),
      indirmeGerekli: true, ad: 'rembg (u2net.onnx)', kaynak: 'https://github.com/danielgatis/rembg', boyut: '~176 MB',
    },
    imagemagick: {
      kurulu: varMi('/opt/homebrew/bin/magick'),
      indirmeGerekli: true, ad: 'ImageMagick', kaynak: 'https://imagemagick.org', boyut: '~85 MB',
    },
    hyperframes: {
      kurulu: varMi('/opt/homebrew/bin/hyperframes') || varMi(path.join(ev, '.local', 'bin', 'hyperframes')),
      indirmeGerekli: true, ad: '@imgly/background-removal-node', kaynak: 'https://www.npmjs.com/package/@imgly/background-removal-node', boyut: '~45 MB',
    },
  };
}

function kirpmaNormal(k) {
  return {
    x: Math.round(sinirla(k?.x, 0, 1, VARSAYILAN_KIRPMA.x) * 1000) / 1000,
    y: Math.round(sinirla(k?.y, 0, 1, VARSAYILAN_KIRPMA.y) * 1000) / 1000,
    boy: Math.round(sinirla(k?.boy, 0.1, 1, VARSAYILAN_KIRPMA.boy) * 1000) / 1000,
  };
}

// Kenar piksellerinden taşma (flood-fill) ile arka planı beyazlatır (#FFFFFF); model indirmeden zemin temizliği yapar.
function kenarBeyazlat(rgb, kenar, esik = 75) {
  const n = kenar * kenar;
  const ziyaret = new Uint8Array(n);
  const kuyruk = new Int32Array(n);
  let bas = 0, son = 0;
  const koseler = [0, kenar - 1, (kenar - 1) * kenar, n - 1];
  let topR = 0, topG = 0, topB = 0;
  for (const idx of koseler) { topR += rgb[idx * 3]; topG += rgb[idx * 3 + 1]; topB += rgb[idx * 3 + 2]; }
  const bgR = topR >> 2, bgG = topG >> 2, bgB = topB >> 2;
  const uygun = idx => {
    const o = idx * 3, r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
    return (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) <= esik) || (r >= 235 && g >= 235 && b >= 235);
  };
  const ekle = idx => { if (!ziyaret[idx] && uygun(idx)) { ziyaret[idx] = 1; kuyruk[son++] = idx; } };
  for (let i = 0; i < kenar; i++) {
    ekle(i); ekle((kenar - 1) * kenar + i);
    ekle(i * kenar); ekle(i * kenar + kenar - 1);
  }
  while (bas < son) {
    const idx = kuyruk[bas++];
    const o = idx * 3;
    rgb[o] = 255; rgb[o + 1] = 255; rgb[o + 2] = 255;
    const x = idx % kenar, y = (idx - x) / kenar;
    if (x > 0) ekle(idx - 1);
    if (x + 1 < kenar) ekle(idx + 1);
    if (y > 0) ekle(idx - kenar);
    if (y + 1 < kenar) ekle(idx + kenar);
  }
}

async function gorselIsle(kaynakYol, hedefYol, { kirpma = VARSAYILAN_KIRPMA, parlaklik = 0, beyazZemin = false, ev = os.homedir(), hedefBoy = 1200 } = {}) {
  fs.mkdirSync(path.dirname(hedefYol), { recursive: true });
  const sharp = sharpYukle(ev);
  if (!sharp) { fs.copyFileSync(kaynakYol, hedefYol); return { en: 0, boy: 0 }; }
  const { data, info } = await sharp(kaynakYol).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  const k = kirpmaNormal(kirpma);
  const kenar = Math.max(1, Math.round(Math.min(w, h) * k.boy));
  const sol = Math.min(w - kenar, Math.max(0, Math.round((w - kenar) * k.x)));
  const ust = Math.min(h - kenar, Math.max(0, Math.round((h - kenar) * k.y)));
  const rgb = Buffer.allocUnsafe(kenar * kenar * 3);
  const delta = Math.round((sinirla(parlaklik, -100, 100, 0) / 100) * 110);
  const kanal = v => Math.min(255, Math.max(0, v + delta));
  for (let y = 0; y < kenar; y++) {
    for (let x = 0; x < kenar; x++) {
      const s = ((ust + y) * w + (sol + x)) * 4;
      const a = data[s + 3] / 255;
      const r = Math.round(data[s] * a + 255 * (1 - a));
      const g = Math.round(data[s + 1] * a + 255 * (1 - a));
      const b = Math.round(data[s + 2] * a + 255 * (1 - a));
      const d = (y * kenar + x) * 3;
      rgb[d] = kanal(r); rgb[d + 1] = kanal(g); rgb[d + 2] = kanal(b);
    }
  }
  if (beyazZemin) kenarBeyazlat(rgb, kenar);
  const sonBoy = kenar > hedefBoy ? hedefBoy : kenar;
  let akis = sharp(rgb, { raw: { width: kenar, height: kenar, channels: 3 } });
  if (sonBoy !== kenar) akis = akis.resize(sonBoy, sonBoy);
  const uz = path.extname(hedefYol).toLowerCase();
  if (uz === '.png') await akis.png().toFile(hedefYol);
  else await akis.jpeg({ quality: 90 }).toFile(hedefYol);
  return { en: sonBoy, boy: sonBoy };
}
module.exports = { VARSAYILAN_KIRPMA, sinirla, sharpYukle, aracDurumu, kirpmaNormal, kenarBeyazlat, gorselIsle };
