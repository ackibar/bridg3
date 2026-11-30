require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { registerHooks } = require('node:module');
const oc = require('./opencode-arka');
const dagitici = require('./dagitici');

const KOK = path.join(__dirname, '..');
if (typeof registerHooks === 'function') {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '/ortak/dil/dil.js') return nextResolve(pathToFileURL(path.join(KOK, 'ortak', 'dil', 'dil.js')).href, context);
      if (specifier.startsWith('/ortak/')) return nextResolve(pathToFileURL(path.join(KOK, 'sunucu', 'public', specifier.slice('/ortak/'.length))).href, context);
      return nextResolve(specifier, context);
    },
  });
}

function geciciDizin() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'oc-iki-yuva-test-'));
}

function sahteSurec({ kod = 0, stdout = '', stderr = '', gecikmeMs = 5 } = {}) {
  const proc = new EventEmitter();
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.pid = Math.floor(Math.random() * 50000) + 10000;
  proc.kill = () => {};
  setTimeout(() => {
    if (stdout) proc.stdout.emit('data', Buffer.from(stdout));
    if (stderr) proc.stderr.emit('data', Buffer.from(stderr));
    proc.emit('close', kod);
  }, gecikmeMs);
  return proc;
}

function sahteIstek() {
  const cagrilar = [];
  const fn = async (yol, sec = {}) => {
    cagrilar.push({ yol, ...sec });
    return { tamam: true };
  };
  fn.cagrilar = cagrilar;
  return fn;
}

test('AZAMI_ESZAMANLI 2 ve yuva A/B birincil modelleri farklı ücretsiz sağlayıcılardan başlar', () => {
  assert.equal(oc.AZAMI_ESZAMANLI, 2);
  assert.equal(oc.YUVA_BIRINCIL_MODELLER.A, 'opencode/deepseek-v4.1-flash-free');
  assert.equal(oc.YUVA_BIRINCIL_MODELLER.B, 'openrouter/thinkingmachines/inkling-small:free');

  // Mac-OC'de OpenRouter yok (Mac-OR'un): iki yuva da Zen ücretsizleriyle başlar, yine farklı modelden.
  const ocA = oc.modelZinciri({ cihaz: 'Mac-OC' }, null, 'A'), ocB = oc.modelZinciri({ cihaz: 'Mac-OC' }, null, 'B');
  assert.equal(ocA[0], 'opencode/deepseek-v4.1-flash-free');
  assert.equal(ocB[0], 'opencode/glm-5.3-flash-free');
  assert.ok(![...ocA, ...ocB].some(oc.openrouterModeliMi));

  for (const cihaz of ['Mac-OC2', 'Win-OC']) {
    // Ücretli yedek yalnız kullanıcı onayıyla (opencode_ucretli: true) sonda yer alır.
    const zA = oc.modelZinciri({ cihaz, opencode_ucretli: true }, null, 'A');
    const zB = oc.modelZinciri({ cihaz, opencode_ucretli: true }, null, 'B');
    assert.equal(zA[0], 'opencode/deepseek-v4.1-flash-free');
    assert.equal(zB[0], 'openrouter/thinkingmachines/inkling-small:free');
    assert.notEqual(zA[0], zB[0]);
    assert.equal(zA[zA.length - 1], oc.TEK_UCRETLI_MODEL);
    assert.equal(zB[zB.length - 1], oc.TEK_UCRETLI_MODEL);
    for (const m of zA.slice(0, -1)) assert.equal(oc.ucretliModelMi(m), false);
    for (const m of zB.slice(0, -1)) assert.equal(oc.ucretliModelMi(m), false);
  }
});

