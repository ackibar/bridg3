'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// Dağıtıcı/havuz sınır testleri: kapalı işçi, OpenCode kademesi, eşzamanlılık,
// öncelik, kirli worktree ve bilinmeyen işçi adı. Üretim kodu değiştirilmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const dagitici = { ...require('./dagitici') };
// Bu testler dağıtıcı kurallarını sınar; Codex gizleme ayarı yerel/gizli-isci.test.js'te (burada gizli işçi yok).
const planlaOrj = dagitici.planla;
dagitici.planla = (h, k, a, s, ayar) => planlaOrj(h, k, a, s, { gizli_isciler: [], ...ayar });
const havuz = require('./havuz');
const havuzTur = require('./havuz-tur');
const kolay = require('./havuz-kolay');

const KARARLAR = [
  { hesap: 'Mac-2', vites: 'normal', eszamanli: 1, model: 'normal' },
  { hesap: 'Mac-CX', vites: 'yuksek', eszamanli: 2, model: 'guclu' },
  { hesap: 'Mac-GM', kapsam: 'Gemini Models', vites: 'normal', eszamanli: 2, model: 'normal' },
  { hesap: 'Mac-OC', vites: 'yuksek', eszamanli: 5, model: 'guclu' },
  { hesap: 'Mac-OC2', vites: 'yuksek', eszamanli: 5, model: 'guclu' },
];

const rec = (id, ek = {}) => ({
  id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01',
  durum: 'bekliyor', kademe: 'normal', ...ek,
});

const gecici = onek => fs.mkdtempSync(path.join(os.tmpdir(), onek));

function repo() {
  const home = gecici('dagitici-sinir-repo-');
  const depo = path.join(home, 'proje');
  fs.mkdirSync(depo);
  const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git(['init', '-b', 'main'], depo);
  git(['config', 'user.name', 'Test'], depo);
  git(['config', 'user.email', 'test@example.invalid'], depo);
  fs.writeFileSync(path.join(depo, 'a.txt'), 'base\n');
  git(['add', '.'], depo);
  git(['commit', '-m', 'base'], depo);
  return { home, depo, git };
}

test('kapalı işçiye hiç görev gitmez; --kime kapalı işçi ise görev bekler (reddedilmez)', async () => {
  // Doğrudan planlayıcı: kime kapalı işçiyi gösterse bile başka işçiye kaymaz.
  assert.deepEqual(
    dagitici.planla([rec('kapali', { kime: 'Mac-2' })], KARARLAR, [], {}, { havuz_kapali_isciler: ['Mac-2'] }),
    [],
  );
  // Karma planda yalnız açık işçiye iş verilir; kapalının kaydı yerinde kalır.
  const karisik = dagitici.planla(
    [rec('a', { kime: 'Mac-2' }), rec('b', { kime: 'Mac-CX' })],
    KARARLAR, [], {}, { havuz_kapali_isciler: ['Mac-2'] },
  );
  assert.deepEqual(karisik.map(x => x.isci), ['Mac-CX']);

  // Havuz turu: kapalı işçiye --kime verilmiş kayıt gönderilmez; mevcut davranış
  // reddetmek değil, bekletmektir (deneme sayacı da artmaz).
  const d = gecici('dagitici-sinir-kapali-');
  havuz.ekle(d, { baslik: 'kapalı işçi işi', metin: 'metin', kime: 'Mac-2' });
  let gonderim = 0;
  const sonuc = await havuzTur.tur({
    ayar: { havuz_otomatik: true, havuz_kapali_isciler: ['Mac-2'] },
    dizin: d,
    kararlar: KARARLAR,
    durum: async () => ({}),
    gonder: async () => { gonderim++; return { id: `g-${gonderim}` }; },
  });
  assert.deepEqual(sonuc, []);
  assert.equal(gonderim, 0);
  const kayit = havuz.listele(d)[0];
  assert.equal(kayit.durum, 'bekliyor');
  assert.equal(kayit.deneme, undefined);
});

