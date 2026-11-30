// Ayarlar > Roller: ana/roller-ayar.js (durum, hazir duzen, kaydet, kaldir) ve arayuz/bilesen/roller-mantik.js.
// Yalniz gecici dizin; ~/.cihaz-koprusu altina hicbir sey yazilmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'roller-ayar-'));
process.env.BRIDG3_ROLLER_DOSYA = path.join(GECICI, 'yok', 'roller.json'); // etkin() bile gercek dosyaya bakmasin
const roller = require('../../ortak/roller.cjs');
const RA = require('../ana/roller-ayar');
const mantik = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'roller-mantik.js')).href);

let n = 0;
const yeniYol = () => path.join(GECICI, `d${++n}`, 'roller.json');
test.after(() => fs.rmSync(GECICI, { recursive: true, force: true }));

test('dosya yokken: gomulu (bizim-duzen) yalniz okunur gelir, hicbir dosya olusmaz', () => {
  const yol = yeniYol();
  const d = RA.kur({ yol }).durum();
  assert.equal(d.kaynak, 'gomulu');
  assert.equal(d.saltOkunur, true);
  assert.equal(d.dosyaVar, false);
  assert.deepEqual(d.ayar.roller, roller.gomulu().roller);
  assert.deepEqual(d.ayar.baglantilar, roller.gomulu().baglantilar);
  assert.deepEqual(d.sablonlar, ['tek-claude', 'claude-ucretsiz']);
  assert.ok(!d.sablonlar.includes('bizim-duzen'));
  assert.equal(fs.existsSync(yol), false);
  assert.equal(fs.existsSync(path.dirname(yol)), false);
});

test('hazir duzen yuklenir ve kaydedilir; okununca ayni duzen gelir', () => {
  const yol = yeniYol();
  const ra = RA.kur({ yol });
  for (const ad of ['tek-claude', 'claude-ucretsiz']) {
    const t = ra.sablon(ad);
    assert.equal(t._aciklama, undefined);
    const c = ra.kaydet(t);
    assert.equal(c.tamam, true, JSON.stringify(c.hatalar));
    assert.equal(c.yenidenGerekli, true);
    const y = roller.yukle({ yol });
    assert.equal(y.kaynak, 'kullanici');
    assert.deepEqual(y.ayar.roller.map(r => r.id), ['yonetici', 'genel', 'kolay']);
    const d = ra.durum();
    assert.equal(d.saltOkunur, false);
    assert.equal(d.dosyaVar, true);
  }
  assert.equal(fs.statSync(yol).mode & 0o777, 0o600);
  // ikinci kayit eskisini yedekledi
  assert.ok(fs.readdirSync(path.dirname(yol)).some(f => f.startsWith('roller.json.yedek-')));
  assert.throws(() => ra.sablon('bizim-duzen'));
});

test('temel yasak silinemez: paket cikarilsa da kayitta geri konur, kilitli izinler kapali kalir', async () => {
  const yol = yeniYol();
  const ra = RA.kur({ yol });
  const t = ra.sablon('tek-claude');
  const M = await mantik();
  const taban = ra.durum().taban;
  assert.equal(M.yasakSil(t, 'genel', 'rm', taban), false);
  assert.equal(M.yasakEkle(t, 'genel', 'rm', taban), false);
  assert.equal(M.yasakEkle(t, 'genel', 'curl', taban), true);
  assert.equal(M.yasakSil(t, 'genel', 'curl', taban), true);
  assert.equal(M.yasakEkle(t, 'genel', 'npm publish', taban), true);
  t.roller[1].yasak_paketleri = [];
  t.roller[2].yasak_paketleri = ['guvenlik'];
  t.roller[1].yasaklar.push('rm');
  t.roller[1].izinler.silme = true;
  t.roller[1].izinler.git_push = true;
  assert.equal(ra.kaydet(t).tamam, true);
  const y = roller.yukle({ yol }).ayar;
  for (const r of y.roller) assert.deepEqual([...r.yasak_paketleri].sort(), ['guvenlik', 'silme']);
  assert.deepEqual(y.roller[1].yasaklar, ['npm publish']);
  assert.equal(y.roller[1].izinler.silme, false);
  assert.equal(y.roller[1].izinler.git_push, false);
  const yasak = roller.isciYasaklari(y);
  for (const k of [...roller.SILME_YASAK, ...roller.GUVENLIK_YASAK, 'npm publish']) assert.ok(yasak.includes(k), k);
});

