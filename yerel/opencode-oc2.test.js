'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// Mac-OC2 (OpenCode 2, Sema'nın OpenCode Zen ve OpenRouter hesapları): Mac-OC'nin eşi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const oc = require('./opencode-arka');
const dagitici = require('./dagitici');
const havuz = require('./havuz');
const kolay = require('./havuz-kolay');
const ko = require('./kota-oku');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-oc2-test-'));

function sahteSurec({ kod = 0, stdout = '', gecikmeMs = 5 } = {}) {
  const surec = new EventEmitter();
  surec.stdout = new EventEmitter();
  surec.stderr = new EventEmitter();
  surec.pid = Math.floor(Math.random() * 50000) + 10000;
  surec.kill = () => setImmediate(() => surec.emit('close', 143));
  setTimeout(() => {
    if (stdout) surec.stdout.emit('data', Buffer.from(stdout));
    surec.emit('close', kod);
  }, gecikmeMs);
  return surec;
}

const sahteIstek = () => async (yontem, yol) => (yol.startsWith('/gorev/') && yontem === 'GET' ? { durum: 'basladi' } : {});

test('onay varken Mac-OC2 model zinciri: önce tüm ücretsizler, tek ücretli en sonda; Mac-OC yalnız Zen ücretsizleri', () => {
  const beklenen = [
    'opencode/deepseek-v4.1-flash-free',
    'openrouter/thinkingmachines/inkling-small:free',
    'openrouter/nvidia/nemotron-3.5-super-vl:free',
    'opencode/glm-5.3-flash-free',
    'opencode/big-pickle',
    'openrouter/deepseek/deepseek-v4.1-flash',
  ];
  const z2 = oc.modelZinciri({ cihaz: 'Mac-OC2', opencode_ucretli: true });
  const z1 = oc.modelZinciri({ cihaz: 'Mac-OC' });
  assert.deepEqual(z2, beklenen);
  assert.deepEqual(z1, beklenen.filter(m => !m.startsWith('openrouter/')));
  assert.equal(z2.at(-1), oc.TEK_UCRETLI_MODEL);
  assert.ok(z2.slice(0, -1).every(m => oc.ucretsizModelMi(m)));
  assert.equal(oc.ucretliModelMi(z2.at(-1)), true);
  // Ayar dosyasında ücretli model başta verilmiş olsa ya da başka ücretli model yazılsa bile ücretsizler önce, tek izinli ücretli en sonda kalır.
  const karisik = oc.modelZinciri({
    cihaz: 'Mac-OC2',
    opencode_ucretli: true,
    opencode_modeller: [
      'opencode/deepseek-v4.1-flash-free',
      'openrouter/deepseek/deepseek-v4.1-flash',
      'openrouter/anthropic/claude-4.5-sonnet',
      'openrouter/thinkingmachines/inkling-small:free',
    ],
  });
  assert.deepEqual(karisik, [
    'opencode/deepseek-v4.1-flash-free',
    'openrouter/thinkingmachines/inkling-small:free',
    'openrouter/deepseek/deepseek-v4.1-flash',
  ]);
});

test('veriDizini: Mac-OC2 varsayılanı ~/.opencode-2/data, ayar ezer, Mac-OC için null (Orhan\'ın dizini değişmez)', () => {
  const ev = '/Users/deneme';
  const beklenen = (...parcalar) => path.resolve(path.join(ev, ...parcalar));
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC2' }, ev), beklenen('.opencode-2', 'data'));
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC2', opencode_veri_dizini: '~/baska/veri' }, ev), beklenen('baska', 'veri'));
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC2', opencode_veri_dizini: '/mutlak/yol' }, ev), path.resolve('/mutlak/yol'));
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC' }, ev), null);
  assert.equal(oc.veriDizini({}, ev), null);
});

