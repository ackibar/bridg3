'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// Mac-OR (OpenRouter işçisi): yalnız OpenRouter ücretsiz zinciri, kendi sayacı, ayrı kuyruk ve ucuz işte öncelik.
// Ağ ve süreç yok; ayar dosyaları geçici dizinde sahtedir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const oc = require('./opencode-arka');
const dagitici = require('./dagitici');
const kota = require('./kota-oku');

const OR_MODEL = 'openrouter/thinkingmachines/inkling-small:free';
const NEMO = 'openrouter/nvidia/nemotron-3.5-super-vl:free';
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'or-isci-'));

test('Mac-OR varsayılan zinciri yalnız OpenRouter ücretsizleri, ücretli yok; yuva A/B değiştirmez', () => {
  for (const yuva of [null, 'A', 'B']) {
    const z = oc.modelZinciri({ cihaz: 'Mac-OR' }, null, yuva);
    assert.equal(z[0], OR_MODEL);
    assert.ok(z.every(m => oc.openrouterModeliMi(m) && oc.ucretsizModelMi(m)), JSON.stringify(z));
    assert.ok(!z.includes(oc.TEK_UCRETLI_MODEL));
  }
  assert.deepEqual(oc.VARSAYILAN_MODELLER_OR, [OR_MODEL, NEMO]);
});

test('Mac-OR: ayardaki zincir ezer, OpenRouter dışı modeller ve görev tercihi atlanır', () => {
  const ayar = { cihaz: 'Mac-OR', opencode_modeller: ['opencode/big-pickle', 'openrouter/baska/model:free', OR_MODEL] };
  assert.deepEqual(oc.modelZinciri(ayar), ['openrouter/baska/model:free', OR_MODEL]);
  assert.equal(oc.modelZinciri({ cihaz: 'Mac-OR' }, 'opencode/glm-5.3-flash-free')[0], OR_MODEL);
  // Ücretli model yalnız onay varken (opencode_ucretli: true) ve ayarda açıkça yazılırsa (son çare olarak) girer.
  assert.equal(oc.modelZinciri({ cihaz: 'Mac-OR', opencode_ucretli: true, opencode_modeller: [OR_MODEL, oc.TEK_UCRETLI_MODEL] }).at(-1), oc.TEK_UCRETLI_MODEL);
  assert.equal(oc.modelZinciri({ cihaz: 'Mac-OR', opencode_modeller: [OR_MODEL, oc.TEK_UCRETLI_MODEL] }).includes(oc.TEK_UCRETLI_MODEL), false);
  // Yalnız OpenRouter dışı liste verilirse varsayılana döner.
  assert.deepEqual(oc.modelZinciri({ cihaz: 'Mac-OR', opencode_modeller: ['opencode/big-pickle'] }), [OR_MODEL, NEMO]);
});

test('Mac-OC zincirinde OpenRouter yok; Mac-OC2 zinciri değişmedi (ücretli yalnız onay varken)', () => {
  assert.ok(!oc.modelZinciri({ cihaz: 'Mac-OC' }).some(oc.openrouterModeliMi));
  assert.ok(!oc.modelZinciri({ cihaz: 'Mac-OC' }, null, 'B').some(oc.openrouterModeliMi));
  assert.deepEqual(oc.modelZinciri({ cihaz: 'Mac-OC2', opencode_ucretli: true }), [...oc.UCRETSIZ_MODELLER, oc.TEK_UCRETLI_MODEL]);
  assert.deepEqual(oc.modelZinciri({ cihaz: 'Mac-OC2' }), oc.UCRETSIZ_MODELLER);
});

test('Mac-OR hesabı: başka adlı yuva havuz_isci ile bağlanır; veri dizini Mac-OC ile aynı (XDG_DATA_HOME yok)', () => {
  assert.equal(oc.openrouterHesabiMi({ cihaz: 'Mac-OR' }), true);
  assert.equal(oc.openrouterHesabiMi({ cihaz: 'Win-OR', havuz_isci: 'Mac-OR' }), true);
  assert.equal(oc.openrouterHesabiMi({ cihaz: 'Mac-OC' }), false);
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OR' }, '/ev'), null);
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Mac-OR' }), 'Mac-OR');
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Win-OR', havuz_isci: 'Mac-OR' }), 'Mac-OR');
  assert.deepEqual(dagitici.HESAP_YUVALARI['Mac-OR'], ['Mac-OR']);
  assert.ok(dagitici.opencodeIscisiMi('Mac-OR'));
});

