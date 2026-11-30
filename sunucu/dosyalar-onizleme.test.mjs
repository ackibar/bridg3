// Telefonun medya kartı için ön izleme (yerel/onizleme.js, dosya_al niyetinde onizleme: true): büyük görsel küçültülmüş
// haliyle gider, asıl dosya değişmez; eşik altı ya da ön izlemesiz istek asıl dosyayı alır; Mac dışında ve araç hatasında
// asıl dosya. node --test sunucu/dosyalar-onizleme.test.mjs — geçici SQLite, ağ yok, macOS araçları sahte.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ortamKur, calistir, agacKur } from './dosya-ortam.mjs';

const require = createRequire(import.meta.url);
const onizleme = require('../yerel/onizleme.js');
const KOK = agacKur();
const BUYUK = Buffer.alloc(onizleme.GORSEL_ESIK + 10, 7);
fs.writeFileSync(path.join(KOK, 'buyuk.png'), BUYUK);
fs.writeFileSync(path.join(KOK, 'kucuk.png'), Buffer.from('kucuk-png'));

// sips yerine: --out'a küçük bir JPEG yazar.
const sahteAraclar = async (komut, arg) => {
  if (komut.endsWith('sips')) fs.writeFileSync(arg[arg.indexOf('--out') + 1], Buffer.from('kucuk-jpeg'));
  else throw new Error('yok');
};

async function kur(secenek) {
  const o = await ortamKur();
  const tel = await o.telefon('Telefon');
  const mac = o.makine('Mac', { guvenilen: [tel], secenek });
  await mac.yokla();
  return { o, tel, mac };
}
const icerik = async (o, id) => Buffer.from(await (await o.env.DOSYA.get(`dosya-is/al/${id}`)).arrayBuffer());

test('saf: hangi dosya ön izlemeyle gider', () => {
  assert.equal(onizleme.gerekirMi('a.png', 10), false);
  assert.equal(onizleme.gerekirMi('a.png', onizleme.GORSEL_ESIK + 1), true);
  assert.equal(onizleme.gerekirMi('a.HEIC', 10), true);
  assert.equal(onizleme.gerekirMi('a.mp4', onizleme.AKIS_ESIK - 1), false);
  assert.equal(onizleme.gerekirMi('a.mov', onizleme.AKIS_ESIK + 1), true);
  assert.equal(onizleme.gerekirMi('a.txt', 1e9), false);
});

test('hazırla: Mac dışında ve araç hatasında null (asıl dosya gider); geçici klasör temizlenir', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oniz-'));
  assert.equal(await onizleme.hazirla(path.join(KOK, 'buyuk.png'), BUYUK.length, { platform: 'win32' }), null);
  assert.equal(await onizleme.hazirla(path.join(KOK, 'buyuk.png'), BUYUK.length, { platform: 'darwin', tmp, calistir: async () => { throw new Error('x'); } }), null);
  assert.deepEqual(fs.readdirSync(tmp), []);
  const v = await onizleme.hazirla(path.join(KOK, 'film.mov'), onizleme.AKIS_ESIK + 1, { platform: 'darwin', tmp, calistir: async (k, arg) => {
    if (k.endsWith('avconvert')) throw new Error('çevrilemedi');
    fs.writeFileSync(path.join(arg[arg.indexOf('-o') + 1], 'film.mov.png'), 'kapak');
  } });
  assert.equal(v.tur, 'gorsel');
  assert.equal(v.kapak, true);
  v.temizle();
  assert.deepEqual(fs.readdirSync(tmp), []);
});

test('dosya_al onizleme: büyük görsel küçültülmüş gider (sonuçta asıl boyut); küçük görsel ve ön izlemesiz istek asıl dosya', async () => {
  const { o, tel, mac } = await kur({ onizleme: (g, b) => onizleme.hazirla(g, b, { platform: 'darwin', calistir: sahteAraclar }) });
  let r = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'buyuk.png', onizleme: true });
  assert.equal(r.is.durum, 'bitti', r.is.neden);
  assert.deepEqual(r.is.sonuc.onizleme, { ad: 'buyuk.jpg', tur: 'gorsel', asil: BUYUK.length });
  assert.equal((await icerik(o, r.id)).toString(), 'kucuk-jpeg');
  assert.equal(fs.statSync(path.join(KOK, 'buyuk.png')).size, BUYUK.length);
  r = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'kucuk.png', onizleme: true });
  assert.equal(r.is.sonuc.onizleme, undefined);
  assert.equal((await icerik(o, r.id)).toString(), 'kucuk-png');
  r = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'buyuk.png' });
  assert.equal(r.is.sonuc.onizleme, undefined);
  assert.equal((await icerik(o, r.id)).length, BUYUK.length);
  assert.ok(mac.gunluk().some(k => k.olay === 'al' && k.onizleme === true));
});
