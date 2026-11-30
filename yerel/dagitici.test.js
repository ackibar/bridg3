'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { planla: planlaOrj, isciAdi } = require('./dagitici');
// Bu testler dağıtıcı kurallarını sınar; Codex gizleme ayarı yerel/gizli-isci.test.js'te (burada gizli işçi yok).
const planla = (h, k, a, s, ayar) => planlaOrj(h, k, a, s, { gizli_isciler: [], ...ayar });
const { tur } = require('./havuz-tur');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const sinirlar = { 'Mac-2': require('./servis-sinirlari').claude, 'Mac-CX': require('./codex').AZAMI_ESZAMANLI,
  'Mac-GM': require('./gm-baslat').AZAMI_ESZAMANLI };

const kararlar = [
  { hesap: 'Mac', vites: 'yuksek', eszamanli: 3, model: 'guclu' },
  { hesap: 'Mac-2', vites: 'normal', eszamanli: 1, model: 'normal' },
  { hesap: 'Mac-CX', vites: 'yuksek', eszamanli: 3, model: 'guclu' },
  { hesap: 'Mac-GM', kapsam: 'Gemini Models', vites: 'normal', eszamanli: 2, model: 'normal' },
  { hesap: 'Mac-GM', kapsam: 'Claude and GPT models', vites: 'dur', eszamanli: 0, model: 'ucuz' },
];
const rec = (id, extra = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'normal', ...extra });

