// Mac içi görevler, inceleme düzeltmeleri: sıra yarışı, telefon reddi, zehirli kayıt, süreçler arası yazma kilidi, seyrek nabız,
// ek hazırlığı, gönderen alanı. node --test mcp/yerel-gorev-inceleme.test.js — gerçek sunucuya hiçbir şey gitmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-inceleme-'));
process.env.KOPRU_YEREL_GOREV_DIZIN = path.join(tmp, 'yg');
const yerel = require('./yerel-gorev');
const ayna = require('./yerel-ayna');
const { Istemci } = require('./istemci');

const gonderilen = []; // POST /gorev-yerel gövdeleri
let ozetYaniti = () => ({ durum: 200, govde: { ok: true } }), durumYaniti = { simdi: Date.now(), otomatik: true, cihazlar: [], gorevler: [], dosyalar: [] };
globalThis.fetch = async (url, o = {}) => {
  const yol = String(url).replace('http://sunucu.test', '');
  if (yol.startsWith('/durum')) return new Response(JSON.stringify(durumYaniti), { status: 200 });
  const govde = JSON.parse(o.body || '{}');
  gonderilen.push(govde);
  const y = await ozetYaniti(govde);
  return new Response(JSON.stringify(y.govde), { status: y.durum });
};
const istemci = cihaz => { const d = path.join(tmp, cihaz); fs.mkdirSync(d, { recursive: true }); return new Istemci({ sunucu: 'http://sunucu.test', anahtar: 'k', cihaz }, d); };
const bekle = (ms = 40) => new Promise(r => setTimeout(r, ms));

test.before(() => yerel.yuvalarYaz(['Mac', 'Mac-2']));

test('4. başladı POST\'u uçuştayken bitti gelirse bitti yine gönderilir', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Yarış', metin: 'x' });
  await bekle();
  let ac; const kapi = new Promise(r => { ac = r; });
  ozetYaniti = async g => { if (g.durum === 'basladi') await kapi; return { durum: 200, govde: { ok: true } }; };
  gonderilen.length = 0;
  await mac2.gorevGuncelle(id, 'basladi'); await bekle();
  await mac2.gorevGuncelle(id, 'bitti', 'tamam'); await bekle();
  ac(); await bekle(80);
  ozetYaniti = () => ({ durum: 200, govde: { ok: true } });
  assert.deepEqual(gonderilen.filter(g => g.id === id).map(g => g.durum), ['basladi', 'bitti']);
  assert.equal(yerel.getir(id).ayna.bekleyen, false);
  assert.equal(yerel.getir(id).ayna.durum, 'bitti');
});

test('4. aynaIsaretle kaydın durumu yazılan durumdan farklıysa bekleyeni silmez', () => {
  const k = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'İşaret', metin: 'x' });
  yerel.guncelle(k.id, 'Mac-2', 'basladi'); yerel.guncelle(k.id, 'Mac-2', 'bitti', 'r');
  yerel.aynaIsaretle(k.id, 'basladi', false);
  assert.equal(yerel.getir(k.id).ayna.bekleyen, true);
  yerel.aynaIsaretle(k.id, 'bitti', false);
  assert.equal(yerel.getir(k.id).ayna.bekleyen, false);
});

test('5. sunucu satırı reddedildi ise yerele uygulanır, başlamış görev yerinde kalır', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Ret', metin: 'x' }); await bekle();
  durumYaniti = { ...durumYaniti, simdi: Date.now(), gorevler: [{ id, durum: 'reddedildi', guncel: Date.now() }] };
  await mac2.durum(0);
  assert.equal(yerel.getir(id).durum, 'reddedildi');
  durumYaniti = { ...durumYaniti, gorevler: [] };
});

test('5. telefon imzalı onayı (ekip_imza, olusma) yerel kayda iner', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'İmza', metin: 'x' }); await bekle();
  assert.equal(yerel.getir(id).ekip_imza, null);
  const imza = 'a'.repeat(64);
  durumYaniti = { ...durumYaniti, simdi: Date.now(), gorevler: [{ id, durum: 'bekliyor', ekip_imza: imza, olusma: 12345, guncel: Date.now() }] };
  await mac2.durum(0);
  assert.equal(yerel.getir(id).ekip_imza, imza);
  assert.equal(yerel.getir(id).olusma, 12345);
  durumYaniti = { ...durumYaniti, gorevler: [] };
});

