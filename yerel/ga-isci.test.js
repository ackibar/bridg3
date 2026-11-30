'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Mac-GA (Gemini API) işçisi: bütçe sınırı (40 $), ay dönümü, token bazlı USD hesaplama, model seçimi,
// OAuth/HOME yalıtımı (sahte gemini çocuk süreciyle kanıt), anahtar gizleme, dağıtıcı ve takılma bekçisi kapısı,
// soket çakışma/kapanış güvenliği. Gerçek anahtar ve gerçek gemini çağrısı YOK.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gaIsci = require('./ga-isci');
const gaHarcama = require('./ga-harcama');
const gaBaslat = require('./ga-baslat');
const { planla, isciAdi } = require('./dagitici');
const takilmaBekcisi = require('./takilma-bekcisi');

const SAHTE_ANAHTAR = 'AIzaSyTEST-FAKE-xxxxxxxxxxxxxxxxxxxxx';
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ga-isci-'));
const yerel = (y, a, g, s = 12) => new Date(y, a - 1, g, s).getTime();
const kayit = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'normal', ...ek });
const karar = [{ hesap: 'Mac-2', vites: 'normal', eszamanli: 1, model: 'normal' }];

function sahteCikti({ model = 'gemini-2.5-flash', prompt = 1000000, cached = 0, candidates = 1000000, thoughts = 0, response = 'Tamam' } = {}) {
  return {
    session_id: 'ga-sess-1',
    response,
    stats: {
      models: {
        [model]: {
          tokens: { prompt, cached, candidates, thoughts, total: prompt + candidates + thoughts },
        },
      },
    },
  };
}

test('aylık sınır: varsayılan 40 $, %80 uyarı verir, sınırda iş alınmaz', () => {
  const d = gecici(), simdi = yerel(2026, 5, 10);
  // gemini-2.5-pro: 1M giriş = 1.25 $, 1M çıkış = 10.00 $ → 11.25 $/görev
  const eklePro = (giris, cikis) => gaHarcama.ekle(gaHarcama.satirOlustur({
    cikti: sahteCikti({ model: 'gemini-2.5-pro', prompt: giris, candidates: cikis }),
    gorevId: 'g1', baslik: 'pro işi', model: 'gemini-2.5-pro', simdi,
  }), d);
  eklePro(0, 2000000); // 20 $
  assert.equal(gaHarcama.ozet({}, simdi, d).uyari, false);
  assert.equal(gaHarcama.ozet({}, simdi, d).sinir, 40);
  eklePro(0, 1200000); // +12 $ = 32 $ (%80)
  const o = gaHarcama.ozet({}, simdi, d);
  assert.equal(o.uyari, true);
  assert.equal(o.doldu, false);
  eklePro(0, 800000); // +8 $ = 40 $ (sınır)
  assert.equal(gaHarcama.butceDoldu({}, simdi, d), true);
  assert.equal(gaHarcama.butceDoldu({ ga_aylik_sinir_usd: 80 }, simdi, d), false);
});

test('%80 bildirimi ay başına bir kez gelir, ay dönümünde sayaç sıfırlanır', () => {
  const d = gecici(), simdi = yerel(2026, 5, 31, 23);
  gaHarcama.ekle(gaHarcama.satirOlustur({
    cikti: sahteCikti({ model: 'gemini-2.5-pro', prompt: 0, candidates: 4000000 }), // 40 $
    gorevId: 'g1', baslik: 'ay sonu', model: 'gemini-2.5-pro', simdi,
  }), d);
  assert.ok(gaHarcama.esikBildirimiGerekli({}, simdi, d));
  assert.equal(gaHarcama.esikBildirimiGerekli({}, simdi, d), null);
  assert.equal(gaHarcama.butceDoldu({}, simdi, d), true);
  assert.equal(gaHarcama.ozet({}, yerel(2026, 6, 1, 0), d).kullanilan, 0);
  assert.equal(gaHarcama.butceDoldu({}, yerel(2026, 6, 1, 0), d), false);
  assert.equal(gaHarcama.oku(d).length, 1);
});

