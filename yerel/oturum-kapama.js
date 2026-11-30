'use strict';

const BITMIS = new Set(['bitti', 'reddedildi']);
const gorevCocukSayisi = cocuklar => [...cocuklar.values()].filter(c => c.gorev && !c.gorevBitti).length;

function kapat(c, { gunluk = () => {}, id = '', bekleSonuc = () => Promise.resolve(), bekleCikis = () => Promise.resolve(), zamanla = setTimeout } = {}, sureler = {}) {
  if (!c || c.kapatmaBasladi) return Promise.resolve(false);
  c.kapatmaBasladi = true;
  const sonucMs = sureler.sonuc ?? 60000, termMs = sureler.term ?? 10000;
  const sinirliBekle = (p, ms) => new Promise(resolve => {
    let bitti = false;
    const t = zamanla(() => { if (!bitti) { bitti = true; resolve(false); } }, ms);
    Promise.resolve(p).then(v => { if (!bitti) { bitti = true; clearTimeout(t); resolve(v); } }, () => { if (!bitti) { bitti = true; clearTimeout(t); resolve(false); } });
  });
  return (async () => {
    const baslangic = Date.now();
    try { c.surec?.stdin?.end?.(); } catch {}
    try { await sinirliBekle(bekleSonuc(), sonucMs); } catch {}
    if (c.surec?.exitCode != null) return true;
    const kalan = Math.max(0, sonucMs - (Date.now() - baslangic));
    if (kalan) await sinirliBekle(bekleCikis(), kalan).catch(() => false);
    if (c.surec?.exitCode != null) return true;
    gunluk('görev oturumu SIGTERM', id);
    try { c.surec?.kill?.('SIGTERM'); } catch {}
    const kapandi = await sinirliBekle(bekleCikis(), termMs).catch(() => false);
    if (kapandi || c.surec?.exitCode !== null) return true;
    gunluk('görev oturumu SIGKILL', id);
    try { c.surec?.kill?.('SIGKILL'); } catch {}
    return true;
  })();
}

function gorevBittiMi(g) { return BITMIS.has(g?.durum); }
function gorevBostaMi(g, sonCiktiAt, simdi = Date.now(), esikMs = 10 * 60 * 1000) {
  return gorevBittiMi(g) && Number.isFinite(sonCiktiAt) && simdi - sonCiktiAt >= esikMs;
}
module.exports = { BITMIS, gorevCocukSayisi, gorevBittiMi, gorevBostaMi, kapat };
