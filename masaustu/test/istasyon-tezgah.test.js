require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// İstasyon altyapısı (ana/istasyon.js) iki istasyonla ve Tezgâh istasyonu (ana/istasyon-tezgah.js): adres ve oturum eşleşmesi,
// şerit özeti, hata metinleri, ortak IPC. Ağ ve Anahtar Zinciri kullanılmaz (sahte fetch, TEZGAH_ANAHTAR).

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const istasyon = require('../ana/istasyon');
const ym = require('../ana/istasyon-ym');
const tz = require('../ana/istasyon-tezgah');

test('Tezgâh adresi: yalnız kendi kökeni; deneme adresi yalnız kancasız örnekte ve localhost', () => {
  assert.equal(tz.ADRES, 'https://tezgah.example.com');
  assert.equal(tz.bizimMi(`${tz.ADRES}/yazdir?ay=2026-10`), true);
  for (const kotu of ['https://tezgah.example.com.kotu.com/', 'http://tezgah.example.com/', ym.ADRES, 'https://www.dolap.com/', 'bozuk'])
    assert.equal(tz.bizimMi(kotu), false, kotu);
  const canli = 'https://ornek.dev';
  assert.equal(istasyon.adresSec(canli, 'X', { X: 'http://localhost:8788' }), canli);
  assert.equal(istasyon.adresSec(canli, 'X', { X: 'http://localhost:8788', BRIDG3_KANCASIZ: '1' }), 'http://localhost:8788');
  assert.equal(istasyon.adresSec(canli, 'X', { X: 'https://kotu.com', BRIDG3_KANCASIZ: '1' }), canli);
  assert.notEqual(tz.BOLUM, ym.BOLUM);
});

test('şerit özeti: faturasız satış sayısı yalnız Tezgâh bildirirse eklenir', () => {
  const y = { ay: '2026-10', stok: { toplam: 1, satista: 1 }, siparis: {} };
  assert.equal('faturasiz' in tz.ozetSerit({ ...y, buAy: { satis: 4, yatan: 1, kdvHaric: 1 } }).buAy, false);
  assert.equal(tz.ozetSerit({ ...y, buAy: { satis: 4, yatan: 1, kdvHaric: 1, faturasiz: 2 } }).buAy.faturasiz, 2);
});

test('şerit özeti: yalnız beklenen sayılar; eksik ya da bozuk alan 0', () => {
  const o = tz.ozetSerit({ ay: '2026-10', stok: { toplam: 153, once: 17, tamir: 1, satista: 125 }, buAy: { satis: 4, yatan: 2371.54, kdvHaric: 2042.96 },
    siparis: { kargoBekliyor: 1, kargoda: 2, teslim: 0, odeme: 1, iade: 0 }, alici: 'Gizli Kişi', urunler: [{ ad: 'x' }] });
  assert.deepEqual(o, { ay: '2026-10', stok: { toplam: 153, satista: 125, tezgahta: 18 }, buAy: { satis: 4, yatan: 2371.54, kdvHaric: 2042.96 },
    siparis: { kargoBekliyor: 1, kargoda: 2, teslim: 0, odeme: 1, iade: 0 } });
  assert.equal(JSON.stringify(o).includes('Gizli'), false);
  const bos = tz.ozetSerit(null);
  assert.equal(bos.ay, null);
  assert.equal(bos.stok.toplam, 0);
  assert.equal(tz.ozetSerit({ stok: { toplam: 'abc' } }).stok.toplam, 0);
});

test('şerit: /api/ozet anahtarla istenir; 401, 404 ve anahtarsızlık ayrı metin', async () => {
  process.env.TEZGAH_ANAHTAR = 'deneme-anahtar';
  let istek;
  const v = await tz.serit({ fetchFn: async (url, o) => { istek = { url, o }; return { ok: true, status: 200, json: async () => ({ stok: { toplam: 3 } }) }; } });
  assert.equal(istek.url, `${tz.ADRES}/api/ozet`);
  assert.equal(istek.o.method, 'GET');
  assert.equal(istek.o.headers.authorization, 'Bearer deneme-anahtar');
  assert.equal(v.stok.toplam, 3);
  const t = (k, d) => (d ? `${k}:${JSON.stringify(d)}` : k);
  for (const [durum, anahtar] of [[401, 'hata_yetki'], [404, 'hata_uc_yok'], [500, 'hata_sunucu']]) {
    const h = await tz.serit({ fetchFn: async () => ({ ok: false, status: durum, json: async () => ({}) }) }).catch(e => e);
    assert.match(tz.hataMetni(h, t), new RegExp(`masaustu\\.tezgah\\.${anahtar}`), String(durum));
  }
  assert.equal(tz.hataMetni({ kod: 'anahtar' }, t), 'masaustu.tezgah.hata_anahtar');
  delete process.env.TEZGAH_ANAHTAR;
});

