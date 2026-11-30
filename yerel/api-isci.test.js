'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Mac-API işçisi: bütçe sınırı, ay dönümü, eksik maliyet, model güvenliği, ortam, anahtar gizleme, dağıtıcı kapısı, başlatma kapısı.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const apiIsci = require('./api-isci');
const apiHarcama = require('./api-harcama');
const apiBaslat = require('./api-baslat');
const { planla } = require('./dagitici');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'api-isci-'));
const yerel = (y, a, g, s = 12) => new Date(y, a - 1, g, s).getTime();
const olay = (usd, ek = {}) => ({ type: 'result', total_cost_usd: usd, usage: { input_tokens: 100, output_tokens: 50 }, modelUsage: { 'claude-sonnet-5-5': {} }, ...ek });
const yaz = (dizin, usd, simdi, ek) => apiHarcama.ekle(apiHarcama.satirOlustur({ olay: olay(usd, ek), gorevId: 'g1', baslik: 'iş', model: 'x', simdi }), dizin);
const kayit = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'normal', ...ek });
const karar = [{ hesap: 'Mac-2', vites: 'normal', eszamanli: 1, model: 'normal' }];

test('aylık sınır: altında iş alır, sınırda alınmaz, %80 uyarı verir', () => {
  const d = gecici(), simdi = yerel(2026, 5, 10);
  yaz(d, 70, simdi);
  assert.equal(apiHarcama.ozet({}, simdi, d).uyari, false);
  yaz(d, 15, simdi);
  const o = apiHarcama.ozet({}, simdi, d);
  assert.equal(o.uyari, true); assert.equal(o.doldu, false); assert.equal(o.sinir, 100);
  yaz(d, 15, simdi);
  assert.equal(apiHarcama.butceDoldu({}, simdi, d), true);
  assert.equal(apiHarcama.butceDoldu({ api_aylik_sinir_usd: 200 }, simdi, d), false);
});

test('%80 bildirimi ay başına bir kez gelir', () => {
  const d = gecici(), simdi = yerel(2026, 5, 10);
  yaz(d, 85, simdi);
  assert.ok(apiHarcama.esikBildirimiGerekli({}, simdi, d));
  assert.equal(apiHarcama.esikBildirimiGerekli({}, simdi, d), null);
  assert.ok(apiHarcama.esikBildirimiGerekli({}, yerel(2026, 6, 20), d) === null); // yeni ay: harcama yok, bildirim yok
});

test('ay dönümü: sayaç yerel saatle ayın ilk gününde sıfırlanır, eski satırlar dosyada kalır', () => {
  const d = gecici();
  yaz(d, 100, yerel(2026, 5, 31, 23));
  assert.equal(apiHarcama.butceDoldu({}, yerel(2026, 5, 31, 23), d), true);
  assert.equal(apiHarcama.ozet({}, yerel(2026, 6, 1, 0), d).kullanilan, 0);
  assert.equal(apiHarcama.butceDoldu({}, yerel(2026, 6, 1, 0), d), false);
  assert.equal(apiHarcama.oku(d).length, 1);
});

test('total_cost_usd yoksa usd 0 ve tutar_bilinmiyor işaretlenir; token × fiyat uydurulmaz', () => {
  const s = apiHarcama.satirOlustur({ olay: { type: 'result', usage: { input_tokens: 1e6, output_tokens: 1e6 } }, gorevId: 'g9', baslik: 'x', model: 'claude-haiku-5-5', simdi: yerel(2026, 5, 1) });
  assert.equal(s.usd, 0); assert.equal(s.tutar_bilinmiyor, true); assert.equal(s.giris, 1e6); assert.equal(s.cikis, 1e6);
  const d = gecici(); apiHarcama.ekle(s, d);
  const o = apiHarcama.ozet({}, yerel(2026, 5, 2), d);
  assert.equal(o.kullanilan, 0); assert.equal(o.bilinmeyen, 1); assert.equal(o.son[0].bilinmiyor, true);
  assert.equal('tutar_bilinmiyor' in apiHarcama.satirOlustur({ olay: olay(0.5), simdi: 1 }), false);
});

