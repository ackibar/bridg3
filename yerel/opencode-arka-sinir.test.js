'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// opencode-arka sınır testleri: model zinciri, 429/soğuma geçişi, ücretli modelin yalnız sonda seçilmesi, iki yuva sayacı.
// Ağ, ssh ve süreç başlatma yok; yalnız saf fonksiyonlar ve geçici dizindeki sayaç dosyası.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const oc = require('./opencode-arka');

const UCRETLI = oc.TEK_UCRETLI_MODEL;
const A = 'opencode/deepseek-v4.1-flash-free';
const B = 'openrouter/thinkingmachines/inkling-small:free';
const NEMO = 'openrouter/nvidia/nemotron-3.5-super-vl:free';
const GLM = 'opencode/glm-5.3-flash-free';
const PICKLE = 'opencode/big-pickle';
const T0 = Date.UTC(2026, 5, 10, 12, 0, 0);
// Ücretsizler + tek ücretli varsayılan zincir Mac-OC2'nindir; Mac-OC yalnız Zen ücretsizleriyle çalışır.
// Ücretli model yalnız kullanıcı onayıyla (opencode_ucretli: true) zincire girer; OC2 onaylı Mac-OC2 ayarıdır.
const OC2 = { cihaz: 'Mac-OC2', opencode_ucretli: true };

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-arka-sinir-'));

// Soğumadaki / sınıra dayanan modelleri atlayıp ilk uygun modeli seçen sahte yürütücü döngüsü.
function ilkUygun(dizin, zincir, ayar = {}, simdi = T0) {
  return zincir.find(m => oc.modelUygunMu(dizin, m, ayar, simdi).uygun) ?? null;
}

test('modelZinciri: boş ayar (Mac-OC) yalnız Zen ücretsizlerini verir, OpenRouter ve ücretli yok', () => {
  assert.deepEqual(oc.modelZinciri({}), [A, GLM, PICKLE]);
  assert.ok(!oc.modelZinciri({}, null, 'B').some(oc.openrouterModeliMi));
  assert.equal(oc.modelZinciri({}, null, 'B')[0], GLM);
});

test('modelZinciri: onay varken Mac-OC2 varsayılan zinciri ücretliyi yalnız sonda verir', () => {
  const z = oc.modelZinciri(OC2);
  assert.deepEqual(z, [A, B, NEMO, GLM, PICKLE, UCRETLI]);
  assert.equal(z.filter(oc.ucretliModelMi).length, 1);
  assert.equal(z.at(-1), UCRETLI);
});

test('modelZinciri: opencode_modeller boş dizi, null ve çöp girdiler varsayılana döner', () => {
  assert.deepEqual(oc.modelZinciri({ opencode_modeller: [] }), oc.VARSAYILAN_MODELLER);
  assert.deepEqual(oc.modelZinciri({ opencode_modeller: null }), oc.VARSAYILAN_MODELLER);
  assert.deepEqual(oc.modelZinciri({ opencode_modeller: ['', '  ', null, undefined] }), oc.VARSAYILAN_MODELLER);
  assert.deepEqual(oc.modelZinciri(undefined), oc.VARSAYILAN_MODELLER);
});

test('modelZinciri: ayarda yalnız bilinmeyen ücretsiz model varsa ücretli eklenmez', () => {
  assert.deepEqual(oc.modelZinciri({ opencode_modeller: ['opencode/ozel-free'] }), ['opencode/ozel-free']);
});

test('modelZinciri: onay varken ayarda bilinen ücretsiz model varsa ücretli son çare olarak eklenir', () => {
  assert.deepEqual(oc.modelZinciri({ opencode_ucretli: true, opencode_modeller: [PICKLE] }), [PICKLE, UCRETLI]);
});

test('modelZinciri: onay varken ayarda yalnız ücretli model varsa zincir yalnız ücretli', () => {
  assert.deepEqual(oc.modelZinciri({ opencode_ucretli: true, opencode_modeller: [UCRETLI] }), [UCRETLI]);
});

