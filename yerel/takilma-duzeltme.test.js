'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// takilma-algila inceleme düzeltmeleri: izlenemeyen iş durdurulmaz, gizli işçi taşıma hedefi olmaz,
// planla salt önizleme, çevrimdışı yerel tur, varsayılan gizli liste.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const bekci = require('./takilma-bekcisi');
const yerel = require('./takilma-yerel');
const { gizliListe, kayitGizliMi } = require('./gizli-isci');

const SIMDI = Date.parse('2026-10-25T12:00:00.000Z');
const dk = n => n * 60 * 1000;
const iso = ms => new Date(ms).toISOString();
const dizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'takilma-duzeltme-'));
const sinirlar = { 'Mac-2': 1, 'Mac-CX': 1, 'Mac-OC': 1, 'Mac-OC2': 1, 'Mac-OR': 1, 'Mac-GM': 1 };
const karar = hesap => ({ hesap, vites: 'normal', eszamanli: 1, model: 'normal' });
const cevir = (a, v) => `${a} ${JSON.stringify(v || {})}`;
function gonderilmis(d, isci, gorevId, gonderilmeDk) {
  const k = havuz.ekle(d, { baslik: 't', metin: 'm', kime: isci }, iso(SIMDI - dk(90)));
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId, isci, gonderilme: iso(SIMDI - dk(gonderilmeDk)) });
  return k.id;
}
const ortak = (d, ek) => ({ dizin: d, kayitlar: havuz.listele(d), simdi: SIMDI, kararlar: [karar('Mac-OC'), karar('Mac-2')], isciSinirlari: sinirlar, cevir,
  gunluk: () => {}, bildir: () => {}, sunucuGuncelle: async () => {}, ilerleme: () => SIMDI - dk(1), ...ek });

test('a1) yerel tur: Mac-2 işi izlenemiyorsa (Bridg3 / VS Code) sunucu bilgisi yokken "başlamadı" sayılmaz, durdurulmaz', async () => {
  const d = dizin(); gonderilmis(d, 'Mac-2', 'g-a1', 6);
  const durdurulan = [];
  const r = await bekci.tur(ortak(d, { yalnizYerel: true, yerelIsci: () => true, izlenebilir: () => false, gorevDurdur: id => durdurulan.push(id) }));
  assert.deepEqual(r, []);
  assert.deepEqual(durdurulan, []);
  assert.equal(havuz.listele(d)[0].durum, 'gonderildi');
});

test('a2) tam tur: sunucuda "basladi" ama süreç listesinde olmayan izlenemeyen iş "süreç ölü" sayılmaz; izlenebilirse sayılır', async () => {
  const gd = new Map([['g-a2', { id: 'g-a2', durum: 'basladi' }]]);
  const d = dizin(); gonderilmis(d, 'Mac-2', 'g-a2', 12);
  const durdurulan = [];
  let r = await bekci.tur(ortak(d, { gorevDurumlari: gd, yerelIsci: () => true, izlenebilir: () => false, gorevDurdur: id => durdurulan.push(id) }));
  assert.deepEqual(r, []);
  assert.deepEqual(durdurulan, []);
  const d2 = dizin(); gonderilmis(d2, 'Mac-2', 'g-a2', 12);
  r = await bekci.tur(ortak(d2, { gorevDurumlari: gd, yerelIsci: () => true, izlenebilir: () => true, gorevDurdur: id => durdurulan.push(id) }));
  assert.equal(r[0].kod, 'surec_olu');
  assert.deepEqual(durdurulan, ['g-a2']);
});

test('a3) izlenebilirMi: terminal gorev_yeri, Gemini CLI arka yuva, Codex, OpenCode evet; Bridg3/VS Code ve eski tür hayır', () => {
  const ayarlar = [
    { cihaz: 'Mac-2', gorev_yeri: 'terminal' }, { cihaz: 'Win-2', gorev_yeri: 'masaustu' },
    { cihaz: 'Mac-GM', tur: 'gemini' }, { cihaz: 'Mac-GC', tur: 'eski' },
    { cihaz: 'Mac-CX', tur: 'codex' }, { cihaz: 'Mac-OC', tur: 'opencode' },
  ];
  const e = ad => yerel.izlenebilirMi({ isci: ad, yuva: ad }, ayarlar);
  assert.deepEqual(['Mac-2', 'Win-2', 'Mac-GM', 'Mac-GC', 'Mac-CX', 'Mac-OC', 'Yok'].map(e), [true, false, true, false, true, true, false]);
});

