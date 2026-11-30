// Masaüstünden terminal, makine tarafı: node --test yerel/terminal-masaustu.test.js
// Bridg3 masaüstünün imzası (Windows Hello RSA anahtarı → 10 dakikalık oturum anahtarı → niyet) Mac'te
// yerel/imza.js ile doğrulanır. İmzalayan gerçek masaüstü modülüdür (masaustu/ana/uzak-terminal.js); Hello
// yerine Node'da üretilen RSA anahtarı kullanılır. Telefon niyetleri değişmeden geçer.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const imza = require('./imza');
const terminal = require('./terminal');
const denetim = require('./denetim');
const { UzakTerminal } = require('../masaustu/ana/uzak-terminal');

const MASAUSTU = 'd1e2f3a4b5c6d7e8', TELEFON = 'a1b2c3d4e5f60718';
const tel = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const TEL_ACIK = tel.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const rsa = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const HELLO = rsa();
const HELLO_ACIK = HELLO.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const rsaImzala = (anahtar, veri) => crypto.sign('sha256', veri, { key: anahtar, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('base64url');

// Windows Hello yerine: aynı arabirim (masaustu/ana/hello.js), anahtar bellekte.
function sahteHello(ozel = HELLO.privateKey, acik = HELLO_ACIK) {
  return { imzaSayisi: 0, destek: async () => ({ durum: 'var', acik }), olustur: async () => acik, async imzala(veri) { this.imzaSayisi++; return { imza: rsaImzala(ozel, veri), acik }; } };
}

function masaustu({ simdi = () => Date.now(), hello = sahteHello() } = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'masaustu-test-'));
  const dosya = path.join(dizin, 'uzak-terminal.json');
  fs.writeFileSync(dosya, JSON.stringify({ id: MASAUSTU, ad: 'Win masaüstü', acik: HELLO_ACIK, belirtec: 'x' }));
  return new UzakTerminal({ dosya, gecmisDosyasi: path.join(dizin, 'gecmis.json'), hello, imza, simdi, ag: {}, sifre: { var: () => true, sifrele: m => m, coz: m => m } });
}

function makine() {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'masaustu-mac-'));
  imza.guvenEkle(dizin, TELEFON, 'Telefon', TEL_ACIK);
  imza.guvenEkle(dizin, MASAUSTU, 'Win masaüstü', HELLO_ACIK, 'yerel', { tur: 'masaustu' });
  return { dizin, ayar: { cihaz: 'Mac', terminal_telefon: true } };
}

// Sunucunun makineye teslim ettiği biçim: { id, niyet (kanonik metin), imza }.
const teslim = ({ niyet, imza: i }) => ({ id: niyet.id, niyet: imza.kanonik(niyet), imza: i });
const alanlar = (ek = {}) => ({ tur: 'terminal', cihaz: 'Mac', komut: 'echo merhaba', cwd: '', sure: 60000, ...ek });
// Niyeti oturum anahtarıyla yeniden imzalar (belgeyi değiştiren saldırgan bunu yapabilir; Hello imzasını yapamaz).
function yenidenImzala(m, niyet) {
  return { niyet, imza: crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(niyet)}`), { key: m.oturum.ozel, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
}

test('masaüstü: Hello oturumundan imzalı niyet Mac\'te doğrulanır; alanlar niyetten gelir', async () => {
  const m = masaustu(), { dizin, ayar } = makine();
  await m.kilidiAc();
  assert.equal(m.hello.imzaSayisi, 1);
  const i1 = m.niyetImzala(alanlar({ komut: 'ls -la', cwd: '~/proje', sure: 300000 }));
  const i2 = m.niyetImzala(alanlar());
  assert.equal(m.hello.imzaSayisi, 1, '10 dakika içinde her komut için Hello sorulmaz');
  const n = terminal.niyetDogrula(dizin, ayar, teslim(i1));
  assert.equal(n.komut, 'ls -la');
  assert.equal(n.telefon, MASAUSTU);
  assert.ok(n.oturum.bitis - n.oturum.bas <= 10 * 60 * 1000);
  assert.ok(terminal.niyetDogrula(dizin, ayar, teslim(i2)));
});

test('masaüstü: değiştirilmiş komut, oturumsuz niyet, oturum belgesinde oynama reddedilir', async () => {
  const m = masaustu(), { dizin, ayar } = makine();
  await m.kilidiAc();
  const i = m.niyetImzala(alanlar());
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, { ...teslim(i), niyet: imza.kanonik({ ...i.niyet, komut: 'rm -rf ~' }) }), /imza geçersiz/);
  // Oturum belgesi çıkarılıp niyet oturum anahtarıyla yeniden imzalansa da: Hello oturumu yok.
  const { oturum, ...oturumsuz } = i.niyet;
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, teslim(yenidenImzala(m, { ...oturumsuz, id: crypto.randomBytes(8).toString('hex') }))), /Hello oturumu yok/);
  // Belgenin süresi uzatılırsa Hello imzası tutmaz.
  const uzatilmis = { ...i.niyet, id: crypto.randomBytes(8).toString('hex'), oturum: { ...oturum, bitis: oturum.bitis + 60000 } };
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, teslim(yenidenImzala(m, uzatilmis))), /Hello oturum imzası geçersiz|Hello oturumu geçersiz/);
  // Başka bir oturum anahtarı (Hello'nun imzalamadığı) belgeye konamaz.
  const yabanci = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const sahte = { ...i.niyet, id: crypto.randomBytes(8).toString('hex'), oturum: { ...oturum, acik: yabanci.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url') } };
  const sahteImza = crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(sahte)}`), { key: yabanci.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, teslim({ niyet: sahte, imza: sahteImza })), /Hello oturum imzası geçersiz/);
});

