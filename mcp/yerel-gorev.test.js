// Mac içi görevler sunucusuz: yerel gönderim, yerel iptal, sunucu kapalıyken çalışma, Windows'a giden görev sunucudan gider,
// telefon özeti yalnız durum değişince yazılır. node --test mcp/yerel-gorev.test.js  — gerçek sunucuya hiçbir şey gitmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-gorev-'));
process.env.KOPRU_YEREL_GOREV_DIZIN = path.join(tmp, 'yg');
const yerel = require('./yerel-gorev');
const ayna = require('./yerel-ayna');
const { Istemci } = require('./istemci');

const sunucuCagrilari = [];
let sunucuAcik = true, durumYaniti = { simdi: Date.now(), otomatik: true, cihazlar: [{ ad: 'Mac' }, { ad: 'Mac-2' }, { ad: 'Win' }], gorevler: [], dosyalar: [] };
globalThis.fetch = async (url, o = {}) => {
  const yol = String(url).replace('http://sunucu.test', '');
  sunucuCagrilari.push(`${o.method || 'GET'} ${yol.split('?')[0]}`);
  if (!sunucuAcik) throw new TypeError('fetch failed');
  const govde = yol.startsWith('/durum') ? durumYaniti : { ok: true, durum: JSON.parse(o.body || '{}').durum };
  return new Response(JSON.stringify(govde), { status: 200 });
};

const istemci = cihaz => { const d = path.join(tmp, cihaz); fs.mkdirSync(d, { recursive: true }); return new Istemci({ sunucu: 'http://sunucu.test', anahtar: 'k', cihaz }, d); };
const bekle = () => new Promise(r => setTimeout(r, 30));
const temizSayac = () => { sunucuCagrilari.length = 0; };

test.before(() => yerel.yuvalarYaz(['Mac', 'Mac-2', 'Mac-GM']));

test('Mac içi gönderim yerelde kalır, sunucuya gitmez; Windows\'a giden sunucudan gider', async () => {
  temizSayac();
  const mac = istemci('Mac');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Deneme', metin: 'yerel iş' });
  assert.match(id, /^y-[0-9a-f]{16}$/);
  assert.equal(yerel.getir(id).durum, 'bekliyor');
  await bekle();
  assert.deepEqual(sunucuCagrilari, ['POST /gorev-yerel'], 'yalnız telefon özeti yazılır, /gorev yok');
  temizSayac();
  const uzak = await mac.gorevGonder({ kime: 'Win', baslik: 'Uzak', metin: 'windows işi' }).catch(() => null);
  assert.ok(sunucuCagrilari.includes('POST /gorev'), 'başka makineye giden görev sunucudan geçer');
  assert.equal(yerel.yerelMi('Mac', 'Win'), false);
  assert.ok(!uzak || !yerel.yerelKimlik(uzak.id));
});

test('alıcı görevi yerelde yürütür, gönderen yerelde iptal eder; yetkisiz cihaz reddedilir', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'İptal', metin: 'x' });
  await assert.rejects(() => mac.gorevGuncelle(id, 'basladi'), /403/);
  await mac2.gorevGuncelle(id, 'basladi');
  await assert.rejects(() => mac2.gorevGuncelle(id, 'basladi'), /409/);
  await mac2.gorevNabiz(id, 'Çalışıyor · 3 adım', 'oturum-1');
  assert.equal(yerel.getir(id).rapor, 'Çalışıyor · 3 adım');
  await assert.rejects(() => mac2.gorevGuncelle(id, 'iptal'), /403/);
  await mac.gorevGuncelle(id, 'iptal');
  assert.equal((await mac2.gorev(id)).durum, 'iptal');
  await bekle();
});

