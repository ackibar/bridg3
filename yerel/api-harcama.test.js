'use strict';
// yerel/api-harcama.js icin testler. Gercek ~/.cihaz-koprusu'ya asla yazilmaz;
// dosya islevleri icin fs.mkdtempSync(os.tmpdir()) + HOME gecici dizine cevirilir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ah = require('./api-harcama');

// 15 Nisan 2026, orta gun -> her yerel dilimde ay anahtari 2026-04 sabit kalir.
const SIMDI = Date.UTC(2026, 3, 15, 10, 30, 0);

function tempDizin() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'api-harcama-'));
  process.env.HOME = d;
  return d;
}

function satir(ozellikler = {}) {
  const olay = {
    usage: {
      input_tokens: 100,
      cache_creation_input_tokens: 50,
      cache_read_input_tokens: 25,
      output_tokens: 80,
    },
    total_cost_usd: 0.0123,
    modelUsage: { 'claude-3-7-sonnet': 1 },
    ...ozellikler,
  };
  return ah.satirOlustur({ olay, gorevId: 'y-1', baslik: '  Gorev  Baslik ', model: 'yedek', simdi: SIMDI });
}

test('ayAnahtari yerel saate gore YYYY-MM dondurur', () => {
  assert.equal(ah.ayAnahtari(SIMDI), '2026-04');
  assert.equal(ah.ayAnahtari(Date.UTC(2026, 11, 15, 10, 0)), '2026-12');
  assert.equal(ah.ayAnahtari(Date.UTC(2025, 0, 15, 10, 0)), '2025-01');
});

test('sinirUsd: gecersiz/eksik ayarda varsayilan 100, gecerli ayarda ayar degeri', () => {
  assert.equal(ah.sinirUsd({}), 100);
  assert.equal(ah.sinirUsd(undefined), 100);
  assert.equal(ah.sinirUsd({ api_aylik_sinir_usd: 0 }), 100);
  assert.equal(ah.sinirUsd({ api_aylik_sinir_usd: -50 }), 100);
  assert.equal(ah.sinirUsd({ api_aylik_sinir_usd: '50' }), 50);
  assert.equal(ah.sinirUsd({ api_aylik_sinir_usd: 250 }), 250);
});

test('satirOlustur: token toplayin, usd passthrough, model secimi, baslik kisaltma', () => {
  const s = satir();
  assert.equal(s.zaman, new Date(SIMDI).toISOString());
  assert.equal(s.gorev_id, 'y-1');
  assert.equal(s.baslik, 'Gorev Baslik');
  assert.equal(s.model, 'claude-3-7-sonnet');
  assert.equal(s.giris, 175);
  assert.equal(s.cikis, 80);
  assert.equal(s.usd, 0.0123);
  assert.equal(s.tutar_bilinmiyor, undefined);

  const eksik = ah.satirOlustur({ olay: {}, gorevId: '', baslik: '', model: 'x', simdi: SIMDI });
  assert.equal(eksik.giris, 0);
  assert.equal(eksik.cikis, 0);
  assert.equal(eksik.usd, 0);
  assert.equal(eksik.tutar_bilinmiyor, true);
  assert.equal(eksik.model, 'x');
  assert.equal(eksik.baslik, '');

  const negatif = ah.satirOlustur({ olay: { total_cost_usd: -3 }, gorevId: '1', baslik: 'b', model: 'm', simdi: SIMDI });
  assert.equal(negatif.usd, 0);
  assert.equal(negatif.tutar_bilinmiyor, true);

  const uzun = ah.satirOlustur({ olay: {}, gorevId: '1', baslik: 'a'.repeat(200), model: 'm', simdi: SIMDI });
  assert.equal(uzun.baslik.length, 120);
});

test('ozet: aylik toparlama, diger-ay haric, yuzde/doldu/uyari, son listesi', () => {
  const dir = tempDizin();
  const mart = { zaman: new Date(Date.UTC(2026, 2, 15, 12, 0)).toISOString(), gorev_id: 'm', baslik: 'Mart', model: 'm', giris: 0, cikis: 0, usd: 100 };
  const n1 = { ...satir(), gorev_id: 'n1', baslik: 'Bir', usd: 2 };
  const n2 = { ...satir(), gorev_id: 'n2', baslik: 'Iki', usd: 3, tutar_bilinmiyor: true };
  const n3 = { ...satir(), gorev_id: 'n3', baslik: 'Uc', usd: 5, zaman: new Date(Date.UTC(2026, 3, 15, 13, 0)).toISOString() };
  for (const s of [mart, n1, n2, n3]) ah.ekle(s, dir);

  const o = ah.ozet({}, SIMDI, dir);
  assert.equal(o.ay, '2026-04');
  assert.equal(o.kullanilan, 10);
  assert.equal(o.sinir, 100);
  assert.equal(o.yuzde, 10);
  assert.equal(o.doldu, false);
  assert.equal(o.uyari, false);
  assert.equal(o.bilinmeyen, 1);
  assert.deepEqual(o.son, [
    { baslik: 'Uc', model: 'claude-3-7-sonnet', usd: 5, bilinmiyor: false },
    { baslik: 'Iki', model: 'claude-3-7-sonnet', usd: 3, bilinmiyor: true },
    { baslik: 'Bir', model: 'claude-3-7-sonnet', usd: 2, bilinmiyor: false },
  ]);
});

test('butceDoldu: sinir uzerinde true, altinda false', () => {
  const doluDir = tempDizin();
  for (const u of [60, 50]) ah.ekle({ ...satir(), gorev_id: String(u), usd: u, zaman: new Date(SIMDI).toISOString() }, doluDir);
  assert.equal(ah.butceDoldu({ api_aylik_sinir_usd: 100 }, SIMDI, doluDir), true);

  const bosDir = tempDizin();
  for (const u of [20, 10]) ah.ekle({ ...satir(), gorev_id: String(u), usd: u, zaman: new Date(SIMDI).toISOString() }, bosDir);
  assert.equal(ah.butceDoldu({ api_aylik_sinir_usd: 100 }, SIMDI, bosDir), false);
});

test('esikBildirimiGerekli: %80 uzerinde ay basa bir kez, sonra null, yeni ayda tekrar', () => {
  const dir = tempDizin();
  ah.ekle({ ...satir(), gorev_id: 'e1', usd: 9, zaman: new Date(SIMDI).toISOString() }, dir);

  const ilk = ah.esikBildirimiGerekli({ api_aylik_sinir_usd: 10 }, SIMDI, dir);
  assert.ok(ilk && ilk.uyari && ilk.ay === '2026-04');
  assert.equal(ah.esikBildirimiGerekli({ api_aylik_sinir_usd: 10 }, SIMDI, dir), null);

  ah.ekle({ ...satir(), gorev_id: 'e2', usd: 9, zaman: new Date(Date.UTC(2026, 4, 2, 10, 0)).toISOString() }, dir);
  const yeniAy = ah.esikBildirimiGerekli({ api_aylik_sinir_usd: 10 }, Date.UTC(2026, 4, 2, 10, 0), dir);
  assert.ok(yeniAy && yeniAy.ay === '2026-05');
  assert.equal(ah.esikBildirimiGerekli({ api_aylik_sinir_usd: 10 }, Date.UTC(2026, 4, 2, 10, 0), dir), null);

  assert.equal(ah.esikBildirimiGerekli({ api_aylik_sinir_usd: 10 }, SIMDI, tempDizin()), null);
});
