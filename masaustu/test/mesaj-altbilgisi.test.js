const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

test('mesaj altbilgisi: bugünkü mesajda yalnız saat, eski mesajda tarih ve saat', async () => {
  const { mesajZamani } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'mesaj-altbilgisi.mjs')).href);
  const simdi = new Date('2026-10-21T12:34:00');
  assert.equal(mesajZamani('2026-10-21T09:08:00', simdi), '09:08');
  assert.match(mesajZamani('2026-10-20T09:08:00', simdi), /20\.10\.2026.*09:08/);
});