test('telefon özeti yalnız durum değişince yazılır; nabız ve model yazılmaz', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Özet', metin: 'x' });
  await bekle(); temizSayac();
  await mac2.gorevGuncelle(id, 'basladi'); await bekle();
  assert.deepEqual(sunucuCagrilari, ['POST /gorev-yerel']);
  temizSayac();
  for (let i = 0; i < 5; i++) await mac2.gorevNabiz(id, `adım ${i}`);
  await mac2.gorevModeli(id, 'sonnet');
  await mac2.gorevGuncelle(id, 'basladi', 'devam').catch(() => {});
  await bekle();
  assert.deepEqual(sunucuCagrilari, [], 'nabız ve model sunucuya hiç gitmez');
  await mac2.gorevGuncelle(id, 'bitti', 'tamam'); await bekle();
  assert.deepEqual(sunucuCagrilari, ['POST /gorev-yerel']);
});

test('sunucu kapalıyken gönderim, durum, başlatma ve bitirme yerelde çalışır; açılınca özet boşalır', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  await mac.durum(0); // önbellek dolsun (sunucu açık)
  sunucuAcik = false; temizSayac();
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Çevrimdışı', metin: 'sunucu yok' });
  const d = await mac2.durum(0);
  assert.equal(d.cevrimdisi, true);
  const g = d.gorevler.find(x => x.id === id);
  assert.equal(g.durum, 'bekliyor');
  assert.equal(g.ayna, undefined, 'ayna alanı dışarı verilmez');
  assert.equal(d.otomatik, true, 'otomatik ayarı önbellekten');
  await mac2.gorevGuncelle(id, 'basladi'); await mac2.gorevGuncelle(id, 'bitti', 'sunucusuz bitti'); await bekle();
  assert.equal(yerel.getir(id).durum, 'bitti');
  assert.ok(yerel.aynaBekleyenler('Mac-2').some(k => k.id === id), 'özet bekliyor');
  sunucuAcik = true; temizSayac();
  assert.ok(await ayna.bosalt(mac2) >= 1);
  assert.equal(yerel.getir(id).ayna.bekleyen, false);
  assert.ok(sunucuCagrilari.every(c => c === 'POST /gorev-yerel'));
});

test('yerelModu sunucuya gitmez; telefon iptali sunucu satırından yerele uygulanır', async () => {
  const mac = istemci('Mac'), mac2 = istemci('Mac-2');
  const { id } = await mac.gorevGonder({ kime: 'Mac-2', baslik: 'Telefon iptali', metin: 'x' });
  await bekle(); temizSayac();
  mac2.yerelModu = true;
  const hizli = await mac2.durum(0);
  assert.deepEqual(sunucuCagrilari, [], 'hızlı yerel tur sunucuya gitmez');
  assert.ok(hizli.gorevler.some(g => g.id === id));
  mac2.yerelModu = false;
  durumYaniti = { ...durumYaniti, simdi: Date.now(), gorevler: [{ id, durum: 'iptal', guncel: Date.now() }] };
  const d = await mac2.durum(0);
  assert.equal(yerel.getir(id).durum, 'iptal');
  assert.equal(d.gorevler.filter(g => g.id === id).length, 1, 'sunucu satırı ve yerel kayıt tek görev olarak görünür');
  assert.equal(d.gorevler.find(g => g.id === id).durum, 'iptal');
});

test('yuva kaydı yoksa yerel yol kapalı (eski davranış); temizlik bitmiş eski görevleri siler', () => {
  assert.equal(yerel.yerelMi('Mac', 'Yok'), false);
  const k = yerel.olustur({ kimden: 'Mac', kime: 'Mac-2', baslik: 'Eski', metin: 'x' }, Date.now() - 9 * 86400000);
  const eski = { ...yerel.getir(k.id), durum: 'bitti', guncel: Date.now() - 9 * 86400000, ayna: { ...yerel.getir(k.id).ayna, bekleyen: false } };
  fs.writeFileSync(path.join(yerel.kok(), 'g', `${k.id}.json`), JSON.stringify(eski));
  assert.ok(yerel.temizle() >= 1);
  assert.equal(yerel.getir(k.id), null);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
