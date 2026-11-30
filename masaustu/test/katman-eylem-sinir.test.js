require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Üst katman hızlı eylemleri (ana/katman-eylem.js) sınır testleri: null/undefined/yabancı tip girdiler, EN_FAZLA (12) ve
// EN_FAZLA_PROFIL (30) aşımı, PANO_UZUNLUK (20000) aşımı, Türkçe karakter, tekrarlı kimlik, boş ad/istem.
// Yalnız dışa açık fonksiyonlar sınanır; Electron kullanılmaz, ağ çağrısı yoktur.

const test = require('node:test');
const assert = require('node:assert/strict');
const eylem = require('../ana/katman-eylem');
const { t } = require('../ana/dil');

const ET = { baglam: 'Bağlam', pano: 'Pano' };
const BAGLAM = { uygulama: 'Safari', baslik: 'Haber' };
const ozel = (ad, istem, ek, tur) => ({ ad, istem, ...(ek !== undefined ? { ek } : {}), ...(tur !== undefined ? { tur } : {}) });

// --- eylemListesi ---
test('eylemListesi: liste yok/null/yabancı tip → varsayılanlar; boş dizi bilerek boş', () => {
  assert.equal(eylem.EN_FAZLA, 12);
  for (const girdi of [undefined, null, 'abc', 5, { ad: 'x' }]) {
    const l = eylem.eylemListesi(girdi, t);
    assert.deepEqual(l.map(x => x.id), ['ozetle', 'cevir', 'ne_yapmali', 'gorev'], String(girdi));
  }
  assert.deepEqual(eylem.eylemListesi([], t), [], 'boş liste bilerek boş bırakılmış');
});

test('eylemListesi: sözlük çeviricisi yoksa/yabancı tipse hata; yalnız özel eylemde çevirici gerekmez', () => {
  assert.throws(() => eylem.eylemListesi(undefined, undefined), TypeError);
  assert.throws(() => eylem.eylemListesi(undefined, 'metin'), TypeError);
  assert.equal(eylem.eylemListesi([ozel('a', 'b')], undefined).length, 1, 'özel eylemde sözlük aranmaz');
  assert.deepEqual(eylem.eylemListesi(undefined, () => ''), [], 'sözlük boş dönerse eylem kalmaz');
});

test('eylemListesi: geçersiz öğeler atılır (null, sayı, metin, dizi, boş ad/istem)', () => {
  const l = eylem.eylemListesi([null, 5, 'x', [], { ad: '   ', istem: 'x' }, { ad: 'a', istem: '   ' }, ozel('a', 'b')], t);
  assert.deepEqual(l.map(x => x.ad), ['a'], 'yalnız tam eylem kalır');
  assert.equal(l[0].id, 'ozel6', 'özel eylem kimliği kaynak sıradan gelir');
});

test('eylemListesi: EN_FAZLA (12) aşımı — fazlası kesilir, kesme süzme öncesi yapılır', () => {
  const cok = Array.from({ length: 20 }, (_, i) => ozel(`a${i}`, 'x'));
  assert.equal(eylem.eylemListesi(cok, t).length, eylem.EN_FAZLA);
  const kotuOnde = [...Array.from({ length: eylem.EN_FAZLA }, () => ({ kotu: 1 })), ozel('gecerli', 'x')];
  assert.deepEqual(eylem.eylemListesi(kotuOnde, t), [], 'geçersizler kotu sayılır, sonraki geçerli eylem düşer');
});

test('eylemListesi: bilinen anahtar sözlükten ad/istem alır; özel ad/istem üstü yazılır', () => {
  const [b] = eylem.eylemListesi([{ anahtar: 'ozetle' }], t);
  assert.equal(b.id, 'ozetle');
  assert.equal(b.ad, t('masaustu.katman.eylem.ozetle.ad'));
  assert.equal(b.istem, t('masaustu.katman.eylem.ozetle.istem'));
  assert.equal(b.ek, 'pano');
  assert.equal(b.tur, 'sohbet');
  const [o] = eylem.eylemListesi([{ anahtar: 'ozetle', ad: 'Kısa özet', istem: 'Özel istem' }], t);
  assert.deepEqual([o.id, o.ad, o.istem], ['ozetle', 'Kısa özet', 'Özel istem']);
  const [b2] = eylem.eylemListesi([{ anahtar: 'ozetle', ad: '   ' }], t);
  assert.equal(b2.ad, t('masaustu.katman.eylem.ozetle.ad'), 'boş ad sözlüğe düşer');
  const [u] = eylem.eylemListesi([{ anahtar: 'bilinmeyen_anahtar', ad: 'a', istem: 'b' }], t);
  assert.equal(u.id, 'ozel0', 'bilinmeyen anahtar kimliği etkilemez');
});

