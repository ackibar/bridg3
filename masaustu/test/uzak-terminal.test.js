// Uzak cihaz terminali (ana/uzak-terminal.js, ana/hello.js): kayıt, Hello kilidi, imzalı gönderim, geçmiş.
// Ağ ve Windows Hello sahtedir; imzalar yerel/imza.js ile (Mac'in doğrulaması) denetlenir.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const imza = require('../../yerel/imza');
const { UzakTerminal } = require('../ana/uzak-terminal');
const { helloWindows } = require('../ana/hello');

const HELLO = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const ACIK = HELLO.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
function sahteHello({ durum = 'var', acik = ACIK } = {}) {
  const h = { cagri: [] };
  h.destek = async () => { h.cagri.push('destek'); return { durum, acik: durum === 'var' ? acik : null }; };
  h.olustur = async () => { h.cagri.push('olustur'); return acik; };
  h.imzala = async veri => { h.cagri.push('imzala'); return { imza: crypto.sign('sha256', veri, { key: HELLO.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('base64url'), acik }; };
  return h;
}
// Sahte sunucu: /eslestir (makine), /t/eslestir, /t/ben, /t/terminal.
function sahteAg({ onayBekliyor = false } = {}) {
  const a = { istekler: [], onayli: !onayBekliyor };
  a.sunucu = () => 'https://kopru.deneme';
  a.makine = async (y, yol, g) => { a.istekler.push({ kim: 'makine', y, yol, g }); return { kod: 'ABCD2345' }; };
  a.telefon = async (y, yol, g, belirtec) => {
    a.istekler.push({ kim: 'telefon', y, yol, g, belirtec });
    if (yol === '/eslestir') return { kod: 200, veri: { token: 'f'.repeat(64), id: 'd1e2f3a4b5c6d7e8', ad: g.ad, onayBekliyor } };
    if (yol === '/ben') return a.onayli ? { kod: 200, veri: { id: 'd1e2f3a4b5c6d7e8' } } : { kod: 403, veri: { onayBekliyor: true } };
    if (yol === '/terminal') return { kod: 200, veri: { id: g.imzali.niyet.id } };
    if (yol.startsWith('/terminal/') && y === 'GET') return { kod: 200, veri: { is: { durum: 'bitti', kod: 0 }, parcalar: [] } };
    return { kod: 200, veri: { ok: true } };
  };
  return a;
}
// Sahte DPAPI: belirteç dosyaya düz yazılmasın diye ters çevrilir.
const sifre = { var: () => true, sifrele: m => Buffer.from([...m].reverse().join('')).toString('base64'), coz: b => [...Buffer.from(b, 'base64').toString()].reverse().join('') };

function kur(o = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'uzak-terminal-'));
  const saat = { an: Date.now() };
  const ut = new UzakTerminal({ dosya: path.join(dizin, 'uzak-terminal.json'), gecmisDosyasi: path.join(dizin, 'gecmis.json'), hello: o.hello || sahteHello(), ag: o.ag || sahteAg(), sifre: o.sifre || sifre, imza, simdi: () => saat.an });
  return { ut, dizin, saat };
}

test('kayıt: Hello anahtarı, makine anahtarıyla kod, /t/eslestir (tur masaustu); belirteç şifreli saklanır', async () => {
  const ag = sahteAg({ onayBekliyor: true });
  const { ut, dizin } = kur({ ag });
  const r = await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  assert.deepEqual(ag.istekler.map(i => `${i.kim} ${i.yol}`), ['makine /eslestir', 'telefon /eslestir']);
  assert.deepEqual(ag.istekler[1].g, { kod: 'ABCD2345', ad: 'Win masaüstü', tur: 'masaustu', imza_acik: ACIK });
  assert.equal(r.kod, imza.guvenlikKodu(ACIK));
  assert.equal(r.onayBekliyor, true);
  const dosya = fs.readFileSync(path.join(dizin, 'uzak-terminal.json'), 'utf8');
  assert.ok(!dosya.includes('f'.repeat(64)), 'belirteç düz yazılmamalı');
  const d = await ut.durum();
  assert.equal(d.onay, 'bekliyor');
  ag.onayli = true;
  assert.equal((await ut.durum()).onay, 'onayli');
  assert.equal(ag.istekler.at(-1).belirtec, 'f'.repeat(64));
});

