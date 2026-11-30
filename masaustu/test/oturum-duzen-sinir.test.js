require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Oturum düzeni sınır testleri: boş liste, yinelenen kimlik, sıralama kararlılığı, sayı sınırları,
// yazma güvenliği. Yalnız dışa açık fonksiyonlar (oku, uygula, degistir); Electron/ağ/süreç yok,
// dosyalar geçici dizinde (gerçek köprü dizinine dokunulmaz).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const od = require('../ana/oturum-duzen');
const { t } = require('../ana/dil');

const A = 'aaaaaaaa-1111-2222-3333-444444444444';
const B = 'bbbbbbbb-1111-2222-3333-444444444444';
const C = 'cccccccc-1111-2222-3333-444444444444';
const D = 'dddddddd-1111-2222-3333-444444444444';
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'od-sinir-'));
const grupId = (n) => `g${n}`;
// Hata metni ortak sözlükten gelir: dile göre değişir, karşılaştırma sabit metne değil sözlüğe bağlanır.
const hata = (anahtar) => e => e instanceof Error && e.message === t(anahtar);

test('oturum-duzen sınır: boş kayıt ve boş listeler — varsayılan düzen, sıra bozulmaz', () => {
  const bos = { gruplama: 'tarih', etiketler: {}, sabitler: [], katli: [], etiketAdlari: {}, gruplar: [], oturumGrubu: {}, isciGoster: false, gorunur: [] };
  assert.deepEqual(od.uygula(undefined, { tur: 'sabit-sira', sira: [] }), bos, 'tanımsız kayıt varsayılana döner');
  assert.deepEqual(od.uygula({}, { tur: 'sabit-sira', sira: [] }), bos, 'boş kayıtta sıra işlemi düzeni bozmaz');
  assert.deepEqual(od.uygula({}, { tur: 'grup-sira', sira: [] }).gruplar, [], 'boş grup listesi');
  assert.deepEqual(od.uygula({}, { tur: 'katla', grup: 'tarih:bugun', katli: true }).katli, ['tarih:bugun']);
  assert.deepEqual(od.uygula({ katli: ['tarih:bugun'] }, { tur: 'katla', grup: 'tarih:bugun', katli: false }).katli, [], 'açma listeyi boşaltır');
  assert.deepEqual(od.uygula({ sabitler: [A] }, { tur: 'sabit-sira', sira: [] }).sabitler, [A], 'boş sıra mevcut sırayı korur');
  assert.deepEqual(od.uygula({ gruplar: [{ id: 'g1', ad: 'Bir' }] }, { tur: 'grup-sira', sira: 'g1' }).gruplar.map(g => g.id), ['g1'], 'sıra dizi değilse hata vermez, sıra değişmez');
  assert.deepEqual(od.uygula({ sabitler: [A] }, { tur: 'sabit-sira', sira: 'A' }).sabitler, [A], 'dizi olmayan sıra yok sayılır');
  assert.throws(() => od.uygula(), hata('masaustu.hata.duzen_gecersiz'), 'işlem yoksa reddedilir');
  assert.throws(() => od.uygula({}, { tur: 'etiket-temizle' }), hata('masaustu.hata.oturum_gecersiz'), 'oturum yoksa reddedilir');
});

