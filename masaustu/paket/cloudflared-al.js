// Paket derlemesi için cloudflared: ana/tunel.js'teki sabit sürüm ve SHA-256 tablosuyla GitHub resmi sürümünden indirir,
// özeti doğrular, <hedef>/cloudflared-darwin-<mimari> olarak yazar (tunel.js ikiliBul paketin Resources/bin'inde bunu arar).
// İndirme YALNIZ burada, derleme sırasında yapılır; testler bu dosyayı çalıştırmaz (indir() sahte fetch ile sınanır).
//   node masaustu/paket/cloudflared-al.js <hedef-bin-dizini> <arm64|x64> [darwin|win32]   (paket-mac.sh / paket-win.sh kendi kipinde çağırır)

const path = require('path');
const tunel = require('../ana/tunel');

async function al({ hedef, mimari, platform = 'darwin', fetch: f = globalThis.fetch, gunluk = console.log }) {
  if (!hedef) throw new Error('hedef dizin gerekli');
  if (!tunel.destekliMi(platform, mimari)) throw new Error(`desteklenmiyor: ${platform}-${mimari}`);
  const yol = await tunel.indir({ ikiliDizini: hedef, platform, arch: mimari, fetch: f, gunluk });
  return { yol, surum: tunel.SURUM, sha256: tunel.IKILILER[`${platform}-${mimari}`].sha256 };
}

module.exports = { al };

if (require.main === module) {
  const [hedef, mimari = process.arch, platform = 'darwin'] = process.argv.slice(2);
  al({ hedef: hedef && path.resolve(hedef), mimari, platform })
    .then(r => console.log(`cloudflared ${r.surum} hazir (arsiv sha256 ${r.sha256.slice(0, 12)}...): ${r.yol}`))
    .catch(h => { console.error(`cloudflared alinamadi: ${h.message}`); process.exit(1); });
}
