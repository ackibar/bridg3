'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const child = require('node:child_process');
const rapor = require('./havuz-rapor');

test('rapor seçimi ID önekiyle bulunur; varsayılan 5-8 satırlık özet ve tam rapor dosyası verir', () => {
  const proje = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-rapor-proje-'));
  const logDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-rapor-log-'));
  child.execFileSync('git', ['init', '-q', proje]);
  const kayit = { id: 'abc123', dal: 'ozellik', proje, durum: 'bitti', isci: 'Mac-CX', eklenme: '2026-01-01',
    tamamlanma: '2026-01-01T00:12:00Z', rapor: 'x'.repeat(900) };
  assert.equal(rapor.sec([kayit], 'abc').id, kayit.id);
  const r = rapor.hazirla(kayit, { simdi: Date.parse('2026-01-02'), logDizini });
  const kisa = r.metin;
  assert.match(kisa, /İşçi: Mac-CX/);
  assert.match(kisa, /Süre: 12 dk/);
  assert.match(kisa, /değişen dosya 0/);
  assert.match(kisa, /^Dal: ozellik/m);
  assert.match(kisa, /^Tam rapor: /m);
  assert.match(kisa, /^Test: /m);
  assert.match(kisa, /^Açık sorun: /m);
  assert.ok(kisa.split('\n').length >= 5 && kisa.split('\n').length <= 8);
  assert.ok(kisa.length < 1000);
  assert.ok(r.dosya && fs.existsSync(r.dosya));
  assert.ok(fs.readFileSync(r.dosya, 'utf8').includes('x'.repeat(900)));
  assert.equal(rapor.hazirla(kayit, { tam: true, logDizini }).metin.split('Rapor:\n')[1].length, 900);
});

test('özet rapordan test sonucunu ve açık sorunu çıkarır', () => {
  const logDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-rapor-log-'));
  const raporMetni = [
    'Yapılanlar: rapor özeti kısaltıldı.',
    'Testler: ℹ pass 42',
    'ℹ fail 0',
    'Açık kalan: ortak dil kopyası güncellenmedi.',
  ].join('\n');
  const kayit = { id: 'def456', dal: 'isci-ozet', durum: 'bitti', isci: 'Mac-2', eklenme: '2026-01-01T00:00:00Z',
    tamamlanma: '2026-01-01T00:08:00Z', rapor: raporMetni };
  const metin = rapor.hazirla(kayit, { logDizini }).metin;
  assert.match(metin, /Test: geçti \(42 test\)/);
  assert.match(metin, /Açık sorun: Açık kalan: ortak dil kopyası güncellenmedi\./);
  assert.match(metin, /Özet: rapor özeti kısaltıldı\./);
});

test('görev raporu havuz kaydı yerine aynı köprü istemcisinden okunur; hata tek satırdır', async () => {
  const kayit = { id: 'abc123', gorevId: 'g-42', rapor: '' };
  const okuma = await rapor.gorevRaporuOku(kayit, { gorev: async id => {
    assert.equal(id, 'g-42');
    return { rapor: 'EPERM: commit edilemedi' };
  } });
  assert.equal(okuma.rapor, 'EPERM: commit edilemedi');
  const hata = await rapor.gorevRaporuOku(kayit, { gorev: async () => { throw new Error('uç nokta\nkapalı'); } });
  assert.equal(hata.hata, 'Görev okunamadı: uç nokta kapalı');
});