test('Mac-OC ve Mac-OC2 varsayılan olarak yalnız ucuz kademe alır', () => {
  for (const isci of ['Mac-OC', 'Mac-OC2']) {
    // Normal, güçlü ve kademesi belirtilmemiş (normal sayılan) işler verilmez.
    assert.deepEqual(dagitici.planla([
      rec('normal', { kime: isci, kademe: 'normal' }),
      rec('guclu', { kime: isci, kademe: 'guclu' }),
      rec('belirsiz', { kime: isci, kademe: undefined }),
    ], KARARLAR, [], {}, {}), [], `${isci}: ucuz dışı kademe verilmemeli`);
  }

  // Ucuz iş iki işçiye de gider; model alanı gönderilmez (zinciri işçi seçer).
  for (const isci of ['Mac-OC', 'Mac-OC2']) {
    const p = dagitici.planla([rec('ucuz', { kime: isci, kademe: 'ucuz' })], KARARLAR, []);
    assert.deepEqual(p.map(x => [x.isci, x.kayit.id, x.model]), [[isci, 'ucuz', undefined]]);
  }

  // Varsayılan OpenCode eşzamanlı sınırı 2'dir (iki yuva, iki ücretsiz model): üç ucuz işten ikisi gider.
  const uc = dagitici.planla([
    rec('u1', { kime: 'Mac-OC', kademe: 'ucuz' }),
    rec('u2', { kime: 'Mac-OC', kademe: 'ucuz' }),
    rec('u3', { kime: 'Mac-OC', kademe: 'ucuz' }),
  ], KARARLAR, []);
  assert.deepEqual(uc.map(x => x.kayit.id), ['u1', 'u2']);
});

test('aynı işçiye eşzamanlı sınır aşılmaz (plan ve havuz turu)', async () => {
  // Tek planda Mac-CX sınırı 2: dört işten ikisi atanır.
  const cx = dagitici.planla(
    Array.from({ length: 4 }, (_, i) => rec(`cx${i}`, { kime: 'Mac-CX' })),
    KARARLAR, [],
  );
  assert.equal(cx.length, 2);
  assert.deepEqual(cx.map(x => x.kayit.id), ['cx0', 'cx1']);

  // Çalışan oturumlar kapasiteyi düşürür; sınır dolunca yeni iş atanmaz.
  assert.deepEqual(
    dagitici.planla([rec('x', { kime: 'Mac-CX' })], KARARLAR, [
      { isci: 'Mac-CX', durum: 'basladi' },
      { isci: 'Mac-CX', durum: 'suruyor' },
    ]),
    [],
  );

  // Havuz turu da sınırı aşmaz: bir aktif oturum + sınır 2 -> yalnız bir gönderim.
  const d = gecici('dagitici-sinir-es-');
  for (let i = 0; i < 5; i++) havuz.ekle(d, { baslik: `iş ${i}`, metin: 'metin', kime: 'Mac-CX' });
  let gonderim = 0;
  const sonuc = await havuzTur.tur({
    ayar: { havuz_otomatik: true, gizli_isciler: [] },
    dizin: d,
    kararlar: KARARLAR,
    calisanOturumlar: [{ isci: 'Mac-CX', durum: 'basladi' }],
    durum: async () => ({}),
    gonder: async () => ({ id: `g-${++gonderim}` }),
  });
  assert.equal(gonderim, 1);
  assert.equal(sonuc.length, 1);
  assert.equal(havuz.listele(d).filter(x => x.durum === 'gonderildi').length, 1);
  assert.equal(havuz.listele(d).filter(x => x.durum === 'bekliyor').length, 4);
});