test('iki iş aynı anda çalışırken iki farklı birincil ücretsiz model kullanır; boşalan yuva yeni işe verilir', async () => {
  const dizin = geciciDizin();
  const cwd1 = path.join(dizin, 'wt-1'), cwd2 = path.join(dizin, 'wt-2'), cwd3 = path.join(dizin, 'wt-3');
  fs.mkdirSync(cwd1); fs.mkdirSync(cwd2); fs.mkdirSync(cwd3);

  const baslayanlar = [];
  const baslatFn = (_cmd, args) => {
    const model = args[args.indexOf('-m') + 1];
    const sira = baslayanlar.length;
    baslayanlar.push(model);
    return sahteSurec({ stdout: `İş ${sira + 1} tamam.\n`, gecikmeMs: sira === 0 ? 25 : 80 });
  };

  const istek1 = sahteIstek(), istek2 = sahteIstek(), istek3 = sahteIstek();
  const r1 = await oc.baslat({ id: 'g-1', baslik: 'b1', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${cwd1}` }, istek1,
    { dizin, ayar: { cihaz: 'Mac-OC2' }, baslat: baslatFn });
  const r2 = await oc.baslat({ id: 'g-2', baslik: 'b2', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${cwd2}` }, istek2,
    { dizin, ayar: { cihaz: 'Mac-OC2' }, baslat: baslatFn });

  assert.equal(r1.yuva, 'A');
  assert.equal(r2.yuva, 'B');
  assert.equal(r1.model, 'opencode/deepseek-v4.1-flash-free');
  assert.equal(r2.model, 'openrouter/thinkingmachines/inkling-small:free');
  assert.equal(oc.calisanSayisi(dizin), 2);

  // 3. eşzamanlı iş reddedilir
  await assert.rejects(
    oc.baslat({ id: 'g-3-erken', baslik: 'b3', metin: 'm3' }, sahteIstek(), { dizin, ayar: { cihaz: 'Mac-OC2' }, baslat: baslatFn }),
    /en çok 2 görev/
  );

  // Yuva A bitince (g-1 daha kısa sürer), yeni iş boşalan A yuvasını ve onun zincirini alır
  const b1 = await r1.bitti;
  assert.equal(b1.durum, 'bitti');
  assert.equal(oc.calisanSayisi(dizin), 1);

  const r3 = await oc.baslat({ id: 'g-3', baslik: 'b3', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${cwd3}` }, istek3,
    { dizin, ayar: { cihaz: 'Mac-OC2' }, baslat: baslatFn });
  assert.equal(r3.yuva, 'A');
  assert.equal(r3.model, 'opencode/deepseek-v4.1-flash-free');

  assert.equal((await r2.bitti).durum, 'bitti');
  assert.equal((await r3.bitti).durum, 'bitti');
  assert.equal(oc.calisanSayisi(dizin), 0);
});

test('biri 429 alınca diğer ücretsize geçer (ücretliye atlamaz) ve paylaşılan soğuma diğer yuvayı da korur', async () => {
  const dizin = geciciDizin();
  const cwd = geciciDizin();
  const denenen = [];

  const baslatFn = (_cmd, args) => {
    const model = args[args.indexOf('-m') + 1];
    denenen.push(model);
    if (model === 'opencode/deepseek-v4.1-flash-free') {
      return sahteSurec({ kod: 1, stderr: 'HTTP 429 Too Many Requests: rate limit exceeded' });
    }
    return sahteSurec({ kod: 0, stdout: `${model} ile ücretsiz çözüldü.\n`, gecikmeMs: 40 });
  };

  const istekA = sahteIstek(), istekB = sahteIstek();
  // Yuva A başlar, birincil modeli (deepseek-v4.1-flash-free) 429 verir -> sıradaki ÜCRETSİZ modele geçer, ücretliye geçmez
  const rA = await oc.baslat({ id: 'g-429-a', baslik: 'a', metin: 'm' }, istekA,
    { dizin, ayar: { cihaz: 'Mac-OC2' }, calismaYeri: cwd, baslat: baslatFn });
  const sonucA = await rA.bitti;
  assert.equal(sonucA.durum, 'bitti');
  assert.equal(sonucA.ucretli, false, '429 sonrası ücretliye atlamamalı');
  assert.notEqual(sonucA.model, 'opencode/deepseek-v4.1-flash-free');
  assert.notEqual(sonucA.model, oc.TEK_UCRETLI_MODEL);

  // Model soğumaya girmiş olmalı; diğer yuva (B) de deepseek-v4.1-flash-free modelini uygun görmez
  assert.equal(oc.modelUygunMu(dizin, 'opencode/deepseek-v4.1-flash-free').uygun, false);
  assert.equal(oc.modelUygunMu(dizin, 'opencode/deepseek-v4.1-flash-free').neden, 'model_soguma');

  // Şimdi B yuvası ilk sırada inkling 429 verse bile soğumadaki deepseek-v4.1-flash-free modelini tekrar denemez
  const denenenB = [];
  const baslatB = (_cmd, args) => {
    const model = args[args.indexOf('-m') + 1];
    denenenB.push(model);
    if (model === 'openrouter/thinkingmachines/inkling-small:free') {
      return sahteSurec({ kod: 1, stderr: '429 rate limit' });
    }
    return sahteSurec({ kod: 0, stdout: 'B tamam.\n' });
  };
  const rB = await oc.baslat({ id: 'g-429-b', baslik: 'b', metin: 'm' }, istekB,
    { dizin, ayar: { cihaz: 'Mac-OC2' }, yuva: 'B', calismaYeri: cwd, baslat: baslatB });
  const sonucB = await rB.bitti;
  assert.equal(sonucB.durum, 'bitti');
  assert.equal(sonucB.ucretli, false);
  assert.equal(denenenB[0], 'openrouter/thinkingmachines/inkling-small:free');
  assert.ok(!denenenB.includes('opencode/deepseek-v4.1-flash-free'), 'paylaşılan soğuma sayesinde 429 veren model tekrar denenmez');
});

test('onay varken iki eşzamanlı iş de tüm ücretsizlerde hata alırsa ancak en sonda tek ücretli modele düşer', async () => {
  const dizin = geciciDizin();
  const cwd1 = path.join(dizin, 'w1'), cwd2 = path.join(dizin, 'w2');
  fs.mkdirSync(cwd1); fs.mkdirSync(cwd2);

  const cagrilanModeller = { A: [], B: [] };
  const baslatFn = (yuvaEtiketi) => (_cmd, args) => {
    const model = args[args.indexOf('-m') + 1];
    cagrilanModeller[yuvaEtiketi].push(model);
    if (!oc.ucretliModelMi(model)) {
      return sahteSurec({ kod: 1, stderr: '500 Internal Server Error: model failed', gecikmeMs: 8 });
    }
    return sahteSurec({ kod: 0, stdout: `Ücretli yedek (${yuvaEtiketi}) tamamladı.\n`, gecikmeMs: 25 });
  };

  const istekA = sahteIstek(), istekB = sahteIstek();
  const rA = await oc.baslat({ id: 'g-paid-a', baslik: 'a', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${cwd1}` }, istekA,
    { dizin, ayar: { cihaz: 'Mac-OC2', opencode_ucretli: true }, baslat: baslatFn('A') });
  const rB = await oc.baslat({ id: 'g-paid-b', baslik: 'b', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${cwd2}` }, istekB,
    { dizin, ayar: { cihaz: 'Mac-OC2', opencode_ucretli: true }, baslat: baslatFn('B') });

  const [sA, sB] = await Promise.all([rA.bitti, rB.bitti]);
  assert.equal(sA.durum, 'bitti');
  assert.equal(sB.durum, 'bitti');
  assert.equal(sA.model, oc.TEK_UCRETLI_MODEL);
  assert.equal(sB.model, oc.TEK_UCRETLI_MODEL);
  assert.equal(sA.ucretli, true);
  assert.equal(sB.ucretli, true);

  // Her iki yuva da kendi birincil ücretsiz modeliyle başlamış ve ücretliyi yalnız en sonda denemiş olmalı
  assert.equal(cagrilanModeller.A[0], 'opencode/deepseek-v4.1-flash-free');
  assert.equal(cagrilanModeller.B[0], 'openrouter/thinkingmachines/inkling-small:free');
  assert.equal(cagrilanModeller.A[cagrilanModeller.A.length - 1], oc.TEK_UCRETLI_MODEL);
  assert.equal(cagrilanModeller.B[cagrilanModeller.B.length - 1], oc.TEK_UCRETLI_MODEL);

  const sayac = oc.sayacOku(dizin);
  assert.equal(sayac.ucretli, 2);
  assert.equal(sayac.ucretsiz, cagrilanModeller.A.length + cagrilanModeller.B.length - 2);
  assert.equal(sayac.toplam, sayac.ucretli + sayac.ucretsiz);
  assert.equal(sayac.modelIstekleri[oc.TEK_UCRETLI_MODEL], 2);
});

test('eşzamanlı sayaç tutarlılığı: paralel sayacArtir ve sogumayaAl çağrılarında veri kaybı olmaz', async () => {
  const dizin = geciciDizin();
  const m1 = 'opencode/deepseek-v4.1-flash-free';
  const m2 = 'openrouter/thinkingmachines/inkling-small:free';
  const mPaid = 'openrouter/deepseek/deepseek-v4.1-flash';

  await Promise.all([
    ...Array.from({ length: 15 }, () => Promise.resolve().then(() => oc.sayacArtir(dizin, m1))),
    ...Array.from({ length: 12 }, () => Promise.resolve().then(() => oc.sayacArtir(dizin, m2))),
    ...Array.from({ length: 3 }, () => Promise.resolve().then(() => oc.sayacArtir(dizin, mPaid))),
    Promise.resolve().then(() => oc.sogumayaAl(dizin, 'groq/llama')),
  ]);

  const s = oc.sayacOku(dizin);
  assert.equal(s.toplam, 30);
  assert.equal(s.ucretsiz, 27);
  assert.equal(s.ucretli, 3);
  assert.equal(s.modelIstekleri[m1], 15);
  assert.equal(s.modelIstekleri[m2], 12);
  assert.equal(s.modelIstekleri[mPaid], 3);
  assert.equal(s.saglayicilar.opencode.gunluk, 15);
  assert.equal(s.saglayicilar.openrouter.gunluk, 15);
  assert.equal(oc.modelUygunMu(dizin, 'groq/llama').uygun, false);
});

test('ayar.opencode_eszamanli ile eşzamanlı sınır 1\'e düşürülebilir (hem opencode-arka hem dagitici)', async () => {
  const dizin = geciciDizin();
  const cwd = geciciDizin();
  assert.equal(oc.eszamanliSinir({ opencode_eszamanli: 1 }), 1);
  assert.equal(oc.eszamanliSinir({}), 2);

  const yavas = () => sahteSurec({ stdout: 'Tamam.\n', gecikmeMs: 50 });
  const r1 = await oc.baslat({ id: 'g-tek-1', baslik: 'b1', metin: 'm1' }, sahteIstek(),
    { dizin, ayar: { cihaz: 'Mac-OC', opencode_eszamanli: 1 }, calismaYeri: cwd, baslat: yavas });

  await assert.rejects(
    oc.baslat({ id: 'g-tek-2', baslik: 'b2', metin: 'm2' }, sahteIstek(),
      { dizin, ayar: { cihaz: 'Mac-OC', opencode_eszamanli: 1 }, calismaYeri: cwd, baslat: yavas }),
    /en çok 1 görev/
  );
  assert.equal((await r1.bitti).durum, 'bitti');

  const kararlar = [{ hesap: 'Mac-OC', vites: 'normal', eszamanli: 2 }, { hesap: 'Mac-OC2', vites: 'normal', eszamanli: 2 }];
  const rec = (id) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'ucuz' });
  const p = dagitici.planla([rec('j1'), rec('j2'), rec('j3'), rec('j4')], kararlar, [], {}, { opencode_eszamanli: 1, gizli_isciler: [] });
  assert.equal(p.length, 2);
  assert.deepEqual(p.map(x => x.isci), ['Mac-OC', 'Mac-OC2']);
});

test('aynı worktree veya dala iki eşzamanlı iş verilmez (dagitici ve opencode-arka koruması)', async () => {
  const kararlar = [{ hesap: 'Mac-OC', vites: 'normal', eszamanli: 2 }];
  const rec = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'ucuz', ...ek });

  // Aynı proje/worktree isteyen iki işten yalnız ilki planlanır, farklı worktree isteyen üçüncü iş ikinci yuvaya girer
  const havuzKayitlari = [
    rec('is-1', { proje: '/Users/kullanici/cihaz-koprusu-wt/dal-a', dal: 'dal-a' }),
    rec('is-2', { proje: '/Users/kullanici/cihaz-koprusu-wt/dal-a', dal: 'dal-a' }),
    rec('is-3', { proje: '/Users/kullanici/cihaz-koprusu-wt/dal-b', dal: 'dal-b' }),
  ];
  const plan = dagitici.planla(havuzKayitlari, kararlar, []);
  assert.deepEqual(plan.map(x => x.kayit.id), ['is-1', 'is-3']);

  // Zaten aktif görevde çalışan worktree varsa yeni iş o worktree'ye atanmaz
  const aktifGorevler = [{ id: 'g-aktif', isci: 'Mac-2', durum: 'basladi', proje: '/Users/kullanici/cihaz-koprusu-wt/dal-a' }];
  const plan2 = dagitici.planla([rec('is-2', { proje: '/Users/kullanici/cihaz-koprusu-wt/dal-a' })], kararlar, aktifGorevler);
  assert.deepEqual(plan2, []);

  // opencode-arka.baslat da aynı worktree klasörüne ikinci eşzamanlı işi reddeder
  const dizin = geciciDizin();
  const wt = geciciDizin();
  const yavas = () => sahteSurec({ stdout: 'Tamam.\n', gecikmeMs: 50 });
  const r1 = await oc.baslat({ id: 'g-wt-1', baslik: 'b1', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${wt}` }, sahteIstek(),
    { dizin, ayar: { cihaz: 'Mac-OC' }, baslat: yavas });
  await assert.rejects(
    oc.baslat({ id: 'g-wt-2', baslik: 'b2', metin: `ÇALIŞMA KLASÖRÜ (HAZIR): ${wt}` }, sahteIstek(),
      { dizin, ayar: { cihaz: 'Mac-OC' }, baslat: yavas }),
    /aynı çalışma klasöründe/
  );
  assert.equal((await r1.bitti).durum, 'bitti');
});

