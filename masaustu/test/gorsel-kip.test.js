const { test } = require('node:test');
const assert = require('node:assert/strict');

test('kip açıkken gönderim Gemini görsel görevine yönlenir', async () => {
  const { gorselGorevi } = await import('../arayuz/bilesen/gorsel-kip.mjs');
  const hesaplar = [{ id: 'claude-mac', tur: 'claude' }, { id: 'gemini-mac', tur: 'gemini' }];
  assert.deepEqual(gorselGorevi(true, '  gün batımında dağlar  ', hesaplar), {
    kime: 'gemini-mac', metin: '[GÖRSEL] gün batımında dağlar',
  });
});

test('kip kapalıyken normal sohbet yolu korunur', async () => {
  const { gorselGorevi } = await import('../arayuz/bilesen/gorsel-kip.mjs');
  assert.equal(gorselGorevi(false, 'merhaba', [{ id: 'gemini-mac', tur: 'gemini' }]), null);
});

test('açık kipte boş girdi görev üretmez ve erişilemeyen Gemini seçilmez', async () => {
  const { gorselGorevi } = await import('../arayuz/bilesen/gorsel-kip.mjs');
  assert.equal(gorselGorevi(true, '  ', [{ id: 'gemini-mac', tur: 'gemini' }]), null);
  assert.equal(gorselGorevi(true, 'bir görsel', [{ id: 'gemini-mac', tur: 'gemini', acik: false }]), null);
});

test('kip düğmesi açıp kapatır; Escape ve sohbet değişimi kapatır', async () => {
  const { gorselKipDurumu } = await import('../arayuz/bilesen/gorsel-kip.mjs');
  assert.equal(gorselKipDurumu(false, 'toggle'), true);
  assert.equal(gorselKipDurumu(true, 'toggle'), false);
  assert.equal(gorselKipDurumu(true, 'escape'), false);
  assert.equal(gorselKipDurumu(true, 'sohbet'), false);
});