test('gecersiz sema reddedilir: dosya yazilmaz, hata kendi satirina baglanir', () => {
  const yol = yeniYol();
  const ra = RA.kur({ yol });
  const t = ra.sablon('tek-claude');
  t.roller[1].kademe = { varsayilan: 'guclu', izinli: ['ucuz'] };
  t.baglantilar[2].saglayici = 'yok-boyle';
  const c = ra.kaydet(t);
  assert.equal(c.tamam, false);
  assert.equal(fs.existsSync(yol), false);
  assert.ok(c.hatalar.some(h => h.rol === 'genel' && /kademe/.test(h.metin)));
  assert.ok(c.hatalar.some(h => h.baglanti === 'd3' && h.rol === 'kolay' && /saglayici/.test(h.metin)));
  // iki yonetici
  const t2 = ra.sablon('tek-claude');
  t2.roller[1].tur = 'yonetici';
  assert.equal(ra.kaydet(t2).tamam, false);
  // Mac-API hep ucretli: ucretsiz zincir verilemez
  const t3 = ra.sablon('tek-claude');
  t3.baglantilar.push({ id: 'api', rol: 'genel', saglayici: 'claude-api', model: 'ucretsiz-zincir', havuz: { ucretli: false } });
  const c3 = ra.kaydet(t3);
  assert.equal(c3.tamam, false);
  assert.ok(c3.hatalar.some(h => h.baglanti === 'api'));
  t3.baglantilar.at(-1).model = null;
  assert.equal(ra.kaydet(t3).tamam, true);
  assert.equal(roller.yukle({ yol }).ayar.baglantilar.at(-1).havuz.ucretli, true);
  assert.ok(roller.ucretliIsciler(roller.yukle({ yol }).ayar).includes('api'));
});

test('bozuk dosya: gomulu duzen salt okunur, dosya hatasi gosterilir; kaldir yedege tasir', () => {
  const yol = yeniYol();
  fs.mkdirSync(path.dirname(yol), { recursive: true });
  fs.writeFileSync(yol, '{"surum": 1, "roller": 5}');
  const ra = RA.kur({ yol });
  const d = ra.durum();
  assert.equal(d.kaynak, 'gomulu');
  assert.equal(d.saltOkunur, true);
  assert.ok(d.hatalar.length > 0);
  const k = ra.kaldir();
  assert.equal(k.tamam, true);
  assert.equal(fs.existsSync(yol), false);
  assert.ok(fs.existsSync(k.yedek));
  assert.equal(ra.durum().dosyaVar, false);
});

test('roller-mantik: rol ekle/sil, dolduran ekle/sirala/cikar, guc, ozet', async () => {
  const M = await mantik();
  const ra = RA.kur({ yol: yeniYol() });
  const t = ra.sablon('claude-ucretsiz');
  assert.equal(M.kimlikUret('Ses ve Görüntü İşi'), 'ses-ve-goruntu-isi');
  assert.equal(M.kimlikUret('Genel', ['genel']), 'genel-2');
  const r = M.rolEkle(t, 'Çeviri');
  assert.equal(r.id, 'ceviri');
  assert.deepEqual(r.yasak_paketleri, ['silme', 'guvenlik']);
  assert.deepEqual(M.rolOzeti(t, 'ceviri'), []);
  const a = M.doldurenEkle(t, 'ceviri', { saglayici: 'claude', model: 'haiku', hesap_etiketi: 'Claude hesabı 1' });
  const b = M.doldurenEkle(t, 'ceviri', { saglayici: 'opencode', model: 'ucretsiz-zincir' });
  assert.equal(a.cihaz, 'bu');
  assert.deepEqual(M.rolOzeti(t, 'ceviri'), ['claude haiku', 'opencode ucretsiz-zincir']);
  assert.equal(M.doldurenTasi(t, b.id, -1), true);
  assert.deepEqual(M.dolduranlar(t, 'ceviri').map(x => x.id), [b.id, a.id]);
  assert.equal(M.doldurenTasi(t, b.id, -1), false);
  assert.equal(M.ucretsizOnceAyarla(t, 'ceviri', true), true);
  assert.equal(M.kademeAyarla(t, 'ceviri', 'ucuz'), true);
  assert.equal(M.kademeIzinDegistir(t, 'ceviri', 'ucuz'), false); // varsayilan kapatilamaz
  assert.equal(M.kademeIzinDegistir(t, 'ceviri', 'guclu'), true);
  assert.deepEqual(t.roller.at(-1).kademe, { varsayilan: 'ucuz', izinli: ['ucuz', 'normal'] });
  assert.equal(M.bildirimAyarla(t, 'ceviri', 'kapali'), true);
  assert.equal(M.kademeModeliAyarla(t, 'guclu', 'fable'), true);
  assert.equal(ra.kaydet(t).tamam, true);
  assert.equal(M.doldurenSil(t, b.id), true);
  assert.equal(M.dolduranlar(t, 'ceviri')[0].sira, 1);
  assert.equal(M.rolSil(t, 'yonetici'), false);
  assert.equal(M.rolSil(t, 'ceviri'), true);
  assert.ok(!t.baglantilar.some(x => x.rol === 'ceviri'));
  assert.equal(M.ucretliMi({ saglayici: 'claude-api' }), true);
  const h = M.hatalariDagit([{ rol: 'genel', metin: 'x' }, { metin: 'y' }]);
  assert.deepEqual(h, { rol: { genel: ['x'] }, genel: ['y'] });
});

test('onyukle ve ana: roller kanallari tanimli', () => {
  const onyukle = fs.readFileSync(path.join(__dirname, '..', 'ana', 'onyukle.js'), 'utf8');
  const ana = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  for (const k of ['roller-durum', 'roller-sablon', 'roller-kaydet', 'roller-kaldir']) {
    assert.ok(onyukle.includes(`cagir('${k}'`), k);
    assert.ok(ana.includes(`h('${k}'`), k);
  }
  assert.ok(!/relaunch|restart|yenidenBaslat/.test(fs.readFileSync(path.join(__dirname, '..', 'ana', 'roller-ayar.js'), 'utf8')));
});