test('baslat: Mac-OC2 opencode\'u ayrı XDG_DATA_HOME ile çalıştırır ve kendi sayacına yazar; Mac-OC ortamında XDG_DATA_HOME eklenmez', async () => {
  const dizin2 = geciciDizin(), dizin1 = geciciDizin(), cwd = geciciDizin(), veri = path.join(geciciDizin(), 'data');
  const ortamlar = [];
  const baslatFn = (komut, arglar, sec) => { ortamlar.push({ model: arglar[arglar.indexOf('-m') + 1], env: sec.env }); return sahteSurec({ stdout: 'Tamam.\n' }); };
  const eskiXdg = process.env.XDG_DATA_HOME;
  delete process.env.XDG_DATA_HOME;
  try {
    const r2 = await oc.baslat({ id: 'g-oc2', baslik: 'b', metin: 'm' }, sahteIstek(),
      { dizin: dizin2, ayar: { cihaz: 'Mac-OC2', opencode_veri_dizini: veri }, calismaYeri: cwd, baslat: baslatFn });
    assert.equal((await r2.bitti).durum, 'bitti');
    assert.equal(ortamlar[0].env.XDG_DATA_HOME, veri);
    assert.equal(ortamlar[0].model, 'opencode/deepseek-v4.1-flash-free');
    assert.equal(ortamlar[0].env.KOPRU_DIZIN, dizin2);

    const r1 = await oc.baslat({ id: 'g-oc1', baslik: 'b', metin: 'm' }, sahteIstek(),
      { dizin: dizin1, ayar: { cihaz: 'Mac-OC' }, calismaYeri: cwd, baslat: baslatFn });
    await r1.bitti;
    assert.equal(ortamlar[1].env.XDG_DATA_HOME, undefined);

    assert.equal(oc.sayacOku(dizin2).saglayicilar.opencode.gunluk, 1);
    assert.equal(oc.sayacOku(dizin1).saglayicilar.opencode.gunluk, 1);
    assert.ok(fs.existsSync(path.join(dizin2, 'opencode-sayac.json')));
  } finally {
    if (eskiXdg !== undefined) process.env.XDG_DATA_HOME = eskiXdg;
  }
});

test('eşzamanlı sınır yuva başınadır: Mac-OC çalışırken Mac-OC2 görev alabilir', async () => {
  const dizin1 = geciciDizin(), dizin2 = geciciDizin(), cwd = geciciDizin();
  const yavas = () => sahteSurec({ stdout: 'Tamam.\n', gecikmeMs: 60 });
  const r1a = await oc.baslat({ id: 'g-es-1a', baslik: 'b', metin: 'm' }, sahteIstek(),
    { dizin: dizin1, ayar: { cihaz: 'Mac-OC' }, calismaYeri: cwd, baslat: yavas });
  const r1b = await oc.baslat({ id: 'g-es-1b', baslik: 'b', metin: 'm' }, sahteIstek(),
    { dizin: dizin1, ayar: { cihaz: 'Mac-OC' }, calismaYeri: cwd, baslat: yavas });
  const r2 = await oc.baslat({ id: 'g-es-2', baslik: 'b', metin: 'm' }, sahteIstek(),
    { dizin: dizin2, ayar: { cihaz: 'Mac-OC2', opencode_veri_dizini: path.join(cwd, 'v') }, calismaYeri: cwd, baslat: yavas });
  await assert.rejects(oc.baslat({ id: 'g-es-3', baslik: 'b', metin: 'm' }, sahteIstek(),
    { dizin: dizin1, ayar: { cihaz: 'Mac-OC' }, calismaYeri: cwd, baslat: yavas }), /eşzamanlı/);
  assert.equal((await r1a.bitti).durum, 'bitti');
  assert.equal((await r1b.bitti).durum, 'bitti');
  assert.equal((await r2.bitti).durum, 'bitti');
});

test('dagitici: Mac-OC2 havuz işçisi, ad eşlemesi ve yalnız ucuz kademe', () => {
  assert.ok(dagitici.IS.includes('Mac-OC2'));
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Mac-OC2' }), 'Mac-OC2');
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Mac-OC' }), 'Mac-OC');
  assert.equal(dagitici.isciAdi({ tur: 'codex', cihaz: 'Mac-CX' }), 'Mac-CX');
  assert.equal(dagitici.isciAdi({ cihaz: 'Mac-2' }), 'Mac-2');
  assert.equal(dagitici.isciAdi({ cihaz: 'Mac' }), null);

  const kararlar = [{ hesap: 'Mac-OC2', vites: 'normal', eszamanli: 2, model: 'normal' }];
  const rec = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'ucuz', ...ek });
  const sinir = { 'Mac-OC2': oc.AZAMI_ESZAMANLI };
  const p = dagitici.planla([rec('a'), rec('b'), rec('c'), rec('normal', { kademe: 'normal' })], kararlar, [], sinir, { gizli_isciler: [] });
  assert.deepEqual(p.map(x => [x.isci, x.kayit.id, x.model]), [['Mac-OC2', 'a', undefined], ['Mac-OC2', 'b', undefined]], 'eşzamanlı 2, normal kademe verilmez');
  assert.deepEqual(dagitici.planla([rec('a')], kararlar, [{ isci: 'Mac-OC2', durum: 'basladi' }, { isci: 'Mac-OC2', durum: 'basladi' }], sinir, { gizli_isciler: [] }), []);
  assert.deepEqual(dagitici.planla([rec('a')], kararlar, [], sinir, { havuz_kapali_isciler: ['Mac-OC2'] }), []);
  assert.deepEqual(dagitici.planla([rec('a', { kime: 'Mac-OC2' })], kararlar, [], sinir, { gizli_isciler: [] }).map(x => x.isci), ['Mac-OC2']);
});