test('masaüstü: Hello olmadan üretilen oturum (başka RSA anahtarı) ve 10 dakikayı aşan oturum reddedilir', async () => {
  const { dizin, ayar } = makine();
  const baska = rsa();
  const m = masaustu({ hello: sahteHello(baska.privateKey, HELLO_ACIK) });
  await m.kilidiAc();
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, teslim(m.niyetImzala(alanlar()))), /Hello oturum imzası geçersiz/);
  // 20 dakikalık belge: Hello anahtarıyla imzalı olsa da kabul edilmez.
  const m2 = masaustu();
  await m2.kilidiAc();
  const o = m2.oturum.belge, bitis = o.bas + 20 * 60 * 1000;
  const belge = { ...o, bitis, imza: rsaImzala(HELLO.privateKey, Buffer.from(`kopru-oturum-v1\n${imza.kanonik({ v: 1, telefon: MASAUSTU, acik: o.acik, bas: o.bas, bitis })}`)) };
  const n = { v: 2, id: crypto.randomBytes(8).toString('hex'), telefon: MASAUSTU, kullanici: 'yerel', zaman: Date.now(), ...alanlar(), oturum: belge };
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, teslim(yenidenImzala(m2, n))), /Hello oturumu geçersiz/);
});

test('masaüstü: oturum dolunca masaüstü imzalamaz; dolmuş oturumla imzalanmış niyeti Mac reddeder', async () => {
  let saat = Date.now();
  const m = masaustu({ simdi: () => saat }), { dizin, ayar } = makine();
  await m.kilidiAc();
  saat += 10 * 60 * 1000 + 1;
  assert.throws(() => m.niyetImzala(alanlar()), e => e.kilitli === true);
  assert.equal(m.oturum, null);
  // Saldırgan oturum anahtarını tutup sonra imzalasa: niyet zamanı oturum bitişinden sonra.
  const m2 = masaustu();
  await m2.kilidiAc();
  const n = { v: 2, id: crypto.randomBytes(8).toString('hex'), telefon: MASAUSTU, kullanici: 'yerel', zaman: m2.oturum.belge.bitis + 1000, ...alanlar(), oturum: m2.oturum.belge };
  const y = yenidenImzala(m2, n);
  assert.throws(() => imza.dogrula(dizin, n, y.imza, { turler: ['terminal'], yas: 60 * 60 * 1000, ileri: 60 * 60 * 1000 }), /Hello oturumu dolmuş/);
});

test('masaüstü: Hello yoksa kilit açılmaz ve kayıt yapılmaz (parola sorulmaz)', async () => {
  const yok = { destek: async () => ({ durum: 'yok' }), olustur: async () => { throw new Error('çağrılmamalı'); }, imzala: async () => { throw new Error('çağrılmamalı'); } };
  const m = masaustu({ hello: yok });
  await assert.rejects(() => m.kilidiAc(), /Windows Hello yok/);
  await assert.rejects(() => m.kaydol({ ad: 'x', cihaz: 'Win' }), /Windows Hello yok/);
  assert.throws(() => m.niyetImzala(alanlar()), /kilitli/);
  assert.equal((await m.durum({ sunucuyaSor: false })).hello, false);
});

