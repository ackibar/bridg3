'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// takilma-algila ikinci denetim düzeltmeleri: yerel turda "başlamadı" yok, yeniden başlayan serviste yaşayan Codex süreci,
// koşullu işaretleme (bitti geri dönmez), izlenemeyen işte "ilerleme yok" yalnız uyarı, pid'siz girdi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const bekci = require('./takilma-bekcisi');
const yerel = require('./takilma-yerel');

const SIMDI = Date.parse('2026-10-25T12:00:00.000Z');
const dk = n => n * 60 * 1000;
const iso = ms => new Date(ms).toISOString();
const dizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'takilma-guvence-'));
const sinirlar = { 'Mac-2': 1, 'Mac-CX': 1, 'Mac-OC': 1, 'Mac-OC2': 1, 'Mac-OR': 1, 'Mac-GM': 1 };
const karar = hesap => ({ hesap, vites: 'normal', eszamanli: 1, model: 'normal' });
const cevir = (a, v) => `${a} ${JSON.stringify(v || {})}`;
function gonderilmis(d, isci, gorevId, gonderilmeDk, ek = {}) {
  const k = havuz.ekle(d, { baslik: 't', metin: 'm', kime: isci }, iso(SIMDI - dk(90)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId, isci, gonderilme: iso(SIMDI - dk(gonderilmeDk)), ...ek });
  return k.id;
}
const kayit = (d, id) => havuz.listele(d).find(x => x.id === id);
const ortak = (d, ek) => ({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI, kararlar: [karar('Mac-OC'), karar('Mac-OC2'), karar('Mac-2')],
  isciSinirlari: sinirlar, ayar: { gizli_isciler: [] }, cevir, gunluk: () => {}, bildir: () => {}, sunucuGuncelle: async () => {}, ...ek });

test('1) yerel tur: raporunu kendisi yazıp çıkan (süreç listesinde olmayan) izlenebilir iş "başlamadı" sayılıp taşınmaz', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-1', 8);
  const durdurulan = [], sunucu = [];
  const r = await bekci.tur(ortak(d, { yalnizYerel: true, yerelIsci: () => true, izlenebilir: () => true,
    gorevDurdur: x => durdurulan.push(x), sunucuGuncelle: async (...a) => sunucu.push(a) }));
  assert.deepEqual(r, []);
  assert.deepEqual(durdurulan, []);
  assert.deepEqual(sunucu, []);
  assert.equal(kayit(d, id).durum, 'gonderildi');
  // Tam turda (sunucu bilgisi var, görev başlamamış) karar yine verilir.
  const r2 = await bekci.tur(ortak(d, { izlenebilir: () => true, gorevDurumlari: new Map([['g-1', { id: 'g-1', durum: 'bekliyor' }]]) }));
  assert.equal(r2[0].kod, 'baslamadi');
  // Tam turda görev bitti ise yalnız eşitlenir.
  const d3 = dizin(), id3 = gonderilmis(d3, 'Mac-OC', 'g-3', 8);
  const r3 = await bekci.tur(ortak(d3, { izlenebilir: () => true, gorevDurumlari: new Map([['g-3', { id: 'g-3', durum: 'bitti', rapor: 'tamam' }]]) }));
  assert.equal(r3[0].tur, 'esitle');
  assert.equal(kayit(d3, id3).durum, 'bitti');
});

test('1) servis: görev zaten bitti ise (iş raporunu kendisi yazdı) gorevBildirici havuz kaydını bitti işaretler', () => {
  const s = fs.readFileSync(path.join(__dirname, 'servis.js'), 'utf8');
  assert.match(s, /else if \(guncel\?\.durum === 'bitti'\) \{[\s\S]{0,300}havuzKaydiIsaretle\(g\.id, 'bitti', guncel\.rapor/);
});

test('2) dosyadakiCalisanlar: codex/ kayıtlarındaki yaşayan pid çalışıyor sayılır, ölü pid sayılmaz; eski klasörler okunmaz', () => {
  const d = dizin();
  fs.mkdirSync(path.join(d, 'codex'));
  fs.mkdirSync(path.join(d, 'eski'));
  fs.writeFileSync(path.join(d, 'codex', 'cx1.json'), JSON.stringify({ gorev: 'cx1', pid: 11, zaman: SIMDI - dk(30) }));
  fs.writeFileSync(path.join(d, 'codex', 'cx2.json'), JSON.stringify({ gorev: 'cx2', pid: 12, zaman: SIMDI - dk(30) }));
  fs.writeFileSync(path.join(d, 'eski', 'ag1.json'), JSON.stringify({ gorev: 'ag1', pid: 21, zaman: SIMDI - dk(30) }));
  fs.writeFileSync(path.join(d, 'codex', 'bozuk.json'), '{');
  fs.writeFileSync(path.join(d, 'codex', 'cx1.son.txt'), 'son');
  const kume = yerel.dosyadakiCalisanlar([d], pid => pid === 11 || pid === 21, SIMDI);
  assert.deepEqual([...kume].sort(), ['cx1']);
});

test('2) servis yeniden başladıktan sonra hâlâ yaşayan Codex süreci "süreç ölü" sayılmaz', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-CX', 'g-cx', 30);
  fs.mkdirSync(path.join(d, 'codex'));
  fs.writeFileSync(path.join(d, 'codex', 'g-cx.json'), JSON.stringify({ gorev: 'g-cx', pid: 4242, zaman: SIMDI - dk(30) }));
  const calisan = yerel.dosyadakiCalisanlar([d], pid => pid === 4242, SIMDI);
  const r = await bekci.tur(ortak(d, { izlenebilir: () => true, calisanGorevIdleri: calisan, ilerleme: () => SIMDI - dk(1),
    gorevDurumlari: new Map([['g-cx', { id: 'g-cx', durum: 'basladi' }]]) }));
  assert.deepEqual(r, []);
  assert.equal(kayit(d, id).durum, 'gonderildi');
});

test('küçük) pid\'siz girdi yalnız yeni ise çalışıyor sayılır', () => {
  const d = dizin();
  fs.writeFileSync(path.join(d, 'opencode-calisan.json'), JSON.stringify([
    { id: 'yeni', pid: null, baslangic: SIMDI - dk(1) }, { id: 'eski', pid: null, baslangic: SIMDI - dk(30) }, { id: 'zamansiz' },
  ]));
  assert.deepEqual([...yerel.dosyadakiCalisanlar([d], () => true, SIMDI)], ['yeni']);
});

test('3) gonderildiyseIsaretle: kayıt bitti ya da başka göreve geçtiyse yazmaz', () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-3a', 10);
  assert.ok(havuz.gonderildiyseIsaretle(d, id, 'g-3a', 'gonderildi', { takilma: { durum: 'yoklandi' } }));
  havuz.gorevSonucu(d, 'g-3a', 'bitti', 'tamam');
  assert.equal(havuz.gonderildiyseIsaretle(d, id, 'g-3a', 'gonderildi', { takilma: null }), null);
  assert.equal(kayit(d, id).durum, 'bitti');
  const id2 = gonderilmis(d, 'Mac-OC', 'g-3b', 10);
  assert.equal(havuz.gonderildiyseIsaretle(d, id2, 'baska', 'gonderildi', { takilma: null }), null);
});