test('satır biçimi: zaman, gorev_id, baslik, model, giris, cikis, usd', () => {
  const s = apiHarcama.satirOlustur({ olay: olay(1.25, { usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 } }), gorevId: 'g-1', baslik: 'Başlık', model: 'm', simdi: yerel(2026, 5, 1) });
  assert.deepEqual(Object.keys(s), ['zaman', 'gorev_id', 'baslik', 'model', 'giris', 'cikis', 'usd']);
  assert.equal(s.giris, 15); assert.equal(s.cikis, 7); assert.equal(s.usd, 1.25); assert.equal(s.model, 'claude-sonnet-5-5');
});

test('model: Opus asla verilmez, ucuz Haiku, gerisi Sonnet', () => {
  assert.equal(apiIsci.modelSec('opus'), apiIsci.MODEL_SONNET);
  assert.equal(apiIsci.modelSec('claude-opus-5-5'), apiIsci.MODEL_SONNET);
  assert.equal(apiIsci.modelSec('haiku'), apiIsci.MODEL_HAIKU);
  assert.equal(apiIsci.modelSec(undefined), apiIsci.MODEL_SONNET);
  assert.equal(apiIsci.modelSec('fable'), apiIsci.MODEL_SONNET);
  assert.equal(apiIsci.kademeModeli('ucuz'), 'haiku'); assert.equal(apiIsci.kademeModeli('guclu'), 'sonnet');
});

test('ortam: anahtar ve ayrı yapılandırma dizini, OAuth ve diğer kimlikler temizlenir', () => {
  const o = apiIsci.ortamKur({ CLAUDE_CODE_OAUTH_TOKEN: 'x', ANTHROPIC_AUTH_TOKEN: 'y', ANTHROPIC_BASE_URL: 'z', CLAUDE_CONFIG_DIR: '/hesap1', PATH: 'p' }, 'sk-ant-test0-ABCDEFGH', '/tmp/.claude-api');
  assert.equal(o.ANTHROPIC_API_KEY, 'sk-ant-test0-ABCDEFGH'); assert.equal(o.CLAUDE_CONFIG_DIR, '/tmp/.claude-api');
  assert.equal(o.CLAUDE_CODE_OAUTH_TOKEN, undefined); assert.equal(o.ANTHROPIC_AUTH_TOKEN, undefined); assert.equal(o.ANTHROPIC_BASE_URL, undefined); assert.equal(o.PATH, 'p');
  assert.equal(path.basename(apiIsci.CONFIG_DIZIN()), '.claude-api');
});

test('anahtar maskelenir ve metinlerden silinir', () => {
  const a = 'sk-ant-test0-ABCDEFGHWXYZ';
  assert.equal(apiIsci.maskele(a), 'sk-ant-…WXYZ'); assert.equal(apiIsci.maskele('kısa'), ''); assert.equal(apiIsci.maskele(null), '');
  const m = apiIsci.anahtariGizle(`401 ${a} ve sk-ant-test-baska-xxxx`, a);
  assert.ok(!m.includes('ABCDEFGH') && !m.includes('1234567890'));
});

test('kapalı varsayılan: dağıtıcı Mac-API\'ye iş vermez; açıkken yalnız --kime ile verir, yedek olmaz', () => {
  const d = gecici(), a = { gizli_isciler: [], api_harcama_dizin: d };
  assert.deepEqual(planla([kayit('a', { kime: 'Mac-API' })], karar, [], {}, a), []);
  const acik = { ...a, api_isci_acik: true };
  const p = planla([kayit('a', { kime: 'Mac-API' }), kayit('b')], [], [], {}, acik);
  assert.deepEqual(p.map(x => [x.isci, x.kayit.id]), [['Mac-API', 'a']]);
  assert.equal(p[0].model, 'sonnet');
  assert.deepEqual(planla([kayit('b')], [], [], {}, acik), []); // kime yoksa asla
  assert.equal(planla([kayit('c', { kime: 'Mac-API', kademe: 'ucuz' })], [], [], {}, acik)[0].model, 'haiku');
});

test('dağıtıcı: bütçe dolunca ve eşzamanlı sınırda iş vermez', () => {
  const d = gecici(), a = { gizli_isciler: [], api_isci_acik: true, api_harcama_dizin: d };
  assert.equal(planla([kayit('a', { kime: 'Mac-API' }), kayit('b', { kime: 'Mac-API' })], [], [], {}, a).length, 1);
  yaz(d, 100, Date.now());
  assert.deepEqual(planla([kayit('a', { kime: 'Mac-API' })], [], [], {}, a), []);
});

