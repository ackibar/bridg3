// maske.js sınır testleri: metin/nesne türleri, sır benzeri anahtar adları, çok uzun metin,
// Türkçe karakterler, POSIX ve Windows gizli dosya yolları. Ağ yok; modül saf.
const test = require('node:test');
const assert = require('node:assert/strict');
const { maskele, maskeleMetin, gizliDosyaMi } = require('./maske');

const GIZLI = '«gizli»';
const DEGER = 'CokGizliDeger123';
const ANAHTARLAR = [
  'password', 'passwd', 'parola', 'şifre', 'sifre', 'secret', 'token',
  'api_key', 'api-key', 'apikey', 'access_key', 'anahtar', 'private_key', 'client_secret',
];

test('maskeleMetin: metin dışı girdiler TypeError', () => {
  for (const v of [null, undefined, 0, 42, NaN, [], {}, true]) {
    assert.throws(() => maskeleMetin(v), TypeError, String(v));
  }
});

test('maskeleMetin: sırsız metin ve boş metin aynen kalır', () => {
  for (const s of ['', 'merhaba', 'bir iki üç', 'sk-kisa', 'token=abc1234']) {
    assert.equal(maskeleMetin(s), s);
  }
});

test('maskeleMetin: ad=değer ve ad: değer biçimleri; ad korunur', () => {
  for (const ad of ANAHTARLAR) {
    assert.equal(maskeleMetin(`${ad}=${DEGER}`), `${ad}=${GIZLI}`, ad);
    assert.equal(maskeleMetin(`${ad}: ${DEGER}`), `${ad}: ${GIZLI}`, ad);
  }
  assert.equal(maskeleMetin(`{"token": "${DEGER}"}`), `{"token": "${GIZLI}"}`);
});

test('maskeleMetin: ayraçsız veya 8 karakterden kısa değer maskelenmez', () => {
  assert.equal(maskeleMetin(`parola ${DEGER}`), `parola ${DEGER}`);
  assert.equal(maskeleMetin(`tokenizer ${DEGER}`), `tokenizer ${DEGER}`);
  assert.equal(maskeleMetin('token=abcdefg'), 'token=abcdefg');
  assert.equal(maskeleMetin('token=abcdefgh'), `token=${GIZLI}`);
  assert.equal(maskeleMetin(`token = ${DEGER}`), `token = ${GIZLI}`);
});

test('maskeleMetin: Bearer belirteci (16 karakter sınırı)', () => {
  assert.equal(maskeleMetin('Bearer abcdefghijklmnop'), 'Bearer «gizli»');
  assert.equal(maskeleMetin('bearer ABCDEFGHIJKLMNOP'), 'bearer «gizli»');
  assert.equal(maskeleMetin('Bearer kisa'), 'Bearer kisa');
});

test('maskeleMetin: bilinen sır kalıpları', () => {
  const ornekler = [
    'sk-ant-' + 'A'.repeat(24),
    'ghp_' + 'a'.repeat(36),
    'AKIA' + 'ABCDEFGHIJKLMNOP',
    'AIza' + 'a'.repeat(35),
    'sk_live_' + 'a'.repeat(20),
    'xoxb-' + 'a'.repeat(12),
    'npm_' + 'a'.repeat(24),
    'eyJ' + 'a'.repeat(10) + '.eyJ' + 'b'.repeat(10) + '.' + 'c'.repeat(10),
  ];
  for (const s of ornekler) assert.equal(maskeleMetin(s), GIZLI, s.slice(0, 12));
  const ozel = '-----BEGIN RSA PRIVATE KEY-----\nMIIEabc\n-----END RSA PRIVATE KEY-----';
  assert.equal(maskeleMetin(ozel), GIZLI);
});

test('maskeleMetin: Türkçe karakterler korunur, anahtar adı büyük/küçük harf duyarsız', () => {
  assert.equal(maskeleMetin('Şifre: ÇokGizliŞifre1 — ğüşıöç'), 'Şifre: «gizli» — ğüşıöç');
  assert.equal(maskeleMetin('parola=ÇokGizliŞifre1'), 'parola=«gizli»');
});

