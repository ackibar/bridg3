'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// opencode-arka modelZinciri() sınır testleri: ücretsizler başta, tek izinli ücretli en sonda.
// KESİN: ücretli OpenRouter modeli yalnız kullanıcı onayıyla (ayar.opencode_ucretli === true) zincire girer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const oc = require('./opencode-arka');

const UCRETLI = 'openrouter/deepseek/deepseek-v4.1-flash';

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-zincir-sinir-'));

function sahteSurec({ kod = 0, stdout = '', stderr = '', gecikmeMs = 5 } = {}) {
  const surec = new EventEmitter();
  surec.stdout = new EventEmitter();
  surec.stderr = new EventEmitter();
  surec.pid = Math.floor(Math.random() * 50000) + 10000;
  surec.kill = () => setImmediate(() => surec.emit('close', 143));
  setTimeout(() => {
    if (stdout) surec.stdout.emit('data', Buffer.from(stdout));
    if (stderr) surec.stderr.emit('data', Buffer.from(stderr));
    surec.emit('close', kod);
  }, gecikmeMs);
  return surec;
}

const sahteIstek = () => async (yontem, yol) => (yol.startsWith('/gorev/') && yontem === 'GET' ? { durum: 'basladi' } : {});

test('onay varken ayarda ücretli başta olsa da ücretsizler başa, tek ücretli en sona gelir; ücretli iki kez yazılsa da tek kez kalır', () => {
  const zincir = oc.modelZinciri({
    opencode_ucretli: true,
    opencode_modeller: [
      `  ${UCRETLI}  `,
      'openrouter/thinkingmachines/inkling-small:free',
      'opencode/deepseek-v4.1-flash-free',
      UCRETLI,
      'opencode/glm-5.3-flash-free',
    ],
  });
  assert.deepEqual(zincir, [
    'openrouter/thinkingmachines/inkling-small:free',
    'opencode/deepseek-v4.1-flash-free',
    'opencode/glm-5.3-flash-free',
    UCRETLI,
  ]);
  assert.equal(zincir.at(-1), UCRETLI);
  assert.equal(zincir.filter(m => m === UCRETLI).length, 1, 'ücretli model yalnız bir kez denenmeli');
  assert.ok(zincir.slice(0, -1).every(m => oc.ucretsizModelMi(m)), 'ücretli modelden önce yalnız ücretsizler olmalı');
});

test('onay varken başka ücretli openrouter modelleri elenir; ":free" ve "-free" ekli openrouter modelleri ücretsiz sayılır', () => {
  const zincir = oc.modelZinciri({
    opencode_ucretli: true,
    opencode_modeller: [
      'openrouter/anthropic/claude-4.5-sonnet',
      'openrouter/openai/gpt-5',
      'openrouter/foo/bar:free',
      'openrouter/baz/qux-free',
      'opencode/deepseek-v4.1-flash-free',
    ],
  });
  assert.deepEqual(zincir, [
    'openrouter/foo/bar:free',
    'openrouter/baz/qux-free',
    'opencode/deepseek-v4.1-flash-free',
    UCRETLI,
  ]);
  assert.equal(zincir.includes('openrouter/anthropic/claude-4.5-sonnet'), false);
  assert.equal(zincir.includes('openrouter/openai/gpt-5'), false);
  assert.equal(oc.ucretsizModelMi('openrouter/foo/bar:free'), true);
  assert.equal(oc.ucretsizModelMi('openrouter/baz/qux-free'), true);
  assert.equal(oc.ucretliModelMi('openrouter/anthropic/claude-4.5-sonnet'), false);
});