test('masaüstü anahtarı terminal dışında niyet imzalayamaz; telefon anahtarı eskisi gibi her türü imzalar', async () => {
  const m = masaustu(), { dizin } = makine();
  await m.kilidiAc();
  const i = m.niyetImzala({ tur: 'yeni', cihaz: 'Mac', metin: 'merhaba' });
  assert.throws(() => imza.dogrula(dizin, i.niyet, i.imza, { turler: ['yeni'] }), /masaüstü bu niyeti imzalayamaz/);
  // Eski telefon niyeti (oturumsuz, EC): değişmeden geçer; oturum alanı eklese de telefon yolu kullanılır.
  for (const ek of [{}, { oturum: { v: 1, acik: 'x', bas: 0, bitis: 1, imza: 'y' } }]) {
    const n = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon: TELEFON, zaman: Date.now(), tur: 'yeni', cihaz: 'Mac', metin: 'merhaba', ...ek };
    const s = crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(n)}`), { key: tel.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    assert.equal(imza.dogrula(dizin, n, s, { turler: ['yeni'] }).metin, 'merhaba');
  }
});

test('sınır: masaüstü komutları terminal sınırına kendi kimliğiyle sayılır; telefonun sayacı ayrı', async () => {
  const m = masaustu(), { dizin, ayar } = makine();
  ayar.terminal_saatlik_sinir = 3;
  await m.kilidiAc();
  const t = new terminal.Terminal({ bildir: () => {}, kabuk: () => [process.execPath, ['-e', '']], terminalSinirDenetle: denetim.terminalSinirDenetle });
  const gonderilen = [];
  const gonder = async (yol, govde) => { gonderilen.push({ yol, govde }); return {}; };
  const sonuc = [];
  for (let k = 0; k < 4; k++) { sonuc.push(await t.baslat(dizin, ayar, teslim(m.niyetImzala(alanlar())), { gonder })); await t.bekle(); }
  assert.deepEqual(sonuc, [true, true, true, false]);
  assert.match(gonderilen.at(-1).govde.neden, /Terminal saatlik sınırı \(3 komut\)/);
  const sayac = JSON.parse(fs.readFileSync(path.join(dizin, 'terminal-sayac.json'), 'utf8'));
  assert.equal(sayac[MASAUSTU].length, 3);
  assert.equal(sayac[TELEFON], undefined);
  // Telefon aynı saatte hâlâ çalıştırabilir.
  const n = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon: TELEFON, zaman: Date.now(), ...alanlar() };
  const s = crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(n)}`), { key: tel.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  assert.equal(await t.baslat(dizin, ayar, { id: n.id, niyet: imza.kanonik(n), imza: s }, { gonder }), true);
  await t.bekle();
  // Günlükte kaynak masaüstünün kimliğidir.
  const g = fs.readFileSync(path.join(dizin, 'terminal.log'), 'utf8').trim().split('\n').map(x => JSON.parse(x));
  assert.ok(g.some(x => x.olay === 'bitti' && x.telefon === MASAUSTU));
});

test('masaüstü niyeti v2: tek hesapta güven kaydı eski de olsa kabul edilir', async () => {
  const m = masaustu(), { dizin, ayar } = makine();
  await m.kilidiAc();
  const i = m.niyetImzala(alanlar());
  assert.deepEqual([i.niyet.v, i.niyet.kullanici], [2, 'yerel']);
  assert.equal(terminal.niyetDogrula(dizin, ayar, teslim(i)).kullanici, 'yerel');
  // Tek hesap: güven kaydı eski "sema" olsa da Orhan adına niyet kabul edilir.
  const sema = fs.mkdtempSync(path.join(os.tmpdir(), 'masaustu-mac-'));
  imza.guvenEkle(sema, MASAUSTU, 'Win masaüstü', HELLO_ACIK, 'sema', { tur: 'masaustu' });
  assert.equal(imza.dogrula(sema, i.niyet, i.imza, { turler: ['terminal'] }).kullanici, 'yerel');
  // Kullanıcı "sema" ile yeniden imzalansa da tek hesap kullanıcısı "yerel" döner.
  const y = yenidenImzala(m, { ...i.niyet, id: crypto.randomBytes(8).toString('hex'), kullanici: 'sema' });
  assert.equal(imza.dogrula(dizin, y.niyet, y.imza, { turler: ['terminal'] }).kullanici, 'yerel');
  // v1 masaüstü niyeti (kullanıcısız): Hello oturumu geçerli olsa da reddedilir.
  const { kullanici, ...v1 } = { ...i.niyet, v: 1, id: crypto.randomBytes(8).toString('hex') };
  const y1 = yenidenImzala(m, v1);
  assert.throws(() => imza.dogrula(dizin, y1.niyet, y1.imza, { turler: ['terminal'] }), /v2 olmalı/);
});
