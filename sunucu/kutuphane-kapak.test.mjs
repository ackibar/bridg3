// Telefon kütüphanesi kapak ızgarası (sunucu/public/kutuphane.js, kapak.js, kapak-cizim.js):
// dergi yönü, iki sütunlu ızgara, liste/ızgara geçişi (localStorage), tembel çizim dilimleri, paylaşılan işareti.
// node --test sunucu/kutuphane-kapak.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window ??= {};
const { KAPAK_YONU, kapakModeli } = await import('./public/kapak.js');
const { kapakHtml, kapakCss } = await import('./public/kapak-cizim.js');
const { dilAyarla } = await import('./public/dil/dil.js');
const {
  GORUNUM, DILIM_BOYU, gorunumOku, gorunumYaz,
  tekSatir, kategorileriSay, izgaraSirala, dilimle, kapakKartiHtml,
} = await import('./public/kutuphane.js');

function sahteDepo(ilk = {}) {
  const m = new Map(Object.entries(ilk));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}

test('görünüm seçimi (localStorage): varsayılan ızgara, liste/ızgara geçişi kalıcı, depo hatasında kırılmaz', () => {
  const d = sahteDepo();
  assert.equal(GORUNUM, 'kutuphane.gorunum');
  assert.equal(gorunumOku(d), 'izgara');
  assert.equal(gorunumYaz('liste', d), 'liste');
  assert.equal(d.m.get(GORUNUM), 'liste');
  assert.equal(gorunumOku(d), 'liste');
  assert.equal(gorunumYaz('izgara', d), 'izgara');
  assert.equal(gorunumOku(d), 'izgara');
  assert.equal(gorunumYaz('gecersiz', d), 'izgara');
  const bozuk = { getItem() { throw new Error('yasak'); }, setItem() { throw new Error('yasak'); } };
  assert.equal(gorunumOku(bozuk), 'izgara');
  assert.equal(gorunumYaz('liste', bozuk), 'liste');
});

test('kapak kartı (dergi yönü): kategori etiketi, en çok 4 satır başlık (…), altta tür ve tarih, paylaşılan işareti', () => {
  assert.equal(KAPAK_YONU, 'dergi');
  dilAyarla('tr');
  const durum = {};
  const guncel = Date.UTC(2026, 9, 18, 12);
  const kayit = {
    id: 'k001',
    kategori: "Skill'ler",
    ad: 'agents/hyperframes-animation · blueprints · çok uzun bir başlık adı ki dört satırdan fazlası üç noktayla kesilsin',
    guncel,
  };
  const m = kapakModeli(kayit);
  assert.equal(m.etiket, "SKILL'LER");
  assert.equal(m.satirlar.length, 4);
  assert.equal(m.kesik, true);
  assert.match(m.satirlar[3], /…$/);

  const html = kapakKartiHtml(kayit, { durum });
  assert.match(html, /^<button type="button" class="kutup-kart" data-id="k001">/);
  assert.match(html, /class="kapak k-dergi k-mavi"/);
  assert.match(html, /<span class="k-kat">SKILL&#39;LER<\/span>/);
  assert.match(html, /<div class="k-alt"><span>Skill<\/span><span>18 Eki<\/span><\/div>/);

  // İngilizce dilde tür, ve tarih çevrilir.
  dilAyarla('en');
  const enHtml = kapakKartiHtml({ ...kayit, kategori: 'Hafıza', ad: 'ev/MEMORY', n: 3 }, { durum, eslesme: 'Tailscale notu', arama: 'tailscale' });
  assert.match(enHtml, /<div class="k-alt"><span>Memory<\/span><span>Oct 18<\/span><\/div>/);
  assert.match(enHtml, /<em class="kutup-parca">3 parts<\/em>/);
  assert.match(enHtml, /<span class="kutup-eslesme">…<mark>Tailscale<\/mark> notu…<\/span>/);
  dilAyarla('tr');
});

test('parçalı kayıt, kategori sıralaması ve tembel çizim dilimleri (IntersectionObserver)', () => {
  const satirlar = tekSatir([
    { id: 'p2', kategori: 'Proje', ad: 'Rehber (2/2)', boyut: 120, guncel: 2000 },
    { id: 'p1', kategori: 'Proje', ad: 'Rehber (1/2)', boyut: 100, guncel: 1500 },
    { id: 's1', kategori: "Skill'ler", ad: 'b-skill', boyut: 50, guncel: 1000 },
    { id: 'g1', kategori: '.gizli', ad: 'ayar', boyut: 10, guncel: 500 },
    { id: 'h1', kategori: 'Hafıza', ad: 'a-not', boyut: 20, guncel: 3000 },
  ]);
  assert.equal(satirlar.length, 4);
  const parcali = satirlar.find(s => s.ad === 'Rehber');
  assert.equal(parcali.id, 'p1');
  assert.equal(parcali.boyut, 220);
  assert.equal(parcali.guncel, 2000);

  assert.deepEqual(kategorileriSay(satirlar), [["Skill'ler", 1], ['Hafıza', 1], ['Proje', 1], ['.gizli', 1]]);
  assert.deepEqual(izgaraSirala(satirlar).map(s => s.id), ['s1', 'h1', 'p1', 'g1']);
  assert.deepEqual(izgaraSirala(satirlar, 'Hafıza').map(s => s.id), ['h1']);

  // 1300 kayıt 24'lük dilimlere bölünür (ilk dilim hemen, kalanlar IntersectionObserver ile).
  const cok = Array.from({ length: 60 }, (_, i) => ({ id: `x${i}` }));
  const dilimler = dilimle(cok, DILIM_BOYU);
  assert.equal(DILIM_BOYU, 24);
  assert.deepEqual(dilimler.map(d => d.length), [24, 24, 12]);
});

test('stil ve simgeler: iki sütunlu ızgara, ≥44px dokunma hedefi, DM Sans + Geologica, güneş simgesi yok', () => {
  const stil = fs.readFileSync(new URL('./public/stil.css', import.meta.url), 'utf8');
  const simge = fs.readFileSync(new URL('./public/simge.js', import.meta.url), 'utf8');
  const css = kapakCss();
  assert.match(stil, /--yazi:\s*'DM Sans'/);
  assert.match(css, /font-family:\s*'Geologica'/);
  assert.match(stil, /\.kutup-izgara\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(stil, /\.gorunum-sec button\s*\{[^}]*min-width:\s*44px;\s*min-height:\s*44px/);
  assert.match(stil, /\.kutup-kart\s*\{[^}]*min-width:\s*44px;\s*min-height:\s*44px/);
  assert.match(simge, /izgara:/);
  assert.match(simge, /liste:/);
  assert.doesNotMatch(simge, /gunes|sun/i);
});
