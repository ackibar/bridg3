// "Kaldığın işler": Drive'daki devam kayıtları (<kullanıcı>/devam/<oturum>.md + .json), oturum kilidi ve yuvarlanan devam notu.
// - Kayıt: notun kendisi (.md, insan okur) ve üst bilgisi (.json: cihaz, makine, cwd, disk, git, jsonl aynası, zaman).
// - Kilit: <kullanıcı>/kilit/<oturum>.json { cihaz, zaman }. Başka cihaz tazeyken (KILIT_MS) bu cihaz o oturuma yazmaz;
//   böylece aynı oturuma iki cihaz aynı anda yazmaz. Öbür cihazda devam edilince kilit oraya geçer.
// - Liste: sunucu kayıtları (küçük veri, Mac kapalıyken de) + Drive kayıtları birleşir; sunucu Drive'dan yeniyse
//   "eşitleniyor" (Drive dosyayı henüz bu cihaza indirmemiş).
// - Yuvarlanan not: her ~10 yanıtta ya da 15 dakikada bir (değişiklik varsa), 30 dakika boşta kalınca da; ayardan kapatılır.

const fs = require('fs');
const path = require('path');
const drive = require('./drive');
const { atomikYaz } = drive;
const { t } = require('./dil');

const KILIT_MS = 10 * 60 * 1000;
const ESITLEME_PAYI = 5000;
const oturumGecerli = id => /^[\w-]{8,80}$/.test(String(id || ''));
const devamDizini = kd => path.join(kd, 'devam');

function kayitYaz(kd, kayit, { fsx = fs } = {}) {
  if (!oturumGecerli(kayit?.oturum)) throw new Error('oturum');
  const k = { surum: 1, ...kayit, zaman: kayit.zaman || Date.now() };
  const ust = [`# ${k.baslik || k.oturum}`, '', t('masaustu.drive.md_ust', { makine: k.makine || k.cihaz || '?', cwd: k.cwd || '-', zaman: new Date(k.zaman).toISOString() })];
  if (k.git?.dal) ust.push(t('masaustu.drive.md_git', { dal: k.git.dal, sha: String(k.git.sha || '').slice(0, 10) }));
  atomikYaz(path.join(devamDizini(kd), `${k.oturum}.md`), `${ust.join('\n')}\n\n${String(k.not || '').trim()}\n`, fsx);
  atomikYaz(path.join(devamDizini(kd), `${k.oturum}.json`), JSON.stringify(k, null, 2), fsx);
  return k;
}

function kayitOku(kd, oturum, { fsx = fs } = {}) {
  if (!oturumGecerli(oturum)) return null;
  const yol = drive.dosyaBul(kd, path.join('devam', `${oturum}.json`), { fsx });
  if (!yol) return null;
  try { return JSON.parse(fsx.readFileSync(yol, 'utf8')); } catch { return null; }
}

function kayitlariListele(kd, { fsx = fs, sinir = 100 } = {}) {
  const gorulen = new Set();
  const l = [];
  for (const k of drive.okumaDizinleri(kd, { fsx })) {
    let adlar = [];
    try { adlar = fsx.readdirSync(devamDizini(k)).filter(a => a.endsWith('.json') && !a.startsWith('.')).sort(); } catch { continue; }
    for (const a of adlar) {
      if (gorulen.has(a)) continue;
      gorulen.add(a);
      try {
        const kayit = JSON.parse(fsx.readFileSync(path.join(devamDizini(k), a), 'utf8'));
        if (kayit && oturumGecerli(kayit.oturum) && !kayit.bitti) l.push(kayit);
      } catch {}
    }
  }
  return l.sort((a, b) => (b.zaman || 0) - (a.zaman || 0)).slice(0, sinir);
}

// Kilit dosyası. al: kilit boşsa, bu cihazınsa ya da bayatsa (KILIT_MS) alınır; zorla: öbür cihazdan devralma.
function kilitDurumu(kd, oturum, { fsx = fs } = {}) {
  try { return JSON.parse(fsx.readFileSync(path.join(kd, 'kilit', `${oturum}.json`), 'utf8')); } catch { return null; }
}
function kilitAl(kd, oturum, cihaz, { simdi = Date.now(), zorla = false, fsx = fs } = {}) {
  if (!oturumGecerli(oturum)) return { ok: false };
  const m = kilitDurumu(kd, oturum, { fsx });
  if (m && m.cihaz !== cihaz && simdi - (m.zaman || 0) < KILIT_MS && !zorla) return { ok: false, cihaz: m.cihaz, makine: m.makine || m.cihaz, zaman: m.zaman };
  atomikYaz(path.join(kd, 'kilit', `${oturum}.json`), JSON.stringify({ cihaz, zaman: simdi }), fsx);
  return { ok: true, devraldi: !!(m && m.cihaz !== cihaz) };
}
// Bu cihaz yazabilir mi (kilit boş, bu cihazın ya da bayat).
function yazabilir(kd, oturum, cihaz, { simdi = Date.now(), fsx = fs } = {}) {
  const m = kilitDurumu(kd, oturum, { fsx });
  return !m || m.cihaz === cihaz || simdi - (m.zaman || 0) >= KILIT_MS;
}