test('maskeleMetin: çok uzun metin ve sırın sonda olması', () => {
  const uzun = 'ğ'.repeat(200000) + ' token=' + DEGER + ' son';
  const m = maskeleMetin(uzun);
  assert.ok(!m.includes(DEGER));
  assert.ok(m.includes('token=«gizli»'));
  assert.ok(m.startsWith('ğ'.repeat(1000)) && m.endsWith(' son'));
  assert.equal(m.length, uzun.length - DEGER.length + GIZLI.length);
  const temiz = 'ğüşıöç'.repeat(50000);
  assert.equal(maskeleMetin(temiz), temiz);
});

test('maskeleMetin: ikinci kez uygulamak çıktıyı değiştirmez', () => {
  const bir = maskeleMetin('sk-ant-' + 'A'.repeat(24));
  assert.equal(bir, GIZLI);
  assert.equal(maskeleMetin(bir), bir);
});

test('maskele: metin dışı değerler aynen döner', () => {
  assert.equal(maskele(null), null);
  assert.equal(maskele(undefined), undefined);
  assert.equal(maskele(0), 0);
  assert.equal(maskele(42), 42);
  assert.equal(maskele(true), true);
  assert.equal(maskele(false), false);
  assert.equal(maskele(Infinity), Infinity);
  assert.ok(Number.isNaN(maskele(NaN)));
});

test('maskele: 7/8 karakter sınırı ve metin maskesi', () => {
  assert.equal(maskele('1234567'), '1234567');
  assert.equal(maskele('12345678'), '12345678');
  assert.equal(maskele(`token=${DEGER}`), `token=${GIZLI}`);
  assert.equal(maskele('token=abc'), 'token=abc');
});

test('maskele: diziler (iç içe, metin dışı öğeler)', () => {
  const girdi = ['token=' + DEGER, 7, null, ['secret=' + DEGER], true, undefined];
  const beklenen = ['token=«gizli»', 7, null, ['secret=«gizli»'], true, undefined];
  assert.deepEqual(maskele(girdi), beklenen);
  assert.deepEqual(maskele([]), []);
});

test('maskele: iç içe nesne; anahtar adları/sayılar değişmez, girdi bozulmaz', () => {
  const girdi = {
    token: 'token=' + DEGER,
    sayi: 42,
    bos: null,
    tanimsiz: undefined,
    dizi: ['parola: ' + DEGER, 7, null],
    ic: { sifre: 'şifre=ÇokGizliŞifre1', derin: { anahtar: 'anahtar=' + DEGER } },
  };
  const beklenen = {
    token: 'token=«gizli»',
    sayi: 42,
    bos: null,
    tanimsiz: undefined,
    dizi: ['parola: «gizli»', 7, null],
    ic: { sifre: 'şifre=«gizli»', derin: { anahtar: 'anahtar=«gizli»' } },
  };
  assert.deepEqual(maskele(girdi), beklenen);
  assert.equal(girdi.token, `token=${DEGER}`);
  assert.deepEqual(Object.keys(maskele(girdi)), Object.keys(girdi));
  assert.deepEqual(maskele({}), {});
});

test('maskele: sorular anahtarı cevap eşleşmesi için dokunulmadan bırakılır', () => {
  const sorular = [{ soru: 'token=' + DEGER }];
  const girdi = { sorular, diger: 'token=' + DEGER, ic: { sorular: 'token=' + DEGER } };
  const m = maskele(girdi);
  assert.strictEqual(m.sorular, sorular);
  assert.strictEqual(m.ic.sorular, girdi.ic.sorular);
  assert.equal(m.diger, 'token=«gizli»');
});

test('maskele: büyük metin iç içe nesnede maskelenir', () => {
  const uzun = 'x'.repeat(100000) + ' token=' + DEGER;
  const m = maskele({ metin: uzun });
  assert.ok(!m.metin.includes(DEGER));
  assert.ok(m.metin.endsWith('token=«gizli»'));
});

test('gizliDosyaMi: null/undefined/sayı/boolean güvenli', () => {
  for (const v of [null, undefined, 0, 1, 42, NaN, true, false]) {
    assert.equal(gizliDosyaMi(v), false, String(v));
  }
  assert.equal(gizliDosyaMi(''), false);
});

