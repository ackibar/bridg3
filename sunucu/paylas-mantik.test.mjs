// Paylaş menüsü / kamera mantığı: hedef seçimi, 100 MB sınırı, çoklu dosya sırası. node --test sunucu/paylas-mantik.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { hedefSec, boyutAyir, notAdi, kuyrukKur, sirayaGonder, AZAMI_BOYUT } from './public/paylas-mantik.js';

const m = (ad, cevrimici = true) => ({ ad, cevrimici });

test('hedef: varsayılan Mac; seçili makine uygunsa o; çevrimdışı ya da izinsiz atlanır', () => {
  assert.equal(hedefSec([m('Mac-2'), m('Mac')], null), 'Mac');
  assert.equal(hedefSec([m('Mac'), m('Mac-2')], 'Mac-2'), 'Mac-2');
  assert.equal(hedefSec([m('Mac'), m('Mac-2', false)], 'Mac-2'), 'Mac', 'seçili çevrimdışı: Mac');
  assert.equal(hedefSec([m('Mac', false), m('Win')], null), 'Win', 'yoksa ilk çevrimiçi');
  assert.equal(hedefSec([m('Mac', false)], 'Mac'), null);
  assert.equal(hedefSec(undefined, null), null);
});

test('boyut: 100 MB tam sınır gider, üstü ayrılır; sıra korunur; boyutu bilinmeyen gönderilecekte kalır', () => {
  const d = (ad, boyut) => ({ ad, boyut });
  const { gonderilecek, buyuk } = boyutAyir([d('a', 1), d('b', AZAMI_BOYUT + 1), d('c', AZAMI_BOYUT), d('d', null), d('e', 0), d('f', 5 * AZAMI_BOYUT)]);
  assert.deepEqual(gonderilecek.map(x => x.ad), ['a', 'c', 'd', 'e']);
  assert.deepEqual(buyuk.map(x => x.ad), ['b', 'f']);
  assert.deepEqual(boyutAyir(undefined), { gonderilecek: [], buyuk: [] });
});

test('kuyruk: dosyalar seçilen sırada, not en sonda; not yalnız dosya varsa ve boş değilse', () => {
  const dosyalar = [{ ad: 'IMG_2.jpg' }, { ad: 'a.pdf' }, { ad: 'IMG_1.jpg' }];
  const k = kuyrukKur(dosyalar, '  Toplantı fotoları  ');
  assert.deepEqual(k.map(o => o.tur), ['dosya', 'dosya', 'dosya', 'not']);
  assert.deepEqual(k.slice(0, 3).map(o => o.dosya.ad), ['IMG_2.jpg', 'a.pdf', 'IMG_1.jpg']);
  assert.equal(k[3].metin, 'Toplantı fotoları');
  assert.equal(k[3].ad, 'IMG_2 (not).txt');
  assert.equal(kuyrukKur(dosyalar, '   ').length, 3);
  assert.equal(kuyrukKur(dosyalar).length, 3);
  assert.equal(kuyrukKur([], 'not').length, 0);
});

test('not adı: uzantısız ve uzun adlar', () => {
  assert.equal(notAdi('rapor.final.pdf'), 'rapor.final (not).txt');
  assert.equal(notAdi('LICENSE'), 'LICENSE (not).txt');
  assert.equal(notAdi(''), 'not (not).txt');
  assert.ok(notAdi('x'.repeat(300) + '.mov').length <= 130);
});

test('sıralı gönderim: sırayla çalışır, biri düşerse kalanlar sürer; iptal kalanları atlar', async () => {
  const kuyruk = ['bir', 'iki', 'uc', 'dort'].map(ad => ({ ad }));
  const gunluk = [], olaylar = [];
  const sonuc = await sirayaGonder(kuyruk, async (o, i) => { gunluk.push(o.ad); if (i === 1) throw new Error('ag'); return o.ad.toUpperCase(); }, (i, d) => olaylar.push(`${i}:${d}`));
  assert.deepEqual(gunluk, ['bir', 'iki', 'uc', 'dort']);
  assert.deepEqual(sonuc.map(s => s.tamam), [true, false, true, true]);
  assert.equal(sonuc[0].sonuc, 'BIR');
  assert.deepEqual(olaylar, ['0:basliyor', '0:tamam', '1:basliyor', '1:hata', '2:basliyor', '2:tamam', '3:basliyor', '3:tamam']);

  const iptal = Object.assign(new Error('x'), { name: 'NotAllowedError' });
  const gunluk2 = [];
  const s2 = await sirayaGonder(kuyruk, async o => { gunluk2.push(o.ad); if (o.ad === 'iki') throw iptal; }, undefined, e => e.name === 'NotAllowedError');
  assert.deepEqual(gunluk2, ['bir', 'iki']);
  assert.deepEqual(s2.map(s => !!s.atlandi), [false, false, true, true]);
});