test('Windows biçimli çalışma klasörü de aynı klasör korumasına girer (ayırıcı ve harf farkı eşlenir)', async () => {
  const dizin = geciciDizin();
  const yavas = () => sahteSurec({ stdout: 'Tamam.\n', gecikmeMs: 50 });
  const r1 = await oc.baslat({ id: 'g-win-1', baslik: 'b1', metin: 'ÇALIŞMA KLASÖRÜ (HAZIR): C:\\Users\\deneme\\cihaz-koprusu-wt\\dal-a' }, sahteIstek(),
    { dizin, ayar: { cihaz: 'Mac-OC' }, baslat: yavas });
  await assert.rejects(
    oc.baslat({ id: 'g-win-2', baslik: 'b2', metin: 'ÇALIŞMA KLASÖRÜ (HAZIR): c:/users/deneme/cihaz-koprusu-wt/dal-a' }, sahteIstek(),
      { dizin, ayar: { cihaz: 'Mac-OC' }, baslat: yavas }),
    /aynı çalışma klasöründe/
  );
  assert.equal((await r1.bitti).durum, 'bitti');
});

test('dağıtıcı da Windows biçimli aynı worktree için ikinci işi planlamaz', () => {
  const kararlar = [{ hesap: 'Mac-OC', vites: 'normal', eszamanli: 2 }];
  const rec = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'ucuz', ...ek });
  const kayitlar = [
    rec('w-1', { proje: 'C:\\Users\\deneme\\cihaz-koprusu-wt\\dal-a', dal: 'dal-a' }),
    rec('w-2', { proje: 'c:/users/deneme/cihaz-koprusu-wt/dal-a', dal: 'dal-a' }),
    rec('w-3', { proje: 'C:\\Users\\deneme\\cihaz-koprusu-wt\\dal-b', dal: 'dal-b' }),
  ];
  const plan = dagitici.planla(kayitlar, kararlar, []);
  assert.deepEqual(plan.map(x => x.kayit.id), ['w-1', 'w-3']);
});

