'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const oku = d => fs.readFileSync(path.join(__dirname, '..', d), 'utf8');

test('sohbet: arka plan olayı gösterge çizilmeden önce işlenir (ilk çizimde ana model etiketi görünsün)', () => {
  const s = oku('arayuz/ekranlar/sohbet.js');
  const olay = s.indexOf('arkaPlan.olay(g, e, { gecmis, canli })');
  const gosterge = s.indexOf('if (!gecmis) gosterge(g);');
  assert.ok(olay > 0, 'arkaPlan.olay çağrısı var');
  assert.ok(gosterge > olay, 'gosterge(g), arkaPlan.olay ardından çağrılır');
});
