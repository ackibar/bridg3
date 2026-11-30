// Bağlam izlemenin telefona gidişi: liste mevcut oturum eşitlemesine (/gecmis/oturumlar baglam). Bildirim (/uyari) yolu yok.
// Ağ yok: fetch sahte.
const test = require('node:test');
const assert = require('node:assert/strict');
const { kur } = require('../ana/baglam-telefon');
const { baglamIzle } = require('../ana/baglam-izle');

const AYAR = { sunucu: 'https://k.example/', anahtar: 'gizli', cihaz: 'Mac' };
function sahte({ ok = true } = {}) {
  const cagrilar = [];
  const fetchFn = async (url, o) => { cagrilar.push({ url, govde: JSON.parse(o.body), yetki: o.headers.authorization }); return { ok, status: ok ? 200 : 500 }; };
  return { cagrilar, fetchFn };
}
const iz_token = { n: 0 };
const r = (oturum, token, renk, onbellek = 'sicak', kalanDk = 30) => ({ oturum, token, renk, onbellek, kalanDk });

test('liste: değişen oturumlar /gecmis/oturumlar baglam dizisiyle gider; değişmeyen tekrar gitmez', async () => {
  const f = sahte(), saat = { t: 0 };
  const tel = kur({ ayarOku: () => AYAR, fetchFn: f.fetchFn, saat: () => saat.t });
  await tel.liste([r('a', 182000, 'turuncu'), r('b', 50000, 'koyu-yesil')]);
  assert.equal(f.cagrilar.length, 1);
  assert.equal(f.cagrilar[0].url, 'https://k.example/gecmis/oturumlar');
  assert.equal(f.cagrilar[0].yetki, 'Bearer gizli');
  assert.deepEqual(f.cagrilar[0].govde, { cihaz: 'Mac', oturumlar: [], baglam: [
    { id: 'a', token: 182000, renk: 'turuncu', onbellek: 'sicak', kalanDk: 30 }, { id: 'b', token: 50000, renk: 'koyu-yesil', onbellek: 'sicak', kalanDk: 30 }] });
  saat.t = 1000;
  await tel.liste([r('a', 182000, 'turuncu', 'sicak', 29), r('b', 51000, 'koyu-yesil')]); // a: yalnız kalanDk değişti
  assert.equal(f.cagrilar.length, 2);
  assert.deepEqual(f.cagrilar[1].govde.baglam.map(k => k.id), ['b']);
  saat.t = 11 * 60000; // 10 dk sonra hepsi tazelenir
  await tel.liste([r('a', 182000, 'turuncu'), r('b', 51000, 'koyu-yesil')]);
  assert.deepEqual(f.cagrilar[2].govde.baglam.map(k => k.id), ['a', 'b']);
});

test('liste: köprü kurulmamış ya da sunucu hata verirse sessiz, sonraki taramada yeniden denenir', async () => {
  const f = sahte();
  await kur({ ayarOku: () => null, fetchFn: f.fetchFn }).liste([r('a', 1, 'koyu-yesil')]);
  assert.equal(f.cagrilar.length, 0);
  const h = sahte({ ok: false }), hatalar = [];
  const tel = kur({ ayarOku: () => AYAR, fetchFn: h.fetchFn, gunluk: (...p) => hatalar.push(p) });
  await tel.liste([r('a', 1, 'koyu-yesil')]);
  await tel.liste([r('a', 1, 'koyu-yesil')]);
  assert.equal(h.cagrilar.length, 2);
  assert.equal(hatalar.length, 2);
});

test('telefon modülünde bildirim yolu yok: yalnız liste eşitlemesi', () => {
  const tel = kur({ ayarOku: () => AYAR, fetchFn: async () => ({ ok: true }) });
  assert.deepEqual(Object.keys(tel), ['liste']);
  const kaynak = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'ana', 'baglam-telefon.js'), 'utf8');
  assert.doesNotMatch(kaynak, /['"]\/uyari['"]/);
});

test('baglam-izle: eşik geçilse de telefona yalnız liste gider, bildirim gitmez', () => {
  const kayit = { oturum: 'a', proje: 'p', token: 160000, ttlDk: 60, sonZaman: 1, onbellekBitis: 99 * 60000 };
  const telefon = { liste: [], diger: [] };
  const iz = baglamIzle({
    tumOturumlar: () => [{ ...kayit, token: iz_token.n }], durumu: k => ({ renk: k.token >= 150000 ? 'sari' : 'koyu-yesil', onbellek: 'bitti', kalanDk: 0 }),
    ayar: () => ({ baglam_uyari: true }),
    telefon: new Proxy({ liste: l => telefon.liste.push(l) }, { get: (o, k) => (k in o ? o[k] : (...a) => telefon.diger.push([k, a])) }), saat: () => 0,
  });
  iz_token.n = 50000; iz.tara();
  iz_token.n = 460000; iz.tara();
  assert.equal(telefon.liste.length, 2);
  assert.deepEqual(telefon.diger, []);
});
