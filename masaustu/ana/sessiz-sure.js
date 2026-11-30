const SAAT_MS = 60 * 60 * 1000;

function bitisHesapla(simdi = Date.now()) { return simdi + SAAT_MS; }
function kalan(bitis, simdi = Date.now()) {
  const n = Number(bitis);
  return Number.isFinite(n) ? Math.max(0, n - simdi) : 0;
}
function etkinMi(bitis, simdi = Date.now()) { return kalan(bitis, simdi) > 0; }

module.exports = { SAAT_MS, bitisHesapla, kalan, etkinMi };