test('modelZinciri: opencode_ucretli=false ücretliyi tamamen çıkarır', () => {
  const z = oc.modelZinciri({ ...OC2, opencode_ucretli: false });
  assert.deepEqual(z, oc.UCRETSIZ_MODELLER);
  assert.ok(!z.some(oc.ucretliModelMi));
});

test('modelZinciri: tanımsız ücretli openrouter modeli zincire giremez', () => {
  const z = oc.modelZinciri({ opencode_modeller: ['openrouter/baska/pahali-model', PICKLE] });
  assert.ok(!z.includes('openrouter/baska/pahali-model'));
});

test('modelZinciri: onay varken tercih edilen ücretli model başa geçemez', () => {
  const z = oc.modelZinciri(OC2, UCRETLI);
  assert.equal(z.at(-1), UCRETLI);
  assert.equal(z[0], A);
});

test('modelZinciri: onay varken tercih edilen ücretsiz model başa gelir, tekrar yok', () => {
  const z = oc.modelZinciri(OC2, PICKLE);
  assert.equal(z[0], PICKLE);
  assert.equal(new Set(z).size, z.length);
  assert.equal(z.at(-1), UCRETLI);
});

test('modelZinciri: "/" içermeyen tercih modeli yok sayılır', () => {
  assert.deepEqual(oc.modelZinciri({}, 'big-pickle'), oc.modelZinciri({}));
});

test('modelZinciri: onay varken Mac-OC2 cihazı da ücretsizler önce, ücretli son', () => {
  const z = oc.modelZinciri({ cihaz: 'Mac-OC2', opencode_ucretli: true });
  assert.deepEqual(z, [...oc.UCRETSIZ_MODELLER, UCRETLI]);
});

test('modelZinciri: yuva A birincil modeli, yuva B kendi birincilini başa alır', () => {
  assert.equal(oc.modelZinciri(OC2, null, 'A')[0], A);
  assert.equal(oc.modelZinciri(OC2, null, 'B')[0], B);
  assert.equal(oc.modelZinciri(OC2, null, 1)[0], B);
  assert.equal(oc.modelZinciri(OC2, null, 0)[0], A);
});

test('modelZinciri: onay varken her iki yuvada da aynı model kümesi, ücretli sonda ve tek', () => {
  for (const y of ['A', 'B']) {
    const z = oc.modelZinciri(OC2, null, y);
    assert.equal(z.length, 6);
    assert.equal(z.at(-1), UCRETLI);
    assert.equal(new Set(z).size, z.length);
  }
});

test('modelZinciri: yuva B, ayar zincirinde birincil yoksa ikinci ücretsizi başa alır', () => {
  const z = oc.modelZinciri({ opencode_modeller: [PICKLE, GLM] }, null, 'B');
  assert.equal(z[0], GLM);
  assert.ok(z.includes(PICKLE));
});

test('modelZinciri: ayar.yuva kullanılır, parametre onu ezer', () => {
  assert.equal(oc.modelZinciri({ ...OC2, yuva: 'B' })[0], B);
  assert.equal(oc.modelZinciri({ ...OC2, yuva: 'B' }, null, 'A')[0], A);
});

test('modelZinciri: geçersiz yuva değeri sıralamayı değiştirmez', () => {
  assert.deepEqual(oc.modelZinciri({}, null, 'X'), oc.modelZinciri({}));
  assert.deepEqual(oc.modelZinciri({}, null, 7), oc.modelZinciri({}));
});

test('ucretliModelMi / ucretsizModelMi: sınır girdileri', () => {
  assert.equal(oc.ucretliModelMi(`  ${UCRETLI}  `), true);
  assert.equal(oc.ucretliModelMi(null), false);
  assert.equal(oc.ucretsizModelMi(UCRETLI), false);
  assert.equal(oc.ucretsizModelMi(''), false);
  assert.equal(oc.ucretsizModelMi(undefined), false);
  assert.equal(oc.ucretsizModelMi('openrouter/x/y:free'), true);
  assert.equal(oc.ucretsizModelMi('openrouter/x/y'), false);
  assert.equal(oc.ucretsizModelMi('baska/model'), true);
});

