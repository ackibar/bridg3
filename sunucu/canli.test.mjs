// Telefonun canlı haber dağıtımı (public/canli.js): node --test sunucu/canli.test.mjs
// İş bekleyen (terminal, dosya işi) yalnız kendi haberiyle hemen uyanır; haber yoksa yedek süreyle döner.

import test from 'node:test';
import assert from 'node:assert/strict';
import { olayYay, canliDurum, degisimBekleyici, isHaberi } from './public/canli.js';

const haber = ek => ({ tur: 'degisti', yol: '/x', ...ek });

test('kendi işinin haberi bekleyeni hemen uyandırır; başka işinki ve başka kaynak uyandırmaz', async () => {
  canliDurum(true);
  const b = degisimBekleyici('terminal', 'a1', canli => (canli ? 300 : 50));
  const bas = Date.now(), p = b.bekle();
  olayYay(haber({ kaynak: 'terminal', id: 'b2' }));
  olayYay(haber({ kaynak: 'dosya_is', id: 'a1' }));
  setTimeout(() => olayYay(haber({ kaynak: 'terminal', id: 'a1' })), 20);
  assert.equal(await p, true);
  assert.ok(Date.now() - bas < 200, `${Date.now() - bas} ms`);
  b.kapat();
});

test('haber gelmezse yedek süre: canlı bağlıyken uzun, kopukken kısa', async () => {
  const b = degisimBekleyici('dosya_is', 'x', canli => (canli ? 120 : 30));
  canliDurum(true);
  let bas = Date.now();
  assert.equal(await b.bekle(), false);
  assert.ok(Date.now() - bas >= 100);
  canliDurum(false);
  bas = Date.now();
  assert.equal(await b.bekle(), false);
  assert.ok(Date.now() - bas < 100);
  b.kapat();
});

test('istek sürerken (beklemiyorken) gelen haber kaybolmaz: sonraki bekleme hemen döner', async () => {
  canliDurum(true);
  const b = degisimBekleyici('terminal', 'a1', () => 1000);
  olayYay(haber({ kaynak: 'terminal', id: 'a1' }));
  const bas = Date.now();
  assert.equal(await b.bekle(), true);
  assert.ok(Date.now() - bas < 50);
  b.kapat();
  olayYay(haber({ kaynak: 'terminal', id: 'a1' })); // kapandıktan sonra dinlemez
});

test('eski sunucunun kaynaksız haberi her işi ilgilendirir', () => {
  assert.equal(isHaberi({ tur: 'degisti', yol: '/t/x' }, 'terminal', 'a'), true);
  assert.equal(isHaberi(haber({ kaynak: 'terminal' }), 'terminal', 'a'), true);
  assert.equal(isHaberi(haber({ kaynak: 'gorev' }), 'terminal', 'a'), false);
});