// Sunucu ve Drive kayıtlarını birleştirir. sunucu: [{ oturum, cihaz, makine, baslik, cwd, zaman, disk, alan_cihaz }].
// Döner: en yeniden eskiye; esitleniyor: sunucudaki kayıt Drive'dakinden yeni ya da Drive'da yok.
function birlestir(sunucu = [], drive = [], { buCihaz = null } = {}) {
  const harita = new Map();
  for (const d of drive) harita.set(d.oturum, { ...d, kaynak: 'drive', esitleniyor: false });
  for (const s of Array.isArray(sunucu) ? sunucu : []) {
    if (!s || !oturumGecerli(s.oturum) || s.bitti) continue;
    const d = harita.get(s.oturum);
    const zaman = Number(s.zaman) || 0;
    if (!d) { harita.set(s.oturum, { ...s, disk: s.disk || null, kaynak: 'sunucu', esitleniyor: true }); continue; }
    d.esitleniyor = zaman > (Number(d.zaman) || 0) + ESITLEME_PAYI;
    if (s.alan_cihaz) d.alanCihaz = s.alan_cihaz;
    if (d.esitleniyor) Object.assign(d, { baslik: s.baslik || d.baslik, zaman });
  }
  return [...harita.values()]
    .map(k => ({ ...k, buCihazda: !!buCihaz && k.cihaz === buCihaz }))
    .sort((a, b) => (b.zaman || 0) - (a.zaman || 0));
}

// Yuvarlanan devam notu zamanlayıcısı. uret(anahtar, neden): Promise (notu üretip yazar). acikMi(): ayar açık mı.
// yanit(anahtar): sohbette bir yanıt bitti; etkinlik(anahtar): yazıldı/araç çalıştı (boşta sayacı sıfırlanır).
class YuvarlakNot {
  constructor({ uret, acikMi = () => true, simdi = Date.now, yanitEsigi = 10, sureMs = 15 * 60 * 1000, bostaMs = 30 * 60 * 1000 }) {
    Object.assign(this, { uret, acikMi, simdi, yanitEsigi, sureMs, bostaMs });
    this.durum = new Map(); // anahtar → { yanit, sonNot, sonEtkinlik, bekleyen, calisiyor }
  }
  _d(anahtar) {
    if (!this.durum.has(anahtar)) this.durum.set(anahtar, { yanit: 0, sonNot: this.simdi(), sonEtkinlik: this.simdi(), calisiyor: false });
    return this.durum.get(anahtar);
  }
  etkinlik(anahtar) { this._d(anahtar).sonEtkinlik = this.simdi(); }
  yanit(anahtar) {
    const d = this._d(anahtar);
    d.yanit++; d.sonEtkinlik = this.simdi();
    if (d.yanit >= this.yanitEsigi || (this.simdi() - d.sonNot >= this.sureMs)) return this._tetikle(anahtar, 'yuvarlak');
    return null;
  }
  // Dakikada bir: 15 dk dolmuş ve yanıt gelmişse, ya da 30 dk boşta ve not yazılmamış değişiklik varsa.
  tik() {
    const l = [];
    for (const [anahtar, d] of this.durum) {
      if (!d.yanit || d.calisiyor) continue;
      const simdi = this.simdi();
      if (simdi - d.sonEtkinlik >= this.bostaMs) l.push(this._tetikle(anahtar, 'bosta'));
      else if (simdi - d.sonNot >= this.sureMs) l.push(this._tetikle(anahtar, 'yuvarlak'));
    }
    return Promise.all(l.filter(Boolean));
  }
  kapandi(anahtar) { this.durum.delete(anahtar); }
  async _tetikle(anahtar, neden) {
    const d = this._d(anahtar);
    if (d.calisiyor || !this.acikMi()) return null;
    d.calisiyor = true;
    const yanit = d.yanit;
    try {
      await this.uret(anahtar, neden);
      d.yanit = Math.max(0, d.yanit - yanit);
      d.sonNot = this.simdi();
    } catch {} finally { d.calisiyor = false; }
    return neden;
  }
}

module.exports = { KILIT_MS, kayitYaz, kayitOku, kayitlariListele, kilitDurumu, kilitAl, yazabilir, birlestir, YuvarlakNot, oturumGecerli };