test('havuz ve havuz-kolay: Mac-OC2 geçerli işçi, kademe uyarısı adıyla', () => {
  const kok = geciciDizin();
  assert.equal(havuz.ekle(kok, { baslik: 'b', metin: 'm', kime: 'Mac-OC2', kademe: 'ucuz' }).kime, 'Mac-OC2');
  assert.throws(() => havuz.ekle(kok, { baslik: 'b', metin: 'm', kime: 'Mac-OC3' }), /Mac-OC2/);
  assert.equal(kolay.macOcUyarisi('Mac-OC2', 'ucuz'), '');
  assert.match(kolay.macOcUyarisi('Mac-OC2', 'guclu'), /Mac-OC2 için guclu izinli değil/);
  assert.match(kolay.macOcUyarisi('Mac-OC', 'normal'), /Mac-OC için normal/);
  assert.equal(kolay.macOcUyarisi('Mac-2', 'guclu'), '');
});

test('kota-oku: Mac-OC2 kendi sayacından okunur; kurulu değilse (anahtar yok) kayıt üretmez', async () => {
  const d1 = geciciDizin(), d2 = geciciDizin();
  const h = ko.varsayilanHesaplar('/Users/deneme', {});
  assert.deepEqual(h.opencode.map(x => [x.hesap, x.dizin]), [
    ['Mac-OC', path.join('/Users/deneme', '.cihaz-koprusu-oc')],
    ['Mac-OC2', path.join('/Users/deneme', '.cihaz-koprusu-oc2')],
    ['Mac-OR', path.join('/Users/deneme', '.cihaz-koprusu-or')],
  ]);
  const hesaplar = { opencode: [{ hesap: 'Mac-OC', dizin: d1 }, { hesap: 'Mac-OC2', dizin: d2, yalnizKurulu: true }] };
  oc.sayacArtir(d2, 'openrouter/deepseek/deepseek-v4.1-flash');
  let k = await ko.oku({ hesaplar });
  assert.deepEqual(k.map(x => x.hesap), ['Mac-OC'], 'ayar.json/anahtar yokken Mac-OC2 ölçülmez');
  fs.writeFileSync(path.join(d2, 'ayar.json'), JSON.stringify({ anahtar: 'x', cihaz: 'Mac-OC2', tur: 'opencode' }));
  k = await ko.oku({ hesaplar });
  const k2 = k.find(x => x.hesap === 'Mac-OC2');
  assert.equal(k2.istekSayisi, 1);
  assert.equal(k2.ucretliIstek, 1);
  assert.equal(k2.sonModel, 'openrouter/deepseek/deepseek-v4.1-flash');
  assert.equal(k.find(x => x.hesap === 'Mac-OC').istekSayisi, 0);
  // Eski tek nesne biçimi de çalışır.
  assert.equal((await ko.oku({ hesaplar: { opencode: { hesap: 'Mac-OC', dizin: d1 } } })).length, 1);
});

