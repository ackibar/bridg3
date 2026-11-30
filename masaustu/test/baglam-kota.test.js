// Bağlam çipinin haftalık kota kaynağı (ana/baglam-kota.js): kota-oku adaylarından genel haftalığın en tazesi; ağ ve model yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { haftalikSec, kotaOkuyucu } = require('../ana/baglam-kota');
const kotaOku = require('../../yerel/kota-oku');

const SIMDI = 1_800_000_000_000;

test('haftalikSec: model kapsamlı ve 5 saatlik pencere sayılmaz; en taze ölçüm seçilir; bayat ve yenilenmiş işaretlenir', () => {
  const adaylar = [
    { kaynak: 'claude.json', pencere: 'hafta', yuzde: 34, sifirlanma: SIMDI + 86400000, okunma: SIMDI - 3 * 86400000 },
    { kaynak: 'rate_limit_event', pencere: 'hafta', yuzde: 13, sifirlanma: SIMDI + 86400000, okunma: SIMDI - 60000 },
    { kaynak: 'claude.json', pencere: 'hafta', kapsam: 'Opus', yuzde: 90, okunma: SIMDI },
    { kaynak: 'durum-satiri', pencere: '5s', yuzde: 70, okunma: SIMDI },
  ];
  assert.deepEqual(haftalikSec(adaylar, SIMDI), { yuzde: 13, okunma: SIMDI - 60000, sifirlanma: SIMDI + 86400000, eski: false, yenilendi: false });
  const bayat = haftalikSec([adaylar[0]], SIMDI);
  assert.equal(bayat.eski, true);
  assert.equal(bayat.yenilendi, false);
  assert.equal(haftalikSec([{ ...adaylar[0], sifirlanma: SIMDI - 1 }], SIMDI).yenilendi, true);
  assert.equal(haftalikSec([], SIMDI), null);
});

test('kotaOkuyucu: dizinin .claude.json, kopru-limit.json ve kopru-oran.json dosyalarını okur; bilinmeyen dizin null; sonuç önbellekte', () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'baglam-kota-'));
  const d1 = path.join(ev, '.claude'), d2 = path.join(ev, '.claude-ikinci');
  fs.mkdirSync(d1); fs.mkdirSync(d2);
  fs.writeFileSync(path.join(ev, '.claude.json'), JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: SIMDI - 2 * 86400000, utilization: { seven_day: { utilization: 34, resets_at: new Date(SIMDI + 86400000).toISOString() } } } }));
  fs.writeFileSync(path.join(d1, 'kopru-oran.json'), JSON.stringify({ zaman: SIMDI - 60000, pencereler: { seven_day: { yuzde: 41, sifirlanma: SIMDI + 86400000 } } }));
  const hesaplar = [{ hesap: 'Mac', dizin: d1, claudeJson: path.join(ev, '.claude.json') }, { hesap: 'Mac-2', dizin: d2, claudeJson: path.join(d2, '.claude.json') }];
  let saat = SIMDI;
  const kota = kotaOkuyucu({ kotaOku, hesaplar, saat: () => saat });
  assert.equal(kota(d1).yuzde, 41);
  assert.equal(kota(d2), null, 'ölçümü olmayan hesap');
  assert.equal(kota('/baska/dizin'), null);
  fs.writeFileSync(path.join(d1, 'kopru-oran.json'), JSON.stringify({ zaman: SIMDI, pencereler: { seven_day: { yuzde: 55 } } }));
  assert.equal(kota(d1).yuzde, 41, '1 dk içinde önbellekten');
  saat += 61000;
  assert.equal(kota(d1).yuzde, 55);
  fs.rmSync(ev, { recursive: true, force: true });
});
