'use strict';
require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)

// Gizli işçiye kime verilen havuz kaydı: ekleme açık hata verir, daha önce eklenmiş bekleyen kayıt arayüzde görünür kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const isciler = require('../ana/isciler');
const havuz = require('../../yerel/havuz');

test('havuzOzeti: kime\'si gizli bekleyen kayıt görünür, gizli işçinin dağıtılmış kaydı görünmez', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'gizli-havuz-'));
  const bekleyen = havuz.ekle(kok, { baslik: 'bekleyen', metin: 'm', kime: 'Mac-CX' });
  const bitmis = havuz.ekle(kok, { baslik: 'bitmis', metin: 'm', kime: 'Mac-CX' });
  havuz.isaretle(kok, bitmis.id, 'bitti', { isci: 'Mac-CX' });
  const ozet = isciler.havuzOzeti(kok, Date.now(), [], null, ['Mac-CX']);
  assert.deepEqual(ozet.isler.map(x => x.baslik), ['bekleyen']);
});

test('havuzEkle: gizli işçiye kime verilince açık hata', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'gizli-havuz-'));
  await assert.rejects(
    isciler.havuzEkle({ baslik: 'b', metin: 'm', kime: 'Mac-CX', dal: 'x' }, { dizin: kok, ayar: {}, depo: kok }),
    /gizli/i);
});
