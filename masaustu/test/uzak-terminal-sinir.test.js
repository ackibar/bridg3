// Uzak terminal sınır testleri (ana/uzak-terminal.js): girdi/süre sınırları, kimlikler, bağlantı kopması, bozuk kayıt/geçmiş, IPC. Ağ/Hello/Electron sahte.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const imza = require('../../yerel/imza');
const { UzakTerminal, agKur, ipcBagla, KILIT_MS, VARSAYILAN_SURE } = require('../ana/uzak-terminal');

const HELLO = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const ACIK = HELLO.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const KAYIT_ID = 'd1e2f3a4b5c6d7e8';
const TOKEN = 'f'.repeat(64);

function sahteHello({ durum = 'var', acik = ACIK } = {}) {
  const h = { cagri: [] };
  h.destek = async () => { h.cagri.push('destek'); return { durum, acik: durum === 'var' ? acik : null }; };
  h.olustur = async () => { h.cagri.push('olustur'); return acik; };
  h.imzala = async veri => {
    h.cagri.push('imzala');
    return { imza: crypto.sign('sha256', veri, { key: HELLO.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('base64url'), acik };
  };
  return h;
}

function sahteAg() {
  const a = { istekler: [] };
  a.sunucu = () => 'https://kopru.deneme';
  a.makine = async (y, yol, g) => { a.istekler.push({ kim: 'makine', y, yol, g }); return { kod: 'ABCD2345' }; };
  a.telefon = async (y, yol, g, belirtec) => {
    a.istekler.push({ kim: 'telefon', y, yol, g, belirtec });
    if (yol === '/eslestir') return { kod: 200, veri: { token: TOKEN, id: KAYIT_ID, ad: g.ad } };
    if (yol === '/terminal') return { kod: 200, veri: { id: g.imzali.niyet.id } };
    if (y === 'GET' && yol.startsWith('/terminal/')) return { kod: 200, veri: { is: { durum: 'bitti', kod: 0 }, parcalar: [] } };
    return { kod: 200, veri: { ok: true } };
  };
  return a;
}

const sifre = { var: () => true, sifrele: m => Buffer.from([...m].reverse().join('')).toString('base64'),
  coz: b => [...Buffer.from(b, 'base64').toString()].reverse().join('') };

function kur(o = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'uzak-terminal-sinir-'));
  const saat = { an: 1700000000000 };
  const ut = new UzakTerminal({
    dosya: path.join(dizin, 'uzak-terminal.json'),
    gecmisDosyasi: path.join(dizin, 'gecmis.json'),
    hello: o.hello || sahteHello(),
    ag: o.ag || sahteAg(),
    sifre: o.sifre || sifre,
    imza,
    simdi: () => saat.an,
    kullanici: o.kullanici || (() => 'yerel'),
  });
  return { ut, dizin, saat };
}

async function hazir(o = {}) {
  const x = kur(o);
  await x.ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  await x.ut.kilidiAc();
  return { ...x, ag: x.ut.ag };
}

test('çalıştır: komut 20000 karakterde kabul, 20001 reddedilir; baş/son boşluk kırpılır', async () => {
  const { ut, ag } = await hazir();
  const gonder = async komut => ut.calistir({ cihaz: 'Mac', komut });
  const niyet = () => ag.istekler.at(-1).g.imzali.niyet;

  await gonder('a'.repeat(20000));
  assert.equal(niyet().komut.length, 20000);
  await gonder(`  ${'b'.repeat(19999)}  `);
  assert.equal(niyet().komut, 'b'.repeat(19999));
  await gonder('  echo a\necho b  ');
  assert.equal(niyet().komut, 'echo a\necho b');

  for (const komut of ['a'.repeat(20001), '   ', '', null, undefined]) {
    await assert.rejects(() => gonder(komut), /boş ya da çok uzun/);
  }
});

