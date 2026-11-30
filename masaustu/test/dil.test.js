// Masaüstünde dil: seçim ayar.json'a kalıcı yazılır ('oto' → sistem dili, Türkçe dışı İngilizce); menüler seçilen dilde
// kurulur; ana sürecin metinleri (Hello, hata) etkin dili izler. Electron gerekmez (ana/ayar.js, ana/menu.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ayarDeposu } = require('../ana/ayar');
const { tepsiSablonu, macUygulamaSablonu } = require('../ana/menu');
const { cevirici, dilKur, t } = require('../ana/dil');

const geciciYol = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-dil-')), 'ayar.json');

test('dil seçimi kalıcı: yazılır, yeniden okununca aynı; oto sistem diline göre', () => {
  const yol = geciciYol();
  let sistem = 'tr-TR';
  const depo = () => ayarDeposu({ yol: () => yol, varsayilan: { yaziBoyu: 'orta' }, sistemDili: () => sistem });
  // Hiç seçilmemiş: oto; sistem Türkçe → tr, başka dil → en.
  assert.equal(depo().al().dilTercih, 'oto');
  assert.equal(depo().al().dil, 'tr');
  sistem = 'de-DE';
  assert.equal(depo().al().dil, 'en');
  // Seçim yazılır; yeni depo (uygulama yeniden açılmış gibi) aynısını okur, sistem dili artık etkilemez.
  sistem = 'tr-TR';
  assert.equal(depo().guncelle({ dil: 'en' }).dil, 'en');
  assert.equal(JSON.parse(fs.readFileSync(yol, 'utf8')).dil, 'en');
  const yeniden = depo().al();
  assert.equal(yeniden.dilTercih, 'en');
  assert.equal(yeniden.dil, 'en');
  // Öbür ayarlar dili bozmaz; bilinmeyen dil yok sayılır; otomatiğe dönülebilir.
  depo().guncelle({ yaziBoyu: 'buyuk' });
  assert.equal(depo().al().dil, 'en');
  depo().guncelle({ dil: 'de' });
  assert.equal(depo().al().dilTercih, 'en');
  assert.equal(depo().guncelle({ dil: 'oto' }).dil, 'tr');
  assert.equal(depo().al().yaziBoyu, 'buyuk');
});

test('menü şablonu seçilen dilde (tepsi ve Mac uygulama menüsü)', () => {
  const eylem = { ac() {}, git() {}, cik() {} };
  const etiketler = s => s.flatMap(o => [o.label, ...(o.submenu ? etiketler(o.submenu) : [])]).filter(Boolean);
  const en = etiketler([...tepsiSablonu(cevirici('en'), eylem), ...macUygulamaSablonu(cevirici('en'), eylem)]);
  const tr = etiketler([...tepsiSablonu(cevirici('tr'), eylem), ...macUygulamaSablonu(cevirici('tr'), eylem)]);
  for (const ad of ['Open Bridg3', 'Chat', 'Library', 'Settings', 'Emergency exit', 'Quit', 'Edit', 'View']) assert.ok(en.includes(ad), ad);
  for (const ad of ['Bridg3\'ü aç', 'Sohbet', 'Kütüphane', 'Ayarlar', 'Acil çıkış', 'Çık']) assert.ok(tr.includes(ad), ad);
  assert.ok(en.every(e => !/[çğıöşüÇĞİÖŞÜ]/.test(e)), 'İngilizce menüde Türkçe kalmadı');
  assert.ok(en.every(e => !e.startsWith('masaustu.')), 'eksik anahtar yok');
});

test('ana sürecin metinleri etkin dili izler (Hello, kullanıcı geçişi)', async () => {
  const { helloDogrula } = require('../ana/hello');
  try {
    dilKur('en', 'tr-TR');
    assert.equal(t('masaustu.hello.devam', { ad: 'Sema' }), 'Bridg3: continue as Sema');
    await assert.rejects(helloDogrula('x', { platform: 'darwin' }), /only on Windows/);
    dilKur('oto', 'tr-TR');
    await assert.rejects(helloDogrula('x', { platform: 'darwin' }), /yalnız Windows/);
  } finally { dilKur('tr'); }
});
