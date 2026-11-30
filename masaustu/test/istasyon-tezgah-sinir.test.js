require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Tezgâh istasyonu (ana/istasyon-tezgah.js) sınır testleri: sayı ve ay biçimi sınırları, hata sınıflandırması,
// köken denetimi, Anahtar Zinciri okuması (süreç sahte) ve modül yüklenirken adres seçimi.
// Var olan istasyon-tezgah.test.js kapsamı (adres eşleşmesi, şerit özeti, 401/404/500, IPC, webview) tekrarlanmaz.
// Ağ, Electron ve süreç sahtedir: her çağrıya fetchFn verilir, Anahtar Zinciri komutu execFile ile sahtelenir.

const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');

const tz = require('../ana/istasyon-tezgah');

const CANLI = 'https://tezgah.example.com';
const tK = (k, d) => (d ? `${k}:${JSON.stringify(d)}` : k);                       // yalnız sözlük anahtarı
const tM = (k, d) => ({ 'masaustu.tezgah.hata_sunucu': 'Tezgâh: {hata}' }[k] ?? k)  // sözlükteki gibi yerleştiren çevirici
  .replace(/\{(\w+)\}/g, (tam, ad) => (d && d[ad] != null ? String(d[ad]) : tam));

process.env.TEZGAH_ANAHTAR = 'deneme-anahtar'; // Anahtar Zinciri'ne hiç gidilmesin

const yolI = require.resolve('../ana/istasyon');
const yolT = require.resolve('../ana/istasyon-tezgah');
// Adres seçimi ve anahtar okuyucu yükleme anında kurulur; sınır denemeleri için modül yeniden yüklenir.
function yenidenYukle() {
  const eskiI = require.cache[yolI], eskiT = require.cache[yolT];
  delete require.cache[yolI]; delete require.cache[yolT];
  const mod = require('../ana/istasyon-tezgah');
  return {
    mod,
    geriAl: () => {
      if (eskiI) require.cache[yolI] = eskiI; else delete require.cache[yolI];
      if (eskiT) require.cache[yolT] = eskiT; else delete require.cache[yolT];
    },
  };
}

test('ozetSerit: sayı alanları yalnız sonlu sayı; sayı olmayan metin, boş, null 0', () => {
  const o = tz.ozetSerit({ stok: { toplam: 12, satista: '7', once: '3', tamir: 1 },
    buAy: { satis: '4', yatan: 2.5, kdvHaric: 'x' },
    siparis: { kargoBekliyor: '', kargoda: null, teslim: undefined, odeme: 0, iade: 'abc' } });
  assert.deepEqual(o.stok, { toplam: 12, satista: 7, tezgahta: 4 });
  assert.deepEqual(o.buAy, { satis: 4, yatan: 2.5, kdvHaric: 0 });
  assert.deepEqual(o.siparis, { kargoBekliyor: 0, kargoda: 0, teslim: 0, odeme: 0, iade: 0 });
  const bozuk = tz.ozetSerit({ stok: { toplam: NaN, satista: Infinity, once: -Infinity, tamir: 'abc' } });
  assert.deepEqual(bozuk.stok, { toplam: 0, satista: 0, tezgahta: 0 });
  assert.deepEqual(tz.ozetSerit({ buAy: { yatan: '1.234,56' } }).buAy, { satis: 0, yatan: 0, kdvHaric: 0 });
});

test('ozetSerit: ay yalnız YYYY-AA; eksik, ek, boş ya da sayı ay null', () => {
  assert.equal(tz.ozetSerit({ ay: '2026-10' }).ay, '2026-10');
  for (const ay of ['2026-1', '2026-10-01', ' 2026-10', '2026-10 ', '2026/10', '202610', '', 'abc', null, undefined, 202610])
    assert.equal(tz.ozetSerit({ ay }).ay, null, JSON.stringify(ay));
});

test('ozetSerit: bozuk ya da eksik yük çökmez; boş şerit döner', () => {
  for (const o of [undefined, null, 0, '', 'abc', true, [], { stok: 'abc' }, { stok: null }, { stok: 5 }, { buAy: 'x' }]) {
    const s = tz.ozetSerit(o);
    assert.equal(s.ay, null, JSON.stringify(o));
    assert.deepEqual(s.stok, { toplam: 0, satista: 0, tezgahta: 0 });
    assert.deepEqual(s.buAy, { satis: 0, yatan: 0, kdvHaric: 0 });
    assert.deepEqual(s.siparis, { kargoBekliyor: 0, kargoda: 0, teslim: 0, odeme: 0, iade: 0 });
  }
});