test('kayıt: Hello yoksa ya da DPAPI yoksa kayıt yapılmaz; sunucuya hiçbir şey gitmez', async () => {
  const ag = sahteAg();
  const { ut } = kur({ hello: sahteHello({ durum: 'yok' }), ag });
  await assert.rejects(() => ut.kaydol({ ad: 'x', cihaz: 'Win' }), /Windows Hello yok/);
  const k2 = kur({ ag, sifre: { ...sifre, var: () => false } });
  await assert.rejects(() => k2.ut.kaydol({ ad: 'x', cihaz: 'Win' }), /DPAPI/);
  assert.equal(ag.istekler.length, 0);
  assert.equal(k2.ut.hello.cagri.includes('olustur'), false, 'Hello sorulmadan önce reddedilmeli');
});

test('kilit: Hello bir kez sorulur, 10 dakika açık kalır, sonra kilitli; kilitliyken sunucuya istek gitmez', async () => {
  const ag = sahteAg();
  const { ut, saat } = kur({ ag });
  await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'ls' }), e => e.kilitli === true);
  const once = ag.istekler.length;
  await ut.kilidiAc();
  assert.equal(ut.kalan(), 10 * 60 * 1000);
  const r1 = await ut.calistir({ cihaz: 'Mac', komut: 'ls -la', cwd: '~/x', sure: 60000 });
  saat.an += 9 * 60 * 1000;
  await ut.calistir({ cihaz: 'Mac', komut: 'pwd' });
  assert.equal(ut.hello.cagri.filter(c => c === 'imzala').length, 1);
  saat.an += 60 * 1000 + 1;
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'pwd' }), /kilitli/);
  assert.equal(ag.istekler.length - once, 2, 'yalnız iki komut gönderildi');
  // Gönderilen niyet Mac'te (yerel/imza.js) doğrulanır.
  const g = ag.istekler.find(i => i.yol === '/terminal').g.imzali;
  assert.equal(g.niyet.id, r1.id);
  const mac = fs.mkdtempSync(path.join(os.tmpdir(), 'uzak-mac-'));
  imza.guvenEkle(mac, g.niyet.telefon, 'Win masaüstü', ACIK, 'yerel', { tur: 'masaustu' });
  const n = imza.dogrula(mac, imza.kanonik(g.niyet), g.imza, { turler: ['terminal'], yas: 60 * 60 * 1000, ileri: 60 * 60 * 1000 });
  assert.deepEqual([n.cihaz, n.komut, n.cwd, n.sure], ['Mac', 'ls -la', '~/x', 60000]);
  // Ekran kilidi / uyku: kilitle()
  await ut.kilidiAc();
  ut.kilitle();
  assert.equal(ut.kalan(), 0);
});

test('kilit: Hello anahtarı kayıttakinden farklıysa açılmaz; anahtar silindiyse durum yeniden kayıt ister', async () => {
  const { ut } = kur();
  await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  const baska = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  ut.hello = sahteHello({ acik: baska });
  ut._destek = null;
  await assert.rejects(() => ut.kilidiAc(), /yeniden kaydedin/);
  ut.hello = sahteHello({ durum: 'destek' });
  ut._destek = null;
  assert.equal((await ut.durum({ sunucuyaSor: false })).anahtarDegisti, true);
});

test('çalıştır: girdi denetimi, geçmiş (çıktısız) ve sonuç; durdurma Hello istemez', async () => {
  const ag = sahteAg();
  const { ut } = kur({ ag });
  await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  await ut.kilidiAc();
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: '   ' }), /boş/);
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac"; x', komut: 'ls' }), /Hedef/);
  await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'ls', sure: 1000 }), /Zaman aşımı/);
  const { id } = await ut.calistir({ cihaz: 'Mac', komut: 'git status' });
  assert.deepEqual(ut.gecmis().map(k => [k.cihaz, k.komut]), [['Mac', 'git status']]);
  await ut.oku(id, 0);
  assert.equal(ut.gecmis()[0].durum, 'bitti');
  ut.kilitle();
  assert.equal(await ut.durdur(id), true);
  assert.equal(ag.istekler.at(-1).yol, `/terminal/${id}/durdur`);
});