test('Mac-OR sayacı kendi köprü dizininde; 950 istekte OpenRouter modeli atlanır', () => {
  const ev = gecici();
  const orDizin = path.join(ev, '.cihaz-koprusu-or'), ocDizin = path.join(ev, '.cihaz-koprusu-oc');
  const simdi = Date.UTC(2026, 9, 24, 12);
  for (let i = 0; i < 950; i++) oc.sayacArtir(orDizin, OR_MODEL, simdi);
  assert.ok(fs.existsSync(path.join(orDizin, 'opencode-sayac.json')));
  assert.ok(!fs.existsSync(path.join(ocDizin, 'opencode-sayac.json')));
  assert.equal(oc.modelUygunMu(orDizin, OR_MODEL, { cihaz: 'Mac-OR' }, simdi).uygun, false);
  assert.equal(oc.modelUygunMu(ocDizin, OR_MODEL, { cihaz: 'Mac-OC' }, simdi).uygun, true);
});

test('kota-oku: kurulu Mac-OR yuvası günlük OpenRouter yüzdesiyle ölçülür, kurulu değilse kayıt yok', () => {
  const ev = gecici();
  assert.ok(!kota.varsayilanHesaplar(ev, {}, { platform: 'darwin' }).opencode.some(x => x.hesap === 'Mac-OR'
    && kota.opencodeOku(x).length));
  const orDizin = path.join(ev, '.cihaz-koprusu-or');
  fs.mkdirSync(orDizin, { recursive: true });
  fs.writeFileSync(path.join(orDizin, 'ayar.json'), JSON.stringify({ cihaz: 'Mac-OR', tur: 'opencode' }));
  const simdi = Date.now();
  for (let i = 0; i < 500; i++) oc.sayacArtir(orDizin, OR_MODEL, simdi);
  const yuva = kota.varsayilanHesaplar(ev, {}, { platform: 'darwin' }).opencode.find(x => x.hesap === 'Mac-OR');
  const [k] = kota.opencodeOku(yuva, simdi);
  assert.equal(k.hesap, 'Mac-OR');
  assert.equal(k.yuzde, 50);
  assert.equal(k.gunlukSinir, 1000);
  assert.equal(k.sonModel, OR_MODEL);
});

const KARARLAR = [
  { hesap: 'Mac-2', vites: 'normal', eszamanli: 2, model: 'normal' },
  { hesap: 'Mac-OC', vites: 'normal', eszamanli: 2, model: 'normal' },
  { hesap: 'Mac-OR', vites: 'normal', eszamanli: 2, model: 'normal' },
];
const rec = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-10-24', durum: 'bekliyor', kademe: 'ucuz', ...ek });

test('dağıtıcı: ucuz iş önce Mac-OR\'a gider; normal iş Mac-OR\'a gitmez', () => {
  const plan = dagitici.planla([rec('u1'), rec('n1', { kademe: 'normal' })], KARARLAR, [], {}, {});
  assert.deepEqual(plan.map(p => [p.kayit.id, p.isci]), [['u1', 'Mac-OR'], ['n1', 'Mac-2']]);
});

test('dağıtıcı: Mac-OR kendi eşzamanlılık sınırını tutar, dolunca ucuz iş sıradaki işçiye kalır', () => {
  const plan = dagitici.planla([rec('u1'), rec('u2'), rec('u3')], KARARLAR, [{ isci: 'Mac-OC', durum: 'basladi' }, { isci: 'Mac-OC', durum: 'basladi' }], {}, {});
  // Mac-OC'nin iki çalışan işi Mac-OR'u kısmaz.
  assert.deepEqual(plan.map(p => p.isci), ['Mac-OR', 'Mac-OR', 'Mac-2']);
});

test('dağıtıcı: günlük sınıra yaklaşan Mac-OR (vites dur) iş almaz, Mac-OC alır', () => {
  const kararlar = KARARLAR.filter(k => k.hesap !== 'Mac-2').map(k => k.hesap === 'Mac-OR' ? { ...k, vites: 'dur' } : k);
  assert.deepEqual(dagitici.planla([rec('u1')], kararlar, [], {}, {}).map(p => p.isci), ['Mac-OC']);
  // Ölçümü olmayan (kurulu olmayan) Mac-OR da iş almaz.
  assert.deepEqual(dagitici.planla([rec('u1')], kararlar.filter(k => k.hesap !== 'Mac-OR'), [], {}, {}).map(p => p.isci), ['Mac-OC']);
});

test('dağıtıcı: kime Mac-OR olan iş yalnız ona gider', () => {
  const plan = dagitici.planla([rec('k1', { kime: 'Mac-OR' })], KARARLAR.filter(k => k.hesap !== 'Mac-OR'), [], {}, {});
  assert.deepEqual(plan, []);
  assert.equal(dagitici.planla([rec('k1', { kime: 'Mac-OR' })], KARARLAR, [], {}, {})[0].isci, 'Mac-OR');
});