test('iki istasyonlu webview koruması: adres ile oturum eşleşmeli; misafir yalnız kendi kökeninde gezinir', () => {
  const wc = new EventEmitter();
  const oturumlar = {};
  const session = { fromPartition: ad => (oturumlar[ad] ??= { ad, setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }) };
  const acilan = [];
  istasyon.webviewKoru(wc, { shell: { openExternal: u => acilan.push(u) }, session, istasyonlar: [ym, tz] });
  assert.deepEqual(Object.keys(oturumlar).sort(), [tz.BOLUM, ym.BOLUM].sort());
  const dene = (src, partition) => { let engel = false; wc.emit('will-attach-webview', { preventDefault: () => { engel = true; } }, { preload: '/x.js' }, { src, partition }); return engel; };
  assert.equal(dene(`${tz.ADRES}/`, tz.BOLUM), false);
  assert.equal(dene(`${ym.ADRES}/#takvim`, ym.BOLUM), false);
  assert.equal(dene(`${tz.ADRES}/`, ym.BOLUM), true); // Tezgâh, Yayın Merkezi'nin oturumunda açılamaz
  assert.equal(dene(`${ym.ADRES}/`, tz.BOLUM), true);
  assert.equal(dene('https://kotu.com/', tz.BOLUM), true);
  // Tezgâh misafiri: Yayın Merkezi'ne ya da Dolap'a gezinemez (tarayıcıda açılır), kendi içinde gezinir.
  const misafir = new EventEmitter();
  misafir.session = oturumlar[tz.BOLUM];
  misafir.setWindowOpenHandler = f => { misafir.ac = f; };
  wc.emit('did-attach-webview', {}, misafir);
  const git = url => { let engel = false; misafir.emit('will-navigate', { preventDefault: () => { engel = true; } }, url); return engel; };
  assert.equal(git(`${tz.ADRES}/yazdir?ay=2026-10`), false);
  assert.equal(git(`${ym.ADRES}/`), true);
  assert.equal(git('https://www.dolap.com/urun/x'), true);
  assert.deepEqual(misafir.ac({ url: 'https://www.dolap.com/profil/ornekmagaza' }), { action: 'deny' });
  assert.deepEqual(acilan, [`${ym.ADRES}/`, 'https://www.dolap.com/urun/x', 'https://www.dolap.com/profil/ornekmagaza']);
  // Oturumu tanınmayan misafir iki istasyon varken hiçbir yere gezinemez.
  const yabanci = new EventEmitter();
  yabanci.setWindowOpenHandler = () => {};
  wc.emit('did-attach-webview', {}, yabanci);
  let engel = false;
  yabanci.emit('will-navigate', { preventDefault: () => { engel = true; } }, `${tz.ADRES}/`);
  assert.equal(engel, true);
});

test('ortak IPC: istasyon adı ile adres ve şerit; bilinmeyen istasyon hata, şerit hatası metin', async () => {
  const h = {};
  const t = k => k;
  istasyon.ipcBagla({ ipcMain: { handle: (k, f) => { h[k] = f; } }, t, istasyonlar: { tezgah: { ...tz, serit: async () => { throw Object.assign(new Error('x'), { kod: 'anahtar' }); } }, yayin: ym } });
  assert.equal(await h['istasyon-adres']({}, 'tezgah'), tz.ADRES);
  assert.equal(await h['istasyon-adres']({}, 'yayin'), ym.ADRES);
  assert.throws(() => h['istasyon-adres']({}, 'baska'), /bilinmeyen_baglanti/);
  assert.throws(() => h['istasyon-adres']({}, '__proto__'), /bilinmeyen_baglanti/);
  assert.deepEqual(await h['istasyon-serit']({}, 'tezgah'), { hata: 'masaustu.tezgah.hata_anahtar' });
});
