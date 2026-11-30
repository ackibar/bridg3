// Kendi sunucun (ana/yerel-sunucu.js, ana/tunel.js, ortak/yerel-ag.cjs, ilk kurulumun "Var olan Bridg3'üme bağla" yolu).
// Gerçek ~/.cihaz-koprusu*'ya dokunulmaz: her şey geçici dizinde; ağ dinleyen denemeler yalnız 127.0.0.1.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const ys = require('../ana/yerel-sunucu');
const tunel = require('../ana/tunel');
const ilk = require('../ana/ilk-kurulum');
const { yerelAdresler, ozelMi } = require('../../ortak/yerel-ag.cjs');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-ys-'));
const oku = f => JSON.parse(fs.readFileSync(f, 'utf8'));

test('etkinMi: yalnız sunucu_modu "yerel"; ayar yoksa ya da başka değerse kapalı (canlı kurulum aynı)', () => {
  for (const a of [undefined, null, {}, { sunucu: 'https://x' }, { sunucu_modu: 'bulut' }, { sunucu_modu: 'Yerel' }, { sunucu_modu: true }]) assert.equal(ys.etkinMi(a), false);
  assert.equal(ys.etkinMi({ sunucu_modu: 'yerel' }), true);
});

test('ana.js: yerel sunucunun her yolu sunucu_modu denetiminin arkasında', () => {
  const kod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  const satirlar = kod.split('\n').filter(s => /yerelSunucu\.(?!etkinMi)/.test(s));
  assert.ok(satirlar.length >= 2);
  for (const s of satirlar) assert.match(s, /yerelSunucuEtkin\(\)|^\s+yerelSunucu\.baslat\(/, s);
  // baslat bloğu da denetimin içinde.
  assert.match(kod, /if \(yerelSunucuEtkin\(\)\) \{\n(?:.*\n){1,14}\s+yerelSunucu\.baslat\(/);
  assert.match(kod, /\.\.\.\(yerelSunucuEtkin\(\) \? \{ sunucuModu: 'yerel' \} : \{\}\)/);
});

test('veri dizini: ortam değişkeni ya da köprü dizininin altı', () => {
  assert.equal(ys.veriDizini('/a/.cihaz-koprusu', {}), path.join('/a/.cihaz-koprusu', 'yerel-sunucu'));
  assert.equal(ys.veriDizini('/a', { BRIDG3_YEREL_SUNUCU_DIZIN: '/t/x' }), '/t/x');
});

test('boş port: tercih edilen doluysa başkası', async () => {
  const dolu = net.createServer();
  await new Promise(r => dolu.listen(0, '127.0.0.1', r));
  const p = dolu.address().port;
  try {
    const yeni = await ys.bosPortBul({ tercih: p, host: '127.0.0.1' });
    assert.notEqual(yeni, p);
    assert.ok(yeni > 0);
  } finally { dolu.close(); }
});

test('hazirla: jeton, VAPID, port, yerel ağ ayarı; ikinci açılışta jeton ve port korunur; dosya 0600', async () => {
  const d = gecici();
  const a = await ys.hazirla({ dizin: d, host: '127.0.0.1', tercih: 0, ad: 'Mac' });
  assert.match(a.yonetim_jetonu, /^[0-9a-f]{64}$/);
  assert.equal(a.yerel_eslesme, true);
  assert.equal(a.dinle, '127.0.0.1');
  assert.equal(Buffer.from(a.vapid_acik, 'base64url').length, 65);
  assert.equal(JSON.parse(a.vapid_ozel).crv, 'P-256');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(d, 'ayar.json')).mode & 0o777, 0o600);
  const b = await ys.hazirla({ dizin: d, host: '127.0.0.1', tercih: 0 });
  assert.equal(b.yonetim_jetonu, a.yonetim_jetonu);
  assert.equal(b.port, a.port);
  assert.equal(b.ad, 'Mac');
});

test('QR SVG: kendi çizimimiz, açık zemin', () => {
  const s = ys.qrSvg('bridg3://bagla?v=1&c=482913');
  assert.match(s, /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  assert.match(s, /<path d="M/);
  assert.doesNotMatch(s, /<script/);
});

test('kendini bağla: bulut sunucusuna bağlı köprüye dokunmaz; boşsa anahtar alır; port değişince yalnız adres', async () => {
  const d = gecici();
  const f = path.join(d, 'ayar.json');
  let cagri = 0;
  const yonet = { kendim: async () => { cagri++; return { cihaz: 'Mac', anahtar: 'k'.repeat(64) }; } };
  fs.writeFileSync(f, JSON.stringify({ sunucu: 'https://kopru.ornek.com', anahtar: 'a', cihaz: 'Mac' }));
  assert.deepEqual(await ys.kendiniBagla({ ayarDizini: d, port: 5000, yonet }), { atlandi: true });
  assert.equal(oku(f).sunucu, 'https://kopru.ornek.com');
  fs.rmSync(f);
  await ys.kendiniBagla({ ayarDizini: d, port: 5000, yonet });
  assert.deepEqual(oku(f), { sunucu: 'http://127.0.0.1:5000', anahtar: 'k'.repeat(64), cihaz: 'Mac' });
  await ys.kendiniBagla({ ayarDizini: d, port: 5001, yonet });
  assert.equal(oku(f).sunucu, 'http://127.0.0.1:5001');
  assert.equal(cagri, 1);
});

test('bekleyen izleme: her istek bir kez sorulur, karar sunucuya gider; boş yanıt (pencere kapandı) karar değildir', async () => {
  const kararlar = [];
  let liste = [{ id: 'a', ad: 'Pixel' }, { id: 'b', ad: 'Laptop' }];
  const yonet = { bekleyen: async () => liste, karar: async (id, izin) => { kararlar.push([id, izin]); } };
  const sorulan = [];
  const iz = ys.bekleyenIzle({ yonet, sor: b => { sorulan.push(b.id); return b.id === 'a' ? true : null; }, zamanla: () => 0, iptal: () => {} });
  await iz.tur();
  await iz.tur();
  await new Promise(r => setImmediate(r));
  iz.durdur();
  assert.deepEqual(sorulan, ['a', 'b']);
  assert.deepEqual(kararlar, [['a', true]]);
  liste = [];
});

test('IPC: yerel kanallar (tünel dahil); sunucu açılmadan anlaşılır hata', async () => {
  const kanallar = {};
  let s = null;
  ys.ipcBagla({ h: (k, fn) => { kanallar[k] = fn; }, sunucu: () => s, hata: k => k });
  assert.deepEqual(Object.keys(kanallar).sort(), ['yerel-bekleyen', 'yerel-cihazlar', 'yerel-kaldir', 'yerel-karar', 'yerel-kod', 'yerel-tunel', 'yerel-tunel-ac', 'yerel-tunel-ayar']);
  assert.throws(() => kanallar['yerel-cihazlar'](), /masaustu\.yerel\.hazir_degil/);
  const cagri = [];
  s = { yonet: { kaldir: async (...a) => cagri.push(a) } };
  await kanallar['yerel-kaldir']('kotu', 5);
  assert.deepEqual(cagri, [['bilgisayar', '5']]);
});

test('tünel: ayar verilmezse başlamaz, adres yok', async () => {
  assert.equal(await tunel.baslat({ port: 1 }), null);
  assert.equal(tunel.adres(), '');
  await tunel.durdur();
});

test('yerel ağ adresleri: yalnız özel IPv4, sanal ve Tailscale arayüzleri atılır, Wi-Fi önce', () => {
  const ar = {
    lo0: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    utun3: [{ family: 'IPv4', address: '100.80.1.2', internal: false }],
    bridge100: [{ family: 'IPv4', address: '192.168.64.1', internal: false }],
    en5: [{ family: 'IPv4', address: '10.0.0.7', internal: false }],
    en0: [{ family: 'IPv4', address: '192.168.1.20', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1', internal: false }],
    'Wi-Fi': [{ family: 4, address: '172.16.5.5', internal: false }],
    'Tailscale': [{ family: 'IPv4', address: '100.64.0.9', internal: false }],
    eth9: [{ family: 'IPv4', address: '8.8.8.8', internal: false }],
  };
  assert.deepEqual(yerelAdresler(ar), ['192.168.1.20', '10.0.0.7', '172.16.5.5']);
  assert.equal(ozelMi('172.32.0.1'), false);
  assert.ok(Array.isArray(yerelAdresler()));
});

test('ilk kurulum: 6 rakam ve bridg3://bagla yerel yola, davet kodu eski yola gider', () => {
  assert.equal(ilk.yerelGirdiMi('482 913'), true);
  assert.equal(ilk.yerelGirdiMi('482913'), true);
  assert.equal(ilk.yerelGirdiMi('bridg3://bagla?v=1'), true);
  assert.equal(ilk.yerelGirdiMi('eyJzIjoiaHR0cHM6Ly94In0'), false);
  assert.equal(ilk.yerelGirdiMi('4829131'), false);
});

test('ilk kurulum yerel katıl: onaydan sonra makine anahtarı köprü ayarına yazılır; ret hata kodu döner', async () => {
  const d = gecici();
  const satirlar = [];
  const modul = {
    qrCoz: () => null,
    koddanBaglan: async o => { o.durum(); assert.equal(o.tur, 'bilgisayar'); assert.deepEqual(o.yerel, ['192.168.1.9']); return { taban: 'http://192.168.1.20:47321', anahtar: 'k', cihaz: 'Laptop', sunucu: { parmak: 'P' }, adresler: ['192.168.1.20:47321'], dis: '' }; },
  };
  const r = await ilk.yerelKatil({ girdi: '482913', depo: '/yok', dizin: d, satir: (m, t) => satirlar.push([m, t]), ad: 'Laptop', yerel: ['192.168.1.9'], modul });
  assert.deepEqual(r, { tamam: true, cihaz: 'Laptop' });
  const a = oku(path.join(d, 'ayar.json'));
  assert.equal(a.sunucu, 'http://192.168.1.20:47321');
  assert.equal(a.anahtar, 'k');
  assert.equal(a.sunucu_parmak, 'P');
  assert.equal(a.sunucu_modu, undefined, 'ikinci bilgisayar sunucu açmaz');
  assert.deepEqual(satirlar, [['yerel_ara', 'adim'], ['yerel_bekle', 'adim']]);
  const ret = await ilk.yerelKatil({ girdi: '482913', depo: '/yok', dizin: gecici(), ad: 'L', yerel: [], modul: { qrCoz: () => null, koddanBaglan: async () => { const e = new Error('x'); e.kod = 'reddedildi'; throw e; } } });
  assert.deepEqual(ret, { tamam: false, hata: 'yerel_reddedildi' });
});

test('ilk kurulum: davet kodu yolu değişmedi (yerel girdi değilse davetCoz)', async () => {
  const r = await ilk.calistir({ davet: 'gecersiz!', depo: '/yok', dizin: gecici(), node: '/bin/node', katilmis: false, appYolu: '/Applications/Bridg3.app' });
  assert.equal(r.hata, 'davet');
});

// Uçtan uca: gerçek sunucu süreci (yalnız 127.0.0.1), masaüstünün kodu, yeni cihazın bağlanması ve izin.
const wsVar = fs.existsSync(path.join(__dirname, '..', '..', 'mac-sunucu', 'node_modules', 'ws'));
test('uçtan uca (127.0.0.1): sunucu açılır, köprü kendine bağlanır, kodla gelen bilgisayar izinle anahtar alır', { skip: !wsVar && 'mac-sunucu/node_modules yok', timeout: 30000 }, async () => {
  const ayarDizini = gecici();
  const sorular = [];
  const s = await ys.baslat({ ayarDizini, node: process.execPath, host: '127.0.0.1', tercih: 0, env: { BRIDG3_YEREL_SUNUCU_DIZIN: path.join(ayarDizini, 'sv') },
    sor: async b => { sorular.push(b.ad); return true; } });
  try {
    assert.ok(s);
    assert.ok(fs.existsSync(path.join(ayarDizini, 'sv', 'kopru.db')));
    const kendi = oku(path.join(ayarDizini, 'ayar.json'));
    assert.equal(kendi.sunucu, `http://127.0.0.1:${s.port}`);
    assert.match(kendi.anahtar, /^[0-9a-f]{64}$/);
    const k = await s.kod();
    assert.match(k.kod, /^\d{6}$/);
    assert.match(k.qr_svg, /^<svg/);
    assert.equal(k.dis_adres, '');
    const yeni = await import('../../sunucu/public/yerel-eslesme.js');
    const r = await yeni.baglan({ taban: `http://127.0.0.1:${s.port}`, kod: k.kod, tur: 'bilgisayar', ad: 'Laptop', aralik: 100, parmak: k.parmak });
    assert.equal(r.cihaz, 'Laptop');
    assert.deepEqual(sorular, ['Laptop']);
    const l = await s.yonet.cihazlar();
    assert.deepEqual(l.bilgisayarlar.map(x => x.ad).sort(), [kendi.cihaz, 'Laptop'].sort());
  } finally { s?.durdur(); }
});
