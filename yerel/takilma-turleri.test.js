'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// Takılma türleri (sahte saat): başlamadı, ilerleme yok (yokla sonra taşı), görev tarafı bitmiş, süreç ölmüş + geçici sebepte yeniden dağıtım.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const bekci = require('./takilma-bekcisi');
const yerel = require('./takilma-yerel');
const { planla } = require('./dagitici');

const SIMDI = Date.parse('2026-10-25T12:00:00.000Z');
const dk = n => n * 60 * 1000;
const iso = ms => new Date(ms).toISOString();
const dizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'takilma-turleri-'));
const sinirlar = { 'Mac-2': 1, 'Mac-CX': 1, 'Mac-OC': 1, 'Mac-OC2': 1, 'Mac-OR': 1, 'Mac-GM': 1 };
const karar = hesap => ({ hesap, vites: 'normal', eszamanli: 1, model: 'normal' });
const cevir = (a, v) => `${a} ${JSON.stringify(v || {})}`;
const kararlar = ['Mac-OC', 'Mac-OC2', 'Mac-2', 'Mac-CX'].map(karar);
function gonderilmis(d, isci, gorevId, gonderilmeDk, ek = {}) {
  const k = havuz.ekle(d, { baslik: 't', metin: 'm', kime: isci }, iso(SIMDI - dk(90)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId, isci, gonderilme: iso(SIMDI - dk(gonderilmeDk)), ...ek });
  return k.id;
}
const kayit = (d, id) => havuz.listele(d).find(x => x.id === id);
const ortak = (d, ek) => ({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI, kararlar, isciSinirlari: sinirlar, cevir,
  gunluk: () => {}, bildir: () => {}, gorevDurdur: () => true, sunucuGuncelle: async () => {}, ...ek });

test('a) 5 dk içinde başlamayan iş başka işçiye taşınır, bildirim yok', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-a', 6);
  const bildirim = [], sunucu = [];
  const r = await bekci.tur(ortak(d, { gorevDurumlari: new Map([['g-a', { id: 'g-a', durum: 'bekliyor' }]]),
    bildir: (...a) => bildirim.push(a), sunucuGuncelle: async (...a) => sunucu.push(a) }));
  assert.equal(r[0].tur, 'tasindi');
  assert.equal(r[0].kod, 'baslamadi');
  const k = kayit(d, id);
  assert.deepEqual(k.haric, ['Mac-OC']);
  assert.equal(k.takilma.durum, 'takildi');
  assert.equal(k.takilma.eski, 'Mac-OC');
  assert.match(sunucu[0][2], /makine\.bekci\.sunucu_hata/);
  assert.equal(bildirim.length, 0);
  // aynı işçiye tekrar dağıtılmaz
  const plan = planla(havuz.listele(d), kararlar, [], sinirlar, {});
  assert.equal(plan.length, 1);
  assert.notEqual(plan[0].isci, 'Mac-OC');
});

test('a) 5 dk dolmadıysa dokunulmaz', async () => {
  const d = dizin(); gonderilmis(d, 'Mac-OC', 'g-a2', 4);
  assert.deepEqual(await bekci.tur(ortak(d, { gorevDurumlari: new Map([['g-a2', { id: 'g-a2', durum: 'bekliyor' }]]) })), []);
});

test('b) ilerleme yok: önce bir kez yoklanır, bir dakika sonra taşınır; eşik ayardan gelir', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-b', 40);
  const gd = new Map([['g-b', { id: 'g-b', durum: 'basladi' }]]);
  const durdurulan = [];
  const ilerleme = () => SIMDI - dk(20);
  const izle = { izlenebilir: () => true, calisanGorevIdleri: new Set(['g-b']) };
  let r = await bekci.tur(ortak(d, { ...izle, gorevDurumlari: gd, ilerleme, gorevDurdur: x => durdurulan.push(x) }));
  assert.deepEqual(r, []);
  assert.equal(kayit(d, id).takilma.durum, 'yoklandi');
  assert.equal(kayit(d, id).durum, 'gonderildi');
  assert.deepEqual(durdurulan, []);
  r = await bekci.tur(ortak(d, { ...izle, gorevDurumlari: gd, ilerleme, simdi: SIMDI + dk(1), gorevDurdur: x => durdurulan.push(x) }));
  assert.equal(r[0].tur, 'tasindi');
  assert.equal(r[0].kod, 'ilerleme');
  assert.deepEqual(durdurulan, ['g-b']);
  assert.equal(kayit(d, id).takilma.durum, 'takildi');
  // eşik ayarla büyütülürse 20 dk ilerlemesizlik takılma sayılmaz
  const d2 = dizin(); gonderilmis(d2, 'Mac-OC', 'g-b2', 40);
  assert.deepEqual(await bekci.tur(ortak(d2, { ayar: { takilma_ilerleme_dk: 30 }, gorevDurumlari: new Map([['g-b2', { id: 'g-b2', durum: 'basladi' }]]), ilerleme })), []);
});

