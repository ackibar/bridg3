'use strict';

// RAM-safe gate and small measurement adapter for the local MLX worker.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { spawn: childSpawn } = require('child_process');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');
// Sunucu başlatma tarifi bizim kimlik dosyasından (ortak/kimlik-bizim.json yerelModel.sunucu: komut, arg, ortam, gerekli, port, hazir_sn);
// kendi paketinde boş (sunucu: null → "yerel model kurulu değil", yerel işçi kapalı kalır).
const LOG_AZAMI = 5 * 1024 * 1024;

const AGIR = ['Unity', 'Adobe Premiere Pro', 'After Effects', 'Blender', 'DaVinci Resolve', 'whisper', 'hyperframes render', 'hunyuan'];
const varsayilan = { yerel_min_ram_gb: 17, yerel_acil_ram_gb: 1.5, yerel_min_disk_gb: 15,
  yerel_agir_uygulamalar: AGIR, yerel_saat_araligi: '00:00-09:00' };
const calistir = (komut, args, run = execFileSync) => run(komut, args, { encoding: 'utf8', timeout: 5000 });

function olcumAl({ run = execFileSync, platform = process.platform, sunucu = KIMLIK.bizimYerelModel().sunucu, varMi = fs.existsSync } = {}) {
  if (platform !== 'darwin') return { hata: 'yalnız macOS desteklenir' };
  try {
    const vm = calistir('vm_stat', [], run);
    const sayfa = Number((vm.match(/page size of (\d+) bytes/i) || [])[1]);
    if (!sayfa) throw new Error('vm_stat sayfa boyutu okunamadı');
    const pages = key => Number((vm.match(new RegExp(`^${key}:\\s+(\\d+)`, 'mi')) || [])[1] || 0);
    const ramGb = (pages('Pages free') + pages('Pages inactive') + pages('Pages speculative') + pages('Pages purgeable')) * sayfa / 1024 ** 3;
    const pressureText = calistir('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], run).trim();
    const diskText = calistir('df', ['-k', '/'], run).trim().split(/\r?\n/).pop().trim().split(/\s+/);
    const diskGb = Number(diskText[3]) * 1024 / 1024 ** 3;
    const ps = calistir('ps', ['-axo', 'comm='], run).split(/\r?\n/).filter(Boolean);
    const komutlar = calistir('ps', ['-axo', 'command='], run).split(/\r?\n/).filter(Boolean);
    return { ramGb, pressure: Number(pressureText), diskGb, processes: ps, yerelEksik: yerelEksikNedeni(sunucu, varMi), yabanciSunucu: yabanciSunucuVar(komutlar, sunucu) };
  } catch (e) { return { hata: e.message }; }
}

// Yerel model için gerekli yollar (başlatıcı, python, model, drafter) tamam mı: null = tamam, değilse neden metni.
function yerelEksikNedeni(sunucu, varMi = fs.existsSync) {
  if (!sunucu || !sunucu.komut) return 'yerel model kurulu değil';
  for (const yol of sunucu.gerekli || []) {
    if (varMi(yol)) continue;
    const m = String(yol).match(/^(\/Volumes\/[^/]+)\//);
    return m && !varMi(m[1]) ? 'model diski takılı değil' : 'yerel model dosyası eksik';
  }
  return null;
}
const betikAdi = sunucu => path.basename(String((sunucu?.arg || [])[0] || ''));
const portluMu = (satir, sunucu) => new RegExp(`--port[ =]${Number(sunucu?.port) || 8090}(\\s|$)`).test(satir);
// Köprünün kendi sunucusu: başlatıcı betik adı VE kendi portu birlikte geçen komut satırı.
const kendiSunucuSatiri = (satir, sunucu) => !!betikAdi(sunucu) && String(satir).includes(betikAdi(sunucu)) && portluMu(satir, sunucu);
// Yabancı model sunucusu: başlatıcı betik adı geçer ama köprünün portuyla değil (ör. yöneticinin 8000 portundaki deneme sunucusu).
function yabanciSunucuVar(komutSatirlari, sunucu) {
  const ad = betikAdi(sunucu);
  if (!ad) return false;
  return (komutSatirlari || []).some(l => String(l).includes(ad) && !portluMu(l, sunucu));
}
const psKomutlari = () => { try { return execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8', timeout: 5000 }).split(/\r?\n/).filter(Boolean); } catch { return []; } };

function agirBul(olcum, ayar = {}) {
  const names = Array.isArray(ayar.yerel_agir_uygulamalar) ? ayar.yerel_agir_uygulamalar : AGIR;
  return names.find(n => (olcum.processes || []).some(p => String(p).toLowerCase().includes(String(n).toLowerCase()))) || null;
}
function saatIceride(aralik, now = new Date()) {
  if (aralik == null) return true;
  const m = String(aralik).match(/^(\d\d):(\d\d)-(\d\d):(\d\d)$/);
  if (!m) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const a = Number(m[1]) * 60 + Number(m[2]), b = Number(m[3]) * 60 + Number(m[4]);
  return a <= b ? mins >= a && mins < b : mins >= a || mins < b;
}
function baslamaUygunMu(o, ayar = {}, { now = new Date(), kademe = 'normal' } = {}) {
  const cfg = { ...varsayilan, ...ayar };
  if (!o || o.hata) return { uygun: false, neden: 'ölçüm alınamadı' };
  if (o.ramGb < Number(cfg.yerel_min_ram_gb)) return { uygun: false, neden: 'boş bellek yetersiz' };
  if (o.pressure !== 1) return { uygun: false, neden: 'bellek baskısı normal değil' };
  if (o.diskGb < Number(cfg.yerel_min_disk_gb)) return { uygun: false, neden: 'boş disk yetersiz' };
  if (o.yerelEksik) return { uygun: false, neden: o.yerelEksik };
  if (o.yabanciSunucu) return { uygun: false, neden: 'başka yerel model sunucusu açık' };
  const app = agirBul(o, cfg);
  if (app) return { uygun: false, neden: `${app} açık` };
  if (!saatIceride(cfg.yerel_saat_araligi, now) && kademe !== 'ucuz') return { uygun: false, neden: 'gece penceresi dışında' };
  return { uygun: true, neden: null };
}
function bekciKarari(o, ayar = {}) {
  if (!o || o.hata) return { karar: 'durdur', neden: 'ölçüm alınamadı' };
  if (o.pressure >= 2) return { karar: 'durdur', neden: 'bellek baskısı yükseldi, durduruldu' };
  if (o.ramGb < Number(ayar.yerel_acil_ram_gb ?? varsayilan.yerel_acil_ram_gb)) return { karar: 'durdur', neden: 'boş bellek kritik düzeyde' };
  const app = agirBul(o, ayar);
  if (app) return { karar: 'durdur', neden: `${app} açıldı` };
  return { karar: 'devam', neden: null };
}

function sunucuYasamDongusu({ spawn = childSpawn, fetch: fetchFn = globalThis.fetch, portKontrol = portDinliyor, fsMod = fs, dizin = KIMLIK.kopruDizini('yerel'), sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, sunucu = KIMLIK.bizimYerelModel().sunucu, varMi = fs.existsSync, psListe = psKomutlari, timeoutMs = null, yetimTemizle = !process.env.NODE_TEST_CONTEXT } = {}) {
  let processRef = null;
  const pidFile = path.join(dizin, 'yerel-model.pid');
  const port = Number(sunucu?.port) || 8090;
  const hazirMs = timeoutMs ?? (Number(sunucu?.hazir_sn) || 300) * 1000;
  const pidBizimMi = () => {
    try { const pid = Number(fsMod.readFileSync(pidFile, 'utf8')); return !!pid && processRef?.pid === pid && processRef.exitCode == null; } catch { return false; }
  };
  const pidSil = () => { try { fsMod.unlinkSync(pidFile); } catch {} };
  const portSaglikli = async () => {
    try {
      const secenek = typeof globalThis.AbortSignal?.timeout === 'function' ? { signal: globalThis.AbortSignal.timeout(1000) } : {};
      const r = await fetchFn(`http://127.0.0.1:${port}/v1/models`, secenek);
      return r.status === 200;
    } catch { return false; }
  };
  // Önceki servis sürecinden kalan (yetim) sunucu: pid dosyasındaki süreç gerçekten köprünün lamq sunucusu ise kapatılır,
  // yoksa 14 GB RAM tutup sonraki işleri "port dolu" diye sonsuza dek bekletir.
  async function yetimKapat() {
    let pid = 0;
    try { pid = Number(fsMod.readFileSync(pidFile, 'utf8')); } catch { return; }
    if (!pid || processRef?.pid === pid) return;
    let komut = '';
    try { komut = execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', timeout: 5000 }); } catch { pidSil(); return; }
    if (!kendiSunucuSatiri(komut, sunucu)) { pidSil(); return; }
    try { process.kill(pid, 'SIGTERM'); } catch {}
    const son = now() + 10000;
    while (now() < son && await portKontrol(port)) await sleep(200);
    try { process.kill(pid, 'SIGKILL'); } catch {}
    pidSil();
  }
  // Çıktı <köprü dizini>/yerel-model.log dosyasına gider (5 MB'ı geçmişse baştan, değilse sona eklenir); açılamazsa atılır.
  function logAc() {
    try {
      const yol = path.join(dizin, 'yerel-model.log');
      fsMod.mkdirSync(dizin, { recursive: true });
      let boyut = 0;
      try { boyut = fsMod.statSync(yol).size; } catch {}
      return fsMod.openSync(yol, boyut > LOG_AZAMI ? 'w' : 'a');
    } catch { return null; }
  }
  async function sunucuBaslat() {
    const eksik = yerelEksikNedeni(sunucu, varMi);
    if (eksik) return { basladi: false, neden: eksik };
    if (yetimTemizle) await yetimKapat();
    if (yabanciSunucuVar(psListe(), sunucu)) return { basladi: false, neden: 'başka yerel model sunucusu açık' };
    if (await portKontrol(port)) return pidBizimMi() ? { basladi: true, pid: processRef.pid } : { basladi: false, neden: 'port dolu' };
    const fd = logAc();
    try {
      processRef = spawn(sunucu.komut, sunucu.arg, { cwd: path.dirname(String(sunucu.arg[0] || sunucu.komut)), env: { ...process.env, ...(sunucu.ortam || {}) }, stdio: fd == null ? 'ignore' : ['ignore', fd, fd] });
    } finally { if (fd != null) try { fsMod.closeSync(fd); } catch {} }
    if (!processRef || !processRef.pid) return { basladi: false, neden: 'sunucu başlatılamadı' };
    fsMod.mkdirSync(dizin, { recursive: true });
    fsMod.writeFileSync(pidFile, String(processRef.pid), { mode: 0o600 });
    const son = now() + hazirMs;
    while (now() < son) {
      if (processRef.exitCode != null) { pidSil(); return { basladi: false, neden: 'sunucu erken kapandı' }; }
      if (await portSaglikli()) return { basladi: true, pid: processRef.pid };
      await sleep(1000);
    }
    await sunucuDurdur();
    return { basladi: false, neden: 'sunucu zaman aşımı' };
  }
  async function sunucuDurdur() {
    if (!pidBizimMi()) return;
    processRef.kill('SIGTERM');
    const son = now() + 10000;
    while (now() < son && processRef.exitCode == null) await sleep(200);
    if (processRef.exitCode == null) processRef.kill('SIGKILL');
    const kapanis = now() + 30000; // port başka süreçte kalsa bile sonsuza dek bekleme
    while (now() < kapanis && (processRef.exitCode == null || await portSaglikli())) await sleep(200);
    pidSil();
  }
  return { sunucuBaslat, sunucuDurdur, pidBizimMi };
}

function portDinliyor(port = 8090) {
  return new Promise(resolve => {
    const net = require('net');
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(250);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
  });
}

module.exports = { AGIR, varsayilan, olcumAl, saatIceride, agirBul, baslamaUygunMu, bekciKarari, sunucuYasamDongusu, yerelEksikNedeni, yabanciSunucuVar, kendiSunucuSatiri };