test('7. sunucu 4xx dönerse kayıt bırakılır, tekrar POST edilmez, günlüğe yazılır, temizle siler', async () => {
  const mac = istemci('Mac');
  const log = []; ayna.gunlukAyarla((...p) => log.push(p.join(' ')));
  ozetYaniti = () => ({ durum: 400, govde: { hata: 'özet geçersiz' } });
  gonderilen.length = 0;
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Zehir', metin: 'x' }); await bekle();
  assert.equal(gonderilen.length, 1);
  assert.ok(yerel.getir(id).ayna.hata, 'hata işareti kayıtta');
  assert.ok(log.some(s => s.includes(id)));
  await ayna.bosalt(mac); await ayna.bosalt(mac);
  assert.equal(gonderilen.length, 1, 'tekrar POST yok');
  assert.ok(!yerel.aynaBekleyenler('Mac').some(k => k.id === id));
  ozetYaniti = () => ({ durum: 200, govde: { ok: true } });
  const eski = Date.now() - 31 * 86400000;
  fs.writeFileSync(path.join(yerel.kok(), 'g', `${id}.json`), JSON.stringify({ ...yerel.getir(id), guncel: eski }));
  assert.ok(yerel.temizle() >= 1);
  assert.equal(yerel.getir(id), null);
});

test('7. yazıyor bilgisi dosyada: ikinci süreç aynı kaydı tutamaz, süre dolunca tutar', () => {
  const k = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Kilit', metin: 'x' });
  assert.equal(yerel.aynaTut(k.id), true);
  assert.equal(yerel.aynaTut(k.id), false);
  assert.equal(yerel.aynaTut(k.id, Date.now() + 60000), true, '30 sn sonra sahipsiz sayılır');
});

test('6. nabız yalnız yeni oturumda ya da 9 dakikada bir özet bekletir; özet oturumu taşır', () => {
  const k = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Nabız', metin: 'x' });
  const t0 = Date.now();
  yerel.guncelle(k.id, 'Mac-2', 'basladi', null, t0); yerel.aynaIsaretle(k.id, 'basladi', false);
  yerel.nabiz(k.id, 'Mac-2', 'adım 1', null, t0 + 1000);
  assert.equal(yerel.getir(k.id).ayna.bekleyen, false, 'sık nabız yazdırmaz');
  yerel.nabiz(k.id, 'Mac-2', 'adım 2', 'oturum-9', t0 + 2000);
  assert.equal(yerel.getir(k.id).ayna.bekleyen, true, 'yeni oturum bir kez yazılır');
  assert.equal(ayna.ozet(yerel.getir(k.id)).oturum, 'oturum-9');
  yerel.aynaIsaretle(k.id, 'basladi', false);
  yerel.nabiz(k.id, 'Mac-2', 'adım 3', 'oturum-9', t0 + 5 * 60000);
  assert.equal(yerel.getir(k.id).ayna.bekleyen, false);
  yerel.nabiz(k.id, 'Mac-2', 'adım 4', 'oturum-9', t0 + 11 * 60000);
  assert.equal(yerel.getir(k.id).ayna.bekleyen, true, '10 dakikaya yakın bir kez');
});

test('3. özet gönderen alanını taşır', () => {
  const k = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Gönderen', metin: 'x' });
  assert.equal(ayna.ozet(k).gonderen, 'Mac');
});

test('8. ekli görev ekler hazır olana dek başlamaz; hazır olunca ya da süre aşımında başlar', () => {
  const k = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Ekli', metin: 'x', ekBekle: 2 });
  const t = Date.now();
  assert.equal(yerel.ekHazirMi(yerel.getir(k.id), 0, t), false);
  yerel.ekHazir(k.id);
  assert.equal(yerel.ekHazirMi(yerel.getir(k.id), 1, t), false, 'indirilen ek sayısı yetmiyor');
  assert.equal(yerel.ekHazirMi(yerel.getir(k.id), 2, t), true);
  assert.equal(yerel.ekHazirMi(yerel.getir(k.id), 0, t + 3 * 60000), true, 'indirme takılırsa süre aşımı');
  const b = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Ekli2', metin: 'x', ekBekle: 1 });
  assert.equal(yerel.ekHazirMi(yerel.getir(b.id), 0, t + 11 * 60000), true, 'gönderen çökerse 10 dk sonra bırakılır');
  const duz = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Eksiz', metin: 'x' });
  assert.equal(yerel.ekHazirMi(yerel.getir(duz.id), 0, t), true);
});

test('8. gorevGonder ekBekle ile yerel kayıt açar; gorevEkHazir bayrağı kaldırır', async () => {
  const mac = istemci('Mac');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Ek', metin: 'x', ekBekle: 1 });
  assert.equal(yerel.ekHazirMi(yerel.getir(id), 0, Date.now()), false);
  await mac.gorevEkHazir(id);
  assert.equal(yerel.ekHazirMi(yerel.getir(id), 1, Date.now()), true);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
