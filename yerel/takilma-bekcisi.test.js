'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const bekci = require('./takilma-bekcisi');

const SIMDI = Date.parse('2026-03-01T12:00:00.000Z');
const dk = n => n * 60 * 1000;
const iso = ms => new Date(ms).toISOString();
const dizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'takilma-bekcisi-'));
const sinirlar = { 'Mac-2': 1, 'Mac-CX': 1, 'Mac-OC': 1, 'Mac-OC2': 1, 'Mac-GM': { gemini: 1, diger: 1 } };
const karar = (hesap, ek = {}) => ({ hesap, vites: 'normal', eszamanli: 1, model: 'normal', ...ek });
const cevir = (a, v) => `${a} ${JSON.stringify(v || {})}`;

test('5 dakikayı geçen bekleyen iş kapalı işçiden açık ve kapasiteli işçiye taşınır', async () => {
  const d = dizin();
  havuz.ekle(d, { baslik: 'taşı', metin: 'metin', kime: 'Mac-2' }, iso(SIMDI - dk(6)));
  const gunlukler = [], bildirimler = [];
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    ayar: { havuz_kapali_isciler: ['Mac-2'] },
    kararlar: [karar('Mac-GM', { kapsam: 'Gemini Models' })], isciSinirlari: sinirlar, cevir,
    gunluk: (...p) => gunlukler.push(p.join(' ')), bildir: (b, m) => bildirimler.push([b, m]) });

  assert.equal(r.length, 1);
  assert.equal(r[0].tur, 'tasi');
  assert.equal(r[0].isci, 'Mac-GM');
  assert.equal(havuz.listele(d)[0].kime, 'Mac-GM');
  assert.equal(gunlukler.length, 1);
  assert.equal(bildirimler.length, 0, 'başarılı taşıma bildirim üretmez');
});

test('atanan işçi doluysa bekleyen iş açık ve kapasiteli işçiye taşınır', async () => {
  const d = dizin();
  havuz.ekle(d, { baslik: 'dolu', metin: 'metin', kime: 'Mac-2' }, iso(SIMDI - dk(6)));
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    kararlar: [karar('Mac-2'), karar('Mac-GM', { kapsam: 'Gemini Models' })],
    isciSinirlari: sinirlar, calisanOturumlar: [{ isci: 'Mac-2', durum: 'basladi' }], cevir,
    gunluk: () => {}, bildir: () => {} });

  assert.equal(r.length, 1);
  assert.equal(r[0].tur, 'tasi');
  assert.equal(r[0].isci, 'Mac-GM');
  assert.equal(havuz.listele(d)[0].kime, 'Mac-GM');
});

test('kademe uyumsuzsa bekleyen iş işçinin kabul ettiği kademeye çevrilir', async () => {
  const d = dizin();
  havuz.ekle(d, { baslik: 'oc', metin: 'metin', kime: 'Mac-OC', kademe: 'normal' }, iso(SIMDI - dk(6)));
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    ayar: { opencode_kademeler: ['ucuz'] }, kararlar: [karar('Mac-OC')], isciSinirlari: sinirlar, cevir,
    gunluk: () => {}, bildir: () => {} });

  assert.equal(r.length, 1);
  assert.equal(r[0].tur, 'kademe');
  assert.equal(r[0].yeniKademe, 'ucuz');
  assert.equal(havuz.listele(d)[0].kademe, 'ucuz');
});

test('gönderildi ama 5 dakikada başlamayan iş durdurulur, sunucuda kapatılır ve yeniden kuyruğa alınır', async () => {
  const d = dizin();
  const k = havuz.ekle(d, { baslik: 'başlamadı', metin: 'metin', kime: 'Mac-CX' }, iso(SIMDI - dk(10)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-1', isci: 'Mac-CX', gonderilme: iso(SIMDI - dk(6)) });
  const durdurulan = [], sunucu = [], bildirimler = [];
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    kararlar: [karar('Mac-CX')], isciSinirlari: sinirlar, cevir,
    gorevDurumlari: new Map([['g-1', { id: 'g-1', durum: 'bekliyor', guncel: SIMDI - dk(1) }]]),
    gorevDurdur: id => durdurulan.push(id), sunucuGuncelle: async (...a) => sunucu.push(a),
    gunluk: () => {}, bildir: (...a) => bildirimler.push(a) });

  assert.deepEqual(durdurulan, ['g-1']);
  assert.equal(sunucu[0][0], 'g-1');
  assert.equal(sunucu[0][1], 'reddedildi');
  const kayit = havuz.listele(d)[0];
  assert.equal(kayit.durum, 'bekliyor');
  assert.equal(kayit.gorevId, null);
  assert.equal(kayit.bekciDeneme, 1);
  assert.equal(kayit.tekrarKuyruk, SIMDI);
  assert.equal(r[0].tur, 'yeniden');
  assert.equal(bildirimler.length, 1);
});

