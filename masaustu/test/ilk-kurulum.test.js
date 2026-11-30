// İlk kurulum (ana/ilk-kurulum.js): davet kodu çözümü, paketli kip ve konum denetimi, katıl + kur + MCP sırası, IPC kanalları.
// Alt süreçler sahtedir; gerçek kurulum, ağ ve ayar dosyaları çalışmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const ik = require('../ana/ilk-kurulum');

const izler = [];
const gecici = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-ilk-test-')); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); }); // yalnız bu testin kendi geçici dizinleri

const davet = (o = {}) => Buffer.from(JSON.stringify({ s: 'https://sunucu.ornek', k: null, c: 'GIZLIKOD', a: ['Mac'], ...o })).toString('base64url');

function sahteCalistirici(yanit = () => ({})) {
  const cagri = [];
  const f = (komut, arglar, o) => {
    cagri.push({ komut, arglar, env: o.env });
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    const { kod = 0, cikti = '' } = yanit(komut, arglar) || {};
    setImmediate(() => { if (cikti) c.stdout.emit('data', Buffer.from(cikti)); c.emit('close', kod); });
    return c;
  };
  return { f, cagri };
}

test('davetCoz: geçerli kod; "kopru katil" satırının tamamı da kabul; bozuk, eksik alanlı ve aşırı uzun kod null', () => {
  const d = davet();
  assert.equal(ik.davetCoz(d), d);
  assert.equal(ik.davetCoz(`  kopru katil ${d}\n`), d);
  assert.equal(ik.davetCoz(`/Users/kullanici/.local/bin/kopru katil ${d}`), d);
  for (const kotu of ['', null, undefined, 'merhaba dunya', '!!!', 'eyJ4IjoxfQ', davet({ s: 'ftp://x' }), davet({ c: '' }), davet({ a: [] }), davet({ a: [''] }), 'A'.repeat(5000)]) {
    assert.equal(ik.davetCoz(kotu), null, String(kotu).slice(0, 20));
  }
});

test('konumUygun: disk görüntüsü (/Volumes) ve App Translocation uygun değil; Uygulamalar uygun', () => {
  assert.equal(ik.konumUygun('/Applications/Bridg3.app/Contents/Resources/app'), true);
  assert.equal(ik.konumUygun('/Users/kullanici/Applications/Bridg3.app/Contents/Resources/app'), true);
  assert.equal(ik.konumUygun('/Volumes/Bridg3 0.1.0/Bridg3.app/Contents/Resources/app'), false);
  assert.equal(ik.konumUygun('/private/var/folders/ab/T/AppTranslocation/1234/d/Bridg3.app/Contents/Resources/app'), false);
  assert.equal(ik.konumUygun(''), false);
});

test('durum: paketli kip paket.json ile anlaşılır; ekran yalnız paketli ve kurulu değilken gerekir', () => {
  const depo = gecici();
  const al = kurulu => () => ({ katilmis: kurulu, kurulu, eksik: kurulu ? [] : ['katilmis'], cihaz: null });
  const ortak = { depo, kurulumOrtami: {}, appYolu: '/Applications/Bridg3.app/Contents/Resources/app', nodeBul: () => '/n/node' };
  assert.deepEqual([ik.durum({ ...ortak, durumAl: al(false) }).paketli, ik.durum({ ...ortak, durumAl: al(false) }).gerek], [false, false], 'kaynaktan çalışan uygulamada ekran yok');
  fs.writeFileSync(path.join(depo, 'paket.json'), JSON.stringify({ surum: '0.1.0', commit: 'abc1234' }));
  const d = ik.durum({ ...ortak, durumAl: al(false) });
  assert.deepEqual([d.paketli, d.gerek, d.katilmis, d.konumUygun, d.node, d.surum], [true, true, false, true, true, '0.1.0']);
  assert.equal(ik.durum({ ...ortak, durumAl: al(true) }).gerek, false, 'kurulu makinede ekran yok');
  assert.equal(ik.durum({ ...ortak, durumAl: al(false), nodeBul: () => null }).node, false);
  assert.equal(ik.durum({ ...ortak, depo: gecici(), durumAl: al(false), zorla: true }).gerek, true, 'zorla (BRIDG3_ILK_KURULUM=1)');
});