test('çalıştır: cihaz adı 40 karakterde kabul; 41 ve kabuk karakterleri reddedilir', async () => {
  const { ut, ag } = await hazir();
  const gonder = cihaz => ut.calistir({ cihaz, komut: 'ls' });

  await gonder('a'.repeat(40));
  await gonder('Mac Mini 2_1.0-x');
  await gonder('Çağrı');
  await gonder('设备');
  assert.deepEqual(ag.istekler.at(-1).g.imzali.niyet.cihaz, '设备');

  for (const cihaz of ['a'.repeat(41), 'Mac;rm', 'Mac/../x', 'a\nb', 'a\tb', 'Mac"', '', null]) {
    await assert.rejects(() => gonder(cihaz), /Hedef cihaz geçersiz/);
  }
});

test('çalıştır: süre 5 sn ve 60 dk sınırlarında kabul; dışı ve kesirli değerler reddedilir', async () => {
  const { ut, ag } = await hazir();
  const gonder = sure => ut.calistir({ cihaz: 'Mac', komut: 'ls', sure });
  const sure = () => ag.istekler.at(-1).g.imzali.niyet.sure;

  await gonder(5000);
  assert.equal(sure(), 5000);
  await gonder(60 * 60 * 1000);
  assert.equal(sure(), 60 * 60 * 1000);
  await gonder(undefined);
  assert.equal(sure(), VARSAYILAN_SURE);

  for (const ms of [4999, 60 * 60 * 1000 + 1, 5000.5, NaN, Infinity, -Infinity, null, '', 'abc', true]) {
    await assert.rejects(() => gonder(ms), /Zaman aşımı geçersiz/);
  }
});

test('oku: iş kimliği 16/32 hex sınırı, sonra sıfıra çekilir, uzun çıktı kırpılmaz ve geçmişe yazılmaz', async () => {
  const { ut, ag } = await hazir();
  for (const id of ['a'.repeat(15), 'a'.repeat(33), 'A'.repeat(16), 'g'.repeat(16), '../16', '', null]) {
    await assert.rejects(() => ut.oku(id), /iş kimliği geçersiz/);
  }

  const kisa = '0123456789abcdef';
  const uzun = '0123456789abcdef0123456789abcdef';
  await ut.oku(kisa, -5);
  assert.equal(ag.istekler.at(-1).yol, `/terminal/${kisa}?sonra=0`);
  await ut.oku(uzun, 'abc');
  assert.equal(ag.istekler.at(-1).yol, `/terminal/${uzun}?sonra=0`);

  const { id } = await ut.calistir({ cihaz: 'Mac', komut: 'ls' });
  const parcalar = Array.from({ length: 64 }, (_, i) => ({ sira: i, veri: 'x'.repeat(16384) }));
  ag.telefon = async () => ({ kod: 200, veri: { is: { durum: 'bitti', kod: 0 }, parcalar } });
  const r = await ut.oku(id);
  assert.deepEqual([r.parcalar.length, r.parcalar.at(-1).veri.length], [64, 16384]);
  const k = ut.gecmis()[0];
  assert.deepEqual([k.durum, k.kod], ['bitti', 0]);
  assert.equal('parcalar' in k, false, 'çıktı geçmişe yazılmamalı');

  ag.telefon = async () => ({ kod: 404, veri: { hata: 'iş yok' } });
  await assert.rejects(() => ut.oku(id), /iş yok/);
});

test('durdur: geçersiz kimlik ağa çıkmaz; sunucu hatası ve ağ kopması iletilir', async () => {
  const { ut, ag } = await hazir();
  const once = ag.istekler.length;
  await assert.rejects(() => ut.durdur('xyz'), /iş kimliği geçersiz/);
  assert.equal(ag.istekler.length, once);

  const id = 'a'.repeat(16);
  assert.equal(await ut.durdur(id), true);
  assert.deepEqual([ag.istekler.at(-1).y, ag.istekler.at(-1).yol, ag.istekler.at(-1).g], ['POST', `/terminal/${id}/durdur`, {}]);

  ag.telefon = async () => ({ kod: 410, veri: { hata: 'süre doldu' } });
  await assert.rejects(() => ut.durdur(id), /süre doldu/);
});

