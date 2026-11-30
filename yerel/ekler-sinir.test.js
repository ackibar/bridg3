// ekler.js sınır testleri: ekMetni biçimi, ekleriIndir'in kimlik/uzantı/özet ve
// indirme sınırları. Ağ yok: global fetch sahte; dosyalar geçici klasöre yazılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ekleriIndir, ekMetni } = require('./ekler');

const gercekFetch = globalThis.fetch;
let cagrilar = [];
function fetchSahte(fn) {
  cagrilar = [];
  globalThis.fetch = async (url, secenek) => {
    cagrilar.push({ url: String(url), secenek });
    return fn(String(url), secenek);
  };
}
const yanit = (govde, ok = true) => ({ ok, arrayBuffer: async () => govde });
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ekler-sinir-'));
const sil = d => fs.rmSync(d, { recursive: true, force: true });

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
const GIF = Buffer.from('GIF89a....', 'latin1');
const PDF = Buffer.from('%PDF-1.7\n%%EOF\n', 'latin1');
const BIN = Buffer.from('düz metin, bilinen imza yok');

const AYAR = (gelen, ek = {}) => ({ gelen, sunucu: 'https://ornek.test', anahtar: 'sahte-anahtar', ...ek });

test.after(() => { globalThis.fetch = gercekFetch; });

test('ekMetni: boş dizi boş metin döndürür', () => {
  assert.equal(ekMetni([]), '');
});

test('ekMetni: null/undefined girdide boş metin döner', () => {
  assert.equal(ekMetni(null), '');
  assert.equal(ekMetni(undefined), '');
});

test('ekMetni: tek yol tam biçim, çok yol sırasıyla listelenir', () => {
  assert.equal(
    ekMetni(['/tmp/a.png']),
    '\n\nKullanıcı telefondan referans ekledi; Read aracıyla aç ve dikkate al:\n- /tmp/a.png',
  );
  const yollar = ['/tmp/a.png', '/tmp/b.pdf', '/tmp/c dosya.webp'];
  const satirlar = ekMetni(yollar).split('\n').filter(s => s.startsWith('- '));
  assert.deepEqual(satirlar, yollar.map(y => `- ${y}`));
});

test('ekMetni: Türkçe karakter ve boşluklu yol aynen korunur', () => {
  const yollar = [
    '/Users/kullanici/Köprü Gelen/Öğle Yemeği Çekimi (1).jpeg',
    '/tmp/ığüşöçİĞÜŞÖÇ.pdf',
  ];
  const metin = ekMetni(yollar);
  for (const y of yollar) assert.ok(metin.includes(`- ${y}`), y);
  assert.ok(metin.includes('Öğle Yemeği Çekimi (1)'));
  assert.ok(!metin.includes('%C3'), 'yol yüzde kodlanmamalı');
});

test('ekMetni: Windows ve POSIX yolları ham kalır (ters bölü değişmez)', () => {
  const yollar = ['C:\\x\\y\\resim dosyası.png', 'C:\\Program Files\\a\\b.pdf', '/tmp/x/y/z.png'];
  const satirlar = ekMetni(yollar).split('\n').filter(s => s.startsWith('- '));
  assert.deepEqual(satirlar, yollar.map(y => `- ${y}`));
  assert.ok(satirlar[0].endsWith('C:\\x\\y\\resim dosyası.png'));
  assert.ok(!satirlar[1].includes('C:/Program Files'), 'POSIX ayracına çevrilmemeli');
});

test('ekMetni: çok sayıda ek (500) eksiksiz ve sırayla', () => {
  const yollar = Array.from({ length: 500 }, (_, i) => `/tmp/ek-${i}.bin`);
  const satirlar = ekMetni(yollar).split('\n').filter(s => s.startsWith('- '));
  assert.equal(satirlar.length, 500);
  assert.equal(satirlar[0], '- /tmp/ek-0.bin');
  assert.equal(satirlar[499], '- /tmp/ek-499.bin');
});