test('calistir: katılmamış makinede sıra kopru katil → kopru kur → claude mcp; davet yalnız katil argümanında, çıktıda görünmez', async () => {
  const d = davet();
  const { f, cagri } = sahteCalistirici((c, a) => (a[1] === 'katil' ? { cikti: `Mac → /h/.cihaz-koprusu\nkod ${a[2]}\n` } : {}));
  const satirlar = [];
  const r = await ik.calistir({ davet: `kopru katil ${d}`, depo: '/depo', dizin: '/h/.cihaz-koprusu', env: { A: '1', ELECTRON_RUN_AS_NODE: '1' }, node: '/n/node', claude: '/c/claude', katilmis: false,
    appYolu: '/Applications/Bridg3.app/Contents/Resources/app', satir: (m, t) => satirlar.push([t, m]), calistirici: f });
  assert.equal(r.tamam, true);
  assert.deepEqual(r.adimlar.map(a => a.ad), ['katil', 'kur', 'mcp']);
  assert.deepEqual(cagri[0].arglar, [path.join('/depo', 'yerel', 'kopru.js'), 'katil', d]);
  assert.equal(cagri[0].komut, '/n/node');
  assert.equal(cagri[0].env.ELECTRON_RUN_AS_NODE, undefined, 'alt süreç gerçek Node gibi çalışır');
  assert.deepEqual(cagri[1].arglar, [path.join('/depo', 'yerel', 'kopru.js'), 'kur']);
  assert.deepEqual(cagri[2].arglar.slice(0, 3), ['mcp', 'remove', '-s']);
  assert.equal(satirlar[0][0], 'adim'); assert.equal(satirlar[0][1], 'katil');
  assert.ok(satirlar.some(([, m]) => /Mac → \/h\/\.cihaz-koprusu/.test(m)));
  assert.ok(!JSON.stringify(satirlar).includes(d), 'davet kodu arayüze/günlüğe dönmez');
  assert.ok(!JSON.stringify(r).includes(d));
});

test('calistir: katıl başarısızsa kur çalışmaz; hata katil', async () => {
  const { f, cagri } = sahteCalistirici((c, a) => (a[1] === 'katil' ? { kod: 1, cikti: 'Error: kod gecersiz' } : {}));
  const satirlar = [];
  const r = await ik.calistir({ davet: davet(), depo: '/depo', dizin: '/d', node: '/n', claude: '/c', katilmis: false, appYolu: '/Applications/B.app', satir: (m, t) => satirlar.push([t, m]), calistirici: f });
  assert.deepEqual([r.tamam, r.hata, cagri.length], [false, 'katil', 1]);
  assert.deepEqual(satirlar.at(-1), ['hata', 'katil']);
});

test('calistir: geçersiz davet, uygunsuz konum ve Node yokluğu alt süreç başlatmadan reddedilir', async () => {
  const { f, cagri } = sahteCalistirici();
  const temel = { depo: '/depo', dizin: '/d', node: '/n', claude: '/c', katilmis: false, appYolu: '/Applications/B.app', calistirici: f, satir: () => {} };
  assert.equal((await ik.calistir({ ...temel, davet: 'cop' })).hata, 'davet');
  assert.equal((await ik.calistir({ ...temel, davet: davet(), appYolu: '/Volumes/Bridg3/Bridg3.app/Contents/Resources/app' })).hata, 'konum');
  assert.equal((await ik.calistir({ ...temel, davet: davet(), node: null })).hata, 'node');
  assert.equal(cagri.length, 0);
});

test('calistir: zaten katılmış makinede davet istenmez, yalnız kur + MCP çalışır', async () => {
  const { f, cagri } = sahteCalistirici();
  const r = await ik.calistir({ davet: '', depo: '/depo', dizin: '/d', node: '/n', claude: '/c', katilmis: true, appYolu: '/Applications/B.app', calistirici: f, satir: () => {} });
  assert.equal(r.tamam, true);
  assert.deepEqual(r.adimlar.map(a => a.ad), ['kur', 'mcp']);
  assert.ok(cagri.every(c => c.arglar[1] !== 'katil'));
});

test('ipcBagla: kanallar; deneme örneğinde ekran yok ve kurulum çalışmaz; yeniden aç', async () => {
  const depo = gecici();
  fs.writeFileSync(path.join(depo, 'paket.json'), '{"surum":"0.1.0"}');
  const kanallar = {};
  const h = (k, fn) => { kanallar[k] = fn; };
  let deneme = false, yenidenSayac = 0;
  ik.ipcBagla({ h, depo, kurulumOrtami: () => ({ dizin: path.join(depo, 'yok-kopru'), claudeDizin: path.join(depo, 'yok-claude'), ev: depo }), hesap: () => ({ no: 1, kopru: path.join(depo, 'yok-kopru') }),
    ortamAl: () => ({}), appYolu: () => '/Applications/Bridg3.app/Contents/Resources/app', deneme: () => deneme, claudeAyar: () => ({}), gonder: () => {}, hata: a => `T:${a}`, yeniden: () => { yenidenSayac++; } });
  assert.deepEqual(Object.keys(kanallar).sort(), ['ilk-kurulum-calistir', 'ilk-kurulum-durum', 'ilk-kurulum-yeniden-ac']);
  const d = kanallar['ilk-kurulum-durum']();
  assert.deepEqual([d.paketli, d.gerek, d.katilmis], [true, true, false]);
  deneme = true;
  assert.deepEqual(kanallar['ilk-kurulum-durum'](), { paketli: false, gerek: false });
  await assert.rejects(kanallar['ilk-kurulum-calistir'](davet()), /T:masaustu\.kurulum\.deneme/);
  assert.equal(kanallar['ilk-kurulum-yeniden-ac'](), false);
  assert.equal(yenidenSayac, 0);
  deneme = false;
  assert.equal(kanallar['ilk-kurulum-yeniden-ac'](), true);
  assert.equal(yenidenSayac, 1);
});
