require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Yayın Merkezi istasyonu (ana/istasyon-ym.js): adres denetimi, şerit özeti, harcama özeti,
// gömülü görünümün güvenliği. Ağ ve Anahtar Zinciri kullanılmaz (sahte fetch, YM_ANAHTAR).

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const ym = require('../ana/istasyon-ym');

test('yalnız Yayın Merkezi adresi kabul edilir', () => {
  assert.equal(ym.bizimMi(`${ym.ADRES}/#takvim`), true);
  assert.equal(ym.bizimMi(`${ym.ADRES}/?esles=abc`), true);
  assert.equal(ym.bizimMi('https://yayin-merkezi.example.com.kotu.com/'), false);
  assert.equal(ym.bizimMi('http://yayin-merkezi.example.com/'), false);
  assert.equal(ym.bizimMi('https://www.facebook.com/dialog/oauth'), false);
  assert.equal(ym.bizimMi('bozuk'), false);
});

test('şerit özeti: kanallar markaya göre, sabit sırada; tiktok incelemede, bağlı olmayan yenilenmeli', () => {
  const o = ym.durumOzeti({
    markalar: [{ id: 'm1', ad: 'Ornekapp' }, { id: 'm2', ad: 'Uygulama2' }],
    kanallar: [
      { id: 'k1', marka: 'm1', tur: 'youtube', ad: 'ornekapp', durum: 'bagli', token: 'gizli' },
      { id: 'k2', marka: 'm1', tur: 'tiktok', ad: 'Ornekapp', durum: 'bagli' },
      { id: 'k3', marka: 'm1', tur: 'instagram', ad: '@ornekapp.app', durum: 'yenilenmeli' },
      { id: 'k4', marka: 'm1', tur: 'meta_reklam', ad: 'Ornek Hesap (TRY)', durum: 'bagli' },
    ],
  });
  assert.equal(o.length, 2);
  assert.deepEqual(o[0].kanallar.map(k => [k.tur, k.durum]), [['instagram', 'yenilenmeli'], ['youtube', 'bagli'], ['tiktok', 'incelemede'], ['meta_reklam', 'bagli']]);
  assert.deepEqual(o[1].kanallar, []);
  // Sunucudan gelen başka alanlar (token gibi) şeride geçmez.
  assert.equal(JSON.stringify(o).includes('gizli'), false);
  assert.deepEqual(ym.durumOzeti(null), []);
});

test('harcama özeti: 30 gün ve bugün; eski sunucu dönemi doğrulamazsa bugün bilinmiyor', () => {
  const otuz = { donem: 'last_30d', kampanyalar: [{ harcama: 120.5, durum: 'ACTIVE' }, { harcama: 79.25, durum: 'PAUSED' }, { durum: 'ACTIVE' }] };
  const bugun = { donem: 'today', kampanyalar: [{ harcama: 12.4 }, { harcama: 3 }] };
  assert.deepEqual(ym.harcamaOzeti(otuz, bugun, 'Ornek Hesap (TRY)'), { otuz: 199.75, bugun: 15.4, para: 'TRY', aktif: 2 });
  // Eski sunucu ?donem'i bilmez: yanıtında donem yok (30 günü döner) → bugün gösterilmez.
  assert.equal(ym.harcamaOzeti(otuz, { kampanyalar: otuz.kampanyalar }, 'X (TRY)').bugun, null);
  assert.equal(ym.harcamaOzeti(otuz, null, 'X (TRY)').bugun, null);
  assert.equal(ym.harcamaOzeti(undefined, undefined, 'Hesap').para, null);
  assert.equal(ym.harcamaOzeti({ kampanyalar: [] }, null, 'X (GBP)').otuz, 0);
});

