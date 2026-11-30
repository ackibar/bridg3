const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sd = require('./sohbet-devam');
const codex = require('./codex');
const oc = require('./opencode-arka');

test('işaret ayrılır, oturum kaydedilir ve aynı sağlayıcıda bulunur', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-'));
  const g = sd.hazirla({ id: 'b2', metin: 'devam et\n\n[[bridg3-devam:a1]]' });
  assert.equal(g.metin, 'devam et'); assert.equal(g.devam, 'a1');
  assert.equal(sd.oturumu(d, g, 'codex'), null);
  sd.kaydet(d, 'a1', 'codex', '0199-thread');
  assert.equal(sd.oturumu(d, g, 'codex'), '0199-thread');
  assert.equal(sd.oturumu(d, g, 'opencode'), null);
  sd.kaydet(d, 'a2', 'codex', 'kötü kimlik; rm');
  assert.equal(sd.oku(d).a2, undefined);
  assert.deepEqual(sd.hazirla({ metin: 'düz' }), { metin: 'düz', devam: null });
});

test('codex resume ve opencode -s argümanları', () => {
  const a = codex.arglar({}, '/tmp', '/tmp/son', null, { devamOturum: 'th-1' });
  assert.deepEqual(a.slice(-3), ['resume', 'th-1', '-']);
  assert.ok(a.indexOf('-o') < a.indexOf('resume'));
  assert.deepEqual(oc.arglar('m/x', 'selam', { oturum: 'ses_1' }), ['run', '-s', 'ses_1', '-m', 'm/x', 'selam']);
  assert.equal(oc.oturumBasligi('a/1'), 'bridg3-a1');
});

test('opencode oturumu başlıktan bulunur', async () => {
  const cagir = (k, a, o, cb) => cb(null, JSON.stringify([{ id: 'ses_9', title: 'bridg3-g1' }]));
  assert.equal(await oc.oturumBul('opencode', {}, 'bridg3-g1', cagir), 'ses_9');
  assert.equal(await oc.oturumBul('opencode', {}, 'yok', cagir), null);
});