test('hataMetni: anahtar, yetki, uc yok, zaman aşımı ve sunucu hatası ayrı metin', () => {
  assert.equal(tz.hataMetni({ kod: 'anahtar' }, tK), 'masaustu.tezgah.hata_anahtar');
  assert.equal(tz.hataMetni({ kod: 'anahtar', durum: 401 }, tK), 'masaustu.tezgah.hata_anahtar'); // anahtar önce gelir
  assert.equal(tz.hataMetni({ durum: 401 }, tK), 'masaustu.tezgah.hata_yetki');
  assert.equal(tz.hataMetni({ durum: 404 }, tK), 'masaustu.tezgah.hata_uc_yok');
  assert.equal(tz.hataMetni({ durum: 404, name: 'TimeoutError' }, tK), 'masaustu.tezgah.hata_uc_yok'); // 404 zaman aşımından önce
  assert.equal(tz.hataMetni({ name: 'TimeoutError' }, tK), 'masaustu.tezgah.hata_zaman');
  assert.equal(tz.hataMetni({ kod: 'sunucu', durum: 500, message: 'HTTP 500' }, tK), 'masaustu.tezgah.hata_sunucu:{"hata":"HTTP 500"}');
  assert.equal(tz.hataMetni({ kod: 'sunucu', durum: 500, message: 'HTTP 500' }, tM), 'Tezgâh: HTTP 500');
});

test('serit: bozuk gövde sıfır şeride dönüşür; ağ hatası ve sunucu hatası yükselir', async () => {
  const bozuk = await tz.serit({ fetchFn: async () => ({ ok: true, status: 200, json: async () => { throw new Error('bozuk'); } }) });
  assert.equal(bozuk.ay, null);
  assert.equal(bozuk.stok.toplam, 0);
  assert.equal(typeof bozuk.zaman, 'number');
  const ag = await tz.serit({ fetchFn: async () => { throw new TypeError('fetch failed'); } }).catch(e => e);
  assert.equal(tz.hataMetni(ag, tK), 'masaustu.tezgah.hata_sunucu:{"hata":"fetch failed"}');
  const sunucu = await tz.serit({ fetchFn: async () => ({ ok: false, status: 500, json: async () => ({ hata: 'Sunucu patladı' }) }) }).catch(e => e);
  assert.equal(sunucu.kod, 'sunucu');
  assert.equal(sunucu.durum, 500);
  assert.equal(sunucu.message, 'Sunucu patladı');
  const yoksuz = await tz.serit({ fetchFn: async () => ({ ok: true, status: 200 }) }).catch(e => e);
  assert.ok(yoksuz instanceof TypeError);
});

test('telefonOzeti: telefona yalnız dört bölüm gider; zaman sızmaz', async () => {
  const govde = { ay: '2026-10', stok: { toplam: 3, satista: 1, once: 2, tamir: 0 },
    buAy: { satis: 1, yatan: 2, kdvHaric: 3 }, siparis: { kargoBekliyor: 1, kargoda: 0, teslim: 0, odeme: 0, iade: 0 } };
  const o = await tz.telefonOzeti({ fetchFn: async () => ({ ok: true, status: 200, json: async () => govde }) });
  assert.deepEqual(Object.keys(o), ['ay', 'stok', 'buAy', 'siparis']);
  assert.deepEqual(o.stok, { toplam: 3, satista: 1, tezgahta: 2 });
  const h = await tz.telefonOzeti({ fetchFn: async () => { throw new Error('ağ yok'); } }).catch(e => e);
  assert.equal(tz.hataMetni(h, tK), 'masaustu.tezgah.hata_sunucu:{"hata":"ağ yok"}');
});

test('bizimMi: yalnız kendi kökeni; port, büyük harf ve kullanıcı bilgisi sınırları', () => {
  for (const u of [CANLI, `${CANLI}/`, `${CANLI}/yazdir?ay=2026-10`, 'https://TEZGAH.EXAMPLE.COM/x',
    `${CANLI}:443/x`, 'https://kullanici@tezgah.example.com/x'])
    assert.equal(tz.bizimMi(u), true, u);
  for (const u of ['http://tezgah.example.com/', `${CANLI}.kotu.com/`, 'https://kotu.com/?u=' + encodeURIComponent(CANLI),
    'https://tezgah.example.com@kotu.com/', `${CANLI}:8443/x`, `${CANLI}./x`, 'javascript:alert(1)', 'data:text/html,x',
    'file:///etc/passwd', '/api/ozet', '', 'bozuk', null, undefined, 5, {}])
    assert.equal(tz.bizimMi(u), false, String(u));
});

