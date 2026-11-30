const fs = require('fs');
const path = require('path');
const os = require('os');

function oku({ claudeDizinleri = require('../../ortak/roller.cjs').claudeDizinleri() /* Kural A */, simdi = Date.now(), ev = os.homedir() } = {}) {
  const agirlikli = require('./token-maliyet').topla({ claudeDizinleri, simdi }).agirlikliHaftalik;
  return claudeDizinleri.map((d, i) => {
    try {
      const ayarYolu = i === 0 ? path.join(ev, '.claude.json') : path.join(d, '.claude.json');
      const veri = JSON.parse(fs.readFileSync(ayarYolu, 'utf8')).cachedUsageUtilization;
      const haftalik = veri?.utilization?.seven_day;
      const zaman = Number(veri?.fetchedAtMs), oran = Number(typeof haftalik === 'object' ? haftalik.utilization : haftalik);
      const gecerli = Number.isFinite(zaman) && simdi - zaman < 30 * 60 * 1000 && Number.isFinite(oran) && oran >= 0 && oran <= 100;
      const kalan = gecerli && oran > 0 ? Math.max(0, Math.round(agirlikli / oran * (100 - oran))) : null;
      return { hesap: i + 1, yuzde: gecerli ? Math.round(oran) : null, kalan, tahmin: gecerli && kalan != null, zaman: gecerli ? zaman : null };
    } catch { return { hesap: i + 1, yuzde: null, kalan: null, tahmin: false, zaman: null }; }
  });
}

module.exports = { oku };