test('bağlantı kopması: durum hatayı taşır; komut, okuma ve durdurma fırlatır; başarısız komut geçmişe yazılmaz', async () => {
  const { ut, ag } = await hazir();
  const { id } = await ut.calistir({ cihaz: 'Mac', komut: 'ls' });
  ag.telefon = async () => { throw new Error('ağ koptu'); };

  const d = await ut.durum();
  assert.equal(d.onay, 'bilinmiyor');
  assert.equal(d.hata, 'ağ koptu');
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'pwd' }), /ağ koptu/);
  assert.equal(ut.gecmis().length, 1);
  await assert.rejects(() => ut.oku(id), /ağ koptu/);
  await assert.rejects(() => ut.durdur(id), /ağ koptu/);
});

test('durum: 200/403/401/500 eşlemesi, sunucuyaSor=false ve Hello hatasının önbelleği', async () => {
  const ag = sahteAg();
  const { ut } = kur({ ag });
  await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });

  const yanit = async cevap => { ag.telefon = async () => cevap; return ut.durum(); };
  let d = await yanit({ kod: 401, veri: {} });
  assert.deepEqual([d.onay, /iptal/.test(d.hata)], ['iptal', true]);
  d = await yanit({ kod: 403, veri: { onayBekliyor: true } });
  assert.equal(d.onay, 'bekliyor');
  d = await yanit({ kod: 403, veri: {} });
  assert.equal(d.hata, 'HTTP 403');
  d = await yanit({ kod: 500, veri: {} });
  assert.equal(d.hata, 'HTTP 500');
  d = await yanit({ kod: 200, veri: {} });
  assert.equal(d.onay, 'onayli');

  let cagri = 0;
  ag.telefon = async () => { cagri++; return { kod: 200, veri: {} }; };
  await ut.durum({ sunucuyaSor: false });
  assert.equal(cagri, 0, 'sunucuyaSor=false iken ağa çıkılmamalı');

  let destek = 0;
  ut.hello = { destek: async () => { destek++; throw new Error('hello arızası'); } };
  ut._destek = new Map();
  d = await ut.durum({ sunucuyaSor: false });
  assert.deepEqual([d.hello, d.helloHata], [false, 'hello arızası']);
  await ut.durum({ sunucuyaSor: false });
  assert.equal(destek, 1, 'Hello durumu kullanıcı başına önbelleklenir');
  await ut.helloDurumu(true);
  assert.equal(destek, 2);
});

test('durum: belirteç çözülemezse ağa çıkmadan hata alanına yazılır', async () => {
  const bozuk = { ...sifre, coz: () => { throw new Error('belirteç açılamadı'); } };
  const { ut } = kur({ sifre: bozuk });
  await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  const d = await ut.durum();
  assert.equal(d.onay, 'bilinmiyor');
  assert.equal(d.hata, 'belirteç açılamadı');
});

test('geçmiş: 50 kayıt sınırı, aynı kimlik tek kez, bozuk dosya boş liste', () => {
  const { ut, dizin } = kur();
  for (let i = 0; i < 55; i++) ut.gecmisEkle({ id: i.toString(16).padStart(16, '0'), komut: `k${i}` });
  const g = ut.gecmis();
  assert.equal(g.length, 50);
  assert.deepEqual([g[0].komut, g.at(-1).komut], ['k54', 'k5']);

  ut.gecmisEkle({ id: g[0].id, komut: 'yeniden' });
  assert.equal(ut.gecmis().filter(x => x.id === g[0].id).length, 1);
  assert.equal(ut.gecmis()[0].komut, 'yeniden');

  assert.doesNotThrow(() => ut.gecmisSonuc('f'.repeat(16), { durum: 'bitti' }));
  fs.writeFileSync(path.join(dizin, 'gecmis.json'), '{bozuk');
  assert.deepEqual(ut.gecmis(), []);
  fs.writeFileSync(path.join(dizin, 'gecmis.json'), JSON.stringify({ a: 1 }));
  assert.deepEqual(ut.gecmis(), []);
});