test('eylemListesi: ek/tür geçersizse bilinen eylemin değerine, özel eylemde null/sohbete düşer', () => {
  const [b] = eylem.eylemListesi([{ anahtar: 'ozetle', ek: 'xx', tur: 'yy' }], t);
  assert.deepEqual([b.ek, b.tur], ['pano', 'sohbet']);
  const [o] = eylem.eylemListesi([ozel('a', 'b', 'xx', 'yy')], t);
  assert.deepEqual([o.ek, o.tur], [null, 'sohbet']);
  const [g] = eylem.eylemListesi([ozel('a', 'b', 'ekran', 'gorev')], t);
  assert.deepEqual([g.ek, g.tur], ['ekran', 'gorev']);
});

test('eylemListesi: ad 60, istem 2000 karaktere kırpılır; Türkçe karakterler bozulmaz', () => {
  const [k] = eylem.eylemListesi([ozel('a'.repeat(100), 'i'.repeat(3000))], t);
  assert.equal(k.ad.length, 60);
  assert.equal(k.istem.length, 2000);
  const [tr] = eylem.eylemListesi([ozel('Çğüöşİ ĞÜ', 'Işık')], t);
  assert.deepEqual([tr.ad, tr.istem], ['Çğüöşİ ĞÜ', 'Işık'], 'Türkçe harfler aynen kalır');
});

test('eylemListesi: tekrarlı bilinen anahtar aynı kimliği verir (ikinci eylem erişilemez)', () => {
  const l = eylem.eylemListesi([{ anahtar: 'ozetle' }, { anahtar: 'ozetle', ad: 'İkinci' }], t);
  assert.equal(l.length, 2);
  assert.equal(l[0].id, l[1].id, 'kimlikler çakışır');
  assert.equal(l[1].ad, 'İkinci');
});

test.todo('eylemListesi: tekrarlı bilinen anahtar ayrı kimlik almalı (ikinci eylem tetiklenebilmeli)', () => {
  const l = eylem.eylemListesi([{ anahtar: 'ozetle' }, { anahtar: 'ozetle', ad: 'İkinci' }], t);
  assert.notEqual(l[0].id, l[1].id, 'kimlikler çakışıyor: sohbet katmanı kimlikle bulur, ikinci eylem açılmaz');
});

// --- eylemleriTemizle ---
test('eylemleriTemizle: liste değilse null (null, metin, sayı, nesne)', () => {
  for (const girdi of [null, undefined, 'x', 5, {}, true]) assert.equal(eylem.eylemleriTemizle(girdi), null, String(girdi));
});

test('eylemleriTemizle: yalnız ad ya da yalnız istem yetmez; bilinen anahtar korunur, yabancı anahtar düşer', () => {
  assert.deepEqual(eylem.eylemleriTemizle([{ ad: 'a' }, { istem: 'b' }]), []);
  assert.deepEqual(eylem.eylemleriTemizle([{ anahtar: 'ozetle' }]), [{ anahtar: 'ozetle' }], 'bilinen anahtar tek başına yeter');
  assert.deepEqual(eylem.eylemleriTemizle([{ anahtar: 'bilinmeyen_anahtar', ad: 'a', istem: 'b' }]), [{ ad: 'a', istem: 'b' }]);
  assert.deepEqual(eylem.eylemleriTemizle([ozel('  a  ', ' b ')]), [{ ad: 'a', istem: 'b' }], 'baştaki/sondaki boşluklar temizlenir');
});

test('eylemleriTemizle: EN_FAZLA (12) aşımı ve ad 60 / istem 2000 kırpma', () => {
  const cok = Array.from({ length: 20 }, (_, i) => ozel(`a${i}`, 'x'));
  assert.equal(eylem.eylemleriTemizle(cok).length, eylem.EN_FAZLA);
  const [k] = eylem.eylemleriTemizle([ozel('a'.repeat(100), 'i'.repeat(3000))]);
  assert.equal(k.ad.length, 60);
  assert.equal(k.istem.length, 2000);
});

