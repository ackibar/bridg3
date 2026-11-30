// Kilit sınırları (tek kullanıcı): PIN biçimi, depo bozuk dosya, yanlış PIN sayacı, pinDegistir / biyometriAyarla kuralları,
// boşta izleme eşikleri. Electron'a bağlı değildir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Kilit, KilitHatasi, PinDeposu, bostaIzle, PIN_KALIBI, YANLIS_SINIR } = require('../ana/kilit');

function kur({ biyometri = { tur: null }, yol } = {}) {
  yol ||= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kilit-sinir-')), 'kilit.json');
  const depo = new PinDeposu(yol);
  const durum = { degisim: [], zaman: 1e12 };
  const k = new Kilit({ depo, biyometri, simdi: () => durum.zaman, degisti: v => durum.degisim.push(v) });
  return { k, depo, yol, durum };
}

test('sabitler: PIN 4-12 hane, 5 yanlış sınırı; biçim sınırları tam', () => {
  assert.equal(YANLIS_SINIR, 5);
  for (const pin of ['0000', '1234', '123456789012']) assert.equal(PIN_KALIBI.test(pin), true, pin);
  for (const pin of ['123', '1234567890123', ' 1234', '1234 ', '1234\n', '', 'abcd', '12a4', '１２３４']) {
    assert.equal(PIN_KALIBI.test(pin), false, JSON.stringify(pin));
  }
  assert.equal(PIN_KALIBI.test(1234), true, 'sayı String() ile denetlenir');
});

test('PIN biçimi depoda: 4 ve 12 hane kabul, 3 / 13 hane reddedilir; geçersiz yazım eskisini bozmaz', async () => {
  const { depo } = kur();
  await depo.belirle('yerel', '0000');
  assert.equal(await depo.dogru('yerel', '0000'), true);
  await depo.belirle('yerel', '123456789012');
  assert.equal(await depo.dogru('yerel', '123456789012'), true);
  assert.equal(await depo.dogru('yerel', '1234567890123'), false, '13 hane doğrulanmaz');
  await assert.rejects(depo.belirle('yerel', '123'), e => e instanceof KilitHatasi && e.kod === 'pin_bicim');
  await assert.rejects(depo.belirle('yerel', ' 1234'), /pin_bicim/);
  assert.equal(await depo.dogru('yerel', '123456789012'), true, 'başarısız yazım önceki PINi korur');
  await depo.belirle('yerel', 482915);
  assert.equal(await depo.dogru('yerel', '482915'), true, 'sayı PIN kabul edilir');
});

test('depo: eksik / bozuk dosya boş sayılır; kilitli ve biyometri yazımı PINleri korur; eski kişi kayıtları durur', () => {
  const { depo, yol } = kur();
  assert.deepEqual(depo.oku(), { pinler: {} });
  assert.equal(depo.var('yerel'), false);
  assert.equal(depo.kilitliMi(), false);
  assert.equal(depo.biyometriSecimi('yerel'), undefined);
  fs.mkdirSync(path.dirname(yol), { recursive: true });
  fs.writeFileSync(yol, '{bozuk');
  assert.deepEqual(depo.oku(), { pinler: {} });
  fs.writeFileSync(yol, JSON.stringify({ pinler: null, kilitli: true }));
  assert.equal(depo.kilitliMi(), false);
  fs.writeFileSync(yol, JSON.stringify({ pinler: {}, biyometri: { yerel: 'evet' } }));
  assert.equal(depo.biyometriSecimi('yerel'), undefined, 'boolean olmayan seçim yok sayılır');
  fs.writeFileSync(yol, JSON.stringify({ pinler: { yerel: { tuz: 'x', ozet: 'y' }, sema: { tuz: 'x', ozet: 'y' } }, kilitli: true, biyometri: { yerel: false } }));
  assert.equal(depo.kilitliMi(), true);
  depo.kilitliYaz(false);
  assert.ok(depo.var('yerel'), 'kilit yazımı PINi silmez');
  depo.biyometriYaz('yerel', true);
  assert.equal(depo.biyometriSecimi('yerel'), true);
  depo.sil('yerel');
  assert.equal(depo.var('yerel'), false);
  assert.ok(depo.var('sema'), 'eski kişi kaydı silinmez');
});