test('ekleriIndir: boş dizi/null/undefined → [] ve indirme/klasör yok', async () => {
  const d = gecici();
  fetchSahte(() => { throw new Error('çağrılmamalı'); });
  try {
    for (const ekler of [[], null, undefined]) {
      assert.deepEqual(await ekleriIndir(AYAR(d), ekler), []);
    }
    assert.equal(cagrilar.length, 0);
    assert.equal(fs.existsSync(path.join(d, 'telefon')), false, 'klasör kurulmamalı');
  } finally { sil(d); }
});

test('ekleriIndir: tek png iner; Türkçe/boşluklu klasör, içerik, yetki başlığı', async () => {
  const d = gecici();
  fetchSahte(() => yanit(PNG));
  try {
    const gelen = path.join(d, 'Köprü Gelen');
    const ayar = { ...AYAR(gelen), sunucu: 'https://ornek.test///' };
    const yollar = await ekleriIndir(ayar, [{ id: 'k1' }]);
    const beklenen = path.join(gelen, 'telefon', 'k1.png');
    assert.deepEqual(yollar, [beklenen]);
    assert.deepEqual(fs.readFileSync(beklenen), PNG);
    assert.equal(cagrilar.length, 1);
    assert.equal(cagrilar[0].url, 'https://ornek.test/ek/k1', 'sondaki / kırpılır');
    assert.equal(cagrilar[0].secenek.headers.authorization, 'Bearer sahte-anahtar');
    if (process.platform !== 'win32') assert.equal(fs.statSync(beklenen).mode & 0o777, 0o600);
  } finally { sil(d); }
});

test('ekleriIndir: kapı başlıkları (cf_erisim) isteğe eklenir', async () => {
  const d = gecici();
  fetchSahte(() => yanit(PNG));
  try {
    await ekleriIndir(AYAR(d, { cf_erisim: { id: 'kapi-id', gizli: 'kapi-gizli' } }), [{ id: 'k1' }]);
    assert.equal(cagrilar[0].secenek.headers['x-kopru-kapi-id'], 'kapi-id');
    assert.equal(cagrilar[0].secenek.headers['x-kopru-kapi'], 'kapi-gizli');
  } finally { sil(d); }
});

test('ekleriIndir: uzantı içerikten belirlenir (png/jpg/webp/gif/pdf/bin)', async () => {
  const d = gecici();
  const turler = [['png', PNG], ['jpg', JPG], ['webp', WEBP], ['gif', GIF], ['pdf', PDF], ['bin', BIN]];
  let i = 0;
  fetchSahte(() => yanit(turler[i++][1]));
  try {
    const ekler = turler.map(([tur], j) => ({ id: `e${j}` }));
    const yollar = await ekleriIndir(AYAR(d), ekler);
    assert.deepEqual(yollar, turler.map(([tur], j) => path.join(d, 'telefon', `e${j}.${tur}`)));
    for (let j = 0; j < turler.length; j++) assert.deepEqual(fs.readFileSync(yollar[j]), turler[j][1]);
  } finally { sil(d); }
});

test('ekleriIndir: sıfır baytlık içerik .bin olarak yazılır', async () => {
  const d = gecici();
  fetchSahte(() => yanit(Buffer.alloc(0)));
  try {
    const yollar = await ekleriIndir(AYAR(d), [{ id: 'bos' }]);
    assert.deepEqual(yollar, [path.join(d, 'telefon', 'bos.bin')]);
    assert.equal(fs.readFileSync(yollar[0]).length, 0);
  } finally { sil(d); }
});

test('ekleriIndir: çok sayıda ek (100) sırayla iner', async () => {
  const d = gecici();
  fetchSahte(url => yanit(Buffer.concat([PNG, Buffer.from(url)])));
  try {
    const ekler = Array.from({ length: 100 }, (_, i) => ({ id: `ek-${i}` }));
    const yollar = await ekleriIndir(AYAR(d), ekler);
    assert.equal(yollar.length, 100);
    assert.deepEqual(yollar, ekler.map(e => path.join(d, 'telefon', `${e.id}.png`)));
    assert.equal(cagrilar.length, 100);
    assert.equal(new Set(yollar).size, 100);
    assert.ok(yollar.every(y => fs.existsSync(y)));
  } finally { sil(d); }
});