test('boş veya bozuk ayar varsayılan zincire düşer', () => {
  const varsayilan = oc.modelZinciri();
  assert.deepEqual(varsayilan, oc.VARSAYILAN_MODELLER);
  const bozuklar = [
    null,
    {},
    { opencode_modeller: [] },
    { opencode_modeller: [null, undefined, '', '   '] },
    { opencode_modeller: 'opencode/deepseek-v4.1-flash-free' },
    { opencode_modeller: { 0: 'opencode/deepseek-v4.1-flash-free' } },
    { opencode_modeller: 42 },
    { opencode_modeller: false },
    { opencode_modeller: [false, null, '\t\n'] },
  ];
  for (const ayar of bozuklar) {
    assert.deepEqual(oc.modelZinciri(ayar), varsayilan, `${JSON.stringify(ayar)} varsayılana düşmeli`);
  }
  assert.deepEqual(oc.modelZinciri(null), varsayilan);
});

test('Mac-OC ve Mac-OC2 ayrı varsayılan zincirler kullanır (onay varken); bilinmeyen cihaz Mac-OC varsayılanına düşer', () => {
  const oc1 = oc.modelZinciri({ cihaz: 'Mac-OC' });
  const oc2 = oc.modelZinciri({ cihaz: 'Mac-OC2', opencode_ucretli: true });
  assert.deepEqual(oc1, oc.VARSAYILAN_MODELLER);
  assert.deepEqual(oc2, oc.VARSAYILAN_MODELLER_OC2);
  assert.notEqual(oc.VARSAYILAN_MODELLER, oc.VARSAYILAN_MODELLER_OC2, 'iki yuva ayrı liste tutmalı');
  assert.equal(oc2.at(-1), UCRETLI);
  assert.ok(oc2.slice(0, -1).every(m => oc.ucretsizModelMi(m)));
  assert.ok(oc1.every(m => oc.ucretsizModelMi(m) && !oc.openrouterModeliMi(m)), 'Mac-OC yalnız Zen ücretsizleri');
  assert.deepEqual(oc.modelZinciri({ cihaz: 'Bilinmeyen' }), oc.VARSAYILAN_MODELLER);
});

test('onay varken tercih modeli yalnız ücretsizse başa geçer; ücretli tercih sırayı bozmaz', () => {
  const tercih = oc.modelZinciri(
    { opencode_ucretli: true, opencode_modeller: ['opencode/deepseek-v4.1-flash-free', 'openrouter/thinkingmachines/inkling-small:free'] },
    'openrouter/thinkingmachines/inkling-small:free'
  );
  assert.equal(tercih[0], 'openrouter/thinkingmachines/inkling-small:free');
  assert.equal(tercih.at(-1), UCRETLI);

  const ucretliTercih = oc.modelZinciri({ cihaz: 'Mac-OC2', opencode_ucretli: true }, UCRETLI);
  assert.equal(ucretliTercih[0], 'opencode/deepseek-v4.1-flash-free');
  assert.equal(ucretliTercih.at(-1), UCRETLI);
  assert.equal(ucretliTercih.filter(m => m === UCRETLI).length, 1);

  const yabanciTercih = oc.modelZinciri({}, 'openrouter/anthropic/claude-4.5-sonnet');
  assert.equal(yabanciTercih.includes('openrouter/anthropic/claude-4.5-sonnet'), false);
});