test('eylemleriTemizle: geçersiz ek/tür ve fazlalık alanlar atılır', () => {
  assert.deepEqual(eylem.eylemleriTemizle([{ ad: 'a', istem: 'b', ek: 'xx', tur: 'yy', kotu: 1 }]), [{ ad: 'a', istem: 'b' }]);
  assert.deepEqual(eylem.eylemleriTemizle([ozel('a', 'b', 'pano', 'gorev')]), [{ ad: 'a', istem: 'b', ek: 'pano', tur: 'gorev' }]);
  assert.deepEqual(eylem.eylemleriTemizle([null, 5, 'x', [1, 2]]), []);
});

// --- profilleriTemizle / profillerCoz ---
test('profilleriTemizle: nesne değilse null; boş nesne boş profil haritası', () => {
  for (const girdi of [null, undefined, 'x', 5, [1, 2], []]) assert.equal(eylem.profilleriTemizle(girdi), null, String(girdi));
  assert.deepEqual(eylem.profilleriTemizle({}), {});
});

test('profilleriTemizle: bozuk kayıtlar yok sayılır; bilerek boş liste korunur', () => {
  const p = eylem.profilleriTemizle({
    '  ': [{ ad: 'a', istem: 'b' }],
    DiziDegil: 'metin',
    BozukOgeler: [{ kotu: 1 }],
    YalnizAd: [{ ad: 'a' }],
    Bos: [],
    Gecerli: [{ ad: 'a', istem: 'b' }],
  });
  assert.deepEqual(p, { Bos: [], Gecerli: [{ ad: 'a', istem: 'b' }] }, 'yalnız geçerli kayıt ve bilerek boş liste kalır');
});

test('profilleriTemizle: EN_FAZLA_PROFIL (30) aşımı — 31. profil düşer', () => {
  assert.equal(eylem.EN_FAZLA_PROFIL, 30);
  const cok = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`P${i}`, [ozel('a', 'b')]]));
  const p = eylem.profilleriTemizle(cok);
  assert.equal(Object.keys(p).length, eylem.EN_FAZLA_PROFIL);
  assert.ok(!Object.keys(p).includes('P30'), '31. profil eklenmez');
});

test('profilleriTemizle: tekrarlı (normalleştirilmiş) profil adında sonuncu kalır', () => {
  const p = eylem.profilleriTemizle({ Notes: [ozel('a', 'b')], notes: [ozel('c', 'd')] });
  assert.deepEqual(p, { notes: [ozel('c', 'd')] }, 'aynı ada ikinci kayıt birincinin yerini alır');
  const farkli = eylem.profilleriTemizle({ Notes: [ozel('a', 'b')], 'no tes': [ozel('c', 'd')] });
  assert.deepEqual(Object.keys(farkli), ['Notes', 'no tes'], 'farklı adlar ikisi de kalır');
});

test('profilleriTemizle: profil adı 80 karaktere kırpılır; Türkçe karakterler korunur', () => {
  const p = eylem.profilleriTemizle({ ['N'.repeat(100)]: [ozel('a', 'b')], 'ŞİRKET   Ltd': [ozel('c', 'd')] });
  assert.equal(Object.keys(p).filter(k => k.startsWith('N')).length, 1);
  assert.equal(Object.keys(p).find(k => k.startsWith('N')).length, 80);
  assert.ok(Object.keys(p).includes('ŞİRKET   Ltd'), 'Türkçe harfler ve iç boşluk korunur');
});

test('profillerCoz: tanımsız/geçersiz ayarda varsayılan profiller; boş nesne boş kalır', () => {
  for (const girdi of [undefined, null, 'bozuk', 5, [1, 2]]) {
    assert.equal(eylem.profillerCoz(girdi), eylem.VARSAYILAN_PROFILLER, String(girdi));
  }
  assert.deepEqual(eylem.profillerCoz({}), {}, 'boş profil haritası varsayılana dönmüyor');
  assert.deepEqual(Object.keys(eylem.profillerCoz({ A: [ozel('a', 'b')] })), ['A']);
});

// --- profilSec ---
test('profilSec: nesne biçimi ve ayrık argüman biçimi aynı sonucu verir', () => {
  const nesne = eylem.profilSec({ uygulama: 'Safari' }, t);
  assert.equal(nesne.profil, 'Safari');
  assert.equal(nesne.eylemler[0].id, 'tarayici_ozetle');
  const ayrik = eylem.profilSec('Safari', undefined, undefined, t);
  assert.equal(ayrik.profil, 'Safari');
  assert.deepEqual(ayrik.eylemler.map(x => x.id), nesne.eylemler.map(x => x.id));
  const profilli = eylem.profilSec('Notlar', { Notlar: [ozel('a', 'b')] }, undefined, t);
  assert.equal(profilli.profil, 'Notlar');
  assert.deepEqual(profilli.eylemler.map(x => x.ad), ['a']);
});