test('gizliDosyaMi: dizi ve iç içe nesne tür karışıklığı', () => {
  assert.equal(gizliDosyaMi([]), false);
  assert.equal(gizliDosyaMi(['.env']), true, 'tek öğeli dizi metne dönüşüyor');
  assert.equal(gizliDosyaMi(['.env', 'x']), false);
  assert.equal(gizliDosyaMi(['a', 'id_rsa']), false);
  assert.equal(gizliDosyaMi({}), false);
  assert.equal(gizliDosyaMi({ yol: '.env' }), false);
  assert.equal(gizliDosyaMi({ ic: { yol: 'id_rsa' } }), false);
});

test('gizliDosyaMi: POSIX gizli dosya yolları', () => {
  const gizli = [
    '.env', '.env.local', '.env.production', '/Users/kullanici/proje/.env', 'proje/.env.test',
    '.npmrc', '/home/yerel/.netrc', '.pypirc', '.dev.vars',
    'id_rsa', '.ssh/id_rsa', '/home/yerel/.ssh/id_ed25519', 'id_rsa2',
    'credentials', 'credentials.json', 'secrets.json', 'secret.yml', 'secrets.yaml', 'secret.toml',
    'ayar.json', '/x/AYAR.JSON', 'server.pem', 'a.key', 'b.p12', 'c.pfx', 'd.keystore',
    'x/.env.bak', '/Users/kullanici/Özel Belgeler/.env', 'şifreler/ayar.json',
  ];
  for (const y of gizli) assert.equal(gizliDosyaMi(y), true, y);
  const acik = [
    'index.js', 'notlar.md', 'env.txt', 'my.env', '.envelope', 'id_rsa.pub',
    'secrets.txt', 'credential.json', 'ayarlar.json', 'config.json', 'xid_rsa',
    'şifreler/notlar.txt',
  ];
  for (const y of acik) assert.equal(gizliDosyaMi(y), false, y);
});

test('gizliDosyaMi: Windows yolu (ileri eğik çizgi) tanınır', () => {
  assert.equal(gizliDosyaMi('C:/x/.ssh/id_rsa'), true);
  assert.equal(gizliDosyaMi('C:/x/ayar.json'), true);
  assert.equal(gizliDosyaMi('C:/x/.env'), true);
  assert.equal(gizliDosyaMi('C:/x/notlar.md'), false);
});

// Düzeltildi: GIZLI_DOSYA artık "/" ve "\" ayırıcılarını tanır.
test('gizliDosyaMi: ters bölü Windows yolu (C:\\x\\.ssh\\id_rsa, C:\\x\\ayar.json, C:\\x\\.env) tanınmalı', () => {
  assert.equal(gizliDosyaMi('C:\\x\\.ssh\\id_rsa'), true);
  assert.equal(gizliDosyaMi('C:\\x\\ayar.json'), true);
  assert.equal(gizliDosyaMi('C:\\x\\.env'), true);
  assert.equal(gizliDosyaMi('C:\\x\\notlar.md'), false);
});

// Düzeltildi: /i bayrağı "İ" (U+0130) harfini "i" saymaz; ATAMA şifre adında [iİ] kullanır.
test('maskeleMetin: ŞİFRE/PAROLA gibi büyük Türkçe harfli anahtar adları maskelenmeli', () => {
  assert.equal(maskeleMetin('ŞİFRE=' + DEGER), 'ŞİFRE=' + GIZLI);
  assert.equal(maskeleMetin('PAROLA: ' + DEGER), 'PAROLA: ' + GIZLI);
});

// Düzeltildi: tırnaklı değer boşluk içerebilir (boşluklu parola cümlesi maskelenir).
test('maskeleMetin: boşluk içeren parola değeri (password="çok gizli parola") maskelenmeli', () => {
  assert.equal(maskeleMetin('password="çok gizli parola" son'), 'password="' + GIZLI + '" son');
  assert.equal(maskeleMetin("parola: 'çok gizli parola'"), "parola: '" + GIZLI + "'");
});
