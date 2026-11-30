const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const kuyruk = require('./masaustu-kuyruk');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'masaustu-kuyruk-'));

test('yaz: 0600 dosya, yalnız tanınan alanlar; geçersiz kimlik ya da tür yazılmaz', () => {
  const d = geciciDizin();
  const dosya = kuyruk.yaz(d, { id: 'k1', tur: 'yeni', cwd: '/x', istem: 'merhaba', kullanici: 'yerel', fazla: 'yok' });
  assert.strictEqual(dosya, path.join(d, 'masaustu-bekleyen', 'k1.json'));
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(dosya).mode & 0o777, 0o600);
  const k = kuyruk.oku(dosya);
  assert.strictEqual(k.istem, 'merhaba');
  assert.strictEqual(k.fazla, undefined);
  assert.deepStrictEqual(kuyruk.bekleyenler(d), ['k1.json']); // geçici dosya kalmaz
  assert.throws(() => kuyruk.yaz(d, { id: '-x', tur: 'yeni' }));
  assert.throws(() => kuyruk.yaz(d, { id: 'k2', tur: 'sil' }));
  assert.throws(() => kuyruk.yaz(d, { id: 'k3', tur: 'surdur', oturum: '../a' }));
});

test('sahiplenme yarışı: aynı dosyayı yalnız biri alır; servis geri aldıysa masaüstü alamaz, masaüstü aldıysa servis geri alamaz', () => {
  const d = geciciDizin();
  const dosya = kuyruk.yaz(d, { id: 'y1', tur: 'yeni' });
  const ilk = kuyruk.sahiplen(dosya), ikinci = kuyruk.sahiplen(dosya);
  assert.ok(ilk && ilk.endsWith('y1.alindi'));
  assert.strictEqual(ikinci, null);
  assert.strictEqual(kuyruk.geriAl(dosya), false); // masaüstü aldı: servis arka plana düşmez

  const dosya2 = kuyruk.yaz(d, { id: 'y2', tur: 'yeni' });
  assert.strictEqual(kuyruk.geriAl(dosya2), true); // servis önce davrandı
  assert.strictEqual(kuyruk.sahiplen(dosya2), null);
  assert.strictEqual(kuyruk.geriAl(dosya2), false);
});

test('geri düşüş zamanlayıcısı: 15 sn bekler; alınmamışsa true, alınmışsa false', async () => {
  const d = geciciDizin();
  let bekleme = null, calistir = null;
  const zamanla = (fn, ms) => { bekleme = ms; calistir = fn; };
  const dosya = kuyruk.yaz(d, { id: 'z1', tur: 'yeni' });
  const p = kuyruk.geriDusus(dosya, { zamanla });
  assert.strictEqual(bekleme, kuyruk.BEKLEME_MS);
  assert.strictEqual(kuyruk.BEKLEME_MS, 15000);
  calistir();
  assert.strictEqual(await p, true);
  assert.strictEqual(fs.existsSync(dosya), false);

  const dosya2 = kuyruk.yaz(d, { id: 'z2', tur: 'yeni' });
  const p2 = kuyruk.geriDusus(dosya2, { zamanla });
  kuyruk.sahiplen(dosya2); // masaüstü süre dolmadan aldı
  calistir();
  assert.strictEqual(await p2, false);
});

test('bayat temizlik: eski .alindi ve geçici dosyalar silinir, bekleyen komut kalır', () => {
  const d = geciciDizin();
  const dosya = kuyruk.yaz(d, { id: 'b1', tur: 'yeni' });
  const alindi = kuyruk.sahiplen(kuyruk.yaz(d, { id: 'b2', tur: 'yeni' }));
  kuyruk.bayatTemizle(d, Date.now());
  assert.ok(fs.existsSync(alindi)); // yeni: kalır
  kuyruk.bayatTemizle(d, Date.now() + 11 * 60000);
  assert.ok(!fs.existsSync(alindi));
  assert.ok(fs.existsSync(dosya));
});
