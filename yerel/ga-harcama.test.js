'use strict';
// yerel/ga-harcama.js için testler. Gerçek ~/.cihaz-koprusu'ya asla yazılmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const gh = require('./ga-harcama');

const SIMDI = Date.UTC(2026, 3, 15, 10, 30, 0);
const tempDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ga-harcama-'));

test('sinirUsd: varsayılan 40 $, geçerli ayarda ayar değeri', () => {
  assert.equal(gh.sinirUsd({}), 40);
  assert.equal(gh.sinirUsd(undefined), 40);
  assert.equal(gh.sinirUsd({ ga_aylik_sinir_usd: 0 }), 40);
  assert.equal(gh.sinirUsd({ ga_aylik_sinir_usd: -10 }), 40);
  assert.equal(gh.sinirUsd({ ga_aylik_sinir_usd: '60' }), 60);
  assert.equal(gh.sinirUsd({ ga_aylik_sinir_usd: 100 }), 100);
});

test('fiyatBul ve tutarHesapla: tek fiyat tablosu, önek eşleşmesi, önbellek indirimi ve bilinmeyen model', () => {
  assert.ok(gh.fiyatBul('gemini-2.5-flash'));
  assert.ok(gh.fiyatBul('gemini-2.5-flash-preview-05-20'));
  assert.deepEqual(gh.fiyatBul('gemini-2.5-flash-lite'), gh.FIYAT_TABLOSU['gemini-2.5-flash-lite']);
  assert.equal(gh.fiyatBul('bilinmeyen-model-x'), null);

  // gemini-2.5-flash: giris 0.30, onbellek 0.03, cikis 2.50 (1M başına)
  // 1M giriş (400k önbellek → 600k taze) + 200k çıkış = 0.18 + 0.012 + 0.50 = 0.692 $
  const usd = gh.tutarHesapla({ model: 'gemini-2.5-flash', giris: 1000000, onbellek: 400000, cikis: 200000 });
  assert.equal(usd, 0.692);
  assert.equal(gh.tutarHesapla({ model: 'bilinmeyen', giris: 1000, cikis: 1000 }), null);
});

test('ciktiCoz ve satirOlustur: gürültülü stdout, usage yedek biçimi, bilinmeyen model', () => {
  const ham = 'Uyarı satırı\n{"session_id":"s1","response":"ok","stats":{"models":{"gemini-2.5-pro":{"tokens":{"prompt":1000000,"cached":0,"candidates":100000,"thoughts":0}}}}}\n';
  const c = gh.ciktiCoz(ham);
  assert.equal(c.session_id, 's1');
  const s = gh.satirOlustur({ cikti: c, gorevId: 'g-1', baslik: '  Test  ', model: 'yedek', simdi: SIMDI });
  assert.equal(s.model, 'gemini-2.5-pro');
  assert.equal(s.baslik, 'Test');
  assert.equal(s.usd, 2.25); // 1.25 + 1.00
  assert.equal(s.tutar_bilinmiyor, undefined);

  const eksik = gh.satirOlustur({ cikti: {}, gorevId: 'g-2', baslik: 'Boş', model: 'gemini-2.5-flash', simdi: SIMDI });
  assert.equal(eksik.usd, 0);
  assert.equal(eksik.tutar_bilinmiyor, true);

  const bilinmeyen = gh.satirOlustur({
    cikti: { usage: { input_tokens: 1000, output_tokens: 500 }, model: 'ozel-model-99' },
    gorevId: 'g-3', baslik: 'Bilinmeyen', model: 'ozel-model-99', simdi: SIMDI,
  });
  // Tanınmayan model limitten kaçmasın: en pahalı fiyatla (gemini-3-pro) tahmini sayılır.
  assert.equal(bilinmeyen.usd, 0.008);
  assert.equal(bilinmeyen.tutar_bilinmiyor, true);
  assert.equal(bilinmeyen.tutar_tahmini, true);
});

test('ara sürüm model adı aile fiyatına düşer (gemini-3.6-flash → gemini-3-flash)', () => {
  assert.deepEqual(gh.fiyatBul('gemini-3.6-flash'), gh.FIYAT_TABLOSU['gemini-3-flash']);
  assert.deepEqual(gh.fiyatBul('gemini-3.1-pro-preview'), gh.FIYAT_TABLOSU['gemini-3-pro']);
  const s = gh.satirOlustur({
    cikti: { stats: { models: { 'gemini-3.6-flash': { tokens: { prompt: 1000000, candidates: 1000000, cached: 0 } } } } },
    gorevId: 'g-4', baslik: 'Ara', model: 'gemini-2.5-flash', simdi: SIMDI,
  });
  assert.equal(s.tutar_bilinmiyor, undefined);
  assert.equal(s.usd, 3.5);
});

test('ozet ve esikBildirimiGerekli: aylık toplama, diğer ay hariç, %80 uyarısı', () => {
  const dir = tempDizin();
  const mart = { zaman: new Date(Date.UTC(2026, 2, 15, 12, 0)).toISOString(), gorev_id: 'm', baslik: 'Mart', model: 'gemini-2.5-flash', giris: 0, onbellek: 0, cikis: 0, usd: 40 };
  const n1 = { zaman: new Date(SIMDI).toISOString(), gorev_id: 'n1', baslik: 'Bir', model: 'gemini-2.5-flash', giris: 100, onbellek: 0, cikis: 50, usd: 20 };
  const n2 = { zaman: new Date(SIMDI).toISOString(), gorev_id: 'n2', baslik: 'İki', model: 'gemini-2.5-pro', giris: 100, onbellek: 0, cikis: 50, usd: 15 };
  for (const s of [mart, n1, n2]) gh.ekle(s, dir);

  const o = gh.ozet({}, SIMDI, dir);
  assert.equal(o.kullanilan, 35);
  assert.equal(o.sinir, 40);
  assert.equal(o.uyari, true);
  assert.equal(o.doldu, false);
  assert.ok(gh.esikBildirimiGerekli({}, SIMDI, dir));
  assert.equal(gh.esikBildirimiGerekli({}, SIMDI, dir), null);
});