test('hello.js: Windows dışında Hello yok; PowerShell yanıtı ve iptal doğru okunur', async () => {
  assert.deepEqual(await helloWindows({ platform: 'darwin' }).destek(), { durum: 'yok', acik: null });
  const surec = yanit => (dosya, arg, o) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    assert.equal(dosya, 'powershell.exe');
    assert.ok(arg.includes('-EncodedCommand'));
    c.ortam = o.env;
    setImmediate(() => { c.stdout.emit('data', JSON.stringify(yanit(o.env))); c.emit('close', 0); });
    return c;
  };
  const acik = Buffer.from('acik').toString('base64');
  let h = helloWindows({ platform: 'win32', calistir: surec(env => (env.BRIDG3_HELLO_IS === 'imzala' ? { durum: 'tamam', imza: Buffer.from(env.BRIDG3_HELLO_VERI, 'base64').toString('base64'), acik } : { durum: 'var', acik })) });
  assert.deepEqual(await h.destek(), { durum: 'var', acik: Buffer.from('acik').toString('base64url') });
  assert.equal((await h.imzala(Buffer.from('veri'))).imza, Buffer.from('veri').toString('base64url'));
  h = helloWindows({ platform: 'win32', calistir: surec(() => ({ durum: 'UserCanceled' })) });
  await assert.rejects(() => h.imzala(Buffer.from('x')), /iptal edildi/);
  h = helloWindows({ platform: 'win32', calistir: surec(() => ({ durum: 'UserPrefersPassword' })) });
  await assert.rejects(() => h.olustur(), /parolayla açılmaz/);
});

test('hello.js tek modül: kullanıcı başına ayrı terminal anahtarı adı; Orhan eski adı korur; kullanılabilirMi soru sormaz', async () => {
  const { terminalAnahtari, anahtarAdi, kullanilabilirMi, oturumBelgesi, BETIK, ANAHTAR_BETIGI } = require('../ana/hello');
  assert.equal(anahtarAdi('yerel'), 'Bridg3-terminal');
  assert.equal(anahtarAdi('sema'), 'Bridg3-terminal-sema');
  assert.throws(() => anahtarAdi('Sema Ad'), /geçersiz/);
  const adlar = [];
  const surec = (dosya, arg, o) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    adlar.push(o.env.BRIDG3_HELLO_AD);
    assert.equal(Buffer.from(arg.at(-1), 'base64').toString('utf16le'), ANAHTAR_BETIGI);
    setImmediate(() => { c.stdout.emit('data', JSON.stringify({ durum: 'destek' })); c.emit('close', 0); });
    return c;
  };
  await terminalAnahtari({ kullanici: 'yerel', platform: 'win32', calistir: surec }).destek();
  await terminalAnahtari({ kullanici: 'sema', platform: 'win32', calistir: surec }).destek();
  assert.deepEqual(adlar, ['Bridg3-terminal', 'Bridg3-terminal-sema']);
  // Ortak "kullanılabilir mi": UserConsentVerifier betiği, yalnız denetim (soru sormaz); Mac'te süreç açılmaz.
  let ortam = null;
  const kod = k => (dosya, arg, o) => { ortam = o.env; const c = new EventEmitter(); assert.equal(Buffer.from(arg.at(-1), 'base64').toString('utf16le'), BETIK); setImmediate(() => c.emit('close', k)); return c; };
  assert.equal(await kullanilabilirMi({ platform: 'win32', calistir: kod(0) }), true);
  assert.equal(ortam.BRIDG3_HELLO_IS, 'denetle');
  assert.equal(await kullanilabilirMi({ platform: 'win32', calistir: kod(3) }), false);
  assert.equal(await kullanilabilirMi({ platform: 'darwin', calistir: () => { throw new Error('açılmamalı'); } }), false);
  assert.equal(oturumBelgesi({ telefon: 't', acik: 'a', bas: 1, bitis: 2 }, imza.kanonik).toString(), 'kopru-oturum-v1\n{"acik":"a","bas":1,"bitis":2,"telefon":"t","v":1}');
});