test('saglayiciAyir: sağlayıcısız, boş ve büyük harfli girdiler', () => {
  assert.deepEqual(oc.saglayiciAyir('big-pickle'), { saglayici: 'opencode', model: 'big-pickle', tam: 'opencode/big-pickle' });
  assert.deepEqual(oc.saglayiciAyir(''), { saglayici: 'opencode', model: '', tam: '' });
  assert.deepEqual(oc.saglayiciAyir(null), { saglayici: 'opencode', model: '', tam: '' });
  assert.equal(oc.saglayiciAyir('OpenRouter/a/b').saglayici, 'openrouter');
  assert.equal(oc.saglayiciAyir('openrouter/a/b').model, 'a/b');
  assert.equal(oc.saglayiciAyir('/x').saglayici, 'opencode');
});

test('sinirHatasiMi: 429 ve benzeri tanınır, 4290 ve boş girdi tanınmaz', () => {
  for (const m of ['HTTP 429', 'Too Many Requests', 'rate limit', 'rate_limit exceeded', 'quota exceeded', 'free-models-per-day', 'Overloaded']) {
    assert.equal(oc.sinirHatasiMi(m), true, m);
  }
  for (const m of ['', null, undefined, 'port 4290', 'tamam']) assert.equal(oc.sinirHatasiMi(m), false, String(m));
});

test('bagliDegilHatasiMi: kimlik hataları ayrı, 429 bağlı değil sayılmaz', () => {
  assert.equal(oc.bagliDegilHatasiMi('401 Unauthorized'), true);
  assert.equal(oc.bagliDegilHatasiMi('ProviderModelNotFoundError'), true);
  assert.equal(oc.bagliDegilHatasiMi('HTTP 429'), false);
  assert.equal(oc.bagliDegilHatasiMi(null), false);
});

test('soğuma: sogumayaAl modeli 15 dk dışarıda tutar, sağlayıcıyı da', () => {
  const d = gecici();
  const bitis = oc.sogumayaAl(d, A, T0);
  assert.equal(bitis, T0 + 15 * 60 * 1000);
  const r = oc.modelUygunMu(d, A, {}, T0 + 1000);
  assert.equal(r.uygun, false);
  assert.equal(r.neden, 'model_soguma');
  // aynı sağlayıcıdaki başka model de soğumada (sağlayıcı soğuması)
  assert.equal(oc.modelUygunMu(d, GLM, {}, T0 + 1000).neden, 'soguma');
});

test('soğuma: tam bitiş anında ve sonrasında uygun olur, bir ms önce değil', () => {
  const d = gecici();
  const bitis = oc.sogumayaAl(d, A, T0);
  assert.equal(oc.modelUygunMu(d, A, {}, bitis - 1).uygun, false);
  assert.equal(oc.modelUygunMu(d, A, {}, bitis).uygun, true);
  assert.equal(oc.modelUygunMu(d, A, {}, bitis + 1).uygun, true);
});

test('soğuma: yalnizModel=true yalnız o modeli soğutur, sağlayıcı açık kalır', () => {
  const d = gecici();
  oc.sogumayaAl(d, A, T0, undefined, { yalnizModel: true });
  assert.equal(oc.modelUygunMu(d, A, {}, T0 + 1).neden, 'model_soguma');
  assert.equal(oc.modelUygunMu(d, GLM, {}, T0 + 1).uygun, true);
});

test('soğuma: özel süre uygulanır', () => {
  const d = gecici();
  assert.equal(oc.sogumayaAl(d, A, T0, 1000), T0 + 1000);
  assert.equal(oc.modelUygunMu(d, A, {}, T0 + 1001).uygun, true);
});

test('429 geçişi: ilk model soğuyunca zincir sıradaki ücretsize kayar, ücretliye atlamaz', () => {
  const d = gecici();
  const zincir = oc.modelZinciri(OC2);
  assert.equal(ilkUygun(d, zincir), A);
  oc.sogumayaAl(d, A, T0, undefined, { yalnizModel: true });
  assert.equal(ilkUygun(d, zincir), B);
  oc.sogumayaAl(d, B, T0, undefined, { yalnizModel: true });
  assert.equal(ilkUygun(d, zincir), NEMO);
  oc.sogumayaAl(d, NEMO, T0, undefined, { yalnizModel: true });
  assert.equal(ilkUygun(d, zincir), GLM);
});

