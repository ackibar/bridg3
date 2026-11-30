const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'sekme-mantik.js')).href);
const anahtarlar = d => d.sekmeler.map(s => s.k + (s.sabit ? '*' : ''));

test('sekme: ekle (etkinin sağına), tekrarsız, başlık tazelenir', async () => {
  const S = await yukle();
  let d = { sekmeler: [] };
  d = S.ekle(d, 'a', { b: 'A' });
  d = S.ekle(d, 'b');
  d = S.ekle(d, 'c', { yanina: 'a' });
  assert.deepEqual(anahtarlar(d), ['a', 'c', 'b']);
  d = S.ekle(d, 'a', { b: 'A2' });
  assert.equal(d.sekmeler.length, 3);
  assert.equal(d.sekmeler[0].b, 'A2');
  assert.equal(S.ekle(d, ''), d, 'geçersiz anahtar eklenmez');
});

test('sekme: kapat, diğerlerini ve sağdakileri kapat sabitlere dokunmaz', async () => {
  const S = await yukle();
  let d = { sekmeler: ['a', 'b', 'c', 'd', 'e'].map(k => ({ k })) };
  d = S.sabitle(d, 'd', true);
  assert.deepEqual(anahtarlar(d), ['d*', 'a', 'b', 'c', 'e'], 'sabit başa geçer');
  assert.deepEqual(anahtarlar(S.kapat(d, 'b')), ['d*', 'a', 'c', 'e']);
  assert.deepEqual(anahtarlar(S.digerleriniKapat(d, 'b')), ['d*', 'b']);
  assert.deepEqual(anahtarlar(S.sagdakileriKapat(d, 'a')), ['d*', 'a']);
  assert.deepEqual(anahtarlar(S.sagdakileriKapat(d, 'd')), ['d*'], 'sabitin sağı: sabit olmayanların hepsi');
  d = S.sabitle(d, 'd', false);
  assert.deepEqual(anahtarlar(d), ['d', 'a', 'b', 'c', 'e'], 'sabitlemesi kalkan sabit olmayanların başına');
});

test('sekme: sürükle-bırak sırası, sabit bölge aşılmaz', async () => {
  const S = await yukle();
  let d = S.duzelt({ sekmeler: [{ k: 'p', sabit: true }, { k: 'a' }, { k: 'b' }, { k: 'c' }] });
  assert.deepEqual(anahtarlar(S.tasi(d, 'c', 'a')), ['p*', 'c', 'a', 'b']);
  assert.deepEqual(anahtarlar(S.tasi(d, 'a', 'c', true)), ['p*', 'b', 'c', 'a']);
  assert.deepEqual(anahtarlar(S.tasi(d, 'b', 'p')), ['p*', 'b', 'a', 'c'], 'sabit olmayan sabitin önüne geçemez');
  assert.equal(S.tasi(d, 'x', 'a'), d);
});

test('sekme: yeniden adlandır, komşu ve kayıt', async () => {
  const S = await yukle();
  let d = { sekmeler: [{ k: 's3', b: 'Yeni' }, { k: 'u1' }, { k: 'u2' }] };
  d = S.yenidenAdlandir(d, 's3', 'u9');
  assert.deepEqual(anahtarlar(d), ['u9', 'u1', 'u2']);
  assert.deepEqual(anahtarlar(S.yenidenAdlandir(d, 'u9', 'u2')), ['u1', 'u2'], 'yeni anahtar zaten varsa eskisi düşer');
  assert.equal(S.komsu(d, 'u1'), 'u2', 'önce sağdaki');
  assert.equal(S.komsu(d, 'u2'), 'u1', 'sağ yoksa soldaki');
  assert.equal(S.komsu(d, 'u1', new Set(['u2', 'u9'])), null, 'başka bölmede gösterilenler atlanır');
  const depo = new Map();
  const ls = { getItem: k => depo.get(k) ?? null, setItem: (k, v) => depo.set(k, v) };
  S.sekmeleriYaz(ls, { sekmeler: [{ k: 'a' }, { k: 'a' }, { k: 'b', sabit: true }, { k: 5 }] }, 'x');
  assert.deepEqual(anahtarlar(S.sekmeleriOku(ls, 'x')), ['b*', 'a']);
  ls.setItem('bozuk', '{');
  assert.deepEqual(S.sekmeleriOku(ls, 'bozuk'), { sekmeler: [] });
  const cok = S.duzelt({ sekmeler: Array.from({ length: S.AZAMI_SEKME + 5 }, (_, i) => ({ k: `k${i}`, sabit: i === 0 })) });
  assert.equal(cok.sekmeler.length, S.AZAMI_SEKME);
  assert.equal(cok.sekmeler[0].k, 'k0', 'fazlası sabit olmayanların sonundan atılır');
});