test('3) bekçi bayat liste ile bitti kaydı gonderildi\'ye geri döndürmez (yoklama ve temizleme yazımı)', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-3c', 40);
  const liste = havuz.listele(d); // bekçinin okuduğu (bayat) görüntü
  havuz.gorevSonucu(d, 'g-3c', 'bitti', 'tamam'); // arada iş kendi raporunu yazıp bitti
  const izle = { izlenebilir: () => true, calisanGorevIdleri: new Set(['g-3c']), gorevDurumlari: new Map([['g-3c', { id: 'g-3c', durum: 'basladi' }]]) };
  await bekci.tur(ortak(d, { ...izle, kayitlar: liste, ilerleme: () => SIMDI - dk(20) }));
  assert.equal(kayit(d, id).durum, 'bitti', 'yoklama yazımı bitti kaydı ezmez');
  const bayat = liste.map(x => ({ ...x, takilma: { durum: 'yoklandi', yoklama: SIMDI } }));
  await bekci.tur(ortak(d, { ...izle, kayitlar: bayat, ilerleme: () => SIMDI }));
  assert.equal(kayit(d, id).durum, 'bitti', 'temizleme yazımı bitti kaydı ezmez');
});

test('3) durdurma sırasında bitti olan iş hata/bekliyor\'a çevrilmez', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-3d', 40, { takilma: { durum: 'yoklandi', yoklama: SIMDI - dk(2) } });
  const r = await bekci.tur(ortak(d, { izlenebilir: () => true, calisanGorevIdleri: new Set(['g-3d']), ilerleme: () => SIMDI - dk(20),
    gorevDurumlari: new Map([['g-3d', { id: 'g-3d', durum: 'basladi' }]]),
    sunucuGuncelle: async () => { havuz.gorevSonucu(d, 'g-3d', 'bitti', 'tamam'); } }));
  assert.deepEqual(r, []);
  assert.equal(kayit(d, id).durum, 'bitti');
});

test('4) izlenemeyen iş (Bridg3 masaüstü): ilerleme yoksa durdurulmaz, taşınmaz; bir kez uyarılır ve işaretlenir', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-2', 'g-4', 60, { takilma: { durum: 'yoklandi', yoklama: SIMDI - dk(5) } });
  const durdurulan = [], sunucu = [], bildirim = [];
  const ek = { izlenebilir: () => false, ilerleme: () => SIMDI - dk(40), gorevDurumlari: new Map([['g-4', { id: 'g-4', durum: 'basladi' }]]),
    gorevDurdur: x => durdurulan.push(x), sunucuGuncelle: async (...a) => sunucu.push(a), bildir: (...a) => bildirim.push(a) };
  const r = await bekci.tur(ortak(d, ek));
  assert.equal(r.length, 1);
  assert.equal(r[0].tur, 'uyari');
  assert.deepEqual(durdurulan, []);
  assert.deepEqual(sunucu, []);
  assert.equal(bildirim.length, 1);
  assert.match(bildirim[0][1], /makine\.bekci\.izlenemiyor/);
  assert.equal(kayit(d, id).durum, 'gonderildi');
  assert.equal(kayit(d, id).takilma.durum, 'uyari');
  // Sonraki turlarda yeniden uyarı ya da taşıma yok.
  const r2 = await bekci.tur(ortak(d, { ...ek, simdi: SIMDI + dk(10) }));
  assert.deepEqual(r2, []);
  assert.equal(bildirim.length, 1);
  assert.equal(kayit(d, id).durum, 'gonderildi');
  // İlerleme gelince uyarı kaydı temizlenir.
  await bekci.tur(ortak(d, { ...ek, ilerleme: () => SIMDI }));
  assert.equal(kayit(d, id).takilma, null);
});