test('onay varken ücretli model yalnız tüm ücretsizler soğuyunca seçilir', () => {
  const d = gecici();
  const zincir = oc.modelZinciri(OC2);
  for (const m of zincir.filter(oc.ucretsizModelMi)) {
    assert.notEqual(ilkUygun(d, zincir), UCRETLI);
    oc.sogumayaAl(d, m, T0, undefined, { yalnizModel: true });
  }
  assert.equal(ilkUygun(d, zincir), UCRETLI);
});

test('ücretli model de soğuyorsa hiçbir model uygun değil (null)', () => {
  const d = gecici();
  const zincir = oc.modelZinciri({});
  for (const m of zincir) oc.sogumayaAl(d, m, T0, undefined, { yalnizModel: true });
  assert.equal(ilkUygun(d, zincir), null);
});
test('soğuma bittikten sonra zincir yine ilk ücretsize döner', () => {
  const d = gecici();
  const zincir = oc.modelZinciri({});
  oc.sogumayaAl(d, A, T0, undefined, { yalnizModel: true });
  assert.equal(ilkUygun(d, zincir, {}, T0 + oc.SOGUMA_SURESI_MS), A);
});

test('openrouter günlük sınır: %5 payla yaklaşma eşiği (1000 → 950) ve ücretli uygunsuz', () => {
  const d = gecici();
  const ayar = { opencode_sinirlar: { openrouter: { gunluk: 1000, dakika: 0 } } }; // dakika sınırı kapalı
  for (let i = 0; i < 949; i++) oc.sayacArtir(d, UCRETLI, T0);
  assert.equal(oc.modelUygunMu(d, UCRETLI, ayar, T0).uygun, true);
  oc.sayacArtir(d, UCRETLI, T0);
  const r = oc.modelUygunMu(d, UCRETLI, ayar, T0);
  assert.equal(r.uygun, false);
  assert.equal(r.neden, 'gunluk_sinir');
});

test('dakika sınırı: 20 istekten sonra dolar, 60 sn sonra açılır', () => {
  const d = gecici();
  for (let i = 0; i < 20; i++) oc.sayacArtir(d, UCRETLI, T0);
  assert.equal(oc.saglayiciUygunMu(d, 'openrouter', {}, T0 + 100).neden, 'dakika_sinir');
  assert.equal(oc.saglayiciUygunMu(d, 'openrouter', {}, T0 + 60001).uygun, true);
});

test('sinirlarCoz: sıfır/negatif/çöp değer sınırsız sayılır, sağlayıcı adı küçülür', () => {
  const s = oc.sinirlarCoz({ opencode_sinirlar: { OpenCode: { gunluk: 0, dakika: -5 }, x: 'metin', y: { gunluk: 'abc', dakika: 3 } } });
  assert.equal(s.opencode.gunluk, Infinity);
  assert.equal(s.opencode.dakika, Infinity);
  assert.equal(s.x, undefined);
  assert.equal(s.y.gunluk, Infinity);
  assert.equal(s.y.dakika, 3);
  assert.deepEqual(s.openrouter, oc.VARSAYILAN_SINIRLAR.openrouter);
});

test('gunlukYaklasma: küçük sınırda (<100) pay düşülmez', () => {
  const d = gecici();
  const ayar = { opencode_sinirlar: { opencode: { gunluk: 3 } } };
  oc.sayacArtir(d, A, T0); oc.sayacArtir(d, A, T0);
  assert.equal(oc.saglayiciUygunMu(d, 'opencode', ayar, T0).uygun, true);
  oc.sayacArtir(d, A, T0);
  assert.equal(oc.saglayiciUygunMu(d, 'opencode', ayar, T0).neden, 'gunluk_sinir');
});

test('sayaç: ücretli ve ücretsiz ayrı sayılır, sonUcretli son istekle değişir', () => {
  const d = gecici();
  oc.sayacArtir(d, A, T0);
  oc.sayacArtir(d, A, T0);
  let s = oc.sayacArtir(d, UCRETLI, T0);
  assert.equal(s.ucretsiz, 2);
  assert.equal(s.ucretli, 1);
  assert.equal(s.toplam, 3);
  assert.equal(s.sonUcretli, true);
  s = oc.sayacArtir(d, B, T0);
  assert.equal(s.sonUcretli, false);
  assert.equal(s.sonModel, B);
});

