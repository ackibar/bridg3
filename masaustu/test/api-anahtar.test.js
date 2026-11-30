'use strict';
// Mac-API anahtarı: biçim denetimi, şifreli saklama, yalnız maske, silince kapanma, anahtar yokken açılamama.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { kur, DOSYA } = require('../ana/api-anahtar');

const ANAHTAR = 'sk-ant-test0-ABCDEFGHWXYZ';
const sahteDepo = (var_ = true) => ({
  isEncryptionAvailable: () => var_,
  encryptString: m => Buffer.from(`SIFRELI:${Buffer.from(m).toString('hex')}`),
  decryptString: b => Buffer.from(b.toString().replace('SIFRELI:', ''), 'hex').toString(),
});
function ortam(depo = sahteDepo()) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'api-anahtar-'));
  let ayar = {};
  const a = kur({ safeStorage: depo, dizin, anaDizin: 'ana', harcamaDizin: dizin, ayarOku: () => ayar, ayarGuncelle: (_d, fn) => fn(ayar) });
  return { a, dizin, ayar: () => ayar };
}

test('kaydet: yalnız sk-ant- biçimi kabul edilir; diske düz yazılmaz; arayüze yalnız maske gider', () => {
  const { a, dizin } = ortam();
  for (const kotu of ['', 'abc', 'sk-test-openai-xxxx', 'sk-ant-kisa', null]) assert.throws(() => a.kaydet(kotu), /invalid api key format/);
  const d = a.kaydet(`  ${ANAHTAR} `);
  assert.equal(d.var, true); assert.equal(d.maske, 'sk-ant-…WXYZ');
  assert.ok(!JSON.stringify(d).includes('ABCDEFGH'));
  assert.ok(!fs.readFileSync(path.join(dizin, DOSYA), 'utf8').includes('ABCDEFGH'));
  assert.equal(a.oku(), ANAHTAR);
});

test('hata iletileri anahtarı içermez', () => {
  const { a } = ortam();
  try { a.kaydet(ANAHTAR.replace('sk-ant-', 'sk-xxx-')); } catch (e) { assert.ok(!e.message.includes('ABCDEFGH')); }
});

test('şifreleme yoksa kaydedilmez', () => {
  const { a } = ortam(sahteDepo(false));
  assert.throws(() => a.kaydet(ANAHTAR), /encryption unavailable/);
});

test('anahtar yokken açılamaz; açıkken silince işçi kapanır; sınır doğrulanır', () => {
  const { a, ayar } = ortam();
  assert.throws(() => a.ayarla({ acik: true }), /api key missing/);
  a.kaydet(ANAHTAR);
  assert.equal(a.ayarla({ acik: true }).acik, true); assert.equal(ayar().api_isci_acik, true);
  assert.equal(a.durum().sinir, 100);
  assert.equal(a.ayarla({ sinir: 250 }).sinir, 250);
  for (const kotu of [0, -5, NaN, 'x', 1e9]) assert.throws(() => a.ayarla({ sinir: kotu }), /invalid limit/);
  const d = a.sil();
  assert.equal(d.var, false); assert.equal(d.acik, false); assert.equal(a.oku(), null);
});

test('kendini onarma: soket dosyası silinirse durum() soketi yeniden kurar', async () => {
  const { a, dizin } = ortam();
  a.kaydet(ANAHTAR);
  const soketYolu = path.join(dizin, 'test-onarma.sock');
  const s = a.sunucuBaslat(soketYolu);
  await new Promise(r => s.on('listening', r));
  assert.equal(fs.existsSync(soketYolu), true);

  // Soket dosyasını silelim (duman veya kaza simülasyonu)
  fs.unlinkSync(soketYolu);
  assert.equal(fs.existsSync(soketYolu), false);

  // durum() çağrıldığında kendini onarmalı
  const d = a.durum();
  assert.equal(d.var, true);
  const onarilan = a.sunucuAl();
  if (!onarilan.listening) await new Promise(r => onarilan.on('listening', r));
  assert.equal(fs.existsSync(soketYolu), true);

  // Servis soketten anahtarı alabilmeli
  const alinan = await require('../../yerel/api-isci').anahtarIste(soketYolu);
  assert.equal(alinan, ANAHTAR);

  a.sunucuDurdur();
  assert.equal(fs.existsSync(soketYolu), false);
});

test('duman ortamı: BRIDG3_DUMAN varken sunucuBaslat yol belirtilmedikçe soket kurmaz, durum() soket kurmaz', () => {
  const { a, dizin } = ortam();
  const yedek = process.env.BRIDG3_DUMAN;
  try {
    process.env.BRIDG3_DUMAN = path.join(dizin, 'rapor.json');
    // Soket yolu sabit: açık Bridg3'ün soketi zaten olabilir. Beklenen: test ona dokunmaz (yoksa kurmaz, varsa değiştirmez).
    const iz = () => { try { const st = fs.statSync(a.soketYolu()); return `${st.ino}:${st.mtimeMs}`; } catch { return null; } };
    const once = iz();
    const s = a.sunucuBaslat();
    assert.equal(s, null);
    assert.equal(iz(), once);

    // durum() da soket kurmamalı
    a.durum();
    assert.equal(iz(), once);
  } finally {
    if (yedek !== undefined) process.env.BRIDG3_DUMAN = yedek;
    else delete process.env.BRIDG3_DUMAN;
  }
});