test('b) yoklamadan sonra ilerleme gelirse yoklama kaydı temizlenir', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-b3', 40, { takilma: { durum: 'yoklandi', yoklama: SIMDI - dk(2) } });
  const r = await bekci.tur(ortak(d, { gorevDurumlari: new Map([['g-b3', { id: 'g-b3', durum: 'basladi' }]]), ilerleme: () => SIMDI - dk(1) }));
  assert.deepEqual(r, []);
  assert.equal(kayit(d, id).takilma, null);
  assert.equal(kayit(d, id).durum, 'gonderildi');
});

test('c) görev bitmiş/reddedilmiş/iptal: havuz kaydı eşitlenir, kalıcı ret yeniden dağıtılmaz', async () => {
  for (const [durum, beklenen] of [['bitti', 'bitti'], ['reddedildi', 'hata'], ['iptal', 'iptal']]) {
    const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-c', 3);
    const r = await bekci.tur(ortak(d, { gorevDurumlari: new Map([['g-c', { id: 'g-c', durum, sonuc: 'yanlış istem, anlaşılmadı' }]]) }));
    assert.equal(r[0].tur, 'esitle');
    assert.equal(kayit(d, id).durum, beklenen);
    assert.equal(kayit(d, id).haric, undefined);
  }
});

test('c) süre sınırı gibi geçici ret bir kez başka işçiye yeniden dağıtılır, ikincisinde dağıtılmaz', () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-t', 25);
  const sebep = 'OpenCode görevi 20 dakikalık süre sınırını aştı; durduruldu.';
  const s = havuz.gorevSonucu(d, 'g-t', 'reddedildi', sebep);
  assert.equal(s.durum, 'bekliyor');
  assert.deepEqual(s.haric, ['Mac-OC']);
  assert.equal(s.tasinma, 1);
  assert.equal(s.takilma.tur, 'gecici');
  assert.match(s.takilma.neden, /süre sınırı/);
  const plan = planla(havuz.listele(d), kararlar, [], sinirlar, {});
  assert.notEqual(plan[0].isci, 'Mac-OC');
  // ikinci işçide de aynı sebep: yeniden dağıtım sınırı doldu
  havuz.isaretle(d, id, 'gonderildi', { gorevId: 'g-t2', isci: 'Mac-OC2' });
  const s2 = havuz.gorevSonucu(d, 'g-t2', 'reddedildi', sebep);
  assert.equal(s2.durum, 'hata');
  assert.equal(s2.takilma.tur, 'kalici');
});

test('c) 429 / kota sebebi geçici sayılır', () => {
  assert.ok(havuz.iscidenKaynaklananMi('HTTP 429 Too Many Requests'));
  assert.ok(havuz.iscidenKaynaklananMi('günlük kota doldu'));
  assert.ok(!havuz.iscidenKaynaklananMi('testler başarısız oldu'));
});

test('d) görev basladi ama yerel işçi süreci yok: taşınır; süreç varsa dokunulmaz', async () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-d', 8);
  const gd = new Map([['g-d', { id: 'g-d', durum: 'basladi' }]]);
  let r = await bekci.tur(ortak(d, { gorevDurumlari: gd, yerelIsci: () => true, ilerleme: () => SIMDI - dk(1) }));
  assert.equal(r[0].kod, 'surec_olu');
  assert.equal(r[0].tur, 'tasindi');
  assert.deepEqual(kayit(d, id).haric, ['Mac-OC']);
  const d2 = dizin(); gonderilmis(d2, 'Mac-OC', 'g-d2', 8);
  r = await bekci.tur(ortak(d2, { gorevDurumlari: new Map([['g-d2', { id: 'g-d2', durum: 'basladi' }]]), yerelIsci: () => true,
    calisanGorevIdleri: new Set(['g-d2']), ilerleme: () => SIMDI - dk(1) }));
  assert.deepEqual(r, []);
});

