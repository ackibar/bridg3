// Kural E1 hesap başına (kendi kipi): aynı abonelik hesabının tüm bilgisayarlardaki çalışan işleri sınırı geçemez.
// Sunucu "basladi" isteğindeki abonelik/sinir alanlarıyla sayar (src/index.js gorevGuncelle), /durum abonelikIsleri verir.
// API işçisi ve bizim kipi bu alanları göndermez: davranış eskisi gibi. Worker kodu geçici SQLite ile Node'da; ağ yok.
// node --test sunucu/abonelik-e1.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { ortamKur, zamanIlerlet } from './terminal-ortam.mjs';

const CX = { abonelik: 'openai:codex', sinir: 1 };

async function kur() {
  const o = await ortamKur();
  const ev = o.makine('Ev-CX'), is = o.makine('Is-CX'), api = o.makine('Is-API'), studyo = o.makine('Studyo');
  const gorev = async (kime, baslik = 'iş') => (await studyo.gonder('/gorev', { kimden: 'Studyo', kime, baslik, metin: 'yap' })).id;
  const basla = (m, id, ek = {}) => o.istek('POST', `/gorev/${id}`, { anahtar: m.anahtar, govde: { cihaz: m.ad, durum: 'basladi', ...ek } });
  const durum = async m => (await o.istek('GET', `/durum?cihaz=${encodeURIComponent(m.ad)}`, { anahtar: m.anahtar })).veri;
  const satir = id => o.sql('SELECT durum, abonelik FROM gorevler WHERE id = ?', id)[0];
  return { o, ev, is, api, studyo, gorev, basla, durum, satir };
}

test('iki bilgisayarda aynı Codex hesabı: ilk iş başlar, ikinci bilgisayarın işi bekler; ilki bitince başlar', async () => {
  const t = await kur();
  const a = await t.gorev('Ev-CX', 'a'), b = await t.gorev('Is-CX', 'b');
  assert.equal((await t.basla(t.ev, a, CX)).kod, 200);
  assert.deepEqual({ ...t.satir(a) }, { durum: 'basladi', abonelik: 'openai:codex' });

  const r = await t.basla(t.is, b, CX);
  assert.equal(r.kod, 409);
  assert.equal(r.veri.kod, 'abonelik_dolu');
  assert.equal(t.satir(b).durum, 'bekliyor', 'görev düşmez, sırada bekler');

  const d = await t.durum(t.is);
  assert.deepEqual(d.abonelikIsleri, { 'openai:codex': { 'Ev-CX': 1 } }, 'öteki bilgisayarın işi görünür');

  // İlk iş bitince hesap boşalır.
  assert.equal((await t.ev.gonder(`/gorev/${a}`, { durum: 'bitti', rapor: 'tamam' })).ok, true);
  assert.equal((await t.basla(t.is, b, CX)).kod, 200);
  assert.deepEqual((await t.durum(t.ev)).abonelikIsleri, { 'openai:codex': { 'Is-CX': 1 } });
});

test('sınır 2: aynı hesapta iki bilgisayar birer iş, üçüncü bekler', async () => {
  const t = await kur();
  const a = await t.gorev('Ev-CX'), b = await t.gorev('Is-CX'), c = await t.gorev('Is-CX');
  const iki = { ...CX, sinir: 2 };
  assert.equal((await t.basla(t.ev, a, iki)).kod, 200);
  assert.equal((await t.basla(t.is, b, iki)).kod, 200);
  assert.equal((await t.basla(t.is, c, iki)).veri.kod, 'abonelik_dolu');
  // Sınır 2'nin üstü 2'ye iner.
  assert.equal((await t.basla(t.is, c, { ...CX, sinir: 9 })).veri.kod, 'abonelik_dolu');
});

test('API işçisi ve başka hesap etkilenmez; abonelik alanı olmayan (bizim kipi) istek eskisi gibi', async () => {
  const t = await kur();
  const a = await t.gorev('Ev-CX'), b = await t.gorev('Is-API'), c = await t.gorev('Studyo'), d = await t.gorev('Is-CX'), e = await t.gorev('Is-CX');
  assert.equal((await t.basla(t.ev, a, CX)).kod, 200);
  assert.equal((await t.basla(t.api, b)).kod, 200, 'API işçisi hesap vermez, sınırsız');
  assert.equal(t.satir(b).abonelik, null);
  assert.equal((await t.basla(t.studyo, c, { abonelik: 'anthropic:claude', sinir: 1 })).kod, 200, 'başka hesap ayrı sayılır');
  // bizim kipi: alan yok → eşzamanlılık sunucuda denetlenmez (iki iş aynı anda başlar).
  assert.equal((await t.basla(t.is, d)).kod, 200);
  assert.equal((await t.basla(t.is, e)).kod, 200);
  // Başlamış görevde ikinci "basladi" hesap doluysa da eski hatayı verir.
  assert.equal((await t.basla(t.is, d, CX)).veri.kod, 'gorev_baslamis');
  // Geçersiz hesap kimliği yok sayılır.
  const f = await t.gorev('Is-CX');
  assert.equal((await t.basla(t.is, f, { abonelik: 'DROP TABLE', sinir: 1 })).kod, 200);
  assert.equal(t.satir(f).abonelik, null);
});

test('çevrimdışı bilgisayar: nabzı 15 dakikadır gelmeyen iş sayımdan düşer; yarıda kalanın sürdürülmesi denetlenmez', async () => {
  const t = await kur();
  const a = await t.gorev('Ev-CX'), b = await t.gorev('Is-CX');
  assert.equal((await t.basla(t.ev, a, CX)).kod, 200);
  zamanIlerlet(10 * 60 * 1000);
  await t.ev.gonder(`/gorev/${a}/nabiz`, { ilerleme: 'çalışıyor' });
  zamanIlerlet(10 * 60 * 1000);
  assert.equal((await t.basla(t.is, b, CX)).veri.kod, 'abonelik_dolu', 'nabız 10 dk önce geldi: hâlâ sayılır');
  zamanIlerlet(6 * 60 * 1000);
  assert.deepEqual((await t.durum(t.is)).abonelikIsleri, {}, '16 dk nabızsız iş sayılmaz');
  assert.equal((await t.basla(t.is, b, CX)).kod, 200);
  // Ev-CX geri gelir ve yarıda kalan görevini sürdürür (raporlu yeniden "basladi"): reddedilmez.
  assert.equal((await t.basla(t.ev, a, { ...CX, rapor: 'sürdürülüyor' })).kod, 200);
});
