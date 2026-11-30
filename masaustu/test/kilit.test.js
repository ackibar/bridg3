// Masaüstü kilidi (ana/kilit.js, tek kullanıcı): PIN scrypt özetiyle saklanır (düz metin yok). Açılış, uyku, uyanma ve ekran
// kilidi varsayılanda kilitlemez; "Kilitle" ve isteğe bağlı boşta / uyku kilidi kilitler ve kilit yeniden açılışta sürer.
// Touch ID / Hello ya da PIN ile açılır; yanlış PIN'de bekleme; ilk PIN. Electron'a bağlı değildir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { Kilit, PinDeposu, bostaIzle, SCRYPT } = require('../ana/kilit');

function kur({ biyometri = { tur: null }, yol } = {}) {
  yol ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kilit-')), 'kilit.json');
  const depo = new PinDeposu(yol);
  const durum = { degisim: [], zaman: 1e12 };
  const k = new Kilit({ depo, biyometri, simdi: () => durum.zaman, degisti: v => durum.degisim.push(v) });
  return { k, depo, yol, durum };
}

test('PIN düz metin saklanmaz: scrypt özeti ve tuz; dosya 0600; doğru / yanlış PIN', async () => {
  const { depo, yol } = kur();
  await depo.belirle('yerel', '482915');
  const ham = fs.readFileSync(yol, 'utf8');
  assert.ok(!ham.includes('482915'), 'PIN dosyada geçmez');
  const p = JSON.parse(ham).pinler.yerel;
  assert.equal(Buffer.from(p.tuz, 'base64').length, 16);
  assert.equal(Buffer.from(p.ozet, 'base64').length, 32);
  assert.ok(SCRYPT.N >= 1 << 15);
  if (process.platform !== 'win32') assert.equal(fs.statSync(yol).mode & 0o777, 0o600);
  assert.equal(await depo.dogru('yerel', '482915'), true);
  assert.equal(await depo.dogru('yerel', '482916'), false);
  await assert.rejects(depo.belirle('yerel', '12'), /pin_bicim/);
  await assert.rejects(depo.belirle('yerel', 'abcd'), /pin_bicim/);
});

test('açılış kilitsizdir; kilit seçimi yoktur', async () => {
  const { k, durum } = kur();
  const d = await k.basla();
  assert.equal(d.kilitli, false);
  assert.deepEqual(durum.degisim, []);
  assert.equal(d.kullanicilar, undefined);
});

test('"Kilitle" kilit ister; yeniden açılışta da sürer, açılınca kalkar', async () => {
  const { k, depo, yol } = kur();
  await depo.belirle('yerel', '2468');
  await k.basla();
  k.kilitle();
  assert.equal(k.kilitli(), true);
  const yeni = kur({ yol });
  assert.equal((await yeni.k.basla()).kilitli, true);
  await yeni.k.ac({ pin: '2468' });
  assert.equal(yeni.depo.kilitliMi(), false);
  assert.equal((await kur({ yol }).k.basla()).kilitli, false);
});

test('Touch ID ile açılır; biyometri geçmezse kilitli kalır; biyometriyle açılabilene PIN oluşturma hakkı yok', async () => {
  const sorulan = [];
  let gecsin = true;
  const { k } = kur({ biyometri: { tur: 'touchid', dogrula: async n => { sorulan.push(n); if (!gecsin) throw new Error('iptal'); } } });
  await k.basla();
  k.kilitle();
  gecsin = false;
  await assert.rejects(k.ac({ neden: 'Bridg3' }), /iptal/);
  assert.equal(k.kilitli(), true);
  gecsin = true;
  const d = await k.ac({ neden: 'Bridg3' });
  assert.equal(d.kilitli, false);
  assert.equal(d.pinOlustur, false);
  assert.deepEqual(sorulan, ['Bridg3', 'Bridg3']);
});

test('biyometri yokken PIN: ilk kurulumda PIN oluşturulur; sonra yalnız PIN ile girilir', async () => {
  const { k, depo } = kur();
  await k.basla();
  k.kilitle();
  let d = await k.durum();
  assert.equal(d.pinOlustur, true);
  await assert.rejects(k.ac(), /yontem_yok/);
  d = await k.ac({ yeniPin: '2468' });
  assert.equal(d.kilitli, false);
  assert.ok(depo.var('yerel'));
  k.kilitle();
  d = await k.durum();
  assert.deepEqual([d.pin, d.pinOlustur], [true, false]);
  await assert.rejects(k.ac(), /pin_gerek/);
  await assert.rejects(k.ac({ yeniPin: '1111' }), /pin_yetki/);
});

