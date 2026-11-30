// Claude dışı canlı sohbetlerin kalıcı kaydı (ana/cli-kayit.js): liste, geçmiş, arama dosyası.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { kur } = require('../ana/cli-kayit');

test('kayıt listede görünür, geçmiş olayları ve arama aynı dökümden', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-kayit-'));
  const k = kur(kok);
  k.yaz('c-1', { saglayici: 'gemini', hedef: 'gemini', baslik: 'Selam', cwd: '/tmp', model: 'gemini-3.8-flash' });
  k.ekle('c-1', 'ben', 'merhaba de');
  k.ekle('c-1', 'metin', 'merhaba');
  k.yaz('ses_2', { saglayici: 'opencode', hedef: 'opencode', baslik: 'İki' });
  assert.equal(k.listele().length, 1); // mesajı olmayan kayıt listelenmez
  const [o] = k.listele();
  assert.equal(o.id, 'c-1'); assert.equal(o.saglayici, 'gemini'); assert.equal(o.hedef, 'gemini'); assert.ok(o.cli && o.dosya);
  const g = k.gecmis('c-1');
  assert.deepEqual(g.olaylar.map(e => [e.tur, e.metin]), [['ben', 'merhaba de'], ['metin', 'merhaba']]);
  assert.equal(g.saglayici, 'gemini');
  assert.equal(k.gecmis('yok'), null);
  assert.equal(k.bul('../kotu'), null);
  const r = await require('../ana/oturum-ara').ara('merhaba', [o]);
  assert.ok(r.length >= 1);
  fs.rmSync(kok, { recursive: true });
});