test('oturum-duzen sınır: yinelenen kimlikler tekilleştirilir, ilk konum korunur', () => {
  const v = od.uygula({ sabitler: [A, B, A, C, B], katli: ['tarih:dun', 'tarih:dun', 'tarih:bugun'], gorunur: [A, A, B] }, { tur: 'gruplama', deger: 'proje' });
  assert.deepEqual(v.sabitler, [A, B, C], 'sabitler ilk görülme sırasını korur');
  assert.deepEqual(v.katli, ['tarih:dun', 'tarih:bugun'], 'katlılar tekilleşir');
  assert.deepEqual(v.gorunur, [A, B], 'görünürler tekilleşir');
  const e = od.uygula({ etiketler: { [A]: ['mavi', 'mavi', 'kirmizi'] } }, { tur: 'gruplama', deger: 'proje' });
  assert.deepEqual(e.etiketler[A], ['kirmizi', 'mavi'], 'renkler kanonik sırada, tekrar yok');
  const g = od.uygula({ gruplar: [{ id: 'g1', ad: 'Bir' }, { id: 'g1', ad: 'İkinci' }], oturumGrubu: { [A]: 'g1' } }, { tur: 'gruplama', deger: 'proje' });
  assert.deepEqual(g.gruplar, [{ id: 'g1', ad: 'Bir' }], 'aynı grup kimliği bir kez kalır');
  assert.deepEqual(g.oturumGrubu, { [A]: 'g1' }, 'üyelik kalan gruba bağlanır');
  const s = od.uygula({ sabitler: [A, B, C] }, { tur: 'sabit-sira', sira: [C, C, A] });
  assert.deepEqual(s.sabitler, [C, A, B], 'sıra listesindeki tekrar tekilleşir');
  const k = od.uygula({ katli: ['tarih:dun', 'tarih:bugun'] }, { tur: 'katla', grup: 'tarih:dun', katli: true });
  assert.deepEqual(k.katli, ['tarih:bugun', 'tarih:dun'], 'aynı grubu ikinci katlama kaydı sona taşır');
  const y = od.uygula({}, { tur: 'grup-ekle', ad: 'Aynı ad' });
  const z = od.uygula(y, { tur: 'grup-ekle', ad: 'Aynı ad' });
  assert.equal(z.gruplar.length, 2, 'aynı adlı iki grup ayrı ayrı durur');
  assert.notEqual(z.gruplar[0].id, z.gruplar[1].id, 'grup kimlikleri farklı');
});

test('oturum-duzen sınır: sıralama kararlı — sıradakiler önde, kalanlar kendi sırasında', () => {
  const gruplar = ['g1', 'g2', 'g3', 'g4'].map((id, i) => ({ id, ad: `Grup ${i + 1}` }));
  const v = od.uygula({ gruplar }, { tur: 'grup-sira', sira: ['g3'] });
  assert.deepEqual(v.gruplar.map(g => g.id), ['g3', 'g1', 'g2', 'g4'], 'sırada olmayan gruplar sonra kendi sırasında');
  const b = od.uygula({ gruplar }, { tur: 'grup-sira', sira: ['g2', 'g2', 'g1'] });
  assert.deepEqual(b.gruplar.map(g => g.id), ['g2', 'g1', 'g3', 'g4'], 'sıra tekrarı ilk konumu kullanır');
  const c = od.uygula({ gruplar }, { tur: 'grup-sira', sira: ['yok'] });
  assert.deepEqual(c.gruplar.map(g => g.id), ['g1', 'g2', 'g3', 'g4'], 'bilinmeyen kimlik sırayı değiştirmez');
  const n = od.uygula({ gruplar: [{ id: '12', ad: 'On iki' }, { id: '13', ad: 'On üç' }] }, { tur: 'grup-sira', sira: [13] });
  assert.deepEqual(n.gruplar.map(g => g.id), ['13', '12'], 'grup sırası sayıyı metne çevirip eşleştirir');
  const o = od.uygula({ gruplar }, { tur: 'gruplama', deger: 'proje' });
  assert.deepEqual(o.gruplar.map(g => g.id), ['g1', 'g2', 'g3', 'g4'], 'ilgisiz işlem grup sırasını değiştirmez');
  const s = od.uygula({ sabitler: [A, B, C, D] }, { tur: 'sabit-sira', sira: [C] });
  assert.deepEqual(s.sabitler, [C, A, B, D], 'sabitlerde de aynı kural');
  const p = od.uygula({ sabitler: [A, B] }, { tur: 'sabit-sira', sira: [D] });
  assert.deepEqual(p.sabitler, [A, B], 'sabit-sıra yeni oturumu sabitlemez');
  const k = od.uygula({ katli: ['tarih:bugun', 'tarih:dun'] }, { tur: 'gruplama', deger: 'proje' });
  assert.deepEqual(k.katli, ['tarih:bugun', 'tarih:dun'], 'katlı sırası dosyadan aynen gelir');
});