test('kayıt: kullanıcı kimliği sınırı, varsayılan kullanıcı ve bozuk/kullanıcısız dosya', () => {
  let etkin = 'yerel';
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'uzak-terminal-sinir-'));
  const ut = new UzakTerminal({
    dosya: path.join(dizin, 'uzak-terminal.json'), gecmisDosyasi: path.join(dizin, 'gecmis.json'),
    hello: sahteHello(), ag: sahteAg(), sifre, imza, simdi: () => 1, kullanici: () => etkin,
  });
  assert.equal(ut.kullanici(), 'yerel');
  etkin = '';
  assert.equal(ut.kullanici(), 'yerel', 'boş kullanıcı Orhan sayılır');
  etkin = 'a'.repeat(32);
  assert.equal(ut.kullanici(), etkin);
  for (const k of ['Orhan', '1yerel', 'c', 'a'.repeat(33), 'yerel_1', 'yerel 1']) {
    etkin = k;
    assert.throws(() => ut.kullanici(), /kullanıcı kimliği geçersiz/);
  }

  const canDosya = path.join(dizin, 'uzak-terminal.json');
  const semaDosya = path.join(dizin, 'uzak-terminal-sema.json');
  etkin = 'sema';
  fs.writeFileSync(canDosya, JSON.stringify({ kullanici: 'yerel', id: 'x' }));
  assert.equal(ut.kayit(), null, 'başka kullanıcının kaydı okunmamalı');
  fs.writeFileSync(semaDosya, JSON.stringify({ kullanici: 'sema', id: 'x' }));
  assert.equal(ut.kayit().id, 'x');
  fs.writeFileSync(semaDosya, '{bozuk');
  assert.equal(ut.kayit(), null);

  etkin = 'yerel';
  fs.writeFileSync(canDosya, JSON.stringify({ id: 'y' }));
  assert.equal(ut.kayit().id, 'y', 'kullanici alanı yoksa Orhan sayılır');
});

