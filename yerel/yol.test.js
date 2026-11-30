'use strict';

// Çapraz platform yol yardımcısı: metinden yol bulma, mutlak yola çevirme, karşılaştırma anahtarı.
// Beklentiler platformdan bağımsızdır: aynı test hem Mac'te hem Windows'ta aynı sonucu verir.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const yol = require('./yol');

test('metindenYol: POSIX ve Windows yollarını metinden çıkarır', () => {
  assert.equal(
    yol.metindenYol('ÇALIŞMA KLASÖRÜ (HAZIR): /Users/kullanici/cihaz-koprusu-wt/dal-a (dal X).'),
    '/Users/kullanici/cihaz-koprusu-wt/dal-a',
  );
  assert.equal(
    yol.metindenYol('ÇALIŞMA KLASÖRÜ (HAZIR): C:\\Users\\deneme\\cihaz-koprusu-wt\\dal-a (dal X).'),
    'C:\\Users\\deneme\\cihaz-koprusu-wt\\dal-a',
  );
  assert.equal(
    yol.metindenYol('İş ~/cihaz-koprusu-wt/opencode-isci üzerinde'),
    '~/cihaz-koprusu-wt/opencode-isci',
  );
  assert.equal(yol.metindenYol('sadece metin'), null);
  assert.equal(yol.metindenYol(''), null);
  assert.equal(yol.metindenYol(null), null);
});

test('metindenYol: geçici dizinler isteğe bağlı (dağıtıcı yalnız ev dizini biçimini görür)', () => {
  assert.equal(yol.metindenYol('/var/folders/aa/bb/T/oc-test'), '/var/folders/aa/bb/T/oc-test');
  assert.equal(yol.metindenYol('/var/folders/aa/bb/T/oc-test', { geciciDizinler: false }), null);
  assert.equal(yol.metindenYol('/tmp/oc-test', { geciciDizinler: false }), null);
});

test('coz: ~ genişletilir; Windows yolu sürücü harfiyle kendi biçiminde kalır', () => {
  assert.equal(
    yol.coz('~/cihaz-koprusu-wt/x', '/Users/deneme'),
    path.resolve(path.join('/Users/deneme', 'cihaz-koprusu-wt', 'x')),
  );
  assert.equal(yol.coz('C:\\Users\\deneme\\dal-a'), 'C:\\Users\\deneme\\dal-a');
  assert.equal(yol.coz('C:/Users/deneme/dal-a'), 'C:\\Users\\deneme\\dal-a');
  assert.equal(yol.coz('c:\\Users\\deneme\\dal-a\\'), 'c:\\Users\\deneme\\dal-a');
  assert.equal(yol.coz(null), null);
  assert.equal(yol.coz(''), null);
});

test('anahtar/ayniYol: Windows ayırıcı ve harf farkı aynı yer; POSIX harf farkı eder', () => {
  assert.equal(yol.ayniYol('C:\\Users\\X\\dal-a', 'c:/users/x/dal-a/'), true);
  assert.equal(yol.ayniYol('/Users/kullanici/dal-a', '/Users/kullanici/dal-a/'), true);
  assert.equal(yol.ayniYol('/Users/kullanici/Dal-A', '/Users/kullanici/dal-a'), false);
  assert.equal(yol.ayniYol('/a/b/../c', '/a/c'), false, 'çözülmemiş yollar aynı sayılmaz');
  assert.equal(yol.ayniYol(null, '/a'), false);
  assert.equal(yol.ayniYol('/a', null), false);
  assert.equal(yol.anahtar(''), null);
});

test('ad/ustDizin: Windows ayırıcılarında da doğru çalışır', () => {
  assert.equal(yol.ad('C:\\Users\\kullanici\\cihaz-koprusu-wt\\dal-a'), 'dal-a');
  assert.equal(yol.ustDizin('C:\\Users\\kullanici\\cihaz-koprusu-wt\\dal-a'), 'cihaz-koprusu-wt');
  assert.equal(yol.ad('/Users/kullanici/dal-a'), 'dal-a');
  assert.equal(yol.ustDizin('/Users/kullanici/dal-a'), 'kullanici');
  assert.equal(yol.ustDizin('/dal-a'), '');
  assert.equal(yol.ad(''), '');
});
