'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { kipAyarla } = require('../ana/isciler');
const { karar } = require('../../yerel/vites');

function geciciAyar(ayar) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'vites-kip-'));
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify(ayar));
  return dizin;
}

test('kip yazımı atomiktir ve köprü ayarının diğer alanlarını ve hesap kiplerini korur', () => {
  const onceki = { sunucu: 'https://kopru.invalid', digerAyar: 'koru', tema: 'koyu',
    vites_kip: 'otomatik', vites_hedef: 92, vites_hesaplar: { 'Mac-CX': { kip: 'tam', hedef: 100 }, 'Mac-2': { hedef: 80 } } };
  const dizin = geciciAyar(onceki);
  try {
    kipAyarla({ dizin, kip: 'sakin' });
    let kayit = JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8'));
    assert.deepEqual(kayit, { ...onceki, vites_kip: 'sakin' });
    kipAyarla({ dizin, hesap: 'Mac-2', kip: 'tam' });
    kayit = JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8'));
    assert.deepEqual(kayit.vites_hesaplar, { 'Mac-CX': { kip: 'tam', hedef: 100 }, 'Mac-2': { hedef: 80, kip: 'tam' } });
    kipAyarla({ dizin, hesap: 'Mac-2', kip: 'genel' });
    kayit = JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8'));
    assert.deepEqual(kayit.vites_hesaplar, { 'Mac-CX': { kip: 'tam', hedef: 100 }, 'Mac-2': { hedef: 80 } });
  } finally { fs.rmSync(dizin, { recursive: true, force: true }); }
});

test('hesap menüsü mevcut Mac-CX tam kipini ve genel varsayılanını gösterir', async () => {
  const { isciKartlari, gizliIsciAyarla } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-mantik.js')).href);
  gizliIsciAyarla([]); // Codex kartı da sınanır
  const kartlar = isciKartlari({ vitesHesaplar: { 'Mac-CX': 'tam' } }).isciler;
  assert.equal(kartlar.find(k => k.id === 'Mac-CX').vitesKip, 'tam');
  assert.equal(kartlar.find(k => k.id === 'Mac-2').vitesKip, 'genel');
});

test('hesaba özel kip genel kipi ezer ve değişiklik sonrası karar yenilenir', () => {
  const dizin = geciciAyar({ vites_kip: 'otomatik', vites_hesaplar: { 'Mac-CX': { kip: 'tam' } } });
  const simdi = Date.UTC(2026, 9, 19);
  const olcumler = [{ hesap: 'Mac-CX', pencere: 'hafta', yuzde: 5, sifirlanma: simdi + 3.5 * 86400000, okunma: simdi }];
  const oku = () => JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8'));
  try {
    const tam = karar(olcumler, oku(), simdi)[0];
    assert.equal(tam.vites, 'yuksek');
    assert.equal(tam.model, 'guclu');
    kipAyarla({ dizin, hesap: 'Mac-CX', kip: 'sakin' });
    const sakin = karar(olcumler, oku(), simdi)[0];
    assert.equal(sakin.vites, 'normal');
    assert.equal(sakin.model, 'ucuz');
    assert.notDeepEqual(sakin, tam);
    assert.equal(karar(olcumler, { ...oku(), vites_kip: 'sakin', vites_hesaplar: {} }, simdi)[0].vites, 'normal', 'hesap genel kipi kullanır');
  } finally { fs.rmSync(dizin, { recursive: true, force: true }); }
});
