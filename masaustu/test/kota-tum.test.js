// Bağlam çipinin "tüm hesaplar" kotası: ana/kota-tum.js (kullanım özetinden Claude hesap satırları, arkada yenileme),
// kullanim.js ham ölçüm, baglam-izle tumKota ve arayüz satırları (kota-tum-mantik.js). Ağ, model ve bildirim yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { tumKotaSatirlari, tumKotaKaynagi } = require('../ana/kota-tum');
const { hesapKullanimlari } = require('../ana/kullanim');
const { baglamIzle } = require('../ana/baglam-izle');
const tr = require('../../ortak/dil/tr.js');

const SIMDI = 1_800_000_000_000, DK = 60000, GUN = 86400000;
const mantik = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'kota-tum-mantik.js')).href);
const cip = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'baglam-cipi-mantik.js')).href);
const sozluk = tr.default || tr.tr || tr;
const t = (k, o = {}) => {
  let v = sozluk[k];
  if (v && typeof v === 'object') v = v.other;
  assert.equal(typeof v, 'string', `sözlükte yok: ${k}`);
  return v.replace(/\{(\w+)\}/g, (_, a) => String(o[a]));
};

test('kullanim.js: bayat ölçüm süzülmüş alanda null, ham alanda zamanıyla durur', () => {
  const [h] = hesapKullanimlari([{ id: 'h2', ad: 'Hesap 2', tur: 'claude', yedi: { yuzde: 40, sifirlanma: SIMDI + 2 * GUN, zaman: SIMDI - 3 * GUN }, zaman: SIMDI - 3 * GUN }], SIMDI);
  assert.equal(h.yedi.yuzde, null);
  assert.deepEqual(h.ham.yedi, { yuzde: 40, sifirlanma: SIMDI + 2 * GUN, zaman: SIMDI - 3 * GUN });
  assert.equal(h.ham.bes, null);
});

test('tumKotaSatirlari: yalnız Claude hesapları, ham ölçümle', () => {
  const l = tumKotaSatirlari({ hesaplar: [
    { id: 'a', ad: 'Hesap 1', tur: 'claude', ham: { yedi: { yuzde: 13, zaman: SIMDI }, bes: null } },
    { id: 'gemini', ad: 'Gemini', tur: 'gemini', ham: { yedi: null, bes: null } },
    { id: 'b', ad: 'Hesap 2', tur: 'claude' },
  ] });
  assert.deepEqual(l.map(x => x.ad), ['Hesap 1', 'Hesap 2']);
  assert.equal(l[0].yedi.yuzde, 13);
  assert.equal(l[1].yedi, null);
  assert.deepEqual(tumKotaSatirlari(null), []);
});

test('tumKotaKaynagi: eşzamanlı okur, arkada yeniler, değişince haber verir, hatada sessiz', async () => {
  let saat = SIMDI, cagri = 0, degisen = 0, hata = false;
  const oku = tumKotaKaynagi({ saat: () => saat, degisti: () => degisen++, ozet: async () => {
    cagri++;
    if (hata) throw new Error('ağ yok');
    return { hesaplar: [{ ad: 'Hesap 1', tur: 'claude', ham: { yedi: { yuzde: 13, zaman: SIMDI } } }] };
  } });
  assert.deepEqual(oku(), []);
  await new Promise(r => setImmediate(r));
  assert.equal(oku()[0].yedi.yuzde, 13);
  assert.equal(cagri, 1, 'yenileme süresi dolmadan yeniden sorulmaz');
  assert.equal(degisen, 1);
  saat += 2 * DK; hata = true;
  oku(); await new Promise(r => setImmediate(r));
  assert.equal(cagri, 2);
  assert.equal(oku()[0].yedi.yuzde, 13, 'hata son bilineni silmez');
  assert.equal(degisen, 1);
});

test('baglamIzle: her kayda tumKota eklenir', () => {
  const tum = [{ ad: 'Hesap 1', yedi: null, bes: null }];
  const iz = baglamIzle({ tumOturumlar: () => [{ oturum: 'o1', token: 1000, claudeDizini: '/x' }], durumu: () => ({ renk: 'yesil' }),
    tumKota: () => tum, zamanlayici: () => null, temizle: () => {} });
  assert.deepEqual(iz.tara()[0].tumKota, tum);
});

test('arayüz satırları: taze, bayat, yenilenmiş ve ölçümsüz hesap ayrı yazılır', async () => {
  const { tumKotaSatirlari: satirlar } = await mantik();
  const l = satirlar([
    { ad: 'Hesap 1', yedi: { yuzde: 13, sifirlanma: SIMDI + 4 * GUN, zaman: SIMDI - 5 * DK }, bes: { yuzde: 4, sifirlanma: SIMDI + 60 * DK, zaman: SIMDI - 5 * DK } },
    { ad: 'Hesap 2', yedi: { yuzde: 40, sifirlanma: SIMDI + 2 * GUN, zaman: SIMDI - 3 * GUN }, bes: { yuzde: 90, zaman: SIMDI - 3 * GUN } },
    { ad: 'Hesap 3', yedi: { yuzde: 70, sifirlanma: SIMDI - GUN, zaman: SIMDI - 8 * GUN } },
    { ad: 'Hesap 4', yedi: null },
  ], { t, simdi: SIMDI });
  assert.equal(l[0], 'Tüm hesapların haftalık kotası:');
  assert.equal(l[1], 'Hesap 1: %13 · 5 saatlikte %4 · 4 gün sonra sıfırlanır · 5 dk önce ölçüldü');
  assert.equal(l[2], 'Hesap 2: %40 · 2 gün sonra sıfırlanır · eski ölçüm, 3 gün önce alındı', 'bayat 5 saatlik gösterilmez');
  assert.equal(l[3], 'Hesap 3: hafta yenilendi, yeni ölçüm henüz yok (son ölçüm 8 gün önce)');
  assert.equal(l[4], 'Hesap 4: henüz ölçüm yok');
  assert.deepEqual(satirlar([], { t }), []);
});

test('bağlam çipi: ipucu ve menü tüm hesap satırlarını taşır; çipte yüzde yok', async () => {
  const { baglamCipiHtml, baglamMenuHtml } = await cip();
  const kayit = { oturum: 'o1', token: 142000, kota: { yuzde: 13, okunma: SIMDI - DK, eski: false }, tumKota: [
    { ad: 'Hesap 1', yedi: { yuzde: 13, zaman: SIMDI - DK } }, { ad: 'Hesap 2', yedi: { yuzde: 40, zaman: SIMDI - 2 * GUN } }] };
  const html = baglamCipiHtml(kayit, { t, simdi: SIMDI });
  assert.match(html, /Hesap 2: %40/);
  assert.ok(!/baglam-kota/.test(html), 'kota yüzdesi çipte yok');
  assert.match(baglamMenuHtml(kayit, { t, simdi: SIMDI }), /baglam-menu-bilgi">Hesap 2: %40 · eski ölçüm, 2 gün önce alındı/);
});