test('taşınamıyorsa (uygun işçi yok) bir bildirim, kayıt işçisi aynı kalır', async () => {
  const d = dizin(); gonderilmis(d, 'Mac-CX', 'g-n', 6);
  const bildirim = [];
  const r = await bekci.tur(ortak(d, { kararlar: [karar('Mac-CX')], gorevDurumlari: new Map([['g-n', { id: 'g-n', durum: 'bekliyor' }]]),
    bildir: (...a) => bildirim.push(a) }));
  assert.equal(r[0].tur, 'yeniden');
  assert.equal(bildirim.length, 1);
});

test('yerel tur: yalnız yerel işçinin gönderilmiş işine bakar, taşınamıyorsa dokunmaz', async () => {
  const yoklandi = { takilma: { tur: 'ilerleme', durum: 'yoklandi', yoklama: SIMDI - dk(2) } };
  const d = dizin(), yerelId = gonderilmis(d, 'Mac-OC', 'g-y1', 40, yoklandi), uzakId = gonderilmis(d, 'Mac-2', 'g-y2', 40, yoklandi);
  const izle = { izlenebilir: () => true, calisanGorevIdleri: new Set(['g-y1', 'g-y2']), ilerleme: () => SIMDI - dk(20) };
  const r = await bekci.tur(ortak(d, { ...izle, yalnizYerel: true, yerelIsci: k => k.isci === 'Mac-OC' }));
  assert.equal(r.length, 1);
  assert.equal(r[0].id, yerelId);
  assert.equal(r[0].kod, 'ilerleme');
  assert.equal(kayit(d, uzakId).durum, 'gonderildi');
  const d2 = dizin(), id2 = gonderilmis(d2, 'Mac-CX', 'g-y3', 40, yoklandi);
  assert.deepEqual(await bekci.tur(ortak(d2, { ...izle, calisanGorevIdleri: new Set(['g-y3']), kararlar: [karar('Mac-CX')], yalnizYerel: true, yerelIsci: () => true })), []);
  assert.equal(kayit(d2, id2).durum, 'gonderildi');
});

test('yeniden gönderilince görünürlük kaydı yeni işçiyi gösterir', () => {
  const d = dizin(), id = gonderilmis(d, 'Mac-OC', 'g-v', 25);
  havuz.gorevSonucu(d, 'g-v', 'reddedildi', 'süre sınırı aşıldı');
  havuz.isaretle(d, id, 'gonderildi', { gorevId: 'g-v2', isci: 'Mac-OC2' });
  assert.equal(kayit(d, id).takilma.durum, 'tasindi');
  assert.equal(kayit(d, id).takilma.yeni, 'Mac-OC2');
});

test('yerelIsciMi, dosyadakiCalisanlar ve tur kapısı', () => {
  const ayarlar = [{ cihaz: 'Mac-OC', tur: 'opencode' }, { cihaz: 'Mac-2' }];
  assert.ok(yerel.yerelIsciMi({ isci: 'Mac-OC' }, ayarlar));
  assert.ok(!yerel.yerelIsciMi({ isci: 'Mac-OC2', yuva: 'Win-OC' }, ayarlar));
  const d = dizin();
  assert.equal(yerel.dosyadakiCalisanlar([d]).size, 0);
  fs.writeFileSync(path.join(d, 'opencode-calisan.json'), JSON.stringify([{ id: 'a', pid: 1 }, { id: 'b', pid: 2 }]));
  assert.deepEqual([...yerel.dosyadakiCalisanlar([d], pid => pid === 1)], ['a']);
  fs.writeFileSync(path.join(d, 'opencode-calisan.json'), '[]');
  assert.equal(yerel.dosyadakiCalisanlar([d]).size, 0);
  const durum = {};
  assert.ok(yerel.turSirasi(durum, 1e6));
  assert.ok(!yerel.turSirasi(durum, 1e6 + 59000));
  assert.ok(yerel.turSirasi(durum, 1e6 + 60000));
});