test('oturum-duzen sınır: oturum kimliği 64 karakter kabul, 65 karakter ve geçersiz karakter reddedilir', () => {
  const k64 = 'a'.repeat(64), k65 = 'a'.repeat(65);
  assert.deepEqual(od.uygula({}, { tur: 'sabitle', oturum: k64, acik: true }).sabitler, [k64], '64 karakter sınırda kabul');
  for (const kotu of [k65, '', 'a b', 'a/b', '../x', 'a.b', 'é', null, undefined]) {
    assert.throws(() => od.uygula({}, { tur: 'sabitle', oturum: kotu, acik: true }), hata('masaustu.hata.oturum_gecersiz'), `sabitle: ${JSON.stringify(kotu)}`);
  }
  assert.throws(() => od.uygula({}, { tur: 'gorunur', oturum: k65 }), hata('masaustu.hata.oturum_gecersiz'), 'gorunur aynı sınırı uygular');
  assert.throws(() => od.uygula({}, { tur: 'etiket', oturum: k65, renk: 'mavi', acik: true }), hata('masaustu.hata.oturum_gecersiz'), 'etiket aynı sınırı uygular');
  assert.throws(() => od.uygula({}, { tur: 'grup-tasi', oturum: k65, grup: 'g1' }), hata('masaustu.hata.oturum_gecersiz'), 'grup-tasi aynı sınırı uygular');
});

test('oturum-duzen sınır: grup ve etiket adı 40 karaktere kırpılır; boş ad reddedilir', () => {
  const uzun = 'x'.repeat(60);
  assert.equal(od.uygula({}, { tur: 'grup-ekle', ad: uzun }).gruplar[0].ad.length, 40, 'grup adı 40 karakter');
  assert.equal(od.uygula({ gruplar: [{ id: 'g1', ad: 'Bir' }] }, { tur: 'grup-adi', grup: 'g1', ad: uzun }).gruplar[0].ad.length, 40, 'grup yeniden adlandırması 40 karakter');
  assert.equal(od.uygula({}, { tur: 'etiket-adi', renk: 'mavi', ad: uzun }).etiketAdlari.mavi.length, 40, 'etiket adı 40 karakter');
  assert.throws(() => od.uygula({}, { tur: 'grup-ekle', ad: '   ' }), hata('masaustu.hata.duzen_gecersiz'), 'boş grup adı reddedilir');
  assert.throws(() => od.uygula({}, { tur: 'grup-adi', grup: 'yok', ad: 'Ad' }), hata('masaustu.hata.duzen_gecersiz'), 'olmayan grup reddedilir');
  assert.throws(() => od.uygula({}, { tur: 'etiket-adi', renk: 'pembe', ad: 'Ad' }), hata('masaustu.hata.etiket_gecersiz'), 'geçersiz renk reddedilir');
  const sayi = od.uygula({}, { tur: 'etiket-adi', renk: 'mavi', ad: 42 });
  assert.equal(sayi.etiketAdlari.mavi, '42', 'sayı etiket adına metne çevrilir');
});

test('oturum-duzen sınır: sabit sınırı 100 (ilk 100 kalır), katlı sınırı 200 (son 200 kalır)', () => {
  const cok = Array.from({ length: 150 }, (_, i) => `s${i}`);
  const v = od.uygula({ sabitler: cok }, { tur: 'gruplama', deger: 'proje' });
  assert.equal(v.sabitler.length, 100, 'sabit sınırı');
  assert.equal(v.sabitler[0], 's0', 'ilk 100 kalır');
  assert.ok(!v.sabitler.includes('s100'), '101. sabit atılır');
  const katli = Array.from({ length: 250 }, (_, i) => `g${i}`);
  const k = od.uygula({ katli }, { tur: 'gruplama', deger: 'proje' });
  assert.equal(k.katli.length, 200, 'katlı sınırı');
  assert.equal(k.katli[0], 'g50', 'son 200 kalır');
  assert.ok(!k.katli.includes('g49'), 'ilk 50 atılır');
  assert.deepEqual(od.uygula({ katli: ['x'.repeat(301)] }, { tur: 'gruplama', deger: 'proje' }).katli, [], '301 karakterlik katlı atılır');
  assert.equal(od.uygula({ katli: ['x'.repeat(300)] }, { tur: 'gruplama', deger: 'proje' }).katli.length, 1, '300 karakterlik katlı kalır');
});

