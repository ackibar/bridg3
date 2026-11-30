'use strict';
// Mac-GA (Gemini API) anahtarı: biçim denetimi, safeStorage şifreli saklama (gemini-anahtar.bin), yalnız maske,
// silince kapanma, anahtar yokken açılamama, varsayılan 40 $ sınır, model ayarı, soket onarma ve BRIDG3_DUMAN koruması.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { kur, DOSYA } = require('../ana/ga-anahtar');

const ANAHTAR = 'AIzaSyTEST-FAKE-xxxxxxxxxxxxxxxxxxxxx';
const sahteDepo = (var_ = true) => ({
  isEncryptionAvailable: () => var_,
  encryptString: m => Buffer.from(`SIFRELI:${Buffer.from(m).toString('hex')}`),
  decryptString: b => Buffer.from(b.toString().replace('SIFRELI:', ''), 'hex').toString(),
});
function ortam(depo = sahteDepo()) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ga-anahtar-'));
  let ayar = {};
  const a = kur({ safeStorage: depo, dizin, anaDizin: 'ana', harcamaDizin: dizin, ayarOku: () => ayar, ayarGuncelle: (_d, fn) => fn(ayar) });
  return { a, dizin, ayar: () => ayar };
}

test('kaydet: yalnız AIza biçimi kabul edilir; diske düz yazılmaz; arayüze yalnız maske gider', () => {
  const { a, dizin } = ortam();
  assert.equal(DOSYA, 'gemini-anahtar.bin');
  for (const kotu of ['', 'abc', 'sk-ant-test0-ABCDEFGH', 'AIzaKisa', null]) assert.throws(() => a.kaydet(kotu), /invalid gemini api key format/);
  const d = a.kaydet(`  ${ANAHTAR} `);
  assert.equal(d.var, true);
  assert.equal(d.maske, 'AIza…xxxx');
  assert.ok(!JSON.stringify(d).includes('SahteTestAnahtari'));
  assert.ok(!fs.readFileSync(path.join(dizin, DOSYA), 'utf8').includes('SahteTestAnahtari'));
  assert.equal(a.oku(), ANAHTAR);
});

test('hata iletileri anahtarı içermez ve şifreleme yoksa kaydedilmez', () => {
  const { a } = ortam();
  try { a.kaydet(ANAHTAR.replace('AIza', 'XXza')); } catch (e) { assert.ok(!e.message.includes('SahteTestAnahtari')); }
  const { a: a2 } = ortam(sahteDepo(false));
  assert.throws(() => a2.kaydet(ANAHTAR), /encryption unavailable/);
});

test('anahtar yokken açılamaz; varsayılan 40 $; model ayarları doğrulanır; silince işçi kapanır', () => {
  const { a, ayar } = ortam();
  assert.throws(() => a.ayarla({ acik: true }), /gemini api key missing/);
  a.kaydet(ANAHTAR);
  assert.equal(a.ayarla({ acik: true }).acik, true);
  assert.equal(ayar().ga_isci_acik, true);
  assert.equal(a.durum().sinir, 40);
  assert.equal(a.ayarla({ sinir: 60 }).sinir, 60);
  assert.equal(ayar().ga_aylik_sinir_usd, 60);
  for (const kotu of [0, -5, NaN, 'x', 1e9]) assert.throws(() => a.ayarla({ sinir: kotu }), /invalid limit/);

  const m = a.ayarla({ model: 'gemini-3-flash', modelGuclu: 'gemini-3-pro' });
  assert.equal(m.model, 'gemini-3-flash');
  assert.equal(m.modelGuclu, 'gemini-3-pro');
  assert.throws(() => a.ayarla({ model: 'claude-sonnet' }), /invalid model/);

  const d = a.sil();
  assert.equal(d.var, false);
  assert.equal(d.acik, false);
  assert.equal(ayar().ga_isci_acik, false);
  assert.equal(a.oku(), null);
});

test('kendini onarma: soket dosyası silinirse durum() soketi yeniden kurar', async () => {
  const { a, dizin } = ortam();
  a.kaydet(ANAHTAR);
  const soketYolu = path.join(dizin, 'ga-onarma.sock');
  const s = a.sunucuBaslat(soketYolu);
  await new Promise(r => s.on('listening', r));
  assert.equal(fs.existsSync(soketYolu), true);

  fs.unlinkSync(soketYolu);
  assert.equal(fs.existsSync(soketYolu), false);

  const d = a.durum();
  assert.equal(d.var, true);
  const onarilan = a.sunucuAl();
  if (!onarilan.listening) await new Promise(r => onarilan.on('listening', r));
  assert.equal(fs.existsSync(soketYolu), true);

  const alinan = await require('../../yerel/ga-isci').anahtarIste(soketYolu);
  assert.equal(alinan, ANAHTAR);

  a.sunucuDurdur();
  assert.equal(fs.existsSync(soketYolu), false);
});

test('duman ortamı: BRIDG3_DUMAN varken sunucuBaslat yol belirtilmedikçe soket kurmaz, durum() soket kurmaz', () => {
  const { a, dizin } = ortam();
  const yedek = process.env.BRIDG3_DUMAN;
  try {
    process.env.BRIDG3_DUMAN = path.join(dizin, 'rapor.json');
    const iz = () => { try { const st = fs.statSync(a.soketYolu()); return `${st.ino}:${st.mtimeMs}`; } catch { return null; } };
    const once = iz();
    const s = a.sunucuBaslat();
    assert.equal(s, null);
    assert.equal(iz(), once);

    a.durum();
    assert.equal(iz(), once);
  } finally {
    if (yedek !== undefined) process.env.BRIDG3_DUMAN = yedek;
    else delete process.env.BRIDG3_DUMAN;
  }
});

test('kaydet: kopyalarken karışan satır sonu, görünmez karakter, tırnak ve GEMINI_API_KEY= öneki temizlenir', () => {
  for (const kirli of [
    `"${ANAHTAR}"`,
    `${ANAHTAR.slice(0, 15)}\n${ANAHTAR.slice(15)}`,
    `​${ANAHTAR}﻿`,
    `GEMINI_API_KEY=${ANAHTAR}`,
    `export GEMINI_API_KEY='${ANAHTAR}'`,
  ]) {
    const { a } = ortam();
    a.kaydet(kirli);
    assert.equal(a.oku(), ANAHTAR);
  }
  const { a } = ortam();
  try { a.kaydet('XXzaSySahteTestAnahtari1234567890WXYZ'); assert.fail('kabul etmemeliydi'); }
  catch (e) { assert.match(e.message, /invalid gemini api key format \(\d+ chars, must start with AIza or AQ\.\)/); assert.ok(!e.message.includes('SahteTestAnahtari')); }
});

test('kaydet: AI Studio\'nun yeni AQ. biçimli anahtarı kabul edilir, maskelenir, metinden gizlenir', () => {
  const AQ = 'AQ.SahteYeniBicimAnahtar_1234567890abcdefghijklmnopqrs';
  const { a, dizin } = ortam();
  const d = a.kaydet(`\n${AQ}\n`);
  assert.equal(d.var, true);
  assert.equal(d.maske, `AQ.S…${AQ.slice(-4)}`);
  assert.equal(a.oku(), AQ);
  assert.ok(!fs.readFileSync(path.join(dizin, DOSYA), 'utf8').includes('SahteYeniBicim'));
  const gaIsci = require('../../yerel/ga-isci');
  assert.ok(!gaIsci.anahtariGizle(`401 hata ${AQ} bitti`).includes('SahteYeniBicim'));
});
