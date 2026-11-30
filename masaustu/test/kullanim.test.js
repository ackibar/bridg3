const test = require('node:test');
const assert = require('node:assert/strict');
const { kullanimKaynagi, hesapKullanimlari, apiBakiyesi } = require('../ana/kullanim');

const SIMDI = 1_800_000_000_000, DK = 60000;

test('kullanım: yüzde, sıfırlanma; eski ya da sıfırlanması geçmiş ölçüm bilinmiyor', () => {
  const l = hesapKullanimlari([
    { id: 'h1', ad: 'Hesap 1', tur: 'claude', zaman: SIMDI - 5 * DK, bes: { yuzde: 38.4, sifirlanma: SIMDI + 90 * DK }, yedi: { yuzde: 71, sifirlanma: SIMDI - DK } },
    { id: 'h2', ad: 'Hesap 2', tur: 'claude', zaman: SIMDI - 45 * DK, bes: { yuzde: 10 }, yedi: { yuzde: 20 }, dolu: { sifirlanma: SIMDI + 10 * DK } },
    { id: 'g', ad: 'Gemini', tur: 'gemini' },
    { id: 'yuva:X', ad: 'X', tur: 'bilinmiyor' },
  ], SIMDI);
  assert.deepEqual(l.map(h => h.ad), ['Hesap 1', 'Hesap 2', 'Gemini'], 'hesabı bilinmeyen yuva girmez');
  assert.deepEqual(l[0].bes, { yuzde: 38, sifirlanma: SIMDI + 90 * DK });
  assert.deepEqual(l[0].yedi, { yuzde: null, sifirlanma: null }, 'sıfırlanma geçmiş: yeni pencere ölçülmedi');
  assert.equal(l[1].bes.yuzde, null, '30 dakikadan eski');
  assert.equal(l[1].dolu, SIMDI + 10 * DK);
  assert.deepEqual(l[2].bes, { yuzde: null, sifirlanma: null });
});

test('kullanım: 30 sn önbellek, aynı anda gelen istekler tek çağrı', async () => {
  let saat = SIMDI, cagri = 0;
  const istemci = { durum: async () => { cagri++; return { simdi: saat, cihazlar: [], hesaplar: [] }; }, kullanim: async () => ({ kullanim: {} }) };
  const isciSec = { OLCUM_ESKI_MS: 30 * DK, hesapOzeti: () => [{ id: 'h1', ad: 'Hesap 1', tur: 'claude', zaman: saat, bes: { yuzde: 50 }, yedi: null }] };
  const ozet = kullanimKaynagi({ istemci: () => istemci, isciSec: () => isciSec, saat: () => saat });
  const [a, b] = await Promise.all([ozet(), ozet()]);
  assert.equal(cagri, 1);
  assert.equal(a, b);
  assert.equal(a.hesaplar[0].bes.yuzde, 50);
  saat += 29 * 1000; await ozet();
  assert.equal(cagri, 1, '30 sn dolmadı');
  saat += 2 * 1000; await ozet();
  assert.equal(cagri, 2);
  await ozet({ tazele: true });
  assert.equal(cagri, 3);
});

test('kullanım: gizli hesap (Codex) çıkar; OpenCode en altta, API bakiyesi ve günlük çağrıyla', () => {
  const l = hesapKullanimlari([
    { id: 'h1', ad: 'Hesap 1', tur: 'claude', yuvalar: ['Mac', 'Win'] },
    { id: 'oc', ad: 'OpenCode', tur: 'opencode', yuvalar: ['Mac-OC', 'Mac-OC2', 'Win-OC'] },
    { id: 'cx', ad: 'Codex', tur: 'codex', yuvalar: ['Mac-CX'] },
    { id: 'g', ad: 'Gemini', tur: 'gemini', yuvalar: ['Mac-GM'] },
  ], SIMDI, 30 * DK, { gizli: ['Mac-CX', 'Mac-OC2'], krediler: { 'Mac-OC': { durum: 'tamam', kalan: 6.14, uyari: false } }, gunluk: { istek: 120, sinir: 1000 } });
  assert.deepEqual(l.map(h => h.ad), ['Hesap 1', 'Gemini', 'OpenCode'], 'yuvaları kısmen gizli hesap kalır');
  assert.deepEqual(l[2].bakiye, { kalan: 6.14, uyari: false });
  assert.deepEqual(l[2].gunluk, { istek: 120, sinir: 1000 });
  assert.equal(l[0].bakiye, undefined);
});

test('kullanım: API bakiyesi okunamayan yuvayı atlar, hiçbiri yoksa null', () => {
  assert.deepEqual(apiBakiyesi(['Mac-OC', 'Win-OC'], { 'Mac-OC': { durum: 'okunamadi' }, 'Win-OC': { durum: 'tamam', kalan: 3, uyari: false } }), { kalan: 3, uyari: false });
  assert.equal(apiBakiyesi(['Mac-OC'], null), null);
});

test('madde 4: yerel kota okuması sunucuda ölçümü olmayan yuvayı doldurur; Gemini CLI (yuzde null) bilinmiyor kalır', () => {
  const { yerelKullanimEkle } = require('../ana/kullanim');
  const sunucu = { Studyo: { hesap: 'Studyo', zaman: SIMDI, bes: { yuzde: 5 } } };
  const k = yerelKullanimEkle(sunucu, [
    { hesap: 'Studyo', pencere: '5s', yuzde: 90, sifirlanma: SIMDI + DK, okunma: SIMDI },
    { hesap: 'Studyo-CX', pencere: '5s', yuzde: 23.5, sifirlanma: SIMDI + 60 * DK, okunma: SIMDI - DK },
    { hesap: 'Studyo-CX', pencere: 'hafta', yuzde: 41, sifirlanma: SIMDI + 4 * 1440 * DK, okunma: SIMDI - DK },
    { hesap: 'Studyo-CX', pencere: '5s', kapsam: 'ek', yuzde: 99, okunma: SIMDI },
    { hesap: 'Studyo-GM', durum: 'okunamadi', hata: 'okunamadı', yuzde: null },
  ]);
  assert.equal(k.Studyo.bes.yuzde, 5);
  assert.equal(k['Studyo-CX'].bes.yuzde, 23.5);
  assert.equal(k['Studyo-CX'].yedi.yuzde, 41);
  assert.equal(k['Studyo-CX'].yerel, true);
  assert.equal(k['Studyo-GM'], undefined);
  assert.equal(sunucu['Studyo-CX'], undefined);
});
