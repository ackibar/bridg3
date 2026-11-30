'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { havuzOzet, ozetTablo } = require('./havuz-ozet');

const BOS = { bekliyor: 0, gonderildi: 0, bitti: 0, hata: 0, iptal: 0, diger: 0 };

test('boş, undefined ve dizi olmayan girdi sıfır sayaç döndürür', () => {
  for (const girdi of [[], undefined, null, 'kayit', { a: 1 }]) {
    assert.deepEqual(havuzOzet(girdi, Date.now()), {
      toplam: 0, durumlar: { ...BOS }, isciler: {}, enEskiBekleyen: null, commitBekleyen: 0, commitIsciler: {},
    });
  }
});

test('bilinen ve bilinmeyen durumlar sayılır, bilinmeyenler diger altında toplanır', () => {
  const ozet = havuzOzet([
    { id: '1', kime: 'Mac-2', durum: 'bekliyor' },
    { id: '2', kime: 'Mac-2', durum: 'gonderildi' },
    { id: '3', kime: 'Mac-2', durum: 'bitti' },
    { id: '4', kime: 'Mac-2', durum: 'hata' },
    { id: '5', kime: 'Mac-2', durum: 'iptal' },
    { id: '6', kime: 'Mac-2' },
  ], 0);
  assert.equal(ozet.toplam, 6);
  assert.deepEqual(ozet.durumlar, { bekliyor: 1, gonderildi: 1, bitti: 1, hata: 1, iptal: 1, diger: 1 });
  assert.deepEqual(ozet.isciler['Mac-2'], { bekliyor: 1, gonderildi: 1, bitti: 1, hata: 1, iptal: 1, diger: 1 });
});

test('kime boşsa atanmamis olur ve yalnız kaydı olan işçiler listelenir', () => {
  const ozet = havuzOzet([
    { id: '1', kime: null, durum: 'bekliyor' },
    { id: '2', kime: '', durum: 'bitti' },
    { id: '3', kime: '   ', durum: 'hata' },
    { id: '4', kime: 'Mac-OC', durum: 'gonderildi' },
  ]);
  assert.deepEqual(Object.keys(ozet.isciler).sort(), ['Mac-OC', 'atanmamis']);
  assert.deepEqual(ozet.isciler.atanmamis, { bekliyor: 1, gonderildi: 0, bitti: 1, hata: 1, iptal: 0, diger: 0 });
  assert.equal(ozet.isciler['Mac-OC'].gonderildi, 1);
});

test('bozuk tarih en eski bekleyeni etkilemez', () => {
  const simdi = Date.parse('2026-01-01T12:00:00Z');
  const ozet = havuzOzet([
    { id: 'a', baslik: 'bozuk', durum: 'bekliyor', eklenme: 'bozuk-tarih' },
    { id: 'b', baslik: 'tarihsiz', durum: 'bekliyor' },
  ], simdi);
  assert.equal(ozet.enEskiBekleyen, null);

  const karisik = havuzOzet([
    { id: 'a', baslik: 'bozuk', durum: 'bekliyor', eklenme: 'bozuk-tarih' },
    { id: 'b', baslik: 'geçerli', durum: 'bekliyor', eklenme: '2026-01-01T11:30:00Z' },
  ], simdi);
  assert.deepEqual(karisik.enEskiBekleyen, { id: 'b', baslik: 'geçerli', bekleyenDakika: 30 });
});

test('en eski bekleyen, bekleyenler içinden seçilir ve dakika aşağı yuvarlanır', () => {
  const simdi = Date.parse('2026-01-01T01:00:00Z');
  const ozet = havuzOzet([
    { id: 'yeni', baslik: 'Yeni', durum: 'bekliyor', eklenme: '2026-01-01T00:59:30Z' },
    { id: 'eski', baslik: 'Eski iş', durum: 'bekliyor', eklenme: '2026-01-01T00:39:31Z' },
    { id: 'bitti', baslik: 'Bitmiş', durum: 'bitti', eklenme: '2025-12-31T00:00:00Z' },
    { id: 'bozuk', baslik: 'Bozuk', durum: 'bekliyor', eklenme: 'x' },
  ], simdi);
  assert.deepEqual(ozet.enEskiBekleyen, { id: 'eski', baslik: 'Eski iş', bekleyenDakika: 20 });
});