test('yanlış sayaç: ilk 4 beklemesiz, 5. 30 sn, 6. 60 sn, 7. 120 sn; tam bitiş anında açılır', () => {
  const { k, durum } = kur();
  for (let i = 1; i <= 4; i++) {
    k.yanlisSay();
    assert.doesNotThrow(() => k.beklemeDenetle(), `${i}. yanlışta bekleme yok`);
  }
  k.yanlisSay();
  assert.equal(k.yanlis.bekle, durum.zaman + 30_000);
  assert.throws(() => k.beklemeDenetle(), e => e.kod === 'pin_bekle' && e.saniye === 30);
  durum.zaman += 29_999;
  assert.throws(() => k.beklemeDenetle(), e => e.kod === 'pin_bekle' && e.saniye === 1, 'kalan 1 ms 1 sn sayılır');
  durum.zaman += 1;
  assert.doesNotThrow(() => k.beklemeDenetle(), 'tam bitiş anında bekleme kalkar');
  k.yanlisSay();
  assert.equal(k.yanlis.bekle, durum.zaman + 60_000, '6. yanlış 60 sn');
  k.yanlisSay();
  assert.equal(k.yanlis.bekle, durum.zaman + 120_000, '7. yanlış 120 sn');
});

test('başarılı açılış yanlış sayacını sıfırlar: 4 yanlış sonrası doğru PIN, yeni 4 yanlışı beklemesiz bırakır', async () => {
  const { k, depo } = kur();
  await depo.belirle('yerel', '2468');
  await k.basla();
  k.kilitle();
  for (let i = 0; i < 4; i++) await assert.rejects(k.ac({ pin: '0000' }), /pin_yanlis/);
  await k.ac({ pin: '2468' });
  assert.equal(k.yanlis.n, 0);
  k.kilitle();
  for (let i = 0; i < 4; i++) await assert.rejects(k.ac({ pin: '0000' }), /pin_yanlis/);
  assert.doesNotThrow(() => k.beklemeDenetle(), 'sayaç sıfırdan başladı');
});

test('ac: yetkisiz / biçimsiz ilk PIN, PINsiz yanlış sayımı; zaten açıkken doğrulama kilit olayı yaymaz', async () => {
  const { k, depo, durum } = kur();
  await k.basla();
  k.kilitle();
  await assert.rejects(k.ac({ pin: '2468' }), /pin_yanlis/, 'PIN yokken PIN denemesi yanlış sayılır');
  assert.equal(k.yanlis.n, 1);
  await assert.rejects(k.ac({ yeniPin: 'abc' }), /pin_bicim/);
  assert.equal(k.kilitli(), true);
  await k.ac({ yeniPin: '2468' });
  assert.equal(durum.degisim.join(), 'true,false');
  await assert.rejects(k.ac({ yeniPin: '1111' }), /pin_yetki/, 'PIN varken ilk PIN hakkı yok');
  await k.ac({ pin: '2468' });
  assert.equal(durum.degisim.join(), 'true,false', 'açıkken tekrar doğrulama olay yaymaz');
  assert.ok(depo.var('yerel'));
});

test('pinDegistir: PIN yokken eski sorulmaz; biçimsiz yeni PIN eskisini korur; bekleme değişimi engeller; kilitliyken reddedilir', async () => {
  const { k, depo, durum } = kur();
  await k.basla();
  await k.pinDegistir({ yeni: '2468' });
  assert.equal(await depo.dogru('yerel', '2468'), true);
  await assert.rejects(k.pinDegistir({ eski: '2468', yeni: 'abc' }), /pin_bicim/);
  assert.equal(await depo.dogru('yerel', '2468'), true);
  await assert.rejects(k.pinDegistir({ eski: '0000', yeni: '1357' }), /pin_yanlis/);
  for (let i = 0; i < 4; i++) await assert.rejects(k.pinDegistir({ eski: '0000', yeni: '1357' }), /pin_yanlis/);
  await assert.rejects(k.pinDegistir({ eski: '2468', yeni: '1357' }), e => e.kod === 'pin_bekle');
  durum.zaman += 31_000;
  await k.pinDegistir({ eski: '2468', yeni: '1357' });
  assert.equal(await depo.dogru('yerel', '1357'), true);
  k.kilitle();
  await assert.rejects(k.pinDegistir({ eski: '1357', yeni: '2468' }), /pin_yetki/);
});

test('pinDegistir: PIN kaldırma yalnız biyometriyle açılabiliyorsa; biyometri yoksa reddedilir', async () => {
  const bio = kur({ biyometri: { tur: 'touchid', dogrula: async () => {} } });
  await bio.depo.belirle('yerel', '2468');
  await bio.k.basla();
  await bio.k.pinDegistir({ eski: '2468', yeni: null });
  assert.equal(bio.depo.var('yerel'), false);
  const yok = kur();
  await yok.depo.belirle('yerel', '2468');
  await assert.rejects(yok.k.pinDegistir({ eski: '2468', yeni: null }), /pin_kaldirilamaz/);
  assert.equal(yok.depo.var('yerel'), true);
});

