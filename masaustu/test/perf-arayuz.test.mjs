import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { girdiZamanlayici, topluCizim, degisinceYaz } from '../arayuz/bilesen/cizim-zamanlama.mjs';
import { durumAdimlari } from '../arayuz/bilesen/durum-adimlar.js';
import { durumIsciler } from '../arayuz/bilesen/durum-isciler.js';
import { mesajZamani } from '../arayuz/bilesen/mesaj-altbilgisi.mjs';
const kaynak = readFileSync(new URL('../arayuz/ekranlar/sohbet.js', import.meta.url), 'utf8');
const t = (k, p = {}) => `${k}:${JSON.stringify(p)}`;

function saat() {
  let no = 0, simdi = 0;
  const isler = new Map();
  const zamanla = (f, ms) => { isler.set(++no, { f, an: simdi + ms }); return no; };
  return { zamanla, iptal: id => isler.delete(id), kare: f => zamanla(f, 16),
    ilerle(ms) {
      const son = simdi + ms;
      while (true) {
        const ilk = [...isler].sort((a, b) => a[1].an - b[1].an)[0];
        if (!ilk || ilk[1].an > son) break;
        simdi = ilk[1].an; isler.delete(ilk[0]); ilk[1].f();
      }
      simdi = son;
    }, bekleyen: () => isler.size };
}

test('input: son değerle tek kare ölçümü, duraklayınca tek önizleme; boşta iş kalmaz', () => {
  const s = saat(); let metin = '', olcum = [], istek = [];
  const z = girdiZamanlayici({ ...s, boyutla: () => olcum.push(metin), onizle: () => istek.push(metin) });
  for (let i = 0; i < 120; i++) { metin += 'a'; z.degisti(true); s.ilerle(5); }
  s.ilerle(200);
  assert.equal(olcum.length, 30);
  assert.equal(olcum.at(-1), metin);
  assert.deepEqual(istek, [metin]);
  assert.equal(s.bekleyen(), 0);
});

test('hedef değişimi veya yerel girdi bekleyen uzak önizlemeyi iptal eder', () => {
  const s = saat(); let istek = 0;
  const z = girdiZamanlayici({ ...s, boyutla() {}, onizle: () => istek++ });
  z.degisti(true); z.onizlemeyiIptalEt(); s.ilerle(200);
  z.degisti(true); z.degisti(false); s.ilerle(200);
  assert.equal(istek, 0); assert.equal(s.bekleyen(), 0);
});

test('input bağlantısı eski uçuş yanıtını geçersiz kılar; gönderme/IME yolu korunur', () => {
  const input = kaynak.slice(kaynak.indexOf("girdi.addEventListener('input'"), kaynak.indexOf('gonderD.onclick'));
  assert.match(input, /\+\+nedenSayac/);
  assert.match(input, /dugmeler\(\)/);
  assert.match(input, /girdiIsleri.degisti/);
  assert.match(input, /!e.isComposing/);
  const onizle = kaynak.slice(kaynak.indexOf('function hedefOnizleYenile'), kaynak.indexOf('function ustCiz'));
  assert.match(onizle, /n !== nedenSayac/);
});

test('geçmiş grupları son durumla bir kez çizilir, sonraki olaylar kaybolmaz', async () => {
  const a = { n: 0 }, b = { n: 0 }, cizilen = [];
  const ciz = topluCizim(g => cizilen.push([g, g.n]));
  for (let i = 0; i < 500; i++) { a.n++; ciz(a); }
  b.n++; ciz(b); ciz(null);
  await Promise.resolve();
  assert.deepEqual(cizilen, [[a, 500], [b, 1]]);
  a.n++; ciz(a); await Promise.resolve();
  assert.deepEqual(cizilen.at(-1), [a, 501]);
});

test('aynı DOM değeri yazılmaz, değişen değer uygulanır', () => {
  let deger = 'x', yazma = 0;
  const el = { get textContent() { return deger; }, set textContent(v) { deger = v; yazma++; } };
  for (let i = 0; i < 120; i++) degisinceYaz(el, 'textContent', 'x');
  degisinceYaz(el, 'textContent', 'y');
  assert.equal(yazma, 1); assert.equal(deger, 'y');
});