test('tablo metni işçi adlarını, toplamı ve en eski bekleyeni içerir', () => {
  const ozet = havuzOzet([
    { id: '1', baslik: 'İlk iş', kime: 'Mac-2', durum: 'bekliyor', eklenme: '2026-01-01T00:50:00Z' },
    { id: '2', baslik: 'İkinci iş', kime: 'Mac-2', durum: 'bitti', eklenme: '2026-01-01T00:55:00Z' },
    { id: '3', baslik: 'Atanmamış iş', kime: null, durum: 'hata' },
  ], Date.parse('2026-01-01T01:00:00Z'));
  const metin = ozetTablo(ozet);
  assert.match(metin, /İşçi/);
  assert.match(metin, /Mac-2/);
  assert.match(metin, /atanmamis/);
  assert.match(metin, /TOPLAM/);
  assert.match(metin, /En eski bekleyen: İlk iş \(1\) — 10 dk/);
});

test('tablo boş özette de başlık, sıfır toplam ve yok satırı yazar', () => {
  const metin = ozetTablo(havuzOzet(undefined));
  assert.match(metin, /Bekliyor/);
  assert.match(metin, /İptal/);
  assert.match(metin, /TOPLAM\s+0\s+0\s+0\s+0\s+0/);
  assert.match(metin, /En eski bekleyen: yok/);
});

test('özet commit bekleyen kayıtları ve OpenCode kredi sütununu tabloda gösterir', () => {
  const o = havuzOzet(
    [
      { kime: 'Codex', durum: 'bitti', commit: 'yonetici', tamamlanma: new Date().toISOString(), token: { toplam: 50 } },
      { kime: 'Codex', durum: 'bitti' },
      { kime: 'Mac-OC', durum: 'bitti' },
    ],
    Date.now(),
    [],
    {
      krediler: {
        'Mac-OC': { durum: 'olculdu', kalan: 4.5, bugunHarcanan: 0.25 },
        'Mac-OC2': { durum: 'okunamadi' },
      },
    },
  );
  assert.equal(o.commitBekleyen, 1);
  const tablo = ozetTablo(o);
  assert.match(tablo, /Commit bekleyen/);
  assert.match(tablo, /Bugün token/);
  assert.match(tablo, /Kredi/);
  assert.match(tablo, /Codex\s+50\s+0\s+0\s+2\s+0\s+0\s+1\s+—/);
  assert.match(tablo, /Mac-OC\s+—\s+0\s+0\s+1\s+0\s+0\s+0\s+\$4\.50 kaldı · bugün \$0\.25/);
  assert.match(tablo, /Mac-OC2\s+—\s+0\s+0\s+0\s+0\s+0\s+0\s+kredi okunamadı/);
});

test('kapalı işçi satırda kapalı görünür; iş yoksa da listelenir', () => {
  const ozet = havuzOzet([{ kime: 'Mac-2', durum: 'bekliyor' }], 0, ['Mac-2', 'Mac-CX']);
  const tablo = ozetTablo(ozet);
  assert.match(tablo, /Mac-2\s+kapalı/);
  assert.match(tablo, /Mac-CX\s+kapalı/);
  assert.equal(ozet.isciler['Mac-CX'].bekliyor, 0);
});

test('havuz CLI kapatır, listeler ve açar; ayar dosyasını çıktıya basmaz', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-havuz-isci-'));
  const kopruDizini = path.join(ev, '.cihaz-koprusu'); fs.mkdirSync(kopruDizini);
  const ayarYolu = path.join(kopruDizini, 'ayar.json');
  const metinYolu = path.join(ev, 'is.txt'); fs.writeFileSync(metinYolu, 'Görev metni');
  fs.writeFileSync(ayarYolu, JSON.stringify({ anahtar: 'test-key', cihaz: 'Mac' }));
  const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'havuz', ...args], {
    encoding: 'utf8', env: { ...process.env, HOME: ev, USERPROFILE: ev },
  });
  try {
    assert.equal(cli('isci', 'kapat', 'Mac-2').status, 0);
    const kapali = cli('isci');
    assert.equal(kapali.status, 0); assert.match(kapali.stdout, /Mac-2\s+kapalı/);
    assert.doesNotMatch(kapali.stdout, /test-key/);
    assert.deepEqual(JSON.parse(fs.readFileSync(ayarYolu, 'utf8')).havuz_kapali_isciler, ['Mac-2']);
    assert.equal(cli('isci', 'ac', 'Mac-2').status, 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(ayarYolu, 'utf8')).havuz_kapali_isciler, []);
    cli('isci', 'kapat', 'Mac-2');
    const ekle = cli('ekle', '--baslik', 'Bekleyen iş', '--metin-dosya', metinYolu, '--kime', 'Mac-2');
    assert.equal(ekle.status, 0);
    assert.match(ekle.stderr, /Mac-2 şu an kapalı; görev o açılana kadar bekler\./);
  } finally { fs.rmSync(ev, { recursive: true, force: true }); }
});