test('ekleriIndir: geçersiz kimlikler atlanır (boş, 65, boşluk, Türkçe, ../, /, Windows)', async () => {
  const d = gecici();
  fetchSahte(() => yanit(PNG));
  try {
    const gecersiz = ['', 'a'.repeat(65), 'ek ler', 'Türkçe', '../kacis', 'a/b', 'C:\\x\\y', 'a.b', 'a%20b'];
    const gecerli64 = `aaa-${'b'.repeat(60)}`;
    const yollar = await ekleriIndir(AYAR(d), [...gecersiz.map(id => ({ id })), { id: gecerli64 }, { id: 123 }]);
    assert.deepEqual(yollar, [
      path.join(d, 'telefon', `${gecerli64}.png`),
      path.join(d, 'telefon', '123.png'),
    ]);
    assert.equal(cagrilar.length, 2, 'yalnız geçerli iki kimlik indirilir');
  } finally { sil(d); }
});

test('ekleriIndir: ağ hatası ve !ok atlanır, sağlam ek inmeye devam eder', async () => {
  const d = gecici();
  fetchSahte(url => {
    const id = url.split('/').pop();
    if (id === 'hata') throw new Error('ağ yok');
    if (id === 'red') return yanit(Buffer.alloc(0), false);
    return yanit(PNG);
  });
  try {
    const yollar = await ekleriIndir(AYAR(d), [{ id: 'hata' }, { id: 'red' }, { id: 'iyi' }]);
    assert.deepEqual(yollar, [path.join(d, 'telefon', 'iyi.png')]);
    assert.equal(cagrilar.length, 3);
  } finally { sil(d); }
});

test('ekleriIndir: özet tutan iner, tutmayan atlanır', async () => {
  const d = gecici();
  const iyi = Buffer.concat([PNG, Buffer.from('abc')]);
  fetchSahte(url => yanit(url.endsWith('/dogru') ? iyi : PNG));
  try {
    const ozet = crypto.createHash('sha256').update(iyi).digest('hex');
    const yollar = await ekleriIndir(AYAR(d), [{ id: 'dogru', ozet }, { id: 'yanlis', ozet }]);
    assert.deepEqual(yollar, [path.join(d, 'telefon', 'dogru.png')]);
    assert.equal(fs.existsSync(path.join(d, 'telefon', 'yanlis.png')), false);
  } finally { sil(d); }
});

test('ekleriIndir: aynı kimlik yeniden inince var olan dosya ezilmez', async () => {
  const d = gecici();
  const eski = Buffer.concat([PNG, Buffer.from('eski')]);
  const yeni = Buffer.concat([PNG, Buffer.from('yeni')]);
  try {
    fetchSahte(() => yanit(eski));
    const ilk = await ekleriIndir(AYAR(d), [{ id: 'k1' }]);
    fetchSahte(() => yanit(yeni));
    const ikinci = await ekleriIndir(AYAR(d), [{ id: 'k1' }]);
    assert.deepEqual(ikinci, ilk);
    assert.deepEqual(fs.readFileSync(ilk[0]), eski, 'eski içerik korunur');
  } finally { sil(d); }
});

test('ekleriIndir: listede null öğe atlanır, çökmez', async () => {
  const d = gecici();
  fetchSahte(() => yanit(PNG));
  try {
    const yollar = await ekleriIndir(AYAR(d), [null, undefined, { id: 'iyi' }]);
    assert.deepEqual(yollar, [path.join(d, 'telefon', 'iyi.png')]);
  } finally { sil(d); }
});

test('ekleriIndir: ayar.sunucu yokken anlaşılır hata', async () => {
  const d = gecici();
  fetchSahte(() => yanit(PNG));
  try {
    await assert.rejects(ekleriIndir({ gelen: d, anahtar: 'x' }, [{ id: 'a' }]), /ayar\.sunucu yok/);
    assert.equal(cagrilar.length, 0);
  } finally { sil(d); }
});
