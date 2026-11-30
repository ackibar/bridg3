// Telefonda Claude sorusu olayı (public/soru-olay.js): soru metni ve numaralı seçenekler.
// node --test sunucu/soru-olay.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { soruOlayi } from './public/soru-olay.js';

test('soru olayı: izin özeti biçimi (kanca izinAyrintisi)', () => {
  assert.deepEqual(soruOlayi('AskUserQuestion: Hangi renk?\n• Kırmızı\n• Yeşil\n\nHangi meyveler?\n• Elma\n• Armut'), [
    { soru: 'Hangi renk?', baslik: '', secenekler: ['Kırmızı', 'Yeşil'] },
    { soru: 'Hangi meyveler?', baslik: '', secenekler: ['Elma', 'Armut'] },
  ]);
});

test('soru olayı: 300 karakterde kesilmiş araç girdisi JSON\'u; okunabilen alanlar', () => {
  const tam = `AskUserQuestion: ${JSON.stringify({ questions: [
    { question: 'What is your "favorite" color?', header: 'Color', options: [{ label: 'Red', description: 'Red' }, { label: 'Green', description: 'G' }], multiSelect: false },
    { question: 'Which fruits?', header: 'Fruits', options: [{ label: 'Apple' }, { label: 'Pear' }] }] })}`;
  const l = soruOlayi(tam.slice(0, 300));
  assert.equal(l[0].soru, 'What is your "favorite" color?');
  assert.equal(l[0].baslik, 'Color');
  assert.deepEqual(l[0].secenekler, ['Red', 'Green']);
  assert.equal(l[1].soru, 'Which fruits?');
  assert.ok(l[1].secenekler.length <= 2);
});

test('soru olayı: başka araç ya da boş', () => {
  assert.equal(soruOlayi('Bash: ls'), null);
  assert.equal(soruOlayi(null), null);
  assert.equal(soruOlayi('AskUserQuestion: '), null);
});