test('c) taşıma hedefi gizli işçi olamaz: tek aday Mac-CX gizliyse iş Mac-CX\'e taşınmaz; gizli açılınca taşınır', async () => {
  const kararlar = [karar('Mac-OC'), karar('Mac-CX')];
  const gd = new Map([['g-c', { id: 'g-c', durum: 'bekliyor' }]]);
  const d = dizin(); gonderilmis(d, 'Mac-OC', 'g-c', 6);
  let r = await bekci.tur(ortak(d, { kararlar, gorevDurumlari: gd, ayar: {} }));
  assert.notEqual(r[0].tur, 'tasindi');
  assert.ok(!(havuz.listele(d)[0].haric || []).includes('Mac-CX'));
  assert.notEqual(havuz.listele(d)[0].kime, 'Mac-CX');
  const d2 = dizin(); gonderilmis(d2, 'Mac-OC', 'g-c', 6);
  r = await bekci.tur(ortak(d2, { kararlar, gorevDurumlari: gd, ayar: { gizli_isciler: [] } }));
  assert.deepEqual([r[0].tur, r[0].isci], ['tasindi', 'Mac-CX']);
  assert.ok(bekci.tasimaHedefi({ id: 'x', isci: 'Mac-OC', proje: null }, { kararlar, ayar: { gizli_isciler: [] }, kapali: new Set(), gizli: new Set(), dolu: {}, worktree: new Set(), oturumlar: [], isciSinirlari: sinirlar }, []).isci === 'Mac-CX');
});

test('g) varsayılan gizli liste Mac-CX ve Mac-OC2; ayar [] verilirse hepsi geri gelir', () => {
  assert.deepEqual(gizliListe({}), ['Mac-CX', 'Mac-OC2']);
  assert.deepEqual(gizliListe({ gizli_isciler: [] }), []);
});

test('f) gizli işçiye kime verilmiş bekleyen kayıt özetlerde görünür kalır; gizli işçinin kendi (dağıtılmış) kaydı gizlenir', () => {
  const gizli = ['Mac-CX'];
  assert.equal(kayitGizliMi({ kime: 'Mac-CX', durum: 'bekliyor' }, gizli), false);
  assert.equal(kayitGizliMi({ kime: 'Mac-CX', isci: 'Mac-CX', durum: 'gonderildi' }, gizli), true);
  assert.equal(kayitGizliMi({ kime: 'Mac-CX', durum: 'bitti' }, gizli), true);
  assert.equal(kayitGizliMi({ kime: 'Mac-2', durum: 'bekliyor' }, gizli), false);
});

// kopru.js ve servis.js yükleme sırasında servis/CLI başlatır; bu iki düzeltme kaynak düzeyinde doğrulanır.
test('b) planla salt önizleme: eşitleme (havuz.gorevSonucu) yalnız dagit\'te; havuz ekle gizli işçiyi açık hatayla reddeder', () => {
  const k = fs.readFileSync(path.join(__dirname, 'kopru.js'), 'utf8');
  assert.match(k, /if \(alt === 'dagit'\) havuz\.gorevSonucu\(kok, g\.id/);
  assert.match(k, /gizliListe\(anaAyar\(\)\)\.includes\(opts\.kime\)\) throw new Error\(km\('makine\.havuz\.isci_gizli'/);
});

test('d) servis: sunucuya ulaşılamayan turda da takilmaYerelTuru çağrılır', () => {
  const s = fs.readFileSync(path.join(__dirname, 'servis.js'), 'utf8');
  assert.match(s, /sonHata = e\.message;[\s\S]{0,300}takilmaYerelTuru\(dizin, ayar\)/);
});