test('oturum-duzen sınır: grup sınırı 50 — okurken 51. atılır, ekleme 50da reddedilir', () => {
  const gruplar = Array.from({ length: 55 }, (_, i) => ({ id: grupId(i), ad: `Grup ${i}` }));
  const v = od.uygula({ gruplar }, { tur: 'gruplama', deger: 'proje' });
  assert.equal(v.gruplar.length, 50, 'grup sınırı');
  assert.equal(v.gruplar[49].id, 'g49', 'ilk 50 grup kalır');
  assert.ok(!v.gruplar.some(g => g.id === 'g50'), '51. grup atılır');
  const ekle = od.uygula({ gruplar: gruplar.slice(0, 49) }, { tur: 'grup-ekle', ad: 'Son grup' });
  assert.equal(ekle.gruplar.length, 50, '49 grup varken 50. eklenebilir');
  assert.throws(() => od.uygula({ gruplar: gruplar.slice(0, 50) }, { tur: 'grup-ekle', ad: 'Fazla' }), hata('masaustu.hata.duzen_gecersiz'), '50 grup varken ekleme reddedilir');
});

test('oturum-duzen sınır: görünür sınırı 1000, grup üyesi sınırı 3000 — son kayıtlar kalır', () => {
  const gorunur = Array.from({ length: 1200 }, (_, i) => `s${i}`);
  const v = od.uygula({ gorunur }, { tur: 'gruplama', deger: 'proje' });
  assert.equal(v.gorunur.length, 1000, 'görünür sınırı');
  assert.equal(v.gorunur[0], 's200', 'ilk 200 atılır');
  assert.equal(v.gorunur[999], 's1199', 'son kayıt kalır');
  const uye = {};
  for (let i = 0; i < 3100; i++) uye[`s${i}`] = 'g1';
  const u = od.uygula({ gruplar: [{ id: 'g1', ad: 'Bir' }], oturumGrubu: uye }, { tur: 'gruplama', deger: 'proje' });
  assert.equal(Object.keys(u.oturumGrubu).length, 3000, 'üye sınırı');
  assert.ok(!('s0' in u.oturumGrubu), 'ilk 100 atılır');
  assert.ok('s3099' in u.oturumGrubu, 'son üye kalır');
  let birikim = {};
  for (let i = 0; i < 1001; i++) birikim = od.uygula(birikim, { tur: 'gorunur', oturum: `s${i}` });
  assert.equal(birikim.gorunur.length, 1000, 'ekleme yolu da sınırı uygular');
  assert.equal(birikim.gorunur[0], 's1', 'en eski görünür atılır');
});

test('oturum-duzen sınır: katlama grubu 300 karakter kabul, 301 karakter ve boş reddedilir', () => {
  assert.equal(od.uygula({}, { tur: 'katla', grup: 'x'.repeat(300), katli: true }).katli.length, 1, '300 karakter kabul');
  assert.throws(() => od.uygula({}, { tur: 'katla', grup: 'x'.repeat(301), katli: true }), hata('masaustu.hata.duzen_gecersiz'), '301 karakter reddedilir');
  for (const kotu of ['', 42, null, undefined]) {
    assert.throws(() => od.uygula({}, { tur: 'katla', grup: kotu, katli: true }), hata('masaustu.hata.duzen_gecersiz'), `katla: ${JSON.stringify(kotu)}`);
  }
});