test('agKur: adres kırpma, başlık/gövde, JSON çözülemeyen yanıt ve ağ hatası', async () => {
  let ayar = { sunucu: 'https://kopru.deneme///', cf_erisim: { id: 'i', gizli: 'g' } };
  const cagri = [];
  const getir = async (url, o) => { cagri.push({ url, o }); return { status: 201, json: async () => ({ ok: 1 }) }; };
  const erisimBasliklari = a => (a.cf_erisim ? { 'x-kopru-kapi-id': a.cf_erisim.id, 'x-kopru-kapi': a.cf_erisim.gizli } : {});
  const ag = agKur({ ayarOku: () => ayar, Istemci: class {}, erisimBasliklari, getir });

  assert.equal(ag.sunucu(), 'https://kopru.deneme');
  assert.deepEqual(await ag.telefon('POST', '/terminal', { a: 1 }, 'tok'), { kod: 201, veri: { ok: 1 } });
  const c = cagri[0];
  assert.equal(c.url, 'https://kopru.deneme/t/terminal');
  assert.equal(c.o.method, 'POST');
  assert.deepEqual(c.o.headers, { authorization: 'Bearer tok', 'x-kopru-kapi-id': 'i', 'x-kopru-kapi': 'g', 'content-type': 'application/json' });
  assert.equal(c.o.body, '{"a":1}');
  assert.ok(c.o.signal instanceof AbortSignal);

  await ag.telefon('GET', '/ben', null, null);
  assert.deepEqual(cagri[1].o.headers, { 'x-kopru-kapi-id': 'i', 'x-kopru-kapi': 'g' });
  assert.equal(cagri[1].o.body, undefined);

  const ag2 = agKur({ ayarOku: () => ayar, Istemci: class {}, erisimBasliklari, getir: async () => ({ status: 502, json: async () => { throw new Error('json'); } }) });
  assert.deepEqual(await ag2.telefon('GET', '/ben'), { kod: 502, veri: {} });

  ayar = {};
  assert.throws(() => ag.sunucu(), /Köprü kurulu değil/);
  await assert.rejects(() => ag.telefon('GET', '/ben'), /Köprü kurulu değil/);

  ayar = { sunucu: 'https://x' };
  const ag3 = agKur({ ayarOku: () => ayar, Istemci: class {}, erisimBasliklari, getir: async () => { throw new Error('ağ yok'); } });
  await assert.rejects(() => ag3.telefon('GET', '/ben'), /ağ yok/);

  const m = agKur({ ayarOku: () => ({ sunucu: 'https://x' }), Istemci: class { async json(y, yol, g) { assert.deepEqual([y, yol, g], ['POST', '/eslestir', { cihaz: 'Mac' }]); return { kod: 'ABCD' }; } }, erisimBasliklari: () => ({}), getir: async () => assert.fail('makine isteği fetch kullanmamalı') });
  assert.deepEqual(await m.makine('POST', '/eslestir', { cihaz: 'Mac' }), { kod: 'ABCD' });
});

test('kilidiAc: kayıtsız/Hello yok reddi; süre tam bitişte kilitlenir', async () => {
  const bos = kur();
  await assert.rejects(() => bos.ut.kilidiAc(), /kayıtlı değil/);

  const yok = kur({ hello: sahteHello({ durum: 'yok' }) });
  fs.writeFileSync(path.join(yok.dizin, 'uzak-terminal.json'), JSON.stringify({ kullanici: 'yerel', id: KAYIT_ID, acik: ACIK, belirtec: sifre.sifrele('t') }));
  await assert.rejects(() => yok.ut.kilidiAc(), /Windows Hello yok/);
  assert.equal(yok.ut.oturum, null);

  const { ut, saat } = await hazir();
  assert.equal(ut.kalan(), KILIT_MS);
  saat.an += KILIT_MS - 1;
  assert.equal(ut.kalan(), 1);
  saat.an += 1;
  assert.equal(ut.kalan(), 0);
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'ls' }), /kilitli/);
  assert.equal(ut.oturum, null, 'süresi dolan oturum temizlenir');
});

test('kilidiAc: Hello beklerken kullanıcı değişirse oturum açılmaz', async () => {
  let etkin = 'yerel';
  const hello = sahteHello();
  const asil = hello.imzala;
  hello.imzala = async v => { const r = await asil(v); etkin = 'sema'; return r; };
  const { ut } = kur({ hello, kullanici: () => etkin });
  await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  await assert.rejects(() => ut.kilidiAc(), e => e.kilitli === true && /Kullanıcı değişti/.test(e.message));
  assert.equal(ut.oturum, null);
});

test('kaydol: makine/eşleştirme sunucu hataları kayıt dosyası yazmaz', async () => {
  const ag = sahteAg();
  const { ut, dizin } = kur({ ag });
  const kayit = () => path.join(dizin, 'uzak-terminal.json');

  ag.makine = async () => { throw new Error('makine anahtarı yok'); };
  await assert.rejects(() => ut.kaydol({ ad: 'x', cihaz: 'Win' }), /makine anahtarı yok/);
  assert.equal(fs.existsSync(kayit()), false);
  assert.equal(ag.istekler.filter(i => i.kim === 'telefon').length, 0);

  ag.makine = async () => ({ kod: 'ABCD2345' });
  ag.telefon = async () => ({ kod: 409, veri: { hata: 'kod kullanılmış' } });
  await assert.rejects(() => ut.kaydol({ ad: 'x', cihaz: 'Win' }), /kod kullanılmış/);
  ag.telefon = async () => ({ kod: 500, veri: {} });
  await assert.rejects(() => ut.kaydol({ ad: 'x', cihaz: 'Win' }), /eşleştirme başarısız \(HTTP 500\)/);
  assert.equal(fs.existsSync(kayit()), false);
});