test('cagir: her çağrıda anahtar başlığı gider; gövde varsa içerik türü eklenir', async () => {
  const istekler = [];
  const fetchFn = async (u, o) => { istekler.push({ u, o }); return { ok: true, status: 200, json: async () => ({}) }; };
  await tz.cagir('/api/ozet', { fetchFn });
  assert.equal(istekler[0].o.method, 'GET');
  assert.equal(istekler[0].o.headers.authorization, 'Bearer deneme-anahtar');
  assert.equal(istekler[0].o.body, undefined);
  assert.equal(istekler[0].o.headers['content-type'], undefined);
  await tz.cagir('/api/ozet', { yontem: 'POST', govde: { ay: '2026-10' }, fetchFn });
  assert.equal(istekler[1].o.method, 'POST');
  assert.equal(istekler[1].o.headers['content-type'], 'application/json');
  assert.equal(istekler[1].o.body, JSON.stringify({ ay: '2026-10' }));
  assert.equal(istekler[1].o.headers.authorization, 'Bearer deneme-anahtar');
});

test('sabitler: istasyon adı, sözlük öneki ve kalıcı oturum bölümü', () => {
  assert.equal(tz.AD, 'tezgah');
  assert.equal(tz.DIL, 'masaustu.tezgah');
  assert.equal(tz.BOLUM, 'persist:tezgah');
  assert.match(tz.BOLUM, /^persist:[a-z0-9-]+$/);
});

test('modül yüklenirken adres seçimi: kancasız örnekte yalnız yerel adres; başka adres canlıda kalır', () => {
  const eski = { k: process.env.BRIDG3_KANCASIZ, a: process.env.BRIDG3_TEZGAH_ADRES };
  try {
    process.env.BRIDG3_KANCASIZ = '1';
    process.env.BRIDG3_TEZGAH_ADRES = 'http://localhost:8788';
    let m = yenidenYukle();
    assert.equal(m.mod.ADRES, 'http://localhost:8788');
    assert.equal(m.mod.bizimMi('http://localhost:8788/api/ozet'), true);
    assert.equal(m.mod.bizimMi(`${CANLI}/`), false);
    m.geriAl();

    delete process.env.BRIDG3_KANCASIZ; // kancasız değil: yerel adres yine de reddedilir
    m = yenidenYukle();
    assert.equal(m.mod.ADRES, CANLI);
    m.geriAl();

    process.env.BRIDG3_KANCASIZ = '1';
    process.env.BRIDG3_TEZGAH_ADRES = 'https://kotu.com';
    m = yenidenYukle();
    assert.equal(m.mod.ADRES, CANLI);
    m.geriAl();

    process.env.BRIDG3_TEZGAH_ADRES = 'http://localhost:8788/alt';
    m = yenidenYukle();
    assert.equal(m.mod.ADRES, CANLI);
    m.geriAl();
  } finally {
    if (eski.k === undefined) delete process.env.BRIDG3_KANCASIZ; else process.env.BRIDG3_KANCASIZ = eski.k;
    if (eski.a === undefined) delete process.env.BRIDG3_TEZGAH_ADRES; else process.env.BRIDG3_TEZGAH_ADRES = eski.a;
  }
});