test('profilSec: uygulama adı büyük/küçük harf ve Türkçe I/İ/ı duyarsız eşleşir', () => {
  assert.equal(eylem.profilSec({ uygulama: '  sAfArI  ' }, t).profil, 'Safari', 'boşluklar atılır');
  assert.equal(eylem.profilSec({ uygulama: 'İSTANBUL', profiller: { istanbul: [ozel('a', 'b')] } }, t).profil, 'istanbul');
  assert.equal(eylem.profilSec({ uygulama: 'Fındır', profiller: { FINDIR: [ozel('a', 'b')] } }, t).profil, 'FINDIR');
  assert.equal(eylem.profilSec({ uygulama: 'no tes', profiller: { Notes: [ozel('a', 'b')] } }, t).profil, null, 'farklı ad eşleşmez');
});

test('profilSec: uygulama adı boş/eksik/yabancı tip → genel liste', () => {
  for (const uygulama of ['', '   ', undefined, null, 5, {}]) {
    const s = eylem.profilSec({ uygulama }, t);
    assert.equal(s.profil, null, String(uygulama));
    assert.deepEqual(s.eylemler.map(x => x.id), ['ozetle', 'cevir', 'ne_yapmali', 'gorev'], String(uygulama));
  }
});

test('profilSec: profil ayarı bozuksa varsayılan profiller; boş profil haritası genel listeye düşer', () => {
  assert.equal(eylem.profilSec({ uygulama: 'Safari', profiller: 'bozuk' }, t).profil, 'Safari', 'bozuk ayarda varsayılanlar');
  const bos = eylem.profilSec({ uygulama: 'Safari', profiller: {} }, t);
  assert.equal(bos.profil, null);
  assert.deepEqual(bos.eylemler.map(x => x.id), ['ozetle', 'cevir', 'ne_yapmali', 'gorev']);
  const ozelGenel = eylem.profilSec({ uygulama: 'Safari', profiller: {}, eylemler: [ozel('Özel', 'ist')] }, t);
  assert.deepEqual(ozelGenel.eylemler.map(x => x.ad), ['Özel']);
});

test('profilSec: sözlük çeviricisi yoksa hata', () => {
  assert.throws(() => eylem.profilSec({ uygulama: 'Safari' }, undefined), TypeError);
  assert.throws(() => eylem.profilSec('Safari', undefined, undefined, undefined), TypeError);
});

test.todo('profilSec: nesne olmayan ilk argümanda (null) çevirici karıştırılmamalı, genel listeye düşmeli', () => {
  const s = eylem.profilSec(null, t);
  assert.equal(s.profil, null, 'null uygulama adı çevirici sanılıp hata veriyor');
});

// --- mesajKur ---
test('mesajKur: bağlam kapalıyken eklenmez; açıkken eklenir; etiket yoksa varsayılanlar', () => {
  assert.equal(eylem.mesajKur({ metin: 'merhaba', baglam: BAGLAM, baglamAcik: false, etiketler: ET }), 'merhaba');
  assert.equal(eylem.mesajKur({ metin: 'merhaba', baglam: BAGLAM, baglamAcik: true, etiketler: ET }), '[Bağlam: Safari — Haber]\n\nmerhaba');
  assert.equal(eylem.mesajKur({ metin: 'merhaba', baglam: BAGLAM, baglamAcik: true }), '[Context: Safari — Haber]\n\nmerhaba');
  assert.equal(eylem.mesajKur({ metin: 'merhaba', baglamAcik: true }), 'merhaba', 'bağlam yoksa satır yok');
  assert.equal(eylem.mesajKur({ metin: 'x', baglam: { uygulama: 'Şirket', baslik: 'İş' }, baglamAcik: true, etiketler: ET }), '[Bağlam: Şirket — İş]\n\nx');
});

test('mesajKur: pano PANO_UZUNLUK (20000) sınırında kesilir; boş/bozuk pano atlanır', () => {
  assert.equal(eylem.PANO_UZUNLUK, 20000);
  const uzun = eylem.mesajKur({ panolar: ['p'.repeat(25000)] });
  assert.ok(uzun.includes('p'.repeat(20000)), 'sınıra kadar pano gelir');
  assert.ok(!uzun.includes('p'.repeat(20001)), 'fazlası kesilir');
  assert.equal(eylem.mesajKur({ panolar: ['bir', '   ', 'iki'] }), 'Pano:\n"""\nbir\n"""\n\nPano:\n"""\niki\n"""');
  assert.equal(eylem.mesajKur({ panolar: [5, null, 'x'] }), 'Pano:\n"""\nx\n"""', 'metin olmayan pano atlanır');
  assert.equal(eylem.mesajKur({ panolar: ['x'], etiketler: { pano: 'Yapıştır' } }), 'Yapıştır:\n"""\nx\n"""');
});