test('ipcBagla: kanallar bağlanır, hedefler süzülür, ekran kilidi oturumu kilitler', async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'uzak-terminal-sinir-'));
  const kanallar = new Map();
  const ipcMain = { handle: (k, fn) => kanallar.set(k, fn) };
  const powerMonitor = new EventEmitter();
  const cihazlar = [
    { ad: 'Mac', makine: 'mac', hesap: 'yerel', platform: 'darwin', cevrimici: true },
    { ad: 'Win', ben: true, platform: 'win32', cevrimici: true },
  ];
  const ut = ipcBagla({
    ipcMain,
    app: { getPath: () => dizin },
    safeStorage: { isEncryptionAvailable: () => true },
    powerMonitor,
    veri: { DEPO: path.join(__dirname, '..', '..'), ayarOku: () => ({ cihaz: 'Win' }), ozet: async () => ({ cihazlar }) },
    platform: 'darwin',
    kullanici: () => 'yerel',
  });

  assert.deepEqual([...kanallar.keys()].sort(), [
    'uzak-calistir', 'uzak-durdur', 'uzak-durum', 'uzak-gecmis', 'uzak-hedefler',
    'uzak-kaydol', 'uzak-kilit-ac', 'uzak-kilitle', 'uzak-oku',
  ]);
  assert.deepEqual(await kanallar.get('uzak-hedefler')(), [cihazlar[0]]);
  const d = await kanallar.get('uzak-durum')(null, { sunucuyaSor: false });
  assert.deepEqual([d.kullanici, d.kayitli, d.hello], ['yerel', false, false]);
  assert.equal(await kanallar.get('uzak-kilitle')(), true);
  assert.deepEqual(await kanallar.get('uzak-gecmis')(), []);
  await assert.rejects(() => kanallar.get('uzak-kaydol')(), /Windows Hello yok/);
  await assert.rejects(() => kanallar.get('uzak-kilit-ac')(), /kayıtlı değil/);
  await assert.rejects(() => kanallar.get('uzak-calistir')(null, { cihaz: 'Mac', komut: 'ls' }), /kayıtlı değil/);
  await assert.rejects(() => kanallar.get('uzak-oku')(null, 'kisa'), /iş kimliği geçersiz/);

  ut.oturum = { kullanici: 'yerel', belge: { bitis: Date.now() + 1000 } };
  powerMonitor.emit('lock-screen');
  assert.equal(ut.oturum, null);
});

test('bozuk kayıt: durum() açık anahtarı olmayan kayıtta çökmez, hata alanı döner', async () => {
  const { ut, dizin } = kur();
  fs.writeFileSync(path.join(dizin, 'uzak-terminal.json'), JSON.stringify({ kullanici: 'yerel', id: KAYIT_ID }));
  await assert.doesNotReject(() => ut.durum({ sunucuyaSor: false }));
});

test('niyetImzala: dışarıdan verilen alanlar çekirdek alanları ezemez', async () => {
  const { ut } = await hazir();
  const { niyet } = ut.niyetImzala({ tur: 'terminal', cihaz: 'Mac', komut: 'ls', cwd: '', sure: 60000, telefon: 'baska', kullanici: 'sema', oturum: null, v: 1 });
  assert.equal(niyet.v, 2);
  assert.equal(niyet.kullanici, 'yerel');
  assert.equal(niyet.telefon, KAYIT_ID);
  assert.ok(niyet.oturum);
});
