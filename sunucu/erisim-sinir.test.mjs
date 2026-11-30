// Erişim sınır testleri: node --test sunucu/erisim-sinir.test.mjs
// Yalnız saf dışa açık fonksiyonlar (erisimDurumu, makineGruplari); DB, env ve ağ yok.
//   erisimDurumu: boş/bozuk metin, bitis null/geçmiş/tam şimdi/gelecek, bilinmeyen ve dizi olmayan hizmetler
//   makineGruplari: boş liste, bozuk/null erisim, anahtarli null, çevrimiçi sınırı

import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// erisim.js → yayin.js "cloudflare:workers" ister; Node'da Durable Object yerine shim yeter (ağ/DB yok).
const SHIM = new URL('../mac-sunucu/cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { erisimDurumu, makineGruplari } = await import('./src/erisim.js');

const SIMDI = 1_800_000_000_000;
const CEVRIMICI_MS = 5 * 60 * 1000;
const json = v => JSON.stringify(v);

test('erisimDurumu: boş metin ve bozuk JSON null döner', () => {
  for (const metin of [null, undefined, '', 0]) assert.equal(erisimDurumu(metin, SIMDI), null, `boş: ${metin}`);
  for (const metin of ['{', '{bozuk', '{"acik":true,}', 'null']) assert.equal(erisimDurumu(metin, SIMDI), null, `bozuk: ${metin}`);
});

test('erisimDurumu: nesne olmayan geçerli JSON kapalı sayılır', () => {
  for (const metin of ['[]', '123', '"acik"', 'true']) {
    assert.deepEqual(erisimDurumu(metin, SIMDI), { acik: false, bitis: 0, hangileri: [] }, metin);
  }
});

test('erisimDurumu: bitis null süresiz açar, geçmiş ve tam şimdi kapalıdır, gelecek açar', () => {
  assert.deepEqual(
    erisimDurumu(json({ acik: true, bitis: null, hangileri: ['rustdesk', 'parsec'] }), SIMDI),
    { acik: true, bitis: null, hangileri: ['rustdesk'] },
  );
  assert.deepEqual(
    erisimDurumu(json({ acik: true, bitis: SIMDI - 1, hangileri: ['rustdesk'] }), SIMDI),
    { acik: false, bitis: 0, hangileri: [] },
  );
  assert.deepEqual(
    erisimDurumu(json({ acik: true, bitis: SIMDI, hangileri: ['rustdesk'] }), SIMDI),
    { acik: false, bitis: 0, hangileri: [] },
    'tam şimdi sınırı kapalıdır (bitis > simdi)',
  );
  assert.deepEqual(
    erisimDurumu(json({ acik: true, bitis: SIMDI + 1, hangileri: ['rustdesk'] }), SIMDI),
    { acik: true, bitis: SIMDI + 1, hangileri: ['rustdesk'] },
  );
});

test('erisimDurumu: sayı metni bitis sayıya çevrilir; bitis yoksa kapalıdır', () => {
  assert.deepEqual(
    erisimDurumu(json({ acik: true, bitis: String(SIMDI + 60_000), hangileri: ['rustdesk'] }), SIMDI),
    { acik: true, bitis: SIMDI + 60_000, hangileri: ['rustdesk'] },
  );
  assert.deepEqual(erisimDurumu(json({ acik: true, hangileri: ['rustdesk'] }), SIMDI), { acik: false, bitis: 0, hangileri: [] });
});

test('erisimDurumu: bilinmeyen hizmetler süzülür, hizmetler dizi değilse boş olur', () => {
  assert.deepEqual(
    erisimDurumu(json({ acik: true, bitis: null, hangileri: ['ssh', 'parsec', 'bilinmeyen', 'rustdesk'] }), SIMDI),
    { acik: true, bitis: null, hangileri: ['rustdesk'] },
  );
  for (const hangileri of ['rustdesk', { 0: 'rustdesk' }, null, undefined, 42]) {
    assert.deepEqual(erisimDurumu(json({ acik: true, bitis: null, hangileri }), SIMDI), { acik: true, bitis: null, hangileri: [] }, String(hangileri));
  }
});

test('erisimDurumu: acik false ya da eksikse bitis gelecekte olsa da kapalıdır', () => {
  for (const e of [{ acik: false, bitis: SIMDI + 60_000, hangileri: ['rustdesk'] }, { bitis: SIMDI + 60_000, hangileri: ['rustdesk'] }]) {
    assert.deepEqual(erisimDurumu(json(e), SIMDI), { acik: false, bitis: 0, hangileri: [] });
  }
});

test('makineGruplari: boş cihaz listesi boş dizi döner', () => {
  assert.deepEqual(makineGruplari([], null, SIMDI), []);
  assert.deepEqual(makineGruplari([], new Set(['Win']), SIMDI), []);
});

test('makineGruplari: bozuk JSON erişimli ev sahibi gruba girmez, öbür cihaz girer', () => {
  const cihazlar = [
    { ad: 'Mac', platform: 'darwin', son: SIMDI - 1, tailscale: '100.64.0.1', erisim: '{bozuk' },
    { ad: 'Win', platform: 'win32', son: SIMDI - 1, tailscale: '100.64.0.2', erisim: null },
  ];
  assert.deepEqual(makineGruplari(cihazlar, null, SIMDI), [
    { ad: 'Win', cihazlar: ['Win'], platform: 'win32', ip: '100.64.0.2', cevrimici: true },
  ]);
});

test('makineGruplari: null ve boş erişim ev sahibi sayılmaz', () => {
  const cihazlar = [
    { ad: 'A', platform: 'darwin', son: SIMDI - 1, tailscale: '100.64.0.1', erisim: null },
    { ad: 'B', platform: 'win32', son: SIMDI - 1, tailscale: '100.64.0.2', erisim: '' },
    { ad: 'C', platform: 'linux', son: SIMDI - 1, tailscale: '100.64.0.3' },
  ];
  assert.deepEqual(makineGruplari(cihazlar, null, SIMDI).map(g => g.ad), ['A', 'B', 'C']);
});

test('makineGruplari: anahtarli null ise alan yok, Set ise eşleşme boolean olur', () => {
  const cihazlar = [
    { ad: 'Mac', platform: 'darwin', son: SIMDI - 1, tailscale: '100.64.0.1', erisim: json({ makine_cihazlari: { PC1: ['Win'] } }) },
    { ad: 'Win', platform: 'win32', son: SIMDI - 1, tailscale: '100.64.0.2', erisim: null },
  ];
  const [grup] = makineGruplari(cihazlar, null, SIMDI);
  assert.equal('anahtarli' in grup, false);

  const [anahtarli] = makineGruplari(cihazlar, new Set(['Win']), SIMDI);
  assert.equal(anahtarli.anahtarli, true);
  const [anahtarsiz] = makineGruplari(cihazlar, new Set(['Baska']), SIMDI);
  assert.equal(anahtarsiz.anahtarli, false);
  const [bosKume] = makineGruplari(cihazlar, new Set(), SIMDI);
  assert.equal(bosKume.anahtarli, false);
});

test('makineGruplari: çevrimiçi sınırı tam 5 dakikada kapalı, bir ms önce açık', () => {
  const cihazlar = [
    { ad: 'A', son: SIMDI - CEVRIMICI_MS },
    { ad: 'B', son: SIMDI - CEVRIMICI_MS + 1 },
    { ad: 'C' },
    { ad: 'D', son: 0 },
  ];
  assert.deepEqual(makineGruplari(cihazlar, null, SIMDI).map(g => [g.ad, g.cevrimici]), [
    ['A', false], ['B', true], ['C', false], ['D', false],
  ]);
});
