// Electron açmaz. HEAD'deki kaynak ile çalışma kopyasını aynı Node sürecinde
// karşılaştırır. Sahte DOM sayaçları tarayıcı layout/paint veya CPU ölçümü değildir.
// Kullanım: node masaustu/test/perf-arayuz-olcum.mjs [temel-commit]
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { topluCizim, girdiZamanlayici } from '../arayuz/bilesen/cizim-zamanlama.mjs';
import { grupOzeti } from '../arayuz/bilesen/arac-grup.js';
import { mesajZamani } from '../arayuz/bilesen/mesaj-altbilgisi.mjs';
import { durumAdimlari } from '../arayuz/bilesen/durum-adimlar.js';
import { durumIsciler } from '../arayuz/bilesen/durum-isciler.js';
const temel = process.argv[2] || 'HEAD';
const eski = dosya => execFileSync('git', ['show', `${temel}:masaustu/arayuz/${dosya}`], { encoding: 'utf8' });
const eskiSohbet = eski('ekranlar/sohbet.js');
const yeniSohbet = readFileSync(new URL('../arayuz/ekranlar/sohbet.js', import.meta.url), 'utf8');
const eskiTarih = await import(`data:text/javascript;base64,${Buffer.from(eski('bilesen/mesaj-altbilgisi.mjs')).toString('base64')}`);
const t = (k, p) => `${k}:${JSON.stringify(p || {})}`;
const medyan = f => {
  f(); const sureler = [];
  for (let i = 0; i < 9; i++) { const bas = performance.now(); f(); sureler.push(performance.now() - bas); }
  return +sureler.sort((a, b) => a - b)[4].toFixed(3);
};
const simdi = new Date(2026, 10, 22, 12);
const tarihler = Array.from({ length: 500 }, (_, i) => new Date(2026, 10, 20, 8, i));
const tarihle = f => tarihler.map(d => f(d, simdi, 'tr-TR'));
assert.deepEqual(tarihle(eskiTarih.mesajZamani), tarihle(mesajZamani));
const sonuc = { node: process.version, temel,
  tarih500_ms: { once: medyan(() => tarihle(eskiTarih.mesajZamani)), sonra: medyan(() => tarihle(mesajZamani)) } };

// Üretimdeki grupCiz bloklarını çalıştır; DOM sorgusu dönülen satır sayısını sayar.
function grupTest(kaynak, yeni) {
  let tarama = 0, yazma = 0, html = '';
  const satirlar = [], mikro = [];
  const grup = { classList: { toggle() {} },
    querySelectorAll() { tarama += satirlar.length; return satirlar; },
    querySelector() { return { set innerHTML(h) { yazma++; html = h; } }; } };
  const bas = kaynak.indexOf(yeni ? '  const grupCizSonra' : '  function grupCiz(satir)');
  const son = kaynak.indexOf('  const hamMesajMetni', bas);
  const c = vm.createContext({ grupOzeti, esc: String, t,
    topluCizim: f => topluCizim(f, is => mikro.push(is)) });
  vm.runInContext(kaynak.slice(bas, son), c);
  for (let i = 0; i < 500; i++) {
    const s = { dataset: { ad: i % 2 ? 'Read' : 'Bash' }, classList: { contains: d => d === 'hata' && i % 10 === 0 }, closest: () => grup };
    satirlar.push(s); c.grupCiz(s);
  }
  for (const f of mikro) f();
  return { tarama, yazma, html };
}
const go = grupTest(eskiSohbet, false), gs = grupTest(yeniSohbet, true);
assert.equal(go.html, gs.html);
sonuc.arac500 = { once: { tarananSatir: go.tarama, domYazma: go.yazma, ms: medyan(() => grupTest(eskiSohbet, false)) },
  sonra: { tarananSatir: gs.tarama, domYazma: gs.yazma, ms: medyan(() => grupTest(yeniSohbet, true)) } };

// 120 input, araları 5 ms, kare 16 ms: olay fırtınası (normal yazma hızı değildir).
let an = 0, no = 0, olcum = 0, ipc = 0;
const zamanlar = new Map();
const zamanla = (f, ms) => { zamanlar.set(++no, { f, an: an + ms }); return no; };
const ilerle = son => {
  while (true) {
    const ilk = [...zamanlar].sort((a, b) => a[1].an - b[1].an)[0];
    if (!ilk || ilk[1].an > son) break;
    an = ilk[1].an; zamanlar.delete(ilk[0]); ilk[1].f();
  }
  an = son;
};
const yazma = girdiZamanlayici({ boyutla: () => olcum++, onizle: () => ipc++, kare: f => zamanla(f, 16), zamanla, iptal: id => zamanlar.delete(id) });
for (let i = 0; i < 120; i++) { yazma.degisti(true); ilerle(an + 5); }
ilerle(an + 200);
sonuc.input120 = { once: { olcum: 120, ipc: 120 }, sonra: { olcum, ipc, bekleyenIs: zamanlar.size } };

let saat = 1000, dom = 0;
const g = { el: {}, gosterge: { isConnected: false, set innerHTML(h) { dom++; } } };
const adim = durumAdimlari({ t, ayar: () => 'adimlar', simdi: () => saat });
for (let i = 0; i < 100; i++) { saat += 10; adim.olay(g, { tur: 'parca' }); adim.ciz(g); }
sonuc.parca100_gostergeDom = { once: 100, sonra: dom };
let onceHtml = '', sabitHtml = '', onceYazma = 0, sonraYazma = 0;
const isci = durumIsciler({ t, ayar: () => 'adimlar', simdi: () => saat });
const is = { mesgul: true };
for (let i = 0; i < 60; i++) {
  saat += 1000;
  const a = isci.html(is), b = isci.html(is, { sabitSure: true });
  if (a !== onceHtml) onceYazma++; if (b !== sabitHtml) sonraYazma++;
  onceHtml = a; sabitHtml = b;
}
sonuc.isci60sn_yapiDom = { once: onceYazma, sonra: sonraYazma, not: 'Süre textContent güncellemeleri devam eder.' };
console.log(JSON.stringify(sonuc, null, 2));
