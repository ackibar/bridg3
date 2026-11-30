// Proxy üretimi boştaki makinede (komut: kopru proxy). Projedeki medya listesinden (mcp/premiere.js
// planla) ağır video dosyaları seçilir, boştaki işçiye proxy görevi verilir; gelen proxy'ler Premiere'in
// varsayılan düzenine konur: özgün dosyanın yanında "Proxy/<ad>_Proxy.mov". Bağlama JSX'i (proxyJsx)
// her proje öğesine attachProxy yapar (Köprü Render paneli çalıştırır).
//
// Biçim: ProRes 422 Proxy, en çok 1280 px genişlik, kaynakla aynı kare hızı, en-boy oranı ve ses kanal
// sayısı (Premiere kanal sayısı farklı proxy'yi bağlamaz). PC1'de ffmpeg yok: işçi AME'nin proxy hazır
// ayarını kullanır; ffmpeg olan işçi için komut da görev metninde.

const path = require('path');

const VIDEO = /\.(mov|mp4|m4v|mxf|mts|m2ts|avi|mkv|r3d|braw|crm|ari|insv|360)$/i;
const HAM = /\.(r3d|braw|crm|ari)$/i; // her boyutta ağır (çözmesi pahalı)
const ESIK = 500e6;
const KLASOR = 'Proxy';
const EK = '_Proxy';

// planla() çıktısının dosyaları → ağır olanlar. Proxy klasöründekiler (zaten proxy) atlanır.
function agirlariSec(dosyalar, { esik = ESIK } = {}) {
  return dosyalar.filter(d => VIDEO.test(d.kaynak) && !/(^|[\\/])Proxy[\\/]/.test(d.kaynak)
    && !new RegExp(`${EK}\\.[^.]+$`, 'i').test(d.kaynak) && (HAM.test(d.kaynak) || d.boyut >= esik));
}

// Özgün yol → proxy yolu (aynı yol biçimiyle: Mac yolu Mac'te, Windows yolu Windows'ta).
function proxyYolu(kaynak) {
  const yol = /^[a-z]:\\|^\\\\/i.test(kaynak) ? path.win32 : path.posix;
  const ad = yol.basename(kaynak, yol.extname(kaynak));
  return yol.join(yol.dirname(kaynak), KLASOR, `${ad}${EK}.mov`);
}

// Aynı klasörde aynı adlı iki dosya (A001.mov, A001.mxf) aynı proxy adına düşer: ikincisine uzantı eklenir.
function proxyPlani(agirlar) {
  const kullanilan = new Map();
  return agirlar.map(d => {
    let hedef = proxyYolu(d.kaynak);
    const k = hedef.toLowerCase();
    if (kullanilan.has(k)) hedef = hedef.replace(/_Proxy\.mov$/, `_${path.extname(d.kaynak).slice(1)}${EK}.mov`);
    kullanilan.set(k, true);
    return { kaynak: d.kaynak, goreli: d.goreli, boyut: d.boyut, hedef, ad: hedef.split(/[\\/]/).pop() };
  });
}

// ffmpeg olan işçi için (girdi ve çıktı işçideki yollar). Ses kanalları olduğu gibi kopyalanır (PCM).
const ffmpegArgumanlari = (girdi, cikti) => ['-hide_banner', '-y', '-i', girdi, '-map', '0:v:0', '-map', '0:a?',
  '-vf', "scale='min(1280,iw)':-2:flags=lanczos", '-c:v', 'prores_ks', '-profile:v', '0', '-pix_fmt', 'yuv422p10le',
  '-c:a', 'pcm_s16le', '-map_metadata', '0', cikti];

function gorevMetni({ plan, ben, adProje }) {
  return [
    `"${adProje}" projesinin ağır medyası için proxy üret (${plan.length} dosya). Medya bu görevle geliyor (premiere-al paketi: <Proje>/Medya/...).`,
    'Biçim: Apple ProRes 422 Proxy .mov, en çok 1280 px genişlik, kaynakla aynı kare hızı ve en-boy oranı, ses kanal sayısı kaynakla AYNI (Premiere farklıysa bağlamaz).',
    'AME varsa: Premiere/AME\'nin "ProRes 422 Proxy" ingest hazır ayarıyla. ffmpeg varsa: ffmpeg ' + ffmpegArgumanlari('<girdi>', '<çıktı>').map(a => (/[\s'(]/.test(a) ? `"${a}"` : a)).join(' '),
    'Çıktı adları (birebir; geri gelince Mac\'te özgünün yanına "Proxy/" klasörüne konacak):',
    ...plan.map(p => `  Medya/${p.goreli} → ${p.ad}`),
    `Bitince her proxy'yi dosya_gonder(kime: "${ben}", yol: <proxy>, gorev: bu görevin kimliği) ile gönder; raporda süreyi yaz.`,
  ].join('\n');
}

// Premiere'de proxy bağlama: proje öğelerini gezip medya yolu plandaki özgünle eşleşene attachProxy(yol, 0).
function proxyJsx(plan, sonucYolu) {
  const esleme = {};
  for (const p of plan) esleme[p.kaynak.replace(/\\/g, '/').toLowerCase()] = p.hedef;
  return `// kopru proxy: ${plan.length} proxy bağlanır
(function () {
var E = ${JSON.stringify(esleme)}, bagli = 0, yok = 0;
function gez(oge) {
  var i;
  if (oge.type === ProjectItemType.BIN || oge.type === ProjectItemType.ROOT) { for (i = 0; i < oge.children.numItems; i++) gez(oge.children[i]); return; }
  if (!oge.getMediaPath) return;
  var hedef = E[String(oge.getMediaPath()).replace(/\\\\/g, '/').toLowerCase()];
  if (!hedef) return;
  if (!new File(hedef).exists) { yok++; return; }
  if (oge.canProxy() && oge.attachProxy(hedef, 0)) bagli++;
}
gez(app.project.rootItem);
var f = new File(${JSON.stringify(sonucYolu)}); f.open('w'); f.write('{"bagli":' + bagli + ',"yok":' + yok + '}'); f.close();
return bagli;
})();
`;
}

module.exports = { VIDEO, HAM, ESIK, KLASOR, EK, agirlariSec, proxyYolu, proxyPlani, ffmpegArgumanlari, gorevMetni, proxyJsx };