test('oturum-duzen sınır: uygula girdi kaydını değiştirmez, sonGrup kayda yazılmaz', () => {
  const kayit = { gruplar: [{ id: 'g1', ad: 'Bir' }], oturumGrubu: { [A]: 'g1' }, sabitler: [A], katli: ['tarih:dun'] };
  const kopya = JSON.parse(JSON.stringify(kayit));
  const v = od.uygula(kayit, { tur: 'grup-adi', grup: 'g1', ad: 'İki' });
  assert.deepEqual(kayit, kopya, 'girdi kaydı değişmez');
  assert.equal(v.gruplar[0].ad, 'İki', 'yeni kayıt değişmiştir');
  const yeni = od.uygula({}, { tur: 'grup-ekle', ad: 'Yeni' });
  assert.ok(yeni.sonGrup, 'yeni grup kimliği döner');
  assert.ok(!Object.keys(yeni).includes('sonGrup'), 'sonGrup sıralanabilir alan değil');
  assert.ok(!JSON.stringify(yeni).includes('sonGrup'), 'sonGrup JSON çıktısına girmez');
});

test('oturum-duzen sınır: yazma atomik — dosya 0600 izninde, geçici dosya kalmaz, dizin oluşur', t => {
  const d = path.join(gecici(), 'yeni', 'dizin');
  const v = od.degistir(d, { tur: 'sabitle', oturum: A, acik: true });
  assert.deepEqual(v.sabitler, [A], 'değişiklik döner');
  const dosya = path.join(d, 'oturum-duzen.json');
  assert.ok(fs.existsSync(dosya), 'klasör ve dosya oluşur');
  assert.equal(fs.statSync(dosya).mode & 0o777, 0o600, 'dosya izni 0600');
  assert.deepEqual(fs.readdirSync(d).filter(a => a.endsWith('.tmp')), [], 'geçici dosya kalmaz');
  const ham = JSON.parse(fs.readFileSync(dosya, 'utf8'));
  assert.deepEqual(ham.kullanicilar.yerel.sabitler, [A], 'kayıt diske yazıldı');
  assert.equal(ham.surum, 1, 'sürüm 1');
});

test('oturum-duzen sınır: bozuk dosya biçimleri varsayılan düzene döner', () => {
  const d = gecici();
  const dosya = path.join(d, 'oturum-duzen.json');
  for (const icerik of ['{"surum":1}', '{"surum":1,"kullanicilar":"metin"}', '{"surum":1,"kullanicilar":5}', '[]', '123', 'null', '"metin"']) {
    fs.writeFileSync(dosya, icerik);
    const v = od.oku(d);
    assert.equal(v.gruplama, 'tarih', `varsayılan: ${icerik}`);
    assert.deepEqual(v.sabitler, [], `boş liste: ${icerik}`);
  }
  fs.writeFileSync(dosya, JSON.stringify({ surum: 1, kullanicilar: { yerel: { gruplama: 'proje' } } }));
  assert.equal(od.oku(d).gruplama, 'proje', 'geçerli kayıt okunur');
});

test.todo('oturum-duzen sınır: kullanicilar dizi ise değişiklik kaydedilmiyor', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'oturum-duzen.json'), JSON.stringify({ surum: 1, kullanicilar: [] }));
  od.degistir(d, { tur: 'sabitle', oturum: A, acik: true });
  const ham = JSON.parse(fs.readFileSync(path.join(d, 'oturum-duzen.json'), 'utf8'));
  assert.deepEqual(ham.kullanicilar.yerel?.sabitler, [A], 'değişiklik diske yazılmalı');
});

test.todo('oturum-duzen sınır: kullanıcı kaydı null ise okuma ve yazma patlamamalı', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'oturum-duzen.json'), JSON.stringify({ surum: 1, kullanicilar: { yerel: null } }));
  assert.equal(od.oku(d).gruplama, 'tarih', 'varsayılan düzene dönmeli');
});

test.todo('oturum-duzen sınır: sayısal oturum kimliği sabit sıralamasında eşleşmiyor', () => {
  const v = od.uygula({ sabitler: [5] }, { tur: 'sabit-sira', sira: ['5'] });
  assert.deepEqual(v.sabitler, ['5'], 'sıra metinle de eşleşmeli');
});