test('şerit: harcama iki dönemle istenir, incelemede sunucudan', async () => {
  process.env.YM_ANAHTAR = 'deneme-anahtar';
  const istenen = [];
  const yanit = v => ({ ok: true, status: 200, json: async () => v });
  const fetchFn = async url => {
    const y = url.slice(ym.ADRES.length);
    istenen.push(y);
    if (y === '/api/durum') return yanit({ markalar: [{ id: 'm1', ad: 'Ornekapp' }], incelemede: ['x'], kanallar: [
      { id: 'r1', marka: 'm1', tur: 'meta_reklam', ad: 'Ornek Hesap (TRY)', durum: 'bagli' }, { id: 't1', marka: 'm1', tur: 'tiktok', ad: 'T', durum: 'bagli' }, { id: 'x1', marka: 'm1', tur: 'x', ad: '@x', durum: 'bagli' }] });
    if (y === '/api/reklam/r1?donem=today') return yanit({ donem: 'today', kampanyalar: [{ harcama: 5 }] });
    if (y === '/api/reklam/r1?donem=last_30d') return yanit({ donem: 'last_30d', kampanyalar: [{ harcama: 50, durum: 'ACTIVE' }] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const v = await ym.serit({ fetchFn });
  assert.deepEqual(v.harcama.map(h => [h.bugun, h.otuz, h.aktif, h.para]), [[5, 50, 1, 'TRY']]);
  const durum = Object.fromEntries(v.markalar[0].kanallar.map(k => [k.tur, k.durum]));
  assert.deepEqual(durum, { tiktok: 'bagli', x: 'incelemede', meta_reklam: 'bagli' });
  assert.ok(istenen.includes('/api/reklam/r1?donem=today'));
  delete process.env.YM_ANAHTAR;
});

test('API çağrısı: anahtar başlıkta, hata metni sunucudan', async () => {
  process.env.YM_ANAHTAR = 'deneme-anahtar';
  let istek;
  const fetchFn = async (url, o) => { istek = { url, o }; return { ok: false, status: 403, json: async () => ({ hata: 'yetki yok' }) }; };
  await assert.rejects(ym.cagir('/api/durum', { fetchFn }), /yetki yok/);
  assert.equal(istek.url, `${ym.ADRES}/api/durum`);
  assert.equal(istek.o.headers.authorization, 'Bearer deneme-anahtar');
  delete process.env.YM_ANAHTAR;
});

test('gömülü görünüm: başka adres ve oturum reddedilir, preload ve Node kapatılır, dış bağlantı tarayıcıya', () => {
  const wc = new EventEmitter();
  const acilan = [], izinler = {};
  const session = { fromPartition: ad => ({ setPermissionRequestHandler: f => { izinler.istek = f; izinler.ad = ad; }, setPermissionCheckHandler: f => { izinler.denetim = f; } }) };
  ym.webviewKoru(wc, { shell: { openExternal: u => acilan.push(u) }, session });
  assert.equal(izinler.ad, ym.BOLUM);
  const dene = (src, partition) => {
    let engel = false;
    const tercih = { preload: '/kotu.js', nodeIntegration: true, contextIsolation: false };
    wc.emit('will-attach-webview', { preventDefault: () => { engel = true; } }, tercih, { src, partition });
    return { engel, tercih };
  };
  assert.equal(dene('https://kotu.com/', ym.BOLUM).engel, true);
  assert.equal(dene(`${ym.ADRES}/`, 'persist:baska').engel, true);
  const iyi = dene(`${ym.ADRES}/#takvim`, ym.BOLUM);
  assert.equal(iyi.engel, false);
  assert.equal(iyi.tercih.preload, undefined);
  assert.equal(iyi.tercih.nodeIntegration, false);
  assert.equal(iyi.tercih.contextIsolation, true);
  assert.equal(iyi.tercih.sandbox, true);
  // Misafir: pencere açma reddedilir (https tarayıcıda), dışarı gezinme engellenir.
  const misafir = new EventEmitter();
  misafir.setWindowOpenHandler = f => { misafir.ac = f; };
  wc.emit('did-attach-webview', {}, misafir);
  assert.deepEqual(misafir.ac({ url: 'https://www.instagram.com/p/x' }), { action: 'deny' });
  assert.deepEqual(misafir.ac({ url: 'file:///etc/passwd' }), { action: 'deny' });
  let engel = false;
  misafir.emit('will-navigate', { preventDefault: () => { engel = true; } }, 'https://www.facebook.com/dialog/oauth');
  assert.equal(engel, true);
  engel = false;
  misafir.emit('will-navigate', { preventDefault: () => { engel = true; } }, `${ym.ADRES}/#onay`);
  assert.equal(engel, false);
  assert.deepEqual(acilan, ['https://www.instagram.com/p/x', 'https://www.facebook.com/dialog/oauth']);
  // İzinler: yalnız pano yazma.
  let sonuc;
  izinler.istek(null, 'notifications', v => { sonuc = v; });
  assert.equal(sonuc, false);
  assert.equal(izinler.denetim(null, 'clipboard-sanitized-write'), true);
});