test('adımlar: akan parça ve saat değişimi DOM yapısını yenilemez; sade dönüşü yeniler', () => {
  let simdi = 1000, ayar = 'adimlar', yazma = 0, html = '';
  const g = { el: {}, gosterge: { isConnected: false, set innerHTML(h) { html = h; yazma++; } } };
  const d = durumAdimlari({ t, ayar: () => ayar, simdi: () => simdi });
  d.olay(g, { tur: 'parca' }); d.ciz(g);
  for (let i = 0; i < 100; i++) { simdi += 10; d.olay(g, { tur: 'parca' }); d.ciz(g); }
  assert.equal(yazma, 1); assert.match(html, /data-bas/);
  assert.equal(g.adimTik, undefined, 'gizli/detached gösterge saat başlatmaz');
  ayar = 'sade'; assert.equal(d.ciz(g), false);
  ayar = 'adimlar'; d.ciz(g); assert.equal(yazma, 2);
  d.olay(g, { tur: 'metin' }); d.ciz(g); assert.equal(yazma, 3);
  d.kaldir(g);
});

test('işçi: saat değişirken yapı sabit; bitiş, solma, hata ve yeni tur korunur', () => {
  let simdi = 1000;
  const d = durumIsciler({ t, ayar: () => 'adimlar', simdi: () => simdi });
  const g = { mesgul: true };
  const ilk = d.html(g, { sabitSure: true });
  simdi += 1000; assert.equal(d.html(g, { sabitSure: true }), ilk);
  let yazi = ''; const s = { dataset: { bas: '1000' }, get textContent() { return yazi; }, set textContent(v) { yazi = v; } };
  d.sureleriYenile({ querySelectorAll: () => [s] }); assert.match(yazi, /"n":1/);
  g.mesgul = false; assert.equal(d.html(g), ''); assert.equal(d.saatGerekli(g), false);
  d.olay(g, { tur: 'arac', id: 'a', alt: { arka: true, tip: 'Explore' } });
  d.olay(g, { tur: 'alt-bitti', id: 'a', durum: 'bitti' });
  assert.match(d.html(g), /isci-satir bitti/); assert.equal(d.saatGerekli(g), true);
  simdi += 3000; assert.equal(d.html(g), ''); assert.equal(d.saatGerekli(g), false);
  d.olay(g, { tur: 'arac', id: 'b', alt: { arka: true, tip: 'Explore' } });
  d.olay(g, { tur: 'alt-bitti', id: 'b', durum: 'hata' });
  assert.match(d.html(g), /data-kapat="b"/); assert.equal(d.saatGerekli(g), false);
  d.kapat(g, 'b'); assert.equal(d.html(g), '');
});

test('sekme dönüşü listeyi yeniden kurmaz, etkin bölmenin satırını seçer', () => {
  const bas = kaynak.indexOf('      if (g.gosterildi)');
  const son = kaynak.indexOf('      g.gosterildi = true;', bas);
  const satir = k => ({ dataset: { ac: k }, classList: { toggle(_, v) { this.secili = v; } } });
  const satirlar = [satir('g:o1'), satir('s2'), satir('g:o3')];
  let tam = 0, sekme = 0;
  const c = { g: { gosterildi: true }, $: () => ({ querySelectorAll: () => satirlar }),
    etkinBolme: () => ({ secili: () => ({ anahtar: 's2', oturum: 'o2' }) }),
    sekme: { ciz() { sekme++; } }, listeCiz() { tam++; } };
  vm.runInNewContext(kaynak.slice(bas, son), c);
  assert.equal(tam, 0); assert.equal(sekme, 1);
  assert.deepEqual(satirlar.map(s => s.classList.secili), [false, true, false]);
  c.g.gosterildi = false; vm.runInNewContext(kaynak.slice(bas, son), c); assert.equal(tam, 1);
});