test('model seçimi: varsayılan Flash, kademe guclu → Pro, ayardan değiştirilebilir', () => {
  assert.equal(gaIsci.modelSec(undefined), gaIsci.MODEL_FLASH);
  assert.equal(gaIsci.modelSec('ucuz'), gaIsci.MODEL_FLASH);
  assert.equal(gaIsci.modelSec('normal'), gaIsci.MODEL_FLASH);
  assert.equal(gaIsci.modelSec('guclu'), gaIsci.MODEL_PRO);
  assert.equal(gaIsci.modelSec('pro'), gaIsci.MODEL_PRO);
  assert.equal(gaIsci.modelSec('gemini-2.5-flash-lite'), 'gemini-2.5-flash-lite');
  const ayar = { ga_model: 'gemini-3-flash', ga_model_guclu: 'gemini-3-pro' };
  assert.equal(gaIsci.kademeModeli('ucuz', ayar), 'gemini-3-flash');
  assert.equal(gaIsci.kademeModeli('normal', ayar), 'gemini-3-flash');
  assert.equal(gaIsci.kademeModeli('guclu', ayar), 'gemini-3-pro');
  assert.equal(isciAdi({ tur: 'gemini-api' }), 'Mac-GA');
});

test('ortam ve OAuth yalıtımı: çocuk süreçte HOME ≠ gerçek ev, ~/.gemini yazılmaz, GEMINI_API_KEY yalnız çocukta', async () => {
  const kok = gecici();
  const gaEv = path.join(kok, '.cihaz-koprusu-ga');
  const harcamaDizin = path.join(kok, 'harcama');
  const sahteGemini = path.join(kok, 'sahte-gemini.js');
  const kanitDosya = path.join(kok, 'kanit.json');
  const gercekGemini = path.join(os.homedir(), '.gemini');
  const gercekGeminiMtimeOnce = fs.existsSync(gercekGemini) ? fs.statSync(gercekGemini).mtimeMs : null;

  // Sahte gemini çalıştırıcısı: kendi env'ini dosyaya yazar ve geçerli JSON çıktısı döndürür.
  fs.writeFileSync(sahteGemini, `#!/usr/bin/env node
const fs = require('fs');
let stdin = '';
process.stdin.on('data', d => stdin += d);
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(kanitDosya)}, JSON.stringify({
    argv: process.argv.slice(2),
    HOME: process.env.HOME,
    GEMINI_CLI_HOME: process.env.GEMINI_CLI_HOME,
    GEMINI_CLI_TRUST_WORKSPACE: process.env.GEMINI_CLI_TRUST_WORKSPACE ?? null,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GOOGLE_APPLICATION_CREDENTIALS: process.env.GOOGLE_APPLICATION_CREDENTIALS ?? null,
    GOOGLE_CLOUD_PROJECT: process.env.GOOGLE_CLOUD_PROJECT ?? null,
    GOOGLE_GENAI_USE_VERTEXAI: process.env.GOOGLE_GENAI_USE_VERTEXAI ?? null,
    stdin,
  }));
  process.stdout.write(JSON.stringify({
    session_id: 'sahte-oturum-1',
    response: 'Görev bitti (sızan: ' + process.env.GEMINI_API_KEY + ')',
    stats: {
      models: {
        'gemini-2.5-flash': {
          tokens: { prompt: 200000, cached: 100000, candidates: 50000, thoughts: 10000, total: 260000 },
        },
      },
    },
  }));
});
`, { mode: 0o755 });

  const olaylar = [];
  const anaAnahtarOnce = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const sonuc = await gaBaslat.calistir({
      dizin: kok,
      ayar: { tur: 'gemini-api', ga_yol: sahteGemini },
      g: { id: 'g-ga-1', baslik: 'Yalıtım testi', metin: 'Merhaba' },
      istem: 'Test istemi',
      cwd: kok,
      bildir: (durum, ek) => olaylar.push({ durum, ek }),
      ana: () => ({ ga_isci_acik: true, ga_aylik_sinir_usd: 40 }),
      anahtarAl: async () => SAHTE_ANAHTAR,
      harcamaDizin,
      configDizin: gaEv,
      tabanOrtam: {
        ...process.env,
        GOOGLE_APPLICATION_CREDENTIALS: '/tmp/sahte-adc.json',
        GOOGLE_CLOUD_PROJECT: 'sahte-proje',
        GOOGLE_GENAI_USE_VERTEXAI: 'true',
      },
    });

    assert.equal(sonuc.kod, 0);
    // Ana süreçte GEMINI_API_KEY asla ayarlanmadı
    assert.equal(process.env.GEMINI_API_KEY, undefined);

    const kanit = JSON.parse(fs.readFileSync(kanitDosya, 'utf8'));
    assert.notEqual(kanit.HOME, os.homedir());
    assert.equal(kanit.HOME, gaEv);
    assert.equal(kanit.GEMINI_CLI_HOME, gaEv);
    assert.equal(kanit.GEMINI_CLI_TRUST_WORKSPACE, 'true');
    assert.equal(kanit.GEMINI_API_KEY, SAHTE_ANAHTAR);
    assert.equal(kanit.GOOGLE_APPLICATION_CREDENTIALS, null);
    assert.equal(kanit.GOOGLE_CLOUD_PROJECT, null);
    assert.equal(kanit.GOOGLE_GENAI_USE_VERTEXAI, null);
    assert.ok(kanit.argv.includes('-p'));
    assert.ok(kanit.argv.includes('--output-format'));
    assert.ok(kanit.argv.includes('json'));
    assert.equal(kanit.stdin, 'Test istemi');

    // ~/.gemini'ye dokunulmadı
    const gercekGeminiMtimeSonra = fs.existsSync(gercekGemini) ? fs.statSync(gercekGemini).mtimeMs : null;
    assert.equal(gercekGeminiMtimeSonra, gercekGeminiMtimeOnce);

    // Sızan anahtar bildir çıktısından maskelendi
    assert.equal(olaylar.length, 1);
    assert.equal(olaylar[0].durum, 'bitti');
    assert.ok(!olaylar[0].ek.sonuc.includes(SAHTE_ANAHTAR));
    assert.ok(olaylar[0].ek.sonuc.includes('[gizli]'));

    // Harcama ga-harcama.jsonl'a yazıldı:
    // taze giriş = 100k * 0.30 / 1M = 0.03; önbellek = 100k * 0.03 / 1M = 0.003; çıkış (50k+10k) = 60k * 2.50 / 1M = 0.15 → 0.183 $
    const kayitlar = gaHarcama.oku(harcamaDizin);
    assert.equal(kayitlar.length, 1);
    assert.equal(kayitlar[0].usd, 0.183);
    assert.equal(kayitlar[0].giris, 200000);
    assert.equal(kayitlar[0].onbellek, 100000);
    assert.equal(kayitlar[0].cikis, 60000);
  } finally {
    if (anaAnahtarOnce !== undefined) process.env.GEMINI_API_KEY = anaAnahtarOnce;
  }
});