test('mesajKur: metin boş/undefined/yabancı tip sınırları', () => {
  assert.equal(eylem.mesajKur({}), '');
  assert.equal(eylem.mesajKur({ metin: undefined }), '');
  assert.equal(eylem.mesajKur({ metin: '   ' }), '');
  assert.equal(eylem.mesajKur({ metin: 5 }), '5', 'sayı metne çevrilir');
  assert.equal(eylem.mesajKur({ metin: '  x  ' }), 'x', 'kenar boşlukları temizlenir');
});

test('mesajKur: parametresiz/null çağrı hata verir', () => {
  assert.throws(() => eylem.mesajKur(), TypeError);
  assert.throws(() => eylem.mesajKur(null), TypeError);
});

test.todo('mesajKur: metin null ise mesaja "null" yazılmamalı', () => {
  assert.equal(eylem.mesajKur({ metin: null }), '', 'null metni şimdi "null" olarak gönderiliyor');
});

test.todo('mesajKur: panolar dizi değilse yok sayılmalı (her karakter ayrı pano bloğu olmamalı)', () => {
  assert.equal(eylem.mesajKur({ panolar: 'abc' }), '', 'dizi olmayan pano listesi şimdi karakter başına blok üretiyor');
});

// --- istemKur ---
test('istemKur: ek isteyen eylem ek yoksa eksik; ek istemeyen eylem eksik olmaz', () => {
  const panoEylem = { ek: 'pano', tur: 'sohbet', istem: 'istemi' };
  const ekranEylem = { ek: 'ekran', tur: 'sohbet', istem: 'istemi' };
  const eylemsiz = { ek: null, tur: 'gorev', istem: 'istemi' };
  const bos = eylem.istemKur({ eylem: panoEylem, baglam: null, baglamAcik: false, ogeler: [], etiketler: ET });
  assert.equal(bos.eksik, true);
  assert.equal(bos.metin, 'istemi', 'eksik olsa da boş mesaj gitmez');
  assert.equal(eylem.istemKur({ eylem: ekranEylem, ogeler: [], etiketler: ET }).eksik, true);
  const serbest = eylem.istemKur({ eylem: eylemsiz, ogeler: [], etiketler: ET });
  assert.equal(serbest.eksik, false, 'ek istemeyen eylem kendi başına gider');
  assert.equal(serbest.tur, 'gorev');
});

test('istemKur: görsel ekle metin sayılmaz; eksiklik yalnız ek sayısına bakar', () => {
  const panoEylem = { ek: 'pano', tur: 'sohbet', istem: 'istemi' };
  const r = eylem.istemKur({ eylem: panoEylem, ogeler: [{ tur: 'gorsel' }], etiketler: ET });
  assert.equal(r.eksik, false, 'herhangi bir ek varsa eksik sayılmaz');
  assert.ok(!r.metin.includes('Pano:'), 'görsel metin olarak eklenmez');
  const m = eylem.istemKur({ eylem: panoEylem, ogeler: [{ tur: 'metin' }], etiketler: ET });
  assert.ok(!m.metin.includes('Pano:'), 'metni olmayan pano bloğu eklenmez');
});

test('istemKur: pano uzunluğu sınırı eylem içinden de geçerli', () => {
  const r = eylem.istemKur({ eylem: { ek: 'pano', tur: 'sohbet', istem: 'i' }, ogeler: [{ tur: 'metin', metin: 'p'.repeat(25000) }], etiketler: ET });
  assert.ok(r.metin.includes('p'.repeat(20000)));
  assert.ok(!r.metin.includes('p'.repeat(20001)));
});

test('istemKur: eylem/öğeler null ya da yabancı tip → hata', () => {
  assert.throws(() => eylem.istemKur({ eylem: null, ogeler: [] }), TypeError);
  assert.throws(() => eylem.istemKur({ eylem: { ek: null, tur: 'sohbet', istem: 'i' }, ogeler: null }), TypeError);
  assert.throws(() => eylem.istemKur({ eylem: { ek: null, tur: 'sohbet', istem: 'i' }, ogeler: 'ab' }), TypeError);
});