test('sayaç: yalnız sağlayıcı adı verilince model kaydı oluşmaz, ücretsiz sayılır', () => {
  const d = gecici();
  const s = oc.sayacArtir(d, 'OpenCode', T0);
  assert.equal(s.saglayicilar.opencode.gunluk, 1);
  assert.deepEqual(s.modeller, {});
  assert.equal(s.ucretsiz, 1);
});

test('sayaç: gün değişince günlük sayaçlar sıfırlanır, gece yarısı sınırı', () => {
  const d = gecici();
  oc.sayacArtir(d, UCRETLI, T0);
  const yarin = oc.yarinGeceYarisi(T0);
  assert.equal(oc.sayacOku(d, yarin - 1).toplam, 1);
  const s = oc.sayacOku(d, yarin);
  assert.equal(s.toplam, 0);
  assert.equal(s.ucretli, 0);
  assert.equal(s.sonUcretli, false);
});

test('sayaç: bozuk JSON dosyası sıfırdan başlar, çökmez', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'opencode-sayac.json'), '{bozuk');
  const s = oc.sayacOku(d, T0);
  assert.equal(s.toplam, 0);
  assert.equal(oc.sayacArtir(d, A, T0).toplam, 1);
});

test('iki yuva: sayaçlar ayrı köprü dizinlerinde birbirine karışmaz', () => {
  const d1 = gecici();
  const d2 = gecici();
  oc.sayacArtir(d1, A, T0);
  oc.sayacArtir(d1, A, T0);
  oc.sogumayaAl(d2, B, T0);
  assert.equal(oc.sayacOku(d1, T0).toplam, 2);
  assert.equal(oc.sayacOku(d2, T0).toplam, 0);
  assert.equal(oc.modelUygunMu(d1, B, {}, T0 + 1).uygun, true);
  assert.equal(oc.modelUygunMu(d2, B, {}, T0 + 1).uygun, false);
});

test('iki yuva: bosYuvaBul tercihi onurlandırır, dolu yuvayı atlar, ikisi doluysa A', () => {
  const eski = new Map(oc.calisanlar);
  try {
    oc.calisanlar.clear();
    assert.equal(oc.bosYuvaBul('/d'), 'A');
    assert.equal(oc.bosYuvaBul('/d', 'b'), 'B');
    oc.calisanlar.set('1', { id: '1', dizin: '/d', yuva: 'A' });
    assert.equal(oc.bosYuvaBul('/d'), 'B');
    oc.calisanlar.set('2', { id: '2', dizin: '/d', yuva: 'B' });
    assert.equal(oc.bosYuvaBul('/d'), 'A');
    // başka dizinin yuvaları sayılmaz
    assert.equal(oc.bosYuvaBul('/baska'), 'A');
    oc.calisanlar.delete('1');
    assert.equal(oc.bosYuvaBul('/d'), 'A');
  } finally {
    oc.calisanlar.clear();
    for (const [k, v] of eski) oc.calisanlar.set(k, v);
  }
});

test('iki yuva: calisanSayisi dizine göre sayar, yuva olmayan kayıt yuvayı doldurmaz', () => {
  const eski = new Map(oc.calisanlar);
  try {
    oc.calisanlar.clear();
    oc.calisanlar.set('1', { id: '1', dizin: '/d' });
    oc.calisanlar.set('2', { id: '2', dizin: '/e', yuva: 'A' });
    assert.equal(oc.calisanSayisi(), 2);
    assert.equal(oc.calisanSayisi('/d'), 1);
    assert.equal(oc.bosYuvaBul('/d'), 'A');
  } finally {
    oc.calisanlar.clear();
    for (const [k, v] of eski) oc.calisanlar.set(k, v);
  }
});