test('onay varken ücretli model kullanıldıkça günlük sayaçtaki ucretli artar; ücretsiz başarıda artmaz (sahte çalıştırıcı)', async () => {
  const ayar = {
    opencode_ucretli: true,
    opencode_modeller: [
      'opencode/deepseek-v4.1-flash-free',
      'openrouter/thinkingmachines/inkling-small:free',
      UCRETLI,
    ],
  };
  const baslatFn = (komut, arg) => {
    const model = arg[arg.indexOf('-m') + 1];
    if (oc.ucretsizModelMi(model)) return sahteSurec({ kod: 1, stderr: 'HTTP 429 rate_limit_exceeded' });
    return sahteSurec({ kod: 0, stdout: 'Ücretli model ile tamamlandı.\n' });
  };

  const dizin = geciciDizin();
  const cwd = geciciDizin();
  for (let i = 1; i <= 2; i++) {
    const { bitti } = await oc.baslat(
      { id: `g-zincir-ucretli-${i}`, baslik: 'Sınır testi', metin: 'Yap' },
      sahteIstek(),
      { dizin, ayar, calismaYeri: cwd, baslat: baslatFn }
    );
    const sonuc = await bitti;
    assert.equal(sonuc.durum, 'bitti');
    assert.equal(sonuc.model, UCRETLI);
    assert.equal(sonuc.ucretli, true);
    assert.equal(oc.sayacOku(dizin).ucretli, i, `${i}. ücretli kullanımı sayaca yazılmalı`);
  }

  const ucretsizDizin = geciciDizin();
  const ucretsizCwd = geciciDizin();
  const { bitti } = await oc.baslat(
    { id: 'g-zincir-ucretsiz', baslik: 'Sınır testi', metin: 'Yap' },
    sahteIstek(),
    {
      dizin: ucretsizDizin,
      ayar,
      calismaYeri: ucretsizCwd,
      baslat: () => sahteSurec({ kod: 0, stdout: 'Ücretsiz model tamam.\n' }),
    }
  );
  const sonuc = await bitti;
  assert.equal(sonuc.model, 'opencode/deepseek-v4.1-flash-free');
  assert.equal(sonuc.ucretli, false);
  assert.equal(oc.sayacOku(ucretsizDizin).ucretli, 0);
  assert.equal(oc.sayacOku(ucretsizDizin).sonUcretli, false);
});

// Zincirde ücretli sayılan her OpenRouter modeli: ":free"/"-free" eki olmayan openrouter/ modelleri.
const ucretliOpenrouter = z => z.filter(m => oc.openrouterModeliMi(m) && !oc.ucretsizModelMi(m));

test('onay yokken Mac-OC2 varsayılan zincirinde ve ayarda ücretli açıkça yazılsa bile ücretli OpenRouter modeli yok', () => {
  const varsayilan = oc.modelZinciri({ cihaz: 'Mac-OC2' });
  assert.deepEqual(varsayilan, oc.UCRETSIZ_MODELLER);
  assert.deepEqual(ucretliOpenrouter(varsayilan), []);
  for (const yuva of ['A', 'B']) {
    assert.deepEqual(ucretliOpenrouter(oc.modelZinciri({ cihaz: 'Mac-OC2' }, null, yuva)), [], `yuva ${yuva}`);
  }
  assert.deepEqual(ucretliOpenrouter(oc.modelZinciri({ cihaz: 'Mac-OC2' }, UCRETLI)), [], 'ücretli tercih de zincire sokamaz');

  const ayarlar = [
    { opencode_modeller: [UCRETLI] },
    { opencode_modeller: [UCRETLI, 'opencode/deepseek-v4.1-flash-free'] },
    { cihaz: 'Mac-OC2', opencode_modeller: [`  ${UCRETLI}  `, 'openrouter/thinkingmachines/inkling-small:free', UCRETLI] },
    { cihaz: 'Mac-OC2', opencode_modeller: ['openrouter/anthropic/claude-4.5-sonnet', 'opencode/big-pickle'] },
    { cihaz: 'Mac-OC', opencode_modeller: [UCRETLI, 'opencode/glm-5.3-flash-free'] },
  ];
  for (const ayar of ayarlar) {
    const z = oc.modelZinciri(ayar);
    assert.equal(z.includes(UCRETLI), false, `${JSON.stringify(ayar)} ücretli içermemeli`);
    assert.deepEqual(ucretliOpenrouter(z), [], `${JSON.stringify(ayar)} ücretli OpenRouter içermemeli`);
    assert.ok(z.every(m => oc.ucretsizModelMi(m)), `${JSON.stringify(ayar)} yalnız ücretsiz olmalı`);
  }
});

