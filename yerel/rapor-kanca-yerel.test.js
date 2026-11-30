// rapor-kanca.js: gorev_gonder sonucundaki kimlik, Mac içi ("y-" + 16 onaltılık) görevlerde de yakalanır.
// node --test yerel/rapor-kanca-yerel.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const kaynak = fs.readFileSync(path.join(__dirname, 'rapor-kanca.js'), 'utf8');
const satir = /const m = (\/.+\/)\.exec\(t\);/.exec(kaynak);
const kimlik = t => (satir ? new RegExp(satir[1].slice(1, -1)) : /yok/).exec(t)?.[1];

test('sunucu görev kimliği ve Mac içi y- kimliği yakalanır', () => {
  assert.ok(satir, 'kimlik düzenli ifadesi bulunamadı');
  assert.equal(kimlik('{"id":"0123456789abcdef","kime":"Mac-2"}'), '0123456789abcdef');
  assert.equal(kimlik('{"id": "y-0123456789abcdef", "kime": "Mac-2"}'), 'y-0123456789abcdef');
  assert.equal(kimlik('{"id":"zz"}'), undefined);
});