test('yanlış PIN: kilit açılmaz, 5 yanlıştan sonra bekleme (doğru PIN de beklemede reddedilir)', async () => {
  const { k, depo, durum } = kur();
  await depo.belirle('yerel', '2468');
  await k.basla();
  k.kilitle();
  for (let i = 0; i < 5; i++) await assert.rejects(k.ac({ pin: '0000' }), /pin_yanlis/);
  assert.equal(k.kilitli(), true);
  await assert.rejects(k.ac({ pin: '2468' }), e => e.kod === 'pin_bekle' && e.saniye === 30);
  durum.zaman += 31 * 1000;
  assert.equal((await k.ac({ pin: '2468' })).kilitli, false);
});

test('varsayılanda uyku, uyanma, ekran kilidi ve boşta kalma kilitlemez', async () => {
  const pm = Object.assign(new EventEmitter(), { bosta: 24 * 3600, getSystemIdleTime() { return this.bosta; } });
  let n = 0;
  const ayar = {};
  const durdur = bostaIzle({ powerMonitor: pm, sure: () => ayar.kilitSure, uyku: () => ayar.kilitUyku === true, kilitle: () => { n++; }, aralik: 5 });
  for (const o of ['lock-screen', 'suspend', 'resume', 'unlock-screen']) pm.emit(o);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(n, 0);
  ayar.kilitSure = 60; pm.bosta = 0;
  pm.emit('lock-screen'); pm.emit('suspend');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(n, 0);
  durdur();
  const { k } = kur({ biyometri: { tur: 'touchid', dogrula: async () => {} } });
  await k.basla();
  const durdur2 = bostaIzle({ powerMonitor: pm, sure: () => 0, kilitle: () => k.bostaKilitle(), aralik: 5 });
  pm.emit('lock-screen'); pm.emit('suspend'); pm.emit('resume'); pm.emit('unlock-screen');
  assert.equal(k.kilitli(), false);
  durdur2();
});

test('isteğe bağlı kilit: boşta süre dolunca; ekran kilidi / uyku anahtarı açıksa', async () => {
  const pm = Object.assign(new EventEmitter(), { bosta: 0, getSystemIdleTime() { return this.bosta; } });
  let sure = 5, n = 0;
  const durdur = bostaIzle({ powerMonitor: pm, sure: () => sure, kilitle: () => { n++; }, aralik: 5 });
  pm.bosta = 4 * 60;
  await new Promise(r => setTimeout(r, 20));
  assert.equal(n, 0);
  pm.bosta = 5 * 60;
  await new Promise(r => setTimeout(r, 20));
  assert.ok(n > 0);
  durdur();
  n = 0; sure = 0;
  let uyku = false;
  const durdur2 = bostaIzle({ powerMonitor: pm, sure: () => sure, uyku: () => uyku, kilitle: () => { n++; }, aralik: 5 });
  pm.emit('lock-screen');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(n, 0, 'anahtar kapalıyken kilitlemez');
  uyku = true;
  pm.emit('lock-screen');
  assert.equal(n, 1);
  pm.emit('suspend');
  assert.equal(n, 2);
  durdur2();
});

test('güvenlik: terminal-yaz ve terminal-boyut korunanIpc ve gönderici denetimindedir; tüm pencerelerde webSecurity açıktır', () => {
  const anaKod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  const katmanKod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'katman.js'), 'utf8');
  const acilirKod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'acilir.js'), 'utf8');
  const acilirBaglaKod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'acilir-bagla.js'), 'utf8');
  assert.match(anaKod, /korunanIpc\.on\('terminal-yaz',.*e\.sender === pencere\.webContents/);
  assert.match(anaKod, /korunanIpc\.on\('terminal-boyut',.*e\.sender === pencere\.webContents/);
  assert.doesNotMatch(anaKod, /ipcMain\.on\('terminal-(yaz|boyut)'/);
  assert.match(katmanKod, /webSecurity:\s*true/);
  assert.match(acilirKod, /webSecurity:\s*true/);
  assert.match(acilirBaglaKod, /ipcMain\.handle\('acilir-dene',[\s\S]*?e\.sender !== p\.webContents/);
});