test('öncelik sırası: mevcut davranış yüksek sayıyı önce alır, eşitlikte eklenme sırası', () => {
  // Not: görev metni "1 önce" dese de kod (ve mevcut testler) 3 > 2 > 1 uygular.
  const p = dagitici.planla([
    rec('p1', { kime: 'Mac-CX', oncelik: 1, eklenme: '2026-01-01' }),
    rec('p3', { kime: 'Mac-CX', oncelik: 3, eklenme: '2026-01-03' }),
    rec('p2', { kime: 'Mac-CX', oncelik: 2, eklenme: '2026-01-02' }),
    rec('p2-erken', { kime: 'Mac-CX', oncelik: 2, eklenme: '2026-01-01' }),
  ], KARARLAR, []);
  assert.deepEqual(p.map(x => x.kayit.id), ['p3', 'p2-erken']);

  const d = gecici('dagitici-sinir-oncelik-');
  havuz.ekle(d, { baslik: 'bir', metin: 'm', oncelik: 1 }, '2026-01-01');
  havuz.ekle(d, { baslik: 'üç', metin: 'm', oncelik: 3 }, '2026-01-03');
  havuz.ekle(d, { baslik: 'iki', metin: 'm', oncelik: 2 }, '2026-01-02');
  assert.deepEqual(havuz.sonraki(d).map(x => x.baslik), ['üç', 'iki', 'bir']);
  // Sınırlar: 0 -> 1, 99 -> 3.
  assert.equal(havuz.ekle(d, { baslik: 'sıfır', metin: 'm', oncelik: 0 }).oncelik, 1);
  assert.equal(havuz.ekle(d, { baslik: 'doksandokuz', metin: 'm', oncelik: 99 }).oncelik, 3);
});

test.todo('Görev beklentisi "öncelik 1 önce" ise kod ters çalışıyor: öncelik 3 daha önce alınıyor');

test('kirli worktree yeniden kullanılmaz; HAZIR (mevcut dal) satırı ise kabul edilir', () => {
  const { home, depo } = repo();

  const wt = kolay.hazirlaDal({ depo, dal: 'is-kirli', home });
  fs.writeFileSync(path.join(wt, 'a.txt'), 'kirli\n');
  assert.throws(
    () => kolay.hazirlaDal({ depo, dal: 'is-kirli', home }),
    /kirli.*a\.txt/s,
  );

  // Görev metninde başlık zaten varsa yeniden eklenmez; mevcut dal bilgisi
  // "ÇALIŞMA KLASÖRÜ (HAZIR): ... (mevcut dal X)" satırıyla tazelenir.
  const temiz = kolay.hazirlaDal({ depo, dal: 'is-mevcut', home });
  const ilk = kolay.gorevMetni('iş metni', temiz, 'is-mevcut', 'kural');
  assert.match(ilk, /^ÇALIŞMA KLASÖRÜ \(HAZIR\):/);
  const mevcut = kolay.gorevMetni(ilk, temiz, 'is-mevcut', 'kural', { mevcut: true });
  assert.equal((mevcut.match(/ÇALIŞMA KLASÖRÜ \(HAZIR\)/g) || []).length, 1);
  assert.match(mevcut, /\(mevcut dal is-mevcut\)/);
  assert.match(mevcut, /iş metni/);
  assert.equal((mevcut.match(/kural/g) || []).length, 1);
  assert.equal(kolay.gorevBasligiMi(mevcut.split('\n')[0]), true);
});

test('bilinmeyen işçi adı eklemede reddedilir, planda atlanır, ad eşlemesi null döner', () => {
  const d = gecici('dagitici-sinir-bilinmeyen-');
  assert.throws(
    () => havuz.ekle(d, { baslik: 'x', metin: 'y', kime: 'Mac-XX' }),
    /İşçi şunlardan biri olmalı: Mac-2, Mac-CX, Mac-GM, Mac-OC, Mac-OC2/,
  );
  assert.equal(havuz.listele(d).length, 0);

  // Geçersiz kime hiçbir işçiye düşmez; sessizce başka işçiye kaymaz.
  assert.deepEqual(dagitici.planla([rec('x', { kime: 'Mac-XX' })], KARARLAR, []), []);

  // Havuz işçisi olmayan cihaz/tür adları null döner.
  assert.equal(dagitici.isciAdi({ cihaz: 'Mac-9' }), null);
  assert.equal(dagitici.isciAdi({ tur: 'bilinmeyen' }), null);
  assert.equal(dagitici.isciAdi(null), null);

  // Kapalı listesindeki bilinmeyen ad zararsızdır; açık işçi iş almaya devam eder.
  assert.equal(dagitici.planla([rec('a', { kime: 'Mac-CX' })], KARARLAR, [], {}, {
    havuz_kapali_isciler: ['Mac-XX'],
  }).length, 1);
});
