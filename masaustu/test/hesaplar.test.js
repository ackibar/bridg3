require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Yerel hesaplar (ana/hesaplar.js): iki Claude hesabı tek uygulamada. Ek hesap yalnız dizini varsa; deneme örneği
// gerçek Ek hesaba bakmaz; sohbet ortamı hesabın dizinleriyle; eski --profil bayrağı tanınır.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { hesaplariCoz, hesapOrtami, hesapOzeti, eskiProfilMi } = require('../ana/hesaplar');
const { ayarDeposu } = require('../ana/ayar');

const EV = path.join(path.sep, 'ev', 'yerel');
const K1 = path.join(EV, '.cihaz-koprusu'), K2 = path.join(EV, '.cihaz-koprusu-2');

test('hesaplar: Ek hesap dizini yoksa tek hesap (seçim görünmez)', () => {
  const l = hesaplariCoz({ env: {}, ev: EV, ayarOku: () => ({ cihaz: 'Mac' }), varMi: () => false });
  assert.deepEqual(l, [{ no: 1, kopru: K1, claude: null, cihaz: 'Mac', ortamdanKopru: false }]);
});

test('hesaplar: Ek hesap varsa Claude dizini ayar.json claude_dizin, yoksa ~/.claude-ikinci', () => {
  const ayar = { [K1]: { cihaz: 'Mac' }, [K2]: { cihaz: 'Mac-2' } };
  const l = hesaplariCoz({ env: {}, ev: EV, ayarOku: d => ayar[d] || {}, varMi: d => d === K2 });
  assert.deepEqual(l.map(h => [h.no, h.kopru, h.claude, h.cihaz]), [[1, K1, null, 'Mac'], [2, K2, path.join(EV, '.claude-ikinci'), 'Mac-2']]);
  ayar[K2].claude_dizin = '/baska/.claude-2';
  ayar[K1].claude_dizin = '/baska/.claude-1';
  const m = hesaplariCoz({ env: {}, ev: EV, ayarOku: d => ayar[d] || {}, varMi: d => d === K2 });
  assert.deepEqual(m.map(h => h.claude), ['/baska/.claude-1', '/baska/.claude-2']);
});

test('hesaplar: deneme örneği (ortamda KOPRU_DIZIN) gerçek Ek hesap dizinine bakmaz; KOPRU_DIZIN_2 verirse onu alır', () => {
  const bakilan = [];
  const l = hesaplariCoz({ env: { KOPRU_DIZIN: '/tmp/k1' }, ev: EV, ayarOku: () => ({}), varMi: d => { bakilan.push(d); return true; } });
  assert.deepEqual(l.map(h => [h.no, h.kopru, h.ortamdanKopru]), [[1, '/tmp/k1', true]]);
  assert.deepEqual(bakilan, []);
  const m = hesaplariCoz({ env: { KOPRU_DIZIN: '/tmp/k1', KOPRU_DIZIN_2: '/tmp/k2' }, ev: EV, ayarOku: () => ({}), varMi: () => true });
  assert.deepEqual(m.map(h => [h.no, h.kopru, h.ortamdanKopru]), [[1, '/tmp/k1', true], [2, '/tmp/k2', true]]);
  // Aynı dizin iki kez sayılmaz.
  assert.equal(hesaplariCoz({ env: { KOPRU_DIZIN: '/tmp/k', KOPRU_DIZIN_2: '/tmp/k' }, ev: EV, ayarOku: () => ({}), varMi: () => true }).length, 1);
});

test('hesapOrtami: Hesap 1 varsayılan dizinde KOPRU_DIZIN yok, Claude dizini ortamınki; Ek hesap kendi dizinleri', () => {
  const taban = { A: '1', KOPRU_DIZIN: '/eski', CLAUDE_CONFIG_DIR: '/ortam/.claude' };
  assert.deepEqual(hesapOrtami({ no: 1, kopru: K1, claude: null }, taban, EV), { A: '1', CLAUDE_CONFIG_DIR: '/ortam/.claude' });
  assert.deepEqual(hesapOrtami({ no: 2, kopru: K2, claude: '/c2' }, taban, EV), { A: '1', KOPRU_DIZIN: K2, CLAUDE_CONFIG_DIR: '/c2' });
  // Deneme: Hesap 1'in ortamdan gelen dizini sürece geçer.
  assert.equal(hesapOrtami({ no: 1, kopru: '/tmp/k1', claude: '/tmp/c1' }, {}, EV).KOPRU_DIZIN, '/tmp/k1');
  assert.equal(taban.KOPRU_DIZIN, '/eski'); // taban değişmez
});

test('hesapOzeti: cihaz taze okunur, gorev_yeri terminal/masaustu; anahtar gibi alanlar gitmez', () => {
  const o = hesapOzeti({ no: 2, kopru: K2, claude: '/c2', cihaz: 'eski' }, () => ({ cihaz: 'Mac-2', gorev_yeri: 'terminal', anahtar: 'gizli' }));
  assert.deepEqual(o, { no: 2, cihaz: 'Mac-2', kopru: K2, claude: '/c2', gorevYeri: 'terminal' });
  assert.equal(hesapOzeti({ no: 1, kopru: K1, claude: null }, () => ({})).gorevYeri, 'masaustu');
});

test('eskiProfilMi: --profil=2 argümanı ya da BRIDG3_PROFIL ortamı', () => {
  assert.equal(eskiProfilMi(['/x/Electron', '.', '--profil=2'], {}), true);
  assert.equal(eskiProfilMi(['/x/Electron', '.'], { BRIDG3_PROFIL: '2' }), true);
  assert.equal(eskiProfilMi(['/x/Electron', '.'], {}), false);
});

test('uygulama ayarı: son seçilen hesap yalnız 1..9 tam sayı olarak yazılır', () => {
  const fs = require('fs'), os = require('os');
  const yol = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hesap-ayar-')), 'ayar.json');
  const depo = ayarDeposu({ yol: () => yol, varsayilan: {}, sistemDili: () => 'tr' });
  assert.equal(depo.guncelle({ hesap: 2 }).hesap, 2);
  for (const k of ['2', 0, 10, 1.5, null]) assert.equal(depo.guncelle({ hesap: k }).hesap, 2, String(k));
});

test('uygulama ayarı: chrome ve bilgisayar yalnız true/false olarak yazılır', () => {
  const fs = require('fs'), os = require('os');
  const yol = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'arac-ayar-')), 'ayar.json');
  const depo = ayarDeposu({ yol: () => yol, varsayilan: { chrome: true, bilgisayar: true }, sistemDili: () => 'tr' });
  assert.deepEqual([depo.al().chrome, depo.al().bilgisayar], [true, true]);
  assert.equal(depo.guncelle({ chrome: false }).chrome, false);
  assert.equal(depo.guncelle({ chrome: 'evet', bilgisayar: 1 }).chrome, false);
  assert.equal(depo.al().bilgisayar, true);
});
