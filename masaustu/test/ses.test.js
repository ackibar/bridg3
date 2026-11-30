const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const ses = require('../ana/ses');

const arayuz = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'ses.js')).href);

test('desifre: sahte sesle whisper çağrısı yapılır (base64, dil, ipucu), metin temizlenir', async () => {
  const cagrilar = [];
  const ai = { run: async (model, g) => { cagrilar.push(g); return { text: '  merhaba   dünya \n' }; } };
  const sahte = Buffer.from('sahte-webm-sesi');
  const r = await ses.desifre({ ses: new Uint8Array(sahte), tur: 'audio/webm;codecs=opus', dil: 'tr-TR' }, { ai });
  assert.deepEqual(r, { metin: 'merhaba dünya' });
  assert.equal(cagrilar.length, 1);
  assert.equal(Buffer.from(cagrilar[0].audio, 'base64').toString(), 'sahte-webm-sesi');
  assert.equal(cagrilar[0].language, 'tr');
  assert.match(cagrilar[0].initial_prompt, /Claude/);
  await ses.desifre({ ses: sahte, tur: 'audio/webm', dil: 'en-US' }, { ai });
  assert.equal(cagrilar[1].language, 'en');
});

test('desifre: boş kayıt ve ses olmayan tür reddedilir; whisper yoksa anlaşılır hata', async () => {
  const ai = { run: async () => ({ text: 'x' }) };
  await assert.rejects(ses.desifre({ ses: Buffer.alloc(0), tur: 'audio/webm' }, { ai }), /boş/);
  await assert.rejects(ses.desifre({ ses: Buffer.from('a'), tur: 'text/plain' }, { ai }), /ses dosyası/);
  await assert.rejects(ses.desifre({ ses: Buffer.from('a'), tur: 'audio/webm' }, { model: '/yok/model.bin', depo: '/yok' }), /whisper bulunamadı/);
  assert.equal(ses.dilSec('tr'), 'tr'); assert.equal(ses.dilSec('de-DE'), 'en'); assert.equal(ses.dilSec(), 'en');
});

test('metinEkle: deşifre metni kutuya imleç konumunda, boşlukla eklenir', async () => {
  const { metinEkle, sure } = await arayuz();
  assert.deepEqual(metinEkle('', ' selam '), { deger: 'selam', imlec: 5 });
  assert.deepEqual(metinEkle('Bunu incele', 've test et'), { deger: 'Bunu incele ve test et', imlec: 22 });
  assert.deepEqual(metinEkle('ab cd', 'X', 2), { deger: 'ab X cd', imlec: 4 });
  assert.deepEqual(metinEkle('abc', '  '), { deger: 'abc', imlec: 3 });
  assert.equal(sure(65000), '1:05');
});