test('15 dakikadır ilerlemeyen süren iş durdurulur ve yeniden kuyruğa alınır', async () => {
  const d = dizin();
  const k = havuz.ekle(d, { baslik: 'ilerlemiyor', metin: 'metin', kime: 'Mac-2' }, iso(SIMDI - dk(70)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-2', isci: 'Mac-2', gonderilme: iso(SIMDI - dk(60)), takilma: { durum: 'yoklandi', yoklama: SIMDI - dk(2) } });
  const durdurulan = [], sunucu = [];
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    kararlar: [karar('Mac-2')], isciSinirlari: sinirlar, cevir,
    gorevDurumlari: new Map([['g-2', { id: 'g-2', durum: 'basladi', guncel: SIMDI }]]),
    izlenebilir: () => true, calisanGorevIdleri: new Set(['g-2']),
    ilerleme: () => SIMDI - dk(46),
    gorevDurdur: id => durdurulan.push(id), sunucuGuncelle: async (...a) => sunucu.push(a),
    gunluk: () => {}, bildir: () => {} });

  assert.deepEqual(durdurulan, ['g-2']);
  assert.equal(sunucu[0][1], 'reddedildi');
  assert.equal(r[0].tur, 'yeniden');
  assert.equal(r[0].dk, 46);
  assert.equal(havuz.listele(d)[0].bekciDeneme, 1);
});

test('günlük/çıktı dosyası yoksa nabız değil gönderim zamanı ölçülür', async () => {
  const d = dizin();
  const k = havuz.ekle(d, { baslik: 'dosyasız', metin: 'metin', kime: 'Mac-2' }, iso(SIMDI - dk(70)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-4', isci: 'Mac-2', gonderilme: iso(SIMDI - dk(46)), takilma: { durum: 'yoklandi', yoklama: SIMDI - dk(2) } });
  const durdurulan = [];
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    kararlar: [karar('Mac-2')], isciSinirlari: sinirlar, cevir,
    gorevDurumlari: new Map([['g-4', { id: 'g-4', durum: 'basladi', guncel: SIMDI }]]),
    izlenebilir: () => true, calisanGorevIdleri: new Set(['g-4']),
    gorevDurdur: id => durdurulan.push(id), sunucuGuncelle: async () => {},
    gunluk: () => {}, bildir: () => {} });

  assert.deepEqual(durdurulan, ['g-4']);
  assert.equal(r[0].dk, 46);
});