test('anahtar maskelenir ve metinlerden silinir', () => {
  assert.equal(gaIsci.maskele(SAHTE_ANAHTAR), 'AIza…xxxx');
  assert.equal(gaIsci.maskele('sk-ant-test0-ABCDEFGH'), '');
  assert.equal(gaIsci.maskele(null), '');
  const m = gaIsci.anahtariGizle(`403 ${SAHTE_ANAHTAR} ve AIzaSyTEST-FAKE2-xxxxxxxxxxx`, SAHTE_ANAHTAR);
  assert.ok(!m.includes('SahteTestAnahtari') && !m.includes('BaskaSahteAnahtar'));
});

test('kapalı varsayılan: dağıtıcı Mac-GA\'ya iş vermez; açıkken yalnız --kime Mac-GA ile verir, yedek olmaz', () => {
  const d = gecici(), a = { gizli_isciler: [], ga_harcama_dizin: d };
  assert.deepEqual(planla([kayit('a', { kime: 'Mac-GA' })], karar, [], {}, a), []);
  const acik = { ...a, ga_isci_acik: true };
  const p = planla([kayit('a', { kime: 'Mac-GA' }), kayit('b')], [], [], {}, acik);
  assert.deepEqual(p.map(x => [x.isci, x.kayit.id]), [['Mac-GA', 'a']]);
  assert.equal(p[0].model, gaIsci.MODEL_FLASH);
  assert.deepEqual(planla([kayit('b')], [], [], {}, acik), []); // kime yoksa asla
  assert.equal(planla([kayit('c', { kime: 'Mac-GA', kademe: 'guclu' })], [], [], {}, acik)[0].model, gaIsci.MODEL_PRO);
});

test('dağıtıcı: bütçe dolunca ve eşzamanlı sınırda Mac-GA\'ya iş vermez', () => {
  const d = gecici(), a = { gizli_isciler: [], ga_isci_acik: true, ga_harcama_dizin: d };
  assert.equal(planla([kayit('a', { kime: 'Mac-GA' }), kayit('b', { kime: 'Mac-GA' })], [], [], {}, a).length, 1);
  gaHarcama.ekle(gaHarcama.satirOlustur({
    cikti: sahteCikti({ model: 'gemini-2.5-pro', prompt: 0, candidates: 4000000 }),
    gorevId: 'g1', baslik: 'dolu', model: 'gemini-2.5-pro', simdi: Date.now(),
  }), d);
  assert.deepEqual(planla([kayit('a', { kime: 'Mac-GA' })], [], [], {}, a), []);
});