test('iki kullanıcı aynı masaüstünde: ayrı kayıt dosyası, ayrı Hello anahtarı, kod kullanıcı için; geçiş oturumu kilitler', async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'uzak-terminal-'));
  let etkin = 'yerel';
  const PC1 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const PC1_ACIK = PC1.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const anahtarlar = { yerel: sahteHello(), sema: sahteHello({ acik: PC1_ACIK }) };
  anahtarlar.sema.imzala = async veri => { anahtarlar.sema.cagri.push('imzala'); return { imza: crypto.sign('sha256', veri, { key: PC1.privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }).toString('base64url'), acik: PC1_ACIK }; };
  const ag = sahteAg();
  let sira = 0;
  const telefon = ag.telefon;
  ag.telefon = async (y, yol, g, b) => (yol === '/eslestir' ? { kod: 200, veri: { token: String(++sira).repeat(64), id: `d1e2f3a4b5c6d7e${sira}`, ad: g.ad, kullanici: { id: etkin } } } : telefon(y, yol, g, b));
  const ut = new UzakTerminal({ dosya: path.join(dizin, 'uzak-terminal.json'), gecmisDosyasi: path.join(dizin, 'gecmis.json'), hello: k => anahtarlar[k], ag, sifre, imza, kullanici: () => etkin });
  const c = await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  etkin = 'sema';
  assert.equal(ut.kayit(), null);
  const r = await ut.kaydol({ ad: 'Win masaüstü', cihaz: 'Win' });
  assert.deepEqual(ag.istekler.filter(i => i.kim === 'makine').map(i => i.g), [{ cihaz: 'Win', kullanici: 'yerel', tur: 'masaustu' }, { cihaz: 'Win', kullanici: 'sema', tur: 'masaustu' }]);
  assert.notEqual(c.kod, r.kod);
  assert.deepEqual([anahtarlar.yerel.cagri.includes('olustur'), anahtarlar.sema.cagri.includes('olustur')], [true, true]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dizin, 'uzak-terminal-sema.json'), 'utf8')).kullanici, 'sema');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dizin, 'uzak-terminal.json'), 'utf8')).kullanici, 'yerel');
  // Sema'nın oturumu Sema'nın anahtarıyla açılır; geçişte kilitlenir.
  await ut.kilidiAc();
  assert.deepEqual([anahtarlar.yerel.cagri.includes('imzala'), anahtarlar.sema.cagri.includes('imzala')], [false, true]);
  const { niyet } = ut.niyetImzala({ tur: 'terminal', cihaz: 'Mac', komut: 'ls', cwd: '', sure: 60000 });
  assert.deepEqual([niyet.v, niyet.kullanici, niyet.telefon], [2, 'sema', r.id]);
  etkin = 'yerel';
  assert.equal(ut.kalan(), 0);
  assert.throws(() => ut.niyetImzala({ tur: 'terminal', cihaz: 'Mac', komut: 'ls', cwd: '', sure: 60000 }), e => e.kilitli === true);
  ut.gecmisEkle({ id: 'a'.repeat(16), komut: 'ls' });
  etkin = 'sema';
  assert.deepEqual(ut.gecmis(), [], 'geçmiş de kullanıcı başına');
  // Sunucu kaydı başka kullanıcıya yazarsa kayıt yapılmaz.
  ag.telefon = async () => ({ kod: 200, veri: { token: 'e'.repeat(64), id: 'e1e2e3e4e5e6e7e8', ad: 'x', kullanici: { id: 'yerel' } } });
  await assert.rejects(() => ut.kaydol({ ad: 'x', cihaz: 'Win' }), /başka kullanıcıya/);
  assert.equal(ut.kayit().id, r.id);
});
