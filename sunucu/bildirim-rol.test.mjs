// Rol bildirim seviyesi (roller.json "bildirim.seviye") -> ortak/bildirim-kural.js. rollerAyarla verilmezse (dosya yok)
// karar birebir aynı; bizim-duzen verilse de aynı (hepsi 'onemli'). 'kapali' rol yalnız 1. ve 2. maddeyi keser.
// node --test sunucu/bildirim-rol.test.mjs — ağ ve dosya yazımı yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { bildirimKarari, rollerAyarla, rolSeviyesi } from './src/bildirim-kural.js';

const require = createRequire(import.meta.url);
const roller = require('../ortak/roller.cjs');

const OLAYLAR = [
  { tur: 'izin' }, { tur: 'soru' }, { tur: 'gorev-onay' }, { tur: 'bitti' }, { tur: 'yanit' }, { tur: 'bitti', kullaniciTuru: false },
  { tur: 'bitti', isci: 'Mac-2' }, { tur: 'izin', isci: 'Mac-2' }, { tur: 'izin', isci: 'Mac-OC' }, { tur: 'bitti', kaynak: 'havuz' },
  { tur: 'hata' }, { tur: 'servis' }, { tur: 'kota', isci: 'Mac-OC' }, { tur: 'guvenlik' }, { tur: 'kapat' }, { tur: 'test' },
  { tur: 'gorev' }, { tur: 'dosya' }, { tur: 'ara' }, { tur: 'rutin', onay_iste: true }, { tur: 'bilinmeyen' }, { tur: 'izin', rol: 'kolay' },
];
const kararlar = () => OLAYLAR.flatMap(v => ['onemli', 'kapali', undefined].map(s => bildirimKarari(v, s)));

test('rol verilmezse ve bizim-duzen verilince kararlar birebir aynı', () => {
  rollerAyarla(null);
  const once = kararlar();
  assert.equal(rolSeviyesi({ tur: 'izin' }), 'onemli');
  assert.equal(rollerAyarla(roller.gomulu()), true);
  assert.deepEqual(kararlar(), once);
  rollerAyarla(null);
  assert.deepEqual(kararlar(), once);
});

test("rol 'kapali': o rolün izin ve oturum bildirimi kesilir, arıza her zaman gider", () => {
  const a = roller.sablonOku('claude-ucretsiz');
  a.roller.find(r => r.id === 'kolay').bildirim.seviye = 'kapali';
  rollerAyarla(a);
  assert.equal(rolSeviyesi({ tur: 'izin', isci: 'd3' }), 'kapali');
  assert.equal(bildirimKarari({ tur: 'izin', isci: 'd3' }, 'onemli'), 'yok');
  assert.equal(bildirimKarari({ tur: 'izin', rol: 'kolay' }, 'onemli'), 'yok');
  assert.equal(bildirimKarari({ tur: 'hata', isci: 'd3' }, 'onemli'), 'sesli');
  assert.equal(bildirimKarari({ tur: 'izin', isci: 'd2' }, 'onemli'), 'sesli');
  assert.equal(bildirimKarari({ tur: 'izin' }, 'onemli'), 'sesli'); // yönetici açık
  a.roller.find(r => r.id === 'yonetici').bildirim.seviye = 'kapali';
  rollerAyarla(a);
  assert.equal(bildirimKarari({ tur: 'izin' }, 'onemli'), 'yok');
  assert.equal(bildirimKarari({ tur: 'bitti' }, 'onemli'), 'yok');
  assert.equal(bildirimKarari({ tur: 'servis' }, 'onemli'), 'sesli');
  assert.equal(bildirimKarari({ tur: 'guvenlik' }, 'kapali'), 'sesli');
  // rol seviyesi yalnız kısar: kullanıcı 'kapali' ise rol 'onemli' açmaz
  a.roller.forEach(r => { r.bildirim.seviye = 'onemli'; });
  rollerAyarla(a);
  assert.equal(bildirimKarari({ tur: 'izin' }, 'kapali'), 'yok');
  rollerAyarla(null);
});

test('mac-sunucu rolleri yalnız kullanıcı dosyası varsa verir', () => {
  const k = fs.readFileSync(new URL('../mac-sunucu/sunucu.mjs', import.meta.url), 'utf8');
  assert.match(k, /roller\.kaynak === 'kullanici'/);
  assert.match(k, /rollerAyarla\(roller\.ayar\)/);
  assert.match(k, /gerekenlerAyarla\(roller\.ayar\.gerekenler\)/);
});
