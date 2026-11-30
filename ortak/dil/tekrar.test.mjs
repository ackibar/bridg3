// Sözlük kaynağında aynı anahtar iki kez tanımlanmamalı: JS'de sonuncusu geçerli olur, öncekisi sessizce kaybolur.
// Kaynak satır satır taranır (dil.js'ten çözülen nesne tekrarı gizler). node --test ortak/dil/tekrar.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tekrarliAnahtarlar } from './kullanim-denetim.mjs';

const BURASI = path.dirname(fileURLToPath(import.meta.url));

export { tekrarliAnahtarlar };

for (const dil of ['tr', 'en']) {
  test(`${dil}.js içinde tekrarlı anahtar yok`, () => {
    const tekrar = tekrarliAnahtarlar(path.join(BURASI, `${dil}.js`));
    assert.deepEqual(tekrar, [], `${dil}.js tekrarlı anahtar: ${tekrar.join(', ')}`);
  });
}
