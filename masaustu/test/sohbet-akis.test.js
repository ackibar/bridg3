const test = require('node:test');
const assert = require('node:assert/strict');
const { akisKur, BEKLEME_MS, AZAMI_METIN } = require('../ana/sohbet-akis');

function kur() {
  const zamanlar = new Map(), gelen = [];
  let id = 0;
  const akis = akisKur({ gonder: (...a) => gelen.push(a),
    zamanla: (f, ms) => { assert.equal(ms, BEKLEME_MS); zamanlar.set(++id, f); return id; },
    iptal: k => zamanlar.delete(k) });
  return { akis, gelen, zamanlar, ilerle: () => { for (const f of [...zamanlar.values()]) f(); } };
}

test('bin parça tek IPC olur; UTF-16 parçaları kayıpsız ve aynı sırada birleşir', () => {
  const s = kur(), metinler = Array.from({ length: 1000 }, (_, i) => `${i}ı\n`);
  for (const metin of metinler) s.akis.olay('a', { tur: 'parca', metin });
  assert.equal(s.gelen.length, 0);
  assert.equal(s.zamanlar.size, 1);
  s.ilerle();
  assert.deepEqual(s.gelen, [['a', { tur: 'parca', metin: metinler.join('') }]]);
  assert.equal(s.zamanlar.size, 0, 'boşta çalışan zamanlayıcı yok');
});

test('araç, izin, tam metin ve bitiş önce bekleyen parçayı boşaltır; oturumlar karışmaz', () => {
  for (const tur of ['arac', 'izin', 'metin', 'bitti', 'kapandi']) {
    const s = kur();
    s.akis.olay('a', { tur: 'parca', metin: 'bir' });
    s.akis.olay('b', { tur: 'parca', metin: 'iki' });
    s.akis.olay('a', { tur });
    assert.deepEqual(s.gelen.map(([k, e]) => [k, e.tur]), [['a', 'parca'], ['a', tur]]);
    s.ilerle();
    assert.deepEqual(s.gelen[2], ['b', { tur: 'parca', metin: 'iki' }]);
  }
});

test('kilit/yükleme temizliği bekleyen içeriği ve zamanlayıcıyı kaldırır', () => {
  const s = kur();
  s.akis.olay('a', { tur: 'parca', metin: 'eski' });
  s.akis.temizle(); s.ilerle();
  assert.deepEqual(s.gelen, []);
  assert.equal(s.zamanlar.size, 0);
  s.akis.olay('b', { tur: 'parca', metin: 'yeni' }); s.ilerle();
  assert.equal(s.gelen[0][1].metin, 'yeni');
});

test('bellek sınırında hemen boşaltır; ek alanlı olayın anlamı korunur', () => {
  const s = kur();
  s.akis.olay('a', { tur: 'parca', metin: 'x'.repeat(AZAMI_METIN) });
  assert.equal(s.gelen.length, 1);
  assert.equal(s.zamanlar.size, 0);
  const e = { tur: 'parca', metin: 'y', ust: 't' };
  s.akis.olay('a', e);
  assert.deepEqual(s.gelen[1], ['a', e]);
});
