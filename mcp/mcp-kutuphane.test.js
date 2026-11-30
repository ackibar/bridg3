// MCP kutuphane aracı: node --test mcp/mcp-kutuphane.test.js
// Sunucu yerine sahte istemci: parametresiz özet, kategori süzgeci ve q araması.

const test = require('node:test');
const assert = require('node:assert/strict');
const { ARACLAR, kutuphaneAraci } = require('./mcp');

// 1300 kayıtlık sahte kütüphane: 4 kategori, bir parçalı belge.
const LISTE = [
  ...Array.from({ length: 1000 }, (_, i) => ({ id: `s${i}`, kategori: "Skill'ler", ad: `skill-${i}`, boyut: 100 })),
  ...Array.from({ length: 296 }, (_, i) => ({ id: `h${i}`, kategori: 'Hafıza', ad: `ev/not-${i}`, boyut: 50 })),
  { id: 'p1', kategori: 'Proje', ad: 'Esaslar (1/3)', boyut: 45000 },
  { id: 'p2', kategori: 'Proje', ad: 'Esaslar (2/3)', boyut: 45000 },
  { id: 'p3', kategori: 'Proje', ad: 'Esaslar (3/3)', boyut: 1000 },
  { id: 'x', kategori: 'Kurallar', ad: 'Genel', boyut: 10 },
];
const istemci = (ozetYok = false) => ({
  cagrilar: [],
  async kutuphaneOzet() {
    this.cagrilar.push('ozet');
    if (ozetYok) throw new Error('404 yok');
    return { belge: 1298, kayit: 1300, esitlendi: Date.UTC(2026, 9, 18, 9), kategoriler: [
      { kategori: 'Hafıza', sayi: 296, kayit: 296 }, { kategori: 'Kurallar', sayi: 1, kayit: 1 }, { kategori: 'Proje', sayi: 1, kayit: 3 }, { kategori: "Skill'ler", sayi: 1000, kayit: 1000 }] };
  },
  async kutuphane() { this.cagrilar.push('liste'); return LISTE; },
  async kutuphaneAra(q) { this.cagrilar.push(`ara:${q}`); return LISTE.filter(k => k.ad.includes(q)).slice(0, 50).map(k => ({ ...k, eslesme: `…${q}…` })); },
});

test('parametresiz: yalnız kategoriler ve belge sayıları; liste çekilmez', async () => {
  const k = istemci();
  const r = await kutuphaneAraci(k, {});
  assert.deepEqual(k.cagrilar, ['ozet']);
  assert.equal(r.belge, 1298);
  assert.deepEqual(r.kategoriler, [{ kategori: 'Hafıza', belge: 296 }, { kategori: 'Kurallar', belge: 1 }, { kategori: 'Proje', belge: 1 }, { kategori: "Skill'ler", belge: 1000 }]);
  assert.equal(r.esitlendi, '2026-10-18T09:00:00.000Z');
  assert.ok(JSON.stringify(r).length < 1000, 'özet kısa olmalı');
});

test('kategori: o kategorinin kayıtları, parçalı belge tek satır; uzun kategori kısaltılır', async () => {
  assert.deepEqual(await kutuphaneAraci(istemci(), { kategori: 'Proje' }), [{ id: 'p1', kategori: 'Proje', ad: 'Esaslar', parca: '3 parça', boyut: 91000, guncel: 0 }]);
  const uzun = await kutuphaneAraci(istemci(), { kategori: "Skill'ler" });
  assert.equal(uzun.toplam, 1000);
  assert.equal(uzun.ilk.length, 200);
  assert.match((await kutuphaneAraci(istemci(), { kategori: 'Yok' })).not, /kategori yok/);
});

test('q: sunucu araması, kategoriyle süzülebilir, eşleşme parçası döner', async () => {
  const k = istemci();
  const r = await kutuphaneAraci(k, { q: ' not-29 ' });
  assert.deepEqual(k.cagrilar, ['ara:not-29']);
  assert.deepEqual(r.map(x => x.ad), ['ev/not-29', 'ev/not-290', 'ev/not-291', 'ev/not-292', 'ev/not-293', 'ev/not-294', 'ev/not-295']);
  assert.equal(r[0].eslesme, '…not-29…');
  assert.deepEqual(await kutuphaneAraci(istemci(), { q: 'not-29', kategori: 'Proje' }), { sonuc: [], not: '"not-29" için kayıt bulunamadı.' });
});

test('araç tanımı: q ve kategori parametreleri var', () => {
  const t = ARACLAR.find(a => a.name === 'kutuphane');
  assert.deepEqual(Object.keys(t.inputSchema.properties).sort(), ['kategori', 'q']);
});