test('biyometriAyarla: kilitliyken reddedilir; PIN yokken kapatılamaz, PIN varsa kapanır; kapalıyken Touch ID sorulmaz', async () => {
  const sorulan = [];
  const { k, depo } = kur({ biyometri: { tur: 'touchid', dogrula: async n => { sorulan.push(n); } } });
  await k.basla();
  assert.equal((await k.durum()).bio, true, 'varsayılan açık');
  await assert.rejects(k.biyometriAyarla(false), /biyometri_pin_gerek/);
  await depo.belirle('yerel', '2468');
  await k.biyometriAyarla(false);
  k.kilitle();
  await assert.rejects(k.biyometriAyarla(true), /pin_yetki/);
  await assert.rejects(k.ac(), e => e.kod === 'biyometri_kapali');
  assert.deepEqual(sorulan, []);
  await k.ac({ pin: '2468' });
  await k.biyometriAyarla(true);
  k.kilitle();
  assert.equal((await k.ac({ neden: 'Bridg3' })).kilitli, false);
  assert.deepEqual(sorulan, ['Bridg3']);
});

test('acmaYolu ve bostaKilitle: açacak yol yoksa kilitlemez, varsa bir kez kilitler', async () => {
  const { k, depo, durum } = kur();
  await k.basla();
  assert.equal(k.acmaYolu(), false);
  assert.equal(k.bostaKilitle(), false, 'PIN ve biyometri yok: kilitlenirse açılamaz');
  await depo.belirle('yerel', '2468');
  assert.equal(k.bostaKilitle(), true);
  assert.equal(k.bostaKilitle(), false, 'kilitliyken yinelemez');
  k.kilitle();
  assert.deepEqual(durum.degisim, [true], 'ikinci kilitle olayı yinelemez');
});

test('boşta izleme: eşik tam dakikada, 1 sn altında değil; 0 / negatif / geçersiz süre kapalı', async () => {
  const pm = Object.assign(new EventEmitter(), { bosta: 0, getSystemIdleTime() { return this.bosta; } });
  let n = 0;
  const durdur = bostaIzle({ powerMonitor: pm, sure: () => '5', kilitle: () => { n++; }, aralik: 5 });
  pm.bosta = 5 * 60 - 1;
  await new Promise(r => setTimeout(r, 20));
  assert.equal(n, 0, 'eşiğin 1 sn altında kilitlemez');
  pm.bosta = 5 * 60;
  await new Promise(r => setTimeout(r, 20));
  assert.ok(n >= 1, 'tam eşikte kilitler; sayı dizgesi de kabul');
  durdur();
  n = 0;
  const durdur2 = bostaIzle({ powerMonitor: pm, sure: () => -1, kilitle: () => { n++; }, aralik: 5 });
  await new Promise(r => setTimeout(r, 20));
  durdur2();
  assert.equal(n, 0, 'negatif süre kapalı');
  const durdur3 = bostaIzle({ powerMonitor: pm, sure: () => NaN, kilitle: () => { n++; }, aralik: 5 });
  await new Promise(r => setTimeout(r, 20));
  durdur3();
  assert.equal(n, 0, 'geçersiz süre kapalı');
});

test('boşta izleme: uyku yalnız true dönerse kilitler; durdurunca dinleyiciler kalkar', () => {
  const pm = Object.assign(new EventEmitter(), { bosta: 0, getSystemIdleTime() { return this.bosta; } });
  let n = 0, uyku = 1;
  const durdur = bostaIzle({ powerMonitor: pm, sure: () => 0, uyku: () => uyku, kilitle: () => { n++; }, aralik: 60_000 });
  pm.emit('lock-screen');
  pm.emit('suspend');
  assert.equal(n, 0, 'truthy ama true olmayan değer kilitlemez');
  uyku = true;
  pm.emit('suspend');
  assert.equal(n, 1);
  assert.equal(pm.listenerCount('lock-screen'), 1);
  assert.equal(pm.listenerCount('suspend'), 1);
  durdur();
  assert.equal(pm.listenerCount('lock-screen'), 0);
  assert.equal(pm.listenerCount('suspend'), 0);
  pm.emit('suspend');
  assert.equal(n, 1, 'durdurunca dinlemez');
});