test('İşçiler ekranı: OpenCode kartında çalışan işler satırında model kısa adla görünür', async () => {
  const mantikYol = pathToFileURL(path.join(__dirname, '..', 'masaustu', 'arayuz', 'bilesen', 'isci-mantik.js')).href;
  const kartYol = pathToFileURL(path.join(__dirname, '..', 'masaustu', 'arayuz', 'bilesen', 'isci-kart.js')).href;
  const { isciKartlari, opencodeModelBilgisi } = await import(mantikYol);
  const { kartHtml } = await import(kartYol);

  assert.deepEqual(opencodeModelBilgisi('opencode/deepseek-v4.1-flash-free'), { ad: 'DeepSeek Flash', ucretli: false, etiket: 'DeepSeek Flash (ücretsiz)' });
  assert.deepEqual(opencodeModelBilgisi('openrouter/thinkingmachines/inkling-small:free'), { ad: 'Inkling', ucretli: false, etiket: 'Inkling (ücretsiz)' });
  assert.deepEqual(opencodeModelBilgisi('openrouter/deepseek/deepseek-v4.1-flash'), { ad: 'DeepSeek Flash', ucretli: true, etiket: 'DeepSeek Flash · ücretli' });

  const simdi = Date.now();
  const r = isciKartlari({
    simdi,
    cihazlar: [{ ad: 'Mac-OC', cevrimici: true, son: simdi - 1000, hesap: 'OpenCode', makine: 'Mac' }],
    gorevler: [
      { id: 'g-a', kime: 'Mac-OC', baslik: 'Birinci iş', durum: 'basladi', olusma: simdi - 5000 },
      { id: 'g-b', kime: 'Mac-OC', baslik: 'İkinci iş', durum: 'basladi', olusma: simdi - 3000 },
    ],
    kota: [{
      hesap: 'Mac-OC',
      kaynak: 'opencode-sayac',
      pencere: 'gun',
      yuzde: 2,
      istekSayisi: 4,
      toplamIstek: 4,
      gunlukSinir: 1000,
      saglayicilar: { opencode: 2, openrouter: 2 },
      sonModel: 'openrouter/thinkingmachines/inkling-small:free',
      calisanlar: {
        'g-a': { yuva: 'A', model: 'opencode/deepseek-v4.1-flash-free', ucretli: false },
        'g-b': { yuva: 'B', model: 'openrouter/thinkingmachines/inkling-small:free', ucretli: false },
      },
    }],
  });

  const ocKart = r.isciler.find(k => k.id === 'Mac-OC');
  assert.equal(ocKart.oturumlar.length, 2);
  assert.equal(ocKart.oturumlar[0].model, 'DeepSeek Flash (ücretsiz)');
  assert.equal(ocKart.oturumlar[1].model, 'Inkling (ücretsiz)');

  const html = kartHtml(ocKart, simdi);
  assert.match(html, /DeepSeek Flash \(ücretsiz\)/);
  assert.match(html, /Inkling \(ücretsiz\)/);

  // Ücretli yedek modelle çalışan iş satırı
  const rPaid = isciKartlari({
    simdi,
    cihazlar: [{ ad: 'Mac-OC', cevrimici: true, son: simdi - 1000, hesap: 'OpenCode', makine: 'Mac' }],
    gorevler: [{ id: 'g-p', kime: 'Mac-OC', baslik: 'Ücretli yedek iş', durum: 'basladi', olusma: simdi - 2000 }],
    kota: [{
      hesap: 'Mac-OC',
      kaynak: 'opencode-sayac',
      pencere: 'gun',
      yuzde: 1,
      calisanlar: { 'g-p': { yuva: 'A', model: 'openrouter/deepseek/deepseek-v4.1-flash', ucretli: true } },
    }],
  });
  const htmlPaid = kartHtml(rPaid.isciler.find(k => k.id === 'Mac-OC'), simdi);
  assert.match(htmlPaid, /DeepSeek Flash · ücretli/);
});
