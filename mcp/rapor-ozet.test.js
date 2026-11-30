'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ozet = require('./rapor-ozet');

test('rapor özeti 5-8 satır: durum, dal, test, açık sorun, özet ve tam rapor yolu', () => {
  const logDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'rapor-ozet-'));
  const rapor = [
    'Yapılanlar: rapor kısaltıldı.',
    'Test sonucu: ℹ pass 12',
    'ℹ fail 0',
    'Açık kalan: dil kopyası.',
  ].join('\n');
  const r = ozet.ozetle({ rapor, kayit: { id: 'abc', baslik: 'İş', durum: 'bitti', isci: 'Mac-2' }, logDizini, simdi: Date.parse('2026-01-01T00:10:00Z') });
  const satirlar = r.metin.split('\n');
  assert.ok(satirlar.length >= 5 && satirlar.length <= 8);
  assert.match(r.metin, /^Durum: bitti · İşçi: Mac-2/m);
  assert.match(r.metin, /^Test: geçti \(12 test\)/m);
  assert.match(r.metin, /^Açık sorun: Açık kalan: dil kopyası\./m);
  assert.match(r.metin, /^Özet: rapor kısaltıldı\./m);
  assert.ok(r.dosya && fs.existsSync(r.dosya));
  assert.match(fs.readFileSync(r.dosya, 'utf8'), /ℹ pass 12/);
});

test('süre sayısal zaman damgasından hesaplanır; başlık satırı açık sorun sayılmaz', () => {
  const logDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'rapor-ozet-'));
  const r = ozet.ozetle({
    rapor: 'Açık konular:\nAçık: dil kopyası.', logDizini, yaz: false,
    kayit: { durum: 'bitti', eklenme: 1000, tamamlanma: 1000 + 5 * 60 * 1000 },
  });
  assert.match(r.metin, /· Süre: 5 dk/);
  assert.match(r.metin, /^Açık sorun: Açık: dil kopyası\.$/m);
  assert.equal(r.dosya, null);
  const bos = ozet.ozetle({ rapor: 'Açık konular:', logDizini, yaz: false });
  assert.match(bos.metin, /^Açık sorun: yok$/m);
});

test('İngilizce özet ve zaten özetlenmiş rapor yeniden kısaltılmaz', () => {
  const logDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'rapor-ozet-'));
  const kisa = ozet.ozetle({ rapor: 'kısa', dil: 'en', logDizini, kayit: { durum: 'bitti' } }).metin;
  assert.match(kisa, /^Status: bitti/m);
  assert.match(kisa, /^Tests: no test result in report/m);
  const ikinci = ozet.ozetle({ rapor: kisa, dil: 'en', logDizini });
  assert.equal(ikinci.metin, kisa);
  assert.equal(ikinci.dosya, null);
});
