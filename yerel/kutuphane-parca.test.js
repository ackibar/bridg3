// Parçalı kütüphane kayıtlarının göreve eklenmesi: node --test yerel/kutuphane-parca.test.js
// Sunucu yerine sahte istemci; imzalar geçici dizindeki ekip anahtarıyla atılır.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Istemci, parcaAdi, parcalariGenislet } = require('../mcp/istemci');
const ekip = require('../mcp/ekip');

const LISTE = [
  { id: 'p1', kategori: "Skill'ler", ad: 'Esaslar (1/3)' },
  { id: 'p2', kategori: "Skill'ler", ad: 'Esaslar (2/3)' },
  { id: 'p3', kategori: "Skill'ler", ad: 'Esaslar (3/3)' },
  { id: 'x', kategori: 'Kurallar', ad: 'Genel' },
  { id: 'y', kategori: 'Roller', ad: 'Kod işçisi' },
  { id: 'baska', kategori: 'Proje', ad: 'Esaslar (1/2)' }, // başka kategoride aynı ad: karışmaz
];
const ids = l => l.map(x => x.id || `eksik:${x.eksik}`);

test('parça adı çözülür; parça olmayan ad null', () => {
  assert.deepEqual(parcaAdi('Gece Kanalı esaslar (2/4)'), { temel: 'Gece Kanalı esaslar', i: 2, n: 4 });
  assert.equal(parcaAdi('Notlar'), null);
  assert.equal(parcaAdi('Sürüm (1/1)'), null);
  assert.equal(parcaAdi('Bozuk (5/4)'), null);
});

test('genişletme: parçalar 1..n sırayla, öbür kayıtların sırası korunur', () => {
  assert.deepEqual(ids(parcalariGenislet(['x', 'p2', 'y'], LISTE)), ['x', 'p1', 'p2', 'p3', 'y']);
  assert.deepEqual(ids(parcalariGenislet(['p1'], LISTE)), ['p1', 'p2', 'p3']);
});

test('genişletme: tekrar yok', () => {
  assert.deepEqual(ids(parcalariGenislet(['p3', 'x', 'p1', 'p2', 'x'], LISTE)), ['p1', 'p2', 'p3', 'x']);
  assert.deepEqual(ids(parcalariGenislet(['p2', 'p2'], LISTE)), ['p1', 'p2', 'p3']);
});

test('genişletme: eksik parça işaretlenir, listede olmayan kimlik olduğu gibi kalır', () => {
  const l = LISTE.filter(x => x.id !== 'p2');
  assert.deepEqual(ids(parcalariGenislet(['p1', 'kayip'], l)), ['p1', "eksik:Skill'ler/Esaslar (2/3)", 'p3', 'kayip']);
  assert.deepEqual(ids(parcalariGenislet(['p1'], [])), ['p1']); // liste alınamadıysa genişletilmez
});

test('kutuphaneMetinleri: bütün parçalar sırayla gelir, imzası tutmayan parça "gecersiz"e düşer', async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-parca-'));
  const ayar = { ekip: crypto.randomBytes(32).toString('hex') };
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify(ayar));
  const kayitlar = new Map(LISTE.map(k => {
    const tam = { ...k, icerik: `içerik ${k.id}`, guncel: 1 };
    return [k.id, { ...tam, imza: ekip.kayitImzala(ayar, tam) }];
  }));
  const istemci = Object.assign(Object.create(Istemci.prototype), {
    dizin, liste: 0,
    async kutuphane() { this.liste++; return LISTE.map(({ id, kategori, ad }) => ({ id, kategori, ad, boyut: 10 })); },
    async kutuphaneKaydi(id) { if (!kayitlar.has(id)) throw new Error('404 kayıt yok'); return { ...kayitlar.get(id) }; },
  });

  const r = await istemci.kutuphaneMetinleri(JSON.stringify(['y', 'p1']));
  assert.deepEqual(r.gecerli.map(k => k.ad), ['Kod işçisi', 'Esaslar (1/3)', 'Esaslar (2/3)', 'Esaslar (3/3)']);
  assert.deepEqual(r.gecersiz, []);
  assert.equal(istemci.liste, 1);

  kayitlar.get('p2').icerik = 'sunucuda değiştirilmiş';
  const r2 = await istemci.kutuphaneMetinleri(['p3']);
  assert.deepEqual(r2.gecerli.map(k => k.ad), ['Esaslar (1/3)', 'Esaslar (3/3)']);
  assert.deepEqual(r2.gecersiz, ["Skill'ler/Esaslar (2/3)"]);
});
