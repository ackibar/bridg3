// "Bridg3 masaüstü açık" işareti: masaüstü uygulaması (masaustu/ana/gorev-alici.js) bu yuvaya gelen görevleri
// karşılarken köprü dizinine (KOPRU_DIZIN) masaustu-acik dosyasını yazar: { pid, cihaz, zaman }. VS Code eklentisi
// işaret geçerliyken görev başlatmaz, bildirim de göstermez; aynı görevi iki kopya birden başlatmasın.
// Sunucu "basladi"ya geçişi koşulsuz yazar (sunucu/src/index.js gorevGuncelle): yarışı istemciler kendi aralarında çözer.
// Geçerli: süreç yaşıyor ve işaret TAZE_MS içinde tazelenmiş (çöken uygulamanın pid'i başka sürece geçmiş olabilir).

const fs = require('fs');
const path = require('path');

const DOSYA = 'masaustu-acik';
const TAZE_MS = 5 * 60 * 1000; // masaüstü dakikada bir tazeler

const isaretYolu = dizin => path.join(dizin, DOSYA);

function pidYasiyor(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function isaretOku(dizin) {
  try { return JSON.parse(fs.readFileSync(isaretYolu(dizin), 'utf8')); } catch { return null; }
}

function isaretYaz(dizin, { pid = process.pid, cihaz = null, simdi = Date.now() } = {}) {
  fs.mkdirSync(dizin, { recursive: true });
  fs.writeFileSync(isaretYolu(dizin), JSON.stringify({ pid, cihaz, zaman: simdi }));
}

// Yalnız kendi yazdığı işareti siler (başka bir masaüstü örneğininkine dokunmaz).
function isaretSil(dizin, pid = process.pid) {
  const i = isaretOku(dizin);
  if (i && i.pid !== pid) return false;
  try { fs.unlinkSync(isaretYolu(dizin)); return true; } catch { return false; }
}

function masaustuAcikMi(dizin, { simdi = Date.now(), yasiyor = pidYasiyor } = {}) {
  const i = isaretOku(dizin);
  if (!i || typeof i.zaman !== 'number' || simdi - i.zaman > TAZE_MS) return false;
  return !!yasiyor(i.pid);
}

module.exports = { masaustuAcikMi, isaretYaz, isaretSil, isaretOku, pidYasiyor, DOSYA, TAZE_MS };