test('opencode_ucretli yalnız boolean true iken ücretli eklenir; false/undefined/null/"true"/1 iken eklenmez', () => {
  const liste = ['opencode/deepseek-v4.1-flash-free', UCRETLI];
  for (const deger of [false, undefined, null, 'true', 'evet', 1, {}]) {
    for (const ayar of [{ cihaz: 'Mac-OC2', opencode_ucretli: deger }, { opencode_ucretli: deger, opencode_modeller: liste }]) {
      const z = oc.modelZinciri(ayar);
      assert.equal(z.includes(UCRETLI), false, `opencode_ucretli=${JSON.stringify(deger)} ücretli eklememeli`);
      assert.deepEqual(ucretliOpenrouter(z), []);
    }
  }
  const varsayilan = oc.modelZinciri({ cihaz: 'Mac-OC2', opencode_ucretli: true });
  assert.equal(varsayilan.at(-1), UCRETLI);
  assert.deepEqual(ucretliOpenrouter(varsayilan), [UCRETLI]);
  const ayarli = oc.modelZinciri({ opencode_ucretli: true, opencode_modeller: liste });
  assert.deepEqual(ayarli, ['opencode/deepseek-v4.1-flash-free', UCRETLI]);
});

test('onay yokken tüm ücretsizler hata verince ücretli model çalıştırılmaz; görev bekliyor/reddedildi ile biter, ücretli sayılmaz (sahte çalıştırıcı)', async () => {
  for (const [ad, hata] of [['429', 'HTTP 429 rate_limit_exceeded'], ['500', '500 Internal Server Error: model failed']]) {
    for (const ayar of [
      { cihaz: 'Mac-OC2' },
      { cihaz: 'Mac-OC2', opencode_ucretli: 'true', opencode_modeller: ['opencode/deepseek-v4.1-flash-free', 'openrouter/thinkingmachines/inkling-small:free', UCRETLI] },
    ]) {
      const denenen = [];
      const guncellemeler = [];
      const baslatFn = (komut, arg) => {
        const model = arg[arg.indexOf('-m') + 1];
        denenen.push(model);
        if (oc.ucretsizModelMi(model)) return sahteSurec({ kod: 1, stderr: hata });
        return sahteSurec({ kod: 0, stdout: 'Ücretli model ile tamamlandı.\n' });
      };
      const istek = async (yontem, yol, govde) => {
        if (yol === '/gorev/guncelle') guncellemeler.push(govde);
        return yol.startsWith('/gorev/') && yontem === 'GET' ? { durum: 'basladi' } : {};
      };
      const dizin = geciciDizin();
      const { bitti } = await oc.baslat(
        { id: `g-onaysiz-${ad}`, baslik: 'Onaysız ücretli testi', metin: 'Yap' },
        istek,
        { dizin, ayar, calismaYeri: geciciDizin(), baslat: baslatFn }
      );
      const sonuc = await bitti;
      const etiket = `${ad} / ${JSON.stringify(ayar)}`;
      assert.ok(denenen.length > 0, `${etiket}: ücretsizler denenmeli`);
      assert.equal(denenen.includes(UCRETLI), false, `${etiket}: ücretli model çalıştırılmamalı`);
      assert.deepEqual(ucretliOpenrouter(denenen), [], `${etiket}: hiçbir ücretli OpenRouter modeli çalıştırılmamalı`);
      // 429 → tüm ücretsizler soğumada, görev bekliyor; 500 → görev başarısız (reddedildi). Hiçbir durumda bitti olmaz.
      assert.equal(sonuc.durum, ad === '429' ? 'bekliyor' : 'reddedildi', `${etiket}: durum ${sonuc.durum}`);
      assert.notEqual(sonuc.ucretli, true);
      assert.equal(oc.sayacOku(dizin).ucretli, 0, `${etiket}: ücretli sayaç artmamalı`);
      if (guncellemeler.length) assert.doesNotMatch(guncellemeler.at(-1).rapor || '', /\[ücretli\]/);
    }
  }
});

test.todo('TODO: sayısal/bozuk dizi elemanı ("42", true) atılmıyor; "42" ücretsiz model gibi zincire giriyor');
test.todo('TODO: yalnız özel ":free" modeller listelenince izinli ücretli yedek en sona eklenmiyor');
test.todo('TODO: ayar yalnız başka ücretli modellerden oluşunca zincir tamamen boş kalıyor');