test('opencode-kredi: sahte auth.json ve sahte fetch ile kredi/günlük harcama okur, 5 dk önbellekler, anahtarı sızdırmaz', async () => {
  const kredi = require('./opencode-kredi');
  kredi.onbellekTemizle();
  const ev = geciciDizin();
  const d1 = path.join(ev, '.cihaz-koprusu');
  const d2 = path.join(ev, '.cihaz-koprusu-oc2');
  const auth1 = path.join(ev, '.local', 'share', 'opencode', 'opencode', 'auth.json');
  const auth2 = path.join(ev, '.opencode-2', 'data', 'opencode', 'auth.json');
  fs.mkdirSync(path.dirname(auth1), { recursive: true });
  fs.mkdirSync(path.dirname(auth2), { recursive: true });
  fs.mkdirSync(d1, { recursive: true });
  fs.mkdirSync(d2, { recursive: true });
  const sahteAnahtar1 = 'sk-or-test-xxxxxxx-111';
  const sahteAnahtar2 = 'sk-or-test-xxxxxxx-222';
  fs.writeFileSync(auth1, JSON.stringify({ openrouter: { key: sahteAnahtar1 } }));
  fs.writeFileSync(auth2, JSON.stringify({ openrouter: { key: sahteAnahtar2 } }));

  const simdi1 = Date.parse('2026-10-21T09:00:00Z');
  oc.sayacArtir(d2, 'openrouter/deepseek/deepseek-v4.1-flash', simdi1);

  let cagrilar = 0;
  let usage1 = 3.2, usage2 = 8.6;
  const sahteFetch = async (url, sec) => {
    cagrilar += 1;
    assert.equal(url, 'https://openrouter.ai/api/v1/credits');
    const auth = sec?.headers?.Authorization;
    if (auth === `Bearer ${sahteAnahtar1}`) {
      return { ok: true, json: async () => ({ data: { total_credits: 10, total_usage: usage1 } }) };
    }
    if (auth === `Bearer ${sahteAnahtar2}`) {
      return { ok: true, json: async () => ({ data: { total_credits: 10, total_usage: usage2 } }) };
    }
    return { ok: false, status: 401 };
  };

  // İlk okuma: bugünkü harcama 0 (günün ilk ölçümü baz alınır)
  const ilk = await kredi.hepsiniOku({ ev, ocDizin: d1, oc2Dizin: d2, fetchFn: sahteFetch, simdi: simdi1 });
  assert.equal(cagrilar, 2);
  assert.equal(ilk['Mac-OC'].durum, 'tamam');
  assert.equal(ilk['Mac-OC'].kalan, 6.8);
  assert.equal(ilk['Mac-OC'].bugunHarcanan, 0);
  assert.equal(ilk['Mac-OC'].uyari, false);
  assert.equal(ilk['Mac-OC2'].kalan, 1.4);
  assert.equal(ilk['Mac-OC2'].bugunHarcanan, 0);
  assert.equal(ilk['Mac-OC2'].uyari, true, '$2 altında uyarı');
  assert.equal(ilk['Mac-OC2'].ucretliIstek, 1);
  assert.doesNotMatch(JSON.stringify(ilk), new RegExp(sahteAnahtar1));
  assert.doesNotMatch(JSON.stringify(ilk), new RegExp(sahteAnahtar2));

  // 2 dk sonra: 5 dk önbellekten döner, fetch çağrılmaz
  usage1 = 3.95;
  await kredi.hepsiniOku({ ev, ocDizin: d1, oc2Dizin: d2, fetchFn: sahteFetch, simdi: simdi1 + 2 * 60000 });
  assert.equal(cagrilar, 2);

  // 6 dk sonra: önbellek süresi doldu, bugünkü harcama = 3.95 - 3.20 = 0.75
  const ikinci = await kredi.hepsiniOku({ ev, ocDizin: d1, oc2Dizin: d2, fetchFn: sahteFetch, simdi: simdi1 + 6 * 60000 });
  assert.equal(cagrilar, 4);
  assert.equal(ikinci['Mac-OC'].kalan, 6.05);
  assert.equal(ikinci['Mac-OC'].bugunHarcanan, 0.75);

  // Ertesi gün: günlük baz sıfırlanır
  const ertesiGun = Date.parse('2026-10-22T09:00:00Z');
  const ucuncu = await kredi.hepsiniOku({ ev, ocDizin: d1, oc2Dizin: d2, fetchFn: sahteFetch, simdi: ertesiGun });
  assert.equal(ucuncu['Mac-OC'].bugunHarcanan, 0);

  // Hata durumunda uydurmaz, "okunamadi" döner ve anahtarı sızdırmaz
  const hataSonuc = await kredi.krediOku({
    isci: 'Mac-OC', ev, dizin: d1, simdi: ertesiGun + 10 * 60000, onbellekMs: 0,
    fetchFn: async () => { throw new Error(`Ağ hatası ${sahteAnahtar1}`); },
  });
  assert.equal(hataSonuc.durum, 'okunamadi');
  assert.doesNotMatch(JSON.stringify(hataSonuc), new RegExp(sahteAnahtar1));
});