test('takılma bekçisi başka işçinin işini ASLA Mac-GA\'ya taşımaz', async () => {
  const d = gecici();
  const havuz = require('./havuz');
  const k = havuz.ekle(d, { baslik: 'Takılan iş', metin: 'test', kime: 'Mac-GM', kademe: 'normal' });
  const simdi = Date.now();
  // 10 dakikadır bekliyor, Mac-GM dolu/dur, Mac-GA açık ama takılma bekçisi Mac-GA'ya taşımamalı
  havuz.isaretle(d, k.id, 'bekliyor', { eklenme: new Date(simdi - 10 * 60 * 1000).toISOString() });
  await takilmaBekcisi.tur({
    dizin: d,
    ayar: { ga_isci_acik: true, api_isci_acik: true, gizli_isciler: [] },
    kayitlar: havuz.listele(d),
    kararlar: [{ hesap: 'Mac-GM', vites: 'dur', eszamanli: 0, model: 'normal' }],
    calisanOturumlar: [],
    isciSinirlari: { 'Mac-GA': 1 },
    simdi,
    gunluk: () => {},
    bildir: () => {},
  });
  const guncel = havuz.listele(d).find(x => x.id === k.id);
  assert.notEqual(guncel.kime, 'Mac-GA');
  assert.notEqual(guncel.isci, 'Mac-GA');
});

test('başlatma kapısı: kapalı, sınır dolu, anahtarsız iş başlamaz', async () => {
  const d = gecici(), olaylar = [], bildir = (durum, ek) => olaylar.push([durum, ek]);
  const baz = { ayar: { tur: 'gemini-api' }, k: { id: 'g-1', model: 'guclu' }, bildir, harcamaDizin: d, anahtarAl: async () => SAHTE_ANAHTAR };
  assert.equal(await gaBaslat.hazirla({ ...baz, ana: () => ({}) }), null);
  assert.equal(olaylar[0][0], 'hata');
  assert.equal(await gaBaslat.hazirla({ ...baz, ana: () => ({ ga_isci_acik: true }), anahtarAl: async () => null }), null);
  gaHarcama.ekle(gaHarcama.satirOlustur({
    cikti: sahteCikti({ model: 'gemini-2.5-pro', prompt: 0, candidates: 4000000 }),
    gorevId: 'g1', baslik: 'dolu', model: 'gemini-2.5-pro', simdi: Date.now(),
  }), d);
  assert.equal(await gaBaslat.hazirla({ ...baz, ana: () => ({ ga_isci_acik: true }) }), null);
  const h = await gaBaslat.hazirla({ ...baz, ana: () => ({ ga_isci_acik: true, ga_aylik_sinir_usd: 100 }) });
  assert.equal(h.modelKimlik, gaIsci.MODEL_PRO);
  assert.equal(h.komut, gaIsci.VARSAYILAN_YOL);
});

test('SOKET: sabit yol ve çakışma/kapanış güvenliği', async () => {
  const yedek = process.env.KOPRU_DIZIN;
  try {
    process.env.KOPRU_DIZIN = '/tmp/test-kopru';
    assert.equal(gaIsci.SOKET(), path.join(os.homedir(), '.cihaz-koprusu', 'ga-anahtar.sock'));
  } finally {
    if (yedek === undefined) delete process.env.KOPRU_DIZIN; else process.env.KOPRU_DIZIN = yedek;
  }

  const d = gecici();
  const yol = path.join(d, 'ga-anahtar.sock');
  const s1 = gaIsci.anahtarSunucu(() => SAHTE_ANAHTAR, yol);
  await new Promise(r => s1.on('listening', r));
  const ino1 = fs.statSync(yol).ino;

  const s2 = gaIsci.anahtarSunucu(() => 'AIzaSyTEST-FAKE3-xxxxxxxxxxxxxxxxxx', yol);
  await new Promise(r => s2.on('cakisma', r));
  assert.equal(fs.statSync(yol).ino, ino1);

  await new Promise(r => s2.close(r));
  assert.equal(fs.statSync(yol).ino, ino1);
  assert.equal(await gaIsci.anahtarIste(yol), SAHTE_ANAHTAR);

  await new Promise(r => s1.close(r));
  assert.equal(fs.existsSync(yol), false);
});
