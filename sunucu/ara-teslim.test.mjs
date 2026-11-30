// Ara teslim: 'arac'/'degisim' olayı (async kanca) mesaj tüketmez, yalnız bekleyen sayısını döner. Mesajı
// senkron kanca GET /mesaj?ara_teslim=1 ile alır. Eski kancanın olaydaki 'ara_teslim' bayrağı yok sayılır;
// mesaj tur sonuna ('bitti') kalır.
// node --test sunucu/ara-teslim.test.mjs — D1 yerine bellekte Node SQLite (mac-sunucu/d1.mjs), ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SHIM = new URL('../mac-sunucu/cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { makineYonlendir } = await import('./src/makine.js');

const ID = '11111111-2222-3333-4444-555555555555';
function ortam() {
  const DB = new D1(':memory:');
  DB.db.exec(fs.readFileSync(new URL('./sema.sql', import.meta.url), 'utf8'));
  const env = { DB };
  const ctx = { waitUntil() {} };
  const cagir = async (yol, govde) => {
    const r = await makineYonlendir({ method: govde ? 'POST' : 'GET' }, env, ctx, new URL(`https://x${yol}${yol.includes('?') ? '&' : '?'}cihaz=Mac`), async () => govde);
    return { kod: r.status, veri: await r.json() };
  };
  const mesajEkle = (id, metin) => DB.db.prepare("INSERT INTO mesajlar (id, oturum, metin, durum, olusma, guncel) VALUES (?, ?, ?, 'bekliyor', ?, ?)").run(id, ID, metin, Date.now(), Date.now());
  const durum = id => DB.db.prepare('SELECT durum FROM mesajlar WHERE id = ?').get(id).durum;
  const birak = () => DB.db.prepare('SELECT birak FROM oturumlar WHERE id = ?').get(ID).birak;
  const birakKoy = () => DB.db.prepare('UPDATE oturumlar SET birak = 1 WHERE id = ?').run(ID);
  return { cagir, mesajEkle, durum, birak, birakKoy };
}

test('async arac/degisim olayı mesajı iletildi yapmaz, bekleyen sayısını döner', async () => {
  const t = ortam();
  await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'istem', metin: 'x' });
  assert.equal((await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'arac', metin: 'Bash: ls' })).veri.bekleyen, 0);
  t.mesajEkle('m1', 'merhaba');
  t.mesajEkle('m2', 'ikinci');
  for (const olay of ['arac', 'degisim']) {
    const r = await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay, metin: 'Bash: ls' });
    assert.equal(r.kod, 200);
    assert.deepEqual(r.veri.mesajlar, []);
    assert.equal(r.veri.bekleyen, 2);
  }
  // Başka olay türünde sayı yok (yanıt eskisiyle aynı).
  assert.equal('bekleyen' in (await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'istem', metin: 'y' })).veri, false);
  assert.equal(t.durum('m1'), 'bekliyor');
  assert.equal(t.durum('m2'), 'bekliyor');
});

test('yeni sunucu + eski kanca: olaydaki ara_teslim bayrağı mesaj tüketmez, mesaj tur sonunda verilir', async () => {
  const t = ortam();
  await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'istem', metin: 'x' });
  t.mesajEkle('m1', 'merhaba');
  for (const olay of ['arac', 'degisim']) {
    const r = await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay, metin: 'Read: a', ara_teslim: true });
    assert.deepEqual(r.veri.mesajlar, [], 'async kancaya verilen mesaj tur ortasında Claude\'a ulaşmazdı');
  }
  assert.equal(t.durum('m1'), 'bekliyor');
  const b = await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'bitti', metin: 'son' });
  assert.deepEqual(b.veri.mesajlar.map(m => m.id), ['m1']);
  assert.equal(t.durum('m1'), 'iletildi');
});

test('senkron kanca GET /mesaj?ara_teslim=1 mesajı bir kez verir, birak bayrağına dokunmaz', async () => {
  const t = ortam();
  await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'istem', metin: 'x' });
  t.mesajEkle('m1', 'bir');
  t.birakKoy();
  const r = await t.cagir(`/mesaj?oturum=${ID}&ara_teslim=1`);
  assert.deepEqual(r.veri.mesajlar.map(m => m.metin), ['bir']);
  assert.equal(t.durum('m1'), 'iletildi');
  assert.equal(t.birak(), 1, 'birak tur sonundaki bekleyişe aittir');
  assert.deepEqual((await t.cagir(`/mesaj?oturum=${ID}&ara_teslim=1`)).veri.mesajlar, []);
  assert.equal((await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'arac', metin: 'Read: b' })).veri.bekleyen, 0);
  // Tur sonu bekleyişindeki yoklama (bayraksız GET) eskisi gibi birak'ı tüketir.
  assert.equal((await t.cagir(`/mesaj?oturum=${ID}`)).veri.birak, true);
  assert.equal(t.birak(), 0);
  assert.deepEqual((await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'bitti', metin: 'son' })).veri.mesajlar, []);
});