test('başlatma kapısı: kapalı, sınır dolu, anahtarsız iş başlamaz; açıkken anahtar yalnız ortama girer', async () => {
  const d = gecici(), olaylar = [], bildir = (durum, ek) => olaylar.push([durum, ek]);
  const baz = { ayar: { tur: 'api' }, k: { id: 'g-1', model: 'opus' }, bildir, harcamaDizin: d, anahtarAl: async () => 'sk-ant-test0-ABCDEFGH' };
  assert.equal(await apiBaslat.hazirla({ ...baz, ana: () => ({}) }), null);
  assert.equal(olaylar[0][0], 'hata');
  assert.equal(await apiBaslat.hazirla({ ...baz, ana: () => ({ api_isci_acik: true }), anahtarAl: async () => null }), null);
  yaz(d, 100, Date.now());
  assert.equal(await apiBaslat.hazirla({ ...baz, ana: () => ({ api_isci_acik: true }) }), null);
  assert.equal(await apiBaslat.hazirla({ ...baz, ana: () => ({ api_isci_acik: true }), k: { ...baz.k, deneme: 1 } }) !== null, true); // yarıda kalan sürdürülür
  const h = await apiBaslat.hazirla({ ...baz, ana: () => ({ api_isci_acik: true, api_aylik_sinir_usd: 1000 }) });
  assert.equal(h.k.modelKimlik, apiIsci.MODEL_SONNET);
  assert.equal(h.ayar.claude_dizin, apiIsci.CONFIG_DIZIN());
  const ortam = h.k.ortamDuzenle({ CLAUDE_CODE_OAUTH_TOKEN: 'x' });
  assert.equal(ortam.ANTHROPIC_API_KEY, 'sk-ant-test0-ABCDEFGH'); assert.equal(ortam.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  h.bildir('hata', { sonuc: 'Geçersiz anahtar sk-ant-test0-ABCDEFGH' });
  assert.ok(!JSON.stringify(olaylar.at(-1)).includes('ABCDEFGH'));
});

test('maliyetKaydet: sonuç olayından satır yazar, olay yoksa yazmaz; eşikte bir bildirim', () => {
  const d = gecici(), bildirimler = [], simdi = yerel(2026, 5, 3);
  const ortak = { ayar: {}, k: { gorev: 'g1', baslik: 'T', model: 'sonnet' }, ana: () => ({}), bildirim: (b, m) => bildirimler.push([b, m]), simdi, harcamaDizin: d };
  assert.equal(apiBaslat.maliyetKaydet({ ...ortak, c: {} }), null);
  assert.equal(apiHarcama.oku(d).length, 0);
  apiBaslat.maliyetKaydet({ ...ortak, c: { sonucOlay: olay(85) } });
  apiBaslat.maliyetKaydet({ ...ortak, c: { sonucOlay: olay(1) } });
  assert.equal(apiHarcama.oku(d).length, 2); assert.equal(bildirimler.length, 1);
});

test('maliyetKaydet: başlık yoksa görev metninin ilk satırı 80 karaktere kırpılır', () => {
  const d = gecici(), simdi = yerel(2026, 5, 3);
  const ortak = { ayar: {}, ana: () => ({}), simdi, harcamaDizin: d, c: { sonucOlay: olay(1) } };
  assert.equal(apiBaslat.maliyetKaydet({ ...ortak, k: { gorev: 'g1', baslik: 'Gerçek', metin: 'x' } }).baslik, 'Gerçek');
  assert.equal(apiBaslat.maliyetKaydet({ ...ortak, k: { gorev: 'g2', metin: `${'a'.repeat(100)}\nikinci` } }).baslik, 'a'.repeat(80));
  assert.equal(apiBaslat.maliyetKaydet({ ...ortak, k: { gorev: 'g3', metin: 'İlk satır\nikinci' } }).baslik, 'İlk satır');
});

test('mcpKaydet: ~/.claude-api kapsamına add-json ile kaydeder, hook/settings yazmaz', async () => {
  const { EventEmitter } = require('node:events');
  const kopru = gecici(), cd = gecici(), cagrilar = [];
  const sahte = (komut, arglar, o) => { cagrilar.push({ komut, arglar, env: o.env }); const e = new EventEmitter(); e.stdout = new EventEmitter(); e.stderr = new EventEmitter(); setImmediate(() => e.emit('close', 0)); return e; };
  const r = await require('./api-mcp').mcpKaydet({ kopruDizini: kopru, claudeDizin: cd, claude: 'claude', node: '/n/node', calistirici: sahte });
  assert.equal(r.kod, 0); assert.ok(fs.existsSync(path.join(kopru, 'mcp', 'mcp.js')));
  assert.deepEqual(cagrilar.map(c => c.arglar.slice(0, 4)), [['mcp', 'remove', '-s', 'user'], ['mcp', 'add-json', '-s', 'user']]);
  assert.ok(cagrilar.every(c => c.env.CLAUDE_CONFIG_DIR === cd));
  const tanim = JSON.parse(cagrilar[1].arglar[5]);
  assert.equal(tanim.env.KOPRU_DIZIN, kopru); assert.equal(tanim.args[0], path.join(kopru, 'mcp', 'mcp.js'));
  assert.deepEqual(fs.readdirSync(cd), []);
});

test('SOKET: ortamdan bağımsız sabit yol (servis ve Bridg3 aynı yeri arar)', () => {
  const yedek = process.env.KOPRU_DIZIN;
  try {
    process.env.KOPRU_DIZIN = '/tmp/test-kopru';
    assert.equal(apiIsci.SOKET(), path.join(os.homedir(), '.cihaz-koprusu', 'api-anahtar.sock'));
  } finally {
    if (yedek === undefined) delete process.env.KOPRU_DIZIN; else process.env.KOPRU_DIZIN = yedek;
  }
});

test('anahtarSunucu: iki sunucu çakışmasında ikinci sunucu mevcut soketi silmez ve kendini kurmaz', async () => {
  const d = gecici();
  const yol = path.join(d, 'anahtar.sock');
  const anahtar1 = 'sk-ant-test0-BIRINCI12345';
  const anahtar2 = 'sk-ant-test0-IKINCI123456';

  const s1 = apiIsci.anahtarSunucu(() => anahtar1, yol);
  await new Promise(r => s1.on('listening', r));

  assert.equal(fs.existsSync(yol), true);
  const ino1 = fs.statSync(yol).ino;

  // İkinci sunucu aynı soketi açmaya çalışır
  const s2 = apiIsci.anahtarSunucu(() => anahtar2, yol);
  await new Promise(r => s2.on('cakisma', r));

  // Mevcut soket silinmemeli, inode aynı kalmalı
  assert.equal(fs.existsSync(yol), true);
  assert.equal(fs.statSync(yol).ino, ino1);

  // s2 kapatıldığında s1\'in soketi silinmemeli
  await new Promise(r => s2.close(r));
  assert.equal(fs.existsSync(yol), true);
  assert.equal(fs.statSync(yol).ino, ino1);

  // s1 hala yanıt veriyor olmalı
  const alinan = await apiIsci.anahtarIste(yol);
  assert.equal(alinan, anahtar1);

  // s1 kapanınca soket silinmeli
  await new Promise(r => s1.close(r));
  assert.equal(fs.existsSync(yol), false);
});

test('anahtarSunucu: kapanışta başkasının soketini silmez', async () => {
  const d = gecici();
  const yol = path.join(d, 'anahtar.sock');
  const s1 = apiIsci.anahtarSunucu(() => 'sk-ant-test0-TEST12345678', yol);
  await new Promise(r => s1.on('listening', r));

  // s1\'in soketini silip yerine başka bir dosya koyalım
  fs.unlinkSync(yol);
  fs.writeFileSync(yol, 'baskasina ait dosya');
  const yeniIno = fs.statSync(yol).ino;

  // s1 kapatıldığında bu yabancı dosya silinmemeli
  await new Promise(r => s1.close(r));
  assert.equal(fs.existsSync(yol), true);
  assert.equal(fs.statSync(yol).ino, yeniIno);
  fs.unlinkSync(yol);
});