test('boş yuva doldurur, çalışan oturumu çıkarır, dur ve yönetici hesabını atlar', () => {
  const p = planla([rec('a'), rec('b'), rec('c')], kararlar, [{ isci: 'Mac-2', durum: 'basladi' }]);
  assert.deepEqual(p.map(x => x.isci), ['Mac-CX', 'Mac-CX', 'Mac-CX']);
});
test('sabit kime, öncelik ve eklenme sırasını uygular', () => {
  const p = planla([rec('old', { eklenme: '2026-01-01' }), rec('high', { kime: 'Mac-CX', oncelik: 2 }), rec('fixed', { kime: 'Mac-2', oncelik: 3 })], kararlar, []);
  assert.deepEqual(p.map(x => x.kayit.id), ['fixed', 'high', 'old']);
  assert.equal(p[0].isci, 'Mac-2');
});
test('kapalı işçi ne atanmış ne otomatik iş alır; atanmış kayıt beklemeye uygun kalır', () => {
  const isler = [rec('sabit', { kime: 'Mac-2' }), rec('otomatik')];
  const p = planla(isler, kararlar, [], {}, { havuz_kapali_isciler: ['Mac-2'] });
  assert.ok(!p.some(x => x.isci === 'Mac-2'));
  assert.equal(isler[0].durum, 'bekliyor');
  assert.deepEqual(planla([isler[0]], kararlar, [], {}, { havuz_kapali_isciler: ['Mac-2'] }), []);
});
test('modeli temkinli seçer ve Gemini vites kapsamını ayırır', () => {
  const p = planla([rec('cheap', { kademe: 'ucuz' }), rec('gemini', { kime: 'Mac-GM', kademe: 'normal' })], kararlar, []);
  assert.equal(p[0].isci, 'Mac-2'); assert.equal(p[0].model, 'haiku');
  assert.equal(p[1].isci, 'Mac-GM'); assert.equal(p[1].model, undefined); // Gemini CLI varsayılanı
  const guclu = planla([rec('g', { kime: 'Mac-GM', kademe: 'guclu' })], kararlar.map(x => x.hesap === 'Mac-GM' ? { ...x, vites: 'yuksek', model: 'guclu', eszamanli: 3 } : x), []);
  assert.equal(guclu[0].isci, 'Mac-GM'); assert.equal(guclu[0].model, undefined, 'Mac-GM\'e Claude takma adı gitmez (Gemini CLI)');
});
test('Gemini CLI yuvası (tur gemini) Mac-GM işçisidir; Mac-GC işçisi yok', () => {
  assert.equal(isciAdi({ tur: 'gemini', cihaz: 'Mac-GM' }), 'Mac-GM');
  assert.equal(isciAdi({ tur: 'gemini', cihaz: 'Win-GM' }), 'Mac-GM');
  assert.equal(isciAdi({ tur: 'bilinmeyen', cihaz: 'Mac-GC' }), null);
  assert.ok(!require('./dagitici').IS.includes('Mac-GC'));
});
test('Codex model alanı göndermez', () => {
  const p = planla([rec('cx', { kime: 'Mac-CX', kademe: 'guclu' })], kararlar, []);
  assert.equal(p[0].model, undefined);
});
test('servis çocuk sınırı vites sınırını aşmaz ve aynı aktif görev sayımı kullanılır', () => {
  const aktif = [{ isci: 'Mac-2', durum: 'basladi' }, { isci: 'Mac-2', durum: 'suruyor' }];
  assert.deepEqual(planla([rec('x', { kime: 'Mac-2' })], kararlar.map(x => x.hesap === 'Mac-2' ? { ...x, eszamanli: 3 } : x), aktif, { 'Mac-2': 1 }), []);
  assert.deepEqual(planla([rec('x', { kime: 'Mac-2' })], kararlar, aktif, { 'Mac-2': 3 }), []);
});
test('Gemini sınırı servisin gerçek işçi sınırından alınır ve etkin görevler kadar kapasite düşer', () => {
  const gemini = Array.from({ length: 3 }, (_, i) => rec(`g${i}`, { kime: 'Mac-GM' }));
  const aktif = [{ isci: 'Mac-GM', durum: 'basladi' }];
  assert.deepEqual(planla(gemini, kararlar, aktif, sinirlar).map(x => x.kayit.id), ['g0']);
});
test('otomatik kapalıyken tur görev göndermiyor', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-tur-'));
  havuz.ekle(d, { baslik: 'x', metin: 'y' }); let n = 0;
  assert.deepEqual(await tur({ ayar: { havuz_otomatik: false }, dizin: d, kararlar, gonder: async () => { n++; } }), []);
  assert.equal(n, 0); assert.equal(havuz.listele(d)[0].durum, 'bekliyor');
});
test('geçici eşzamanlı ret kaydı bekliyor yapıp denemeyi artırır; beşten sonra göndermez', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-gecici-ret-'));
  const kayit = havuz.ekle(d, { baslik: 'x', metin: 'y', kime: 'Mac-GM' });
  const opts = { ayar: { havuz_otomatik: true }, dizin: d,
    kararlar: [{ hesap: 'Mac-GM', kapsam: 'Gemini Models', vites: 'normal', eszamanli: 2 }],
    durum: async () => ({}), gonder: async () => { throw new Error('Çalıştırılamadı: Gemini işçisinde aynı anda en çok 2 görev çalışır; sonra yeniden gönder.'); } };
  for (let n = 1; n <= 5; n++) {
    await tur(opts);
    const simdiki = havuz.listele(d)[0];
    assert.equal(simdiki.durum, 'bekliyor');
    assert.equal(simdiki.deneme, n);
  }
  let gonderim = 0;
  await tur({ ...opts, gonder: async () => { gonderim++; } });
  assert.equal(gonderim, 0);
  assert.equal(havuz.listele(d).find(x => x.id === kayit.id).durum, 'bekliyor');
});
test('işçi sonradan geçici ret verirse havuz görev bağını temizleyip bekliyor durumuna döner', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-sonuc-ret-'));
  const kayit = havuz.ekle(d, { baslik: 'x', metin: 'y' });
  havuz.isaretle(d, kayit.id, 'gonderildi', { gorevId: 'g-1', isci: 'Mac-GM' });
  const sonuc = havuz.gorevSonucu(d, 'g-1', 'reddedildi', 'Çalıştırılamadı: Gemini işçisinde aynı anda en çok 2 görev çalışır; sonra yeniden gönder.');
  assert.equal(sonuc.durum, 'bekliyor');
  assert.equal(sonuc.deneme, 1);
  assert.equal(sonuc.gorevId, null);
});
test('Mac-OC varsayılan olarak yalnız ucuz kademe ve eşzamanlı 2 alır, ayarla daraltılıp genişletilebilir', () => {
  const ocKarar = [{ hesap: 'Mac-OC', vites: 'yuksek', eszamanli: 3, model: 'guclu' }];
  // Normal veya güçlü kademe işi varsayılan olarak Mac-OC'ye gitmez.
  assert.deepEqual(planla([rec('n', { kademe: 'normal' }), rec('g', { kademe: 'guclu' })], ocKarar, []), []);
  // Ucuz kademe işi Mac-OC'ye gider, eşzamanlı 2 ile sınırlanır ve model alanı göndermez (zinciri kendisi seçer).
  const ucuzlar = [rec('u1', { kademe: 'ucuz' }), rec('u2', { kademe: 'ucuz' }), rec('u3', { kademe: 'ucuz' })];
  const p1 = planla(ucuzlar, ocKarar, []);
  assert.equal(p1.length, 2);
  assert.deepEqual(p1.map(x => [x.isci, x.kayit.id, x.model]), [['Mac-OC', 'u1', undefined], ['Mac-OC', 'u2', undefined]]);

  // Ayar ile eşzamanlı sınır 1'e düşürülebilir, kademe genişletilebilir.
  const pDar = planla(ucuzlar, ocKarar, [], {}, { opencode_eszamanli: 1 });
  assert.equal(pDar.length, 1);
  assert.equal(pDar[0].kayit.id, 'u1');

  const p2 = planla(
    [rec('n1', { kademe: 'normal' }), rec('u1', { kademe: 'ucuz' })],
    ocKarar,
    [],
    {},
    { opencode_kademeler: ['ucuz', 'normal'], opencode_eszamanli: 2 }
  );
  assert.equal(p2.length, 2);
  assert.deepEqual(p2.map(x => x.isci), ['Mac-OC', 'Mac-OC']);
});

