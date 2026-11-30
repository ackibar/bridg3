'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const o = require('./tasarruf-olcum');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tasarruf-olcum-'));
const yerel = (y, a, g, s = 12) => new Date(y, a - 1, g, s).getTime();
const satir = (an, usage, ek = {}) => JSON.stringify({ type: 'assistant', timestamp: new Date(an).toISOString(), requestId: ek.req, isSidechain: ek.yan || undefined, message: { id: ek.id, usage } });

function kur(kok, dosyalar) {
  for (const [ad, satirlar] of Object.entries(dosyalar)) {
    const yol = path.join(kok, 'projects', 'proje', ad);
    fs.mkdirSync(path.dirname(yol), { recursive: true });
    fs.writeFileSync(yol, satirlar.join('\n') + '\n');
  }
}

test('gün ve hesap başına toplam, önbellek ve en büyük bağlam; yinelenen çağrı bir kez sayılır', () => {
  const d = tmp(), k1 = path.join(d, '.claude'), k2 = path.join(d, '.claude-ikinci');
  const u = (i, o_, r, w) => ({ input_tokens: i, output_tokens: o_, cache_read_input_tokens: r, cache_creation_input_tokens: w });
  kur(k1, {
    'aaaaaaaa-1.jsonl': [satir(yerel(2026, 10, 24), u(10, 100, 1000, 50), { id: 'm1', req: 'r1' }), satir(yerel(2026, 10, 24, 13), u(5, 20, 3000, 0), { id: 'm2', req: 'r2' }), '{bozuk', JSON.stringify({ type: 'user', message: { content: 'usage' } })],
    'bbbbbbbb-2.jsonl': [satir(yerel(2026, 10, 24), u(10, 100, 1000, 50), { id: 'm1', req: 'r1' }), satir(yerel(2026, 10, 25), u(1, 2, 9000, 1), { id: 'm3', req: 'r3' })],
    'aaaaaaaa-1/subagents/agent-x.jsonl': [satir(yerel(2026, 10, 24), u(7, 7, 99999, 0), { id: 'm4', req: 'r4', yan: true })],
  });
  kur(k2, { 'cccccccc.jsonl': [satir(yerel(2026, 10, 24), u(1, 1, 1, 1), { id: 'n1', req: 's1' })] });
  const r = o.olc({ claudeDizinleri: [k1, k2, path.join(d, 'yok')], gunler: ['2026-10-24', '2026-10-25'] });
  assert.equal(r.length, 4);
  const mac24 = r.find(x => x.tarih === '2026-10-24' && x.hesap === 'Mac');
  assert.deepEqual(mac24, { tarih: '2026-10-24', hesap: 'Mac', girdi: 22, cikti: 127, onbellekOkuma: 103999, onbellekYazma: 50, cagri: 3, enBuyukBaglam: 3005, enBuyukOturum: 'aaaaaaaa' });
  assert.equal(r.find(x => x.tarih === '2026-10-25' && x.hesap === 'Mac').enBuyukBaglam, 9002);
  assert.equal(r.find(x => x.tarih === '2026-10-25' && x.hesap === 'Mac-2').cagri, 0);
});

test('gunlukYaz eksik günleri yazar, bugünü yazmaz, ikinci çağrı yinelemez; gerekliMi buna uyar', () => {
  const d = tmp(), k1 = path.join(d, '.claude'), dosya = path.join(d, 'kayit', 'tasarruf-olcum.jsonl');
  kur(k1, { 'x.jsonl': [satir(yerel(2026, 10, 25), { input_tokens: 3, output_tokens: 4 }, { id: 'a', req: 'b' }), satir(yerel(2026, 10, 26, 9), { input_tokens: 100 }, { id: 'c', req: 'd' })] });
  const simdi = yerel(2026, 10, 26, 15);
  assert.equal(o.gerekliMi(dosya, simdi), true);
  const ilk = o.gunlukYaz({ dosya, claudeDizinleri: [k1], simdi, geriGun: 3 });
  assert.deepEqual(ilk.yazilan.map(x => x.tarih), ['2026-10-23', '2026-10-24', '2026-10-25']);
  assert.equal(ilk.yazilan[2].girdi, 3);
  assert.ok(!ilk.yazilan.some(x => x.tarih === '2026-10-26'));
  assert.equal(o.gerekliMi(dosya, simdi), false);
  assert.equal(o.gunlukYaz({ dosya, claudeDizinleri: [k1], simdi, geriGun: 3 }).yazilan.length, 0);
  assert.equal(fs.readFileSync(dosya, 'utf8').trim().split('\n').length, 3);
  assert.deepEqual(o.sonKayitlar(dosya, 2).map(x => x.tarih), ['2026-10-24', '2026-10-25']);
});

test('tarih yardımcıları ay ve yıl sınırını geçer', () => {
  assert.equal(o.oncekiGun('2026-11-01'), '2026-10-31');
  assert.equal(o.oncekiGun('2027-01-01'), '2026-12-31');
});
