'use strict';

// İşçi süreçleri (OpenCode, Codex, Gemini CLI) araç/MCP alt süreçleri açar. Yalnız ana pid'e sinyal gidince bunlar yaşar,
// stdout borusunu tutup 'close' olayını engeller ve iş takılır. Çözüm: süreç kendi grubunda (detached, win32 hariç)
// başlatılır, sinyal gruba gider; SIGTERM'den sonra çıkmazsa SIGKILL. Windows'ta süreç grubu yok: ağaç taskkill /T /F
// ile öldürülür (yalnız ana süreç hâlâ yaşıyorsa; çıkmış pid başka sürece verilmiş olabilir). Sahte süreçlerde yalnız kill().
const { spawn, execFile } = require('child_process');

const OLDURME_BEKLEME_MS = 5000;
const KAPANIS_BEKLEME_MS = 3000;

// Gerçek spawn kullanılıyorsa (enjekte edilmiş sahte değilse) ağaç olarak öldürülür.
const grupMu = (calistir, gercek = spawn) => calistir === gercek;
// spawn seçeneklerine eklenecek grup bayrağı (Windows'ta detached ayrı konsol açar, gerekmez).
const grupSecenegi = (grup, platform = process.platform) => (grup && platform !== 'win32' ? { detached: true } : {});
// Başlatılan sürece grup işareti konur; agaciOldur buna bakar.
function grupla(surec, grup) {
  if (grup && surec) surec.kopruGrup = true;
  return surec;
}

// secenek (testler için): { platform, calistir (execFile yerine) }.
function agaciOldur(surec, sinyal = 'SIGTERM', { platform = process.platform, calistir = execFile } = {}) {
  if (!surec) return;
  if (surec.kopruGrup && surec.pid && platform === 'win32') {
    if (surec.exitCode == null && surec.signalCode == null) {
      try { calistir('taskkill', ['/PID', String(surec.pid), '/T', '/F'], { windowsHide: true }, () => {}); return; } catch {}
    }
  } else if (surec.kopruGrup && surec.pid) {
    try { process.kill(-surec.pid, sinyal); return; } catch {}
  }
  try { surec.kill(sinyal); } catch {}
}

// SIGTERM, bekleMs sonra hâlâ kapanmadıysa SIGKILL (tek seferlik, unref'li zamanlayıcı).
function surecDurdur(surec, bekleMs = OLDURME_BEKLEME_MS) {
  if (!surec) return;
  agaciOldur(surec, 'SIGTERM');
  const t = setTimeout(() => agaciOldur(surec, 'SIGKILL'), bekleMs);
  t.unref?.();
  surec.once?.('close', () => clearTimeout(t));
}

// Ana süreç çıktı ama borular başka süreçte açık kaldıysa 'close' gelmez: bekleMs sonra grup öldürülür ve bitir(kod)
// çağrılır. bitir birden çok kez çağrılabilir; tek sefer çalışmasını çağıran sağlar.
function kapanisBekle(surec, bitir, bekleMs = KAPANIS_BEKLEME_MS) {
  let t = null;
  surec.on('exit', kod => {
    if (t) return;
    t = setTimeout(() => { agaciOldur(surec, 'SIGKILL'); bitir(kod); }, bekleMs);
    t.unref?.();
  });
  surec.on('close', () => clearTimeout(t));
  return () => clearTimeout(t);
}

module.exports = { OLDURME_BEKLEME_MS, KAPANIS_BEKLEME_MS, grupMu, grupSecenegi, grupla, agaciOldur, surecDurdur, kapanisBekle };