test('cagir: Anahtar Zinciri komutu sabit, çıktı kırpılır, anahtar bir kez okunur', async () => {
  const gercek = cp.execFile;
  const cagrilar = [];
  cp.execFile = (komut, args, secenek, cb) => { cagrilar.push({ komut, args, secenek }); cb(null, '  deneme-anahtar \n', ''); };
  const { mod, geriAl } = yenidenYukle();
  try {
    delete process.env.TEZGAH_ANAHTAR;
    const istekler = [];
    await mod.cagir('/api/ozet', { fetchFn: async (u, o) => { istekler.push({ u, o }); return { ok: true, status: 200, json: async () => ({}) }; } });
    assert.equal(cagrilar.length, 1);
    assert.equal(cagrilar[0].komut, 'security');
    assert.deepEqual(cagrilar[0].args, ['find-generic-password', '-s', 'tezgah', '-a', 'ozet', '-w']);
    assert.equal(cagrilar[0].secenek.timeout, 8000);
    assert.equal(istekler[0].o.headers.authorization, 'Bearer deneme-anahtar');
    await mod.cagir('/api/ozet', { fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
    assert.equal(cagrilar.length, 1); // ikinci çağrıda anahtar yeniden okunmaz
  } finally {
    cp.execFile = gercek;
    process.env.TEZGAH_ANAHTAR = 'deneme-anahtar';
    geriAl();
  }
});

test('cagir: Anahtar Zinciri hata verirse ya da boş dönerse anahtar hatası; sunucuya gidilmez', async () => {
  const gercek = cp.execFile;
  let cagri = 0;
  cp.execFile = (komut, args, secenek, cb) => { cagri++; cb(new Error('bulunamadi'), '', ''); };
  const { mod, geriAl } = yenidenYukle();
  try {
    delete process.env.TEZGAH_ANAHTAR;
    const cagir = () => mod.cagir('/api/ozet', { fetchFn: () => { throw new Error('çağrılmamalı'); } }).catch(e => e);
    const h = await cagir();
    assert.equal(h.kod, 'anahtar');
    assert.equal(mod.hataMetni(h, tK), 'masaustu.tezgah.hata_anahtar');
    assert.equal(cagri, 1);
    cp.execFile = (komut, args, secenek, cb) => { cagri++; cb(null, '   \n', ''); }; // boş çıktı da anahtar hatası
    const bos = await cagir();
    assert.equal(bos.kod, 'anahtar');
    assert.equal(cagri, 2);
  } finally {
    cp.execFile = gercek;
    process.env.TEZGAH_ANAHTAR = 'deneme-anahtar';
    geriAl();
  }
});

test('BULGU: ozetSerit negatif sayıyı 0a kırpmıyor (ana/istasyon-tezgah.js:32)', { todo: true }, () => {
  const o = tz.ozetSerit({ stok: { toplam: -5, satista: -1, once: -2, tamir: -3 }, buAy: { satis: -4, yatan: -1, kdvHaric: -2 },
    siparis: { kargoBekliyor: -1, kargoda: 0, teslim: 0, odeme: 0, iade: 0 } });
  assert.deepEqual(o.stok, { toplam: 0, satista: 0, tezgahta: 0 });
  assert.deepEqual(o.buAy, { satis: 0, yatan: 0, kdvHaric: 0 });
  assert.deepEqual(o.siparis, { kargoBekliyor: 0, kargoda: 0, teslim: 0, odeme: 0, iade: 0 });
});

test('BULGU: ozetSerit true/[5] gibi sayı olmayanları sayıya çeviriyor (ana/istasyon-tezgah.js:32)', { todo: true }, () => {
  assert.equal(tz.ozetSerit({ stok: { toplam: true } }).stok.toplam, 0);
  assert.equal(tz.ozetSerit({ stok: { toplam: [5] } }).stok.toplam, 0);
  assert.equal(tz.ozetSerit({ stok: { toplam: '5' } }).stok.toplam, 5); // sayı metni kabul
});

test('BULGU: ozetSerit geçersiz ay (2026-13, satır sonu) kabul ediyor (ana/istasyon-tezgah.js:32)', { todo: true }, () => {
  assert.equal(tz.ozetSerit({ ay: '2026-13' }).ay, null);
  assert.equal(tz.ozetSerit({ ay: '2026-00' }).ay, null);
  assert.equal(tz.ozetSerit({ ay: '2026-10\n' }).ay, null);
});

test('BULGU: hataMetni 403 kodunu yetki saymıyor, genel sunucu hatasına düşüyor (ana/istasyon-tezgah.js:52)', { todo: true }, () => {
  assert.equal(tz.hataMetni({ kod: 'sunucu', durum: 403, message: 'HTTP 403' }, tK), 'masaustu.tezgah.hata_yetki');
});

test('BULGU: hataMetni null hatada TypeError atıyor (ana/istasyon-tezgah.js:53)', { todo: true }, () => {
  assert.doesNotThrow(() => tz.hataMetni(null, tK));
  assert.equal(tz.hataMetni(null, tK), 'masaustu.tezgah.hata_sunucu');
  assert.doesNotThrow(() => tz.hataMetni(undefined, tK));
});

test('BULGU: hataMetni nesne olmayan hatada {hata} yer tutucusu sızıyor (ana/istasyon-tezgah.js:53)', { todo: true }, () => {
  assert.equal(tz.hataMetni('patlama', tM), 'Tezgâh: patlama');
});