test('görünürlük bildirimi saniyelik yoklama yerine değişimlerden gelir', () => {
  const app = readFileSync(new URL('../arayuz/uygulama.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /setInterval\(gorunurBildir/);
  assert.match(app, /u.gorunurDegisti = gorunurBildir/);
  assert.match(app, /e.gizle\?\.\(\)/);
  assert.match(kaynak, /u.gorunurDegisti\?\.\(\)/);
  assert.match(kaynak, /document.addEventListener\('visibilitychange', saatleriYenile\)/);
});

test('önbellekli tarihler iki dilde, gece yarısı ve geçersiz girdide eski biçimle aynı', async () => {
  const simdi = new Date(2026, 10, 22, 12);
  for (const dil of ['tr', 'tr-TR', 'en-GB']) for (const timestamp of [null, 'hatalı', new Date(2026, 10, 22, 0), new Date(2026, 9, 4, 9, 8)]) {
    const tarih = timestamp ? new Date(timestamp) : simdi;
    const g = Number.isNaN(+tarih) ? simdi : tarih;
    const saat = g.toLocaleTimeString(dil, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const ayni = g.getDate() === simdi.getDate() && g.getMonth() === simdi.getMonth() && g.getFullYear() === simdi.getFullYear();
    const beklenen = ayni ? saat : `${g.toLocaleDateString(dil, { year: 'numeric', month: '2-digit', day: '2-digit' })} · ${saat}`;
    assert.equal(mesajZamani(timestamp, simdi, dil), beklenen);
    await Promise.resolve();
    assert.equal(mesajZamani(timestamp, simdi, dil), beklenen);
  }
});

test('gizleme saatleri durdurur, dönüş yalnız bağlı görünür sohbeti yeniler', () => {
  const bas = kaynak.indexOf('  const cizimGorunur');
  const son = kaynak.indexOf("  document.addEventListener('visibilitychange'", bas);
  const gorunen = { el: { isConnected: true }, arkaTik: 1, mesgul: true };
  const ayrilmis = { el: { isConnected: false }, arkaTik: 2, mesgul: true };
  const durdu = [], yenilendi = [];
  const c = vm.createContext({ document: { hidden: true }, kok: { hidden: false },
    gorunumler: new Map([['a', gorunen], ['b', ayrilmis]]),
    clearInterval: id => durdu.push(id), adimlar: { duraklat() {} },
    arkaCiz: g => yenilendi.push(g), gosterge() {} });
  vm.runInContext(kaynak.slice(bas, son), c);
  c.saatleriYenile(); assert.deepEqual(durdu, [1, 2]); assert.deepEqual(yenilendi, []);
  c.document.hidden = false; c.saatleriYenile(); assert.deepEqual(yenilendi, [gorunen]);
  yenilendi.length = 0; c.kok.hidden = true; c.saatleriYenile(); assert.deepEqual(yenilendi, []);
});

test('gönder/durdur simgesi metin tuşlarında korunur, kip ve meşguliyetle değişir', () => {
  const bas = kaynak.indexOf('    function dugmeler()');
  const son = kaynak.indexOf("    girdi.addEventListener('input'", bas);
  let svgYazma = 0;
  const gonderD = { dataset: {}, title: '', setAttribute() {}, set innerHTML(h) { svgYazma++; } };
  const c = vm.createContext({ secili: { mesgul: false }, girdi: { value: 'a' }, ekler: [],
    gonderD, gorselD: {}, ipucuEl: {}, gorselGonderiliyor: false, gorselKipi: false,
    degisinceYaz, simge: String, t, b$: () => ({}) });
  vm.runInContext(kaynak.slice(bas, son), c);
  for (let i = 0; i < 120; i++) { c.girdi.value += 'a'; c.dugmeler(); }
  assert.equal(svgYazma, 1); assert.equal(gonderD.disabled, false);
  c.secili.mesgul = true; c.girdi.value = ''; c.dugmeler();
  assert.equal(gonderD.dataset.ikon, 'durdur'); assert.equal(svgYazma, 2);
  c.girdi.value = 'yeni'; c.dugmeler(); assert.equal(gonderD.dataset.ikon, 'gonder');
  c.gorselKipi = true; c.dugmeler(); assert.equal(gonderD.dataset.ikon, 'resim');
  assert.equal(svgYazma, 4);
});