test('eski commit/dosya zamanlı worktree ve yeniden kuyruğa alınan işte ilerleme en az gönderim zamanıdır', async () => {
  const d = dizin(), proje = dizin();
  const eskiDosya = path.join(proje, 'eski.js');
  fs.writeFileSync(eskiDosya, 'x');
  const eskiZaman = SIMDI - dk(154);
  fs.utimesSync(eskiDosya, new Date(eskiZaman), new Date(eskiZaman));
  fs.utimesSync(proje, new Date(eskiZaman), new Date(eskiZaman));

  const k = havuz.ekle(d, { baslik: 'eski wt', metin: 'metin', kime: 'Mac-GM', proje }, iso(SIMDI - dk(10)));
  havuz.isaretle(d, k.id, 'gonderildi', {
    gorevId: 'g-wt', isci: 'Mac-GM',
    gonderilme: iso(SIMDI - dk(1)), tekrarKuyruk: SIMDI - dk(2),
  });
  const kayit = havuz.listele(d)[0];
  assert.equal(bekci.ilerlemeZamani(kayit, { dizin: d }), SIMDI - dk(1));
  // Taban zamanı 15 dk içindeyken simdi verildiğinde proje ağacı taranmadan taban döner;
  // dist/.wrangler gibi derleme klasörlerindeki yeni dosyalar ise taramada yok sayılır.
  const distDizin = path.join(proje, 'dist');
  fs.mkdirSync(distDizin, { recursive: true });
  fs.writeFileSync(path.join(distDizin, 'paket.js'), 'x');
  fs.utimesSync(proje, new Date(eskiZaman), new Date(eskiZaman));
  assert.equal(bekci.ilerlemeZamani({ ...kayit, gonderilme: iso(SIMDI - dk(20)), tekrarKuyruk: 0 }, { dizin: d, simdi: SIMDI }), SIMDI - dk(20));

  // Yeniden kuyruğa alınıp tekrar gönderilen işte eski gönderim kalsa bile tekrarKuyruk taban olur.
  assert.equal(bekci.ilerlemeZamani({ ...kayit, gonderilme: iso(SIMDI - dk(40)), tekrarKuyruk: SIMDI - dk(3) }, { dizin: d }), SIMDI - dk(3));

  const durdurulan = [];
  const r = await bekci.tur({ dizin: d, kayitlar: [kayit], simdi: SIMDI,
    kararlar: [karar('Mac-GM', { kapsam: 'Gemini Models' })], isciSinirlari: sinirlar, cevir,
    gorevDurumlari: new Map([['g-wt', { id: 'g-wt', durum: 'basladi', guncel: SIMDI }]]),
    gorevDurdur: id => durdurulan.push(id), sunucuGuncelle: async () => {},
    gunluk: () => {}, bildir: () => {} });
  assert.deepEqual(r, []);
  assert.deepEqual(durdurulan, []);
});

test('iki denemeden sonra iş yeniden kuyruğa alınmaz, yalnız bildirilir', async () => {
  const d = dizin();
  const k = havuz.ekle(d, { baslik: 'son deneme', metin: 'metin', kime: 'Mac-CX' }, iso(SIMDI - dk(20)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-3', isci: 'Mac-CX', gonderilme: iso(SIMDI - dk(6)), bekciDeneme: 2 });
  const bildirimler = [];
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    kararlar: [karar('Mac-CX')], isciSinirlari: sinirlar, cevir,
    gorevDurumlari: new Map([['g-3', { id: 'g-3', durum: 'bekliyor', guncel: SIMDI }]]),
    gorevDurdur: () => true, sunucuGuncelle: async () => {},
    gunluk: () => {}, bildir: (...a) => bildirimler.push(a) });

  assert.equal(r[0].tur, 'son');
  assert.equal(havuz.listele(d)[0].durum, 'hata');
  assert.equal(havuz.listele(d)[0].bekciDeneme, 2);
  assert.equal(bildirimler.length, 1);
});

test('uygun açık işçi yoksa bekleyen işe dokunulmaz, neden günlüğe yazılır', async () => {
  const d = dizin();
  havuz.ekle(d, { baslik: 'bekle', metin: 'metin', kime: 'Mac-OC' }, iso(SIMDI - dk(6)));
  const gunlukler = [], bildirimler = [];
  const r = await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI,
    ayar: { havuz_kapali_isciler: ['Mac-OC', 'Mac-OC2'] },
    kararlar: [karar('Mac-OC'), karar('Mac-OC2')], isciSinirlari: sinirlar, cevir,
    gunluk: (...p) => gunlukler.push(p.join(' ')), bildir: (...a) => bildirimler.push(a) });

  assert.deepEqual(r, []);
  assert.equal(havuz.listele(d)[0].kime, 'Mac-OC');
  assert.equal(gunlukler.length, 1);
  assert.equal(bildirimler.length, 1, 'uygun işçi yok: bir kez bildirilir');
  await bekci.tur({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI + dk(1),
    ayar: { havuz_kapali_isciler: ['Mac-OC', 'Mac-OC2'] },
    kararlar: [karar('Mac-OC'), karar('Mac-OC2')], isciSinirlari: sinirlar, cevir,
    gunluk: () => {}, bildir: (...a) => bildirimler.push(a) });
  assert.equal(bildirimler.length, 1, 'ikinci turda yinelenmez');
});
