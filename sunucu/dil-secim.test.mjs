// Telefonun dil seçimi (public/dil-secim.js): tercih kalıcı, açılışta aynı dil gelir; Otomatik telefonun dilini izler,
// Türkçe dışı her dil İngilizce. Bildirim düğmelerinin metinleri service worker için yazılır. node --test sunucu/dil-secim.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dilDeposu } from './public/dil-secim.js';
import { t, etkinDil } from './public/dil/dil.js';
import tr from './public/dil/tr.js';

// IndexedDB yerine bellek: telefonun deposu kapanıp açılınca (yeni dilDeposu) aynı kalır.
function bellek() {
  const m = new Map();
  return { oku: async k => (m.has(k) ? m.get(k) : null), yaz: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, m };
}

test('dil seçimi kalıcı: English seçilince yeniden açılışta İngilizce; Otomatik telefonun diline döner', async () => {
  const depo = bellek();
  const ilk = dilDeposu({ ...depo, sistem: () => 'tr-TR' });
  assert.deepEqual(await ilk.yukle(), { tercih: 'oto', dil: 'tr' });
  assert.equal(t('menu.ayarlar'), 'Ayarlar');

  assert.deepEqual(await ilk.sec('en'), { tercih: 'en', dil: 'en' });
  assert.equal(depo.m.get('dil'), 'en');
  // Uygulama kapanıp açıldı: telefon Türkçe olsa da seçim İngilizce.
  const sonra = dilDeposu({ ...depo, sistem: () => 'tr-TR' });
  assert.deepEqual(await sonra.yukle(), { tercih: 'en', dil: 'en' });
  assert.equal(etkinDil(), 'en');
  assert.equal(t('menu.ayarlar'), 'Settings');

  assert.deepEqual(await sonra.sec('oto'), { tercih: 'oto', dil: 'tr' });
  assert.equal(depo.m.has('dil'), false);
  await assert.rejects(sonra.sec('de'), /bilinmeyen dil/);
});

test('Otomatik: Türkçe dışındaki her telefon dili İngilizce açılır', async () => {
  for (const [sistem, beklenen] of [['tr-TR', 'tr'], ['tr', 'tr'], ['en-US', 'en'], ['de-DE', 'en'], ['ar', 'en'], ['', 'en']]) {
    const d = dilDeposu({ ...bellek(), sistem: () => sistem });
    assert.equal((await d.yukle()).dil, beklenen, sistem);
  }
});

test('bildirim düğmeleri (service worker) seçilen dilde; sw.js yedeği sözlükle aynı', async () => {
  const depo = bellek();
  const d = dilDeposu({ ...depo, sistem: () => 'tr-TR' });
  await d.sec('en');
  const sw = depo.m.get('swMetin');
  assert.equal(sw.dil, 'en');
  assert.equal(sw.izin_ver, 'Allow');
  assert.equal(sw.reddet, 'Deny');
  await d.sec('tr');
  assert.equal(depo.m.get('swMetin').izin_ver, 'İzin ver');
  // sw.js'teki Türkçe yedek (SW_TR) sözlükteki bildirim.sw.* ile birebir.
  const kaynak = fs.readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8');
  const nesne = kaynak.match(/const SW_TR = (\{[\s\S]*?\n\});/)[1];
  const SW_TR = new Function(`return ${nesne}`)();
  const sozluk = Object.fromEntries(Object.entries(tr).filter(([k]) => k.startsWith('bildirim.sw.')).map(([k, v]) => [k.slice(12), v]));
  assert.deepEqual(SW_TR, sozluk);
});