test('yuvaCoz: tüm biçimler ve geçersizler', () => {
  for (const [g, b] of [[0, 'A'], ['0', 'A'], ['a', 'A'], [1, 'B'], ['1', 'B'], ['b', 'B'], [2, null], ['C', null], [null, null], [undefined, null], ['', null]]) {
    assert.equal(oc.yuvaCoz(g), b, String(g));
  }
});

test('eszamanliSinir: varsayılan 2, geçersiz ve 1 altı değerler varsayılana düşer, kesir aşağı yuvarlanır', () => {
  assert.equal(oc.eszamanliSinir({}), 2);
  assert.equal(oc.eszamanliSinir({ opencode_eszamanli: 0 }), 2);
  assert.equal(oc.eszamanliSinir({ opencode_eszamanli: 'x' }), 2);
  assert.equal(oc.eszamanliSinir({ opencode_eszamanli: 3.9 }), 3);
  assert.equal(oc.eszamanliSinir({ opencode_eszamanli: 5 }, { azamiEszamanli: 1 }), 1);
});

test('opencodeModelKisa: ücretli etiketi yalnız ücretli modelde, marka adları çevrilmez', () => {
  assert.match(oc.opencodeModelKisa(UCRETLI), /DeepSeek Flash · ücretli/);
  assert.match(oc.opencodeModelKisa(A), /\(ücretsiz\)$/);
  assert.match(oc.opencodeModelKisa(B), /^Inkling \(ücretsiz\)$/);
  assert.equal(oc.opencodeModelKisa(''), '');
  assert.equal(oc.opencodeModelKisa('x (free)'), 'x (free)');
});

test('veriDizini: Mac-OC2 varsayılanı ev altına çözülür, diğer cihazda null, ayar ezer', () => {
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC2' }, '/ev'), path.resolve('/ev/.opencode-2/data'));
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC' }, '/ev'), null);
  assert.equal(oc.veriDizini({}, '/ev'), null);
  assert.equal(oc.veriDizini({ opencode_veri_dizini: '  ' }, '/ev'), null);
  assert.equal(oc.veriDizini({ opencode_veri_dizini: '~' }, '/ev'), path.resolve('/ev'));
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC2', opencode_veri_dizini: '/mutlak/x' }, '/ev'), path.resolve('/mutlak/x'));
});

test('arglar: dangerous/auto bayrağı yok, sıra sabit, boş model atlanır', () => {
  assert.deepEqual(oc.arglar(A, 'istem'), ['run', '-m', A, 'istem']);
  assert.deepEqual(oc.arglar('', 'i'), ['run', 'i']);
  assert.deepEqual(oc.arglar(A, null), ['run', '-m', A]);
  const a = oc.arglar(A, 'i', { format: 'json', dir: '/d', title: 'T' });
  assert.deepEqual(a, ['run', '--format', 'json', '--dir', '/d', '--title', 'T', '-m', A, 'i']);
  assert.ok(!a.some(x => /auto|dangerous/i.test(x)));
});

test('izinYapilandirmasi: varsayılan bash reddi, kanca/deploy komutu izinli değil', () => {
  const p = oc.izinYapilandirmasi().permission;
  assert.equal(p.bash['*'], 'deny');
  assert.equal(p.webfetch, 'deny');
  assert.equal(p.external_directory, 'deny');
  assert.ok(!Object.keys(p.bash).some(k => /wrangler|rm |push/.test(k)));
});

test('izinDosyasiYaz: cwd yoksa null, sahte fs ile 0600 yazar', () => {
  assert.equal(oc.izinDosyasiYaz(null), null);
  const cagri = [];
  const hedef = oc.izinDosyasiYaz('/x/y', { writeFileSync: (...a) => cagri.push(a) });
  assert.equal(hedef, path.join('/x/y', 'opencode.json'));
  assert.equal(cagri[0][2].mode, 0o600);
  assert.equal(JSON.parse(cagri[0][1]).permission.bash['*'], 'deny');
});


test('izinYapilandirmasi: başlık için küçük model hep ücretsiz', () => {
  const y = oc.izinYapilandirmasi();
  assert.match(y.small_model, /(free|:free)$/);
  assert.equal(oc.izinYapilandirmasi('openrouter/x/y:free').small_model, 'openrouter/x/y:free');
});
