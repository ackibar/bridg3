// Kaldığın işler kayıtları (src/devam.js, goc-039-devam.sql): Mac'te yazılan devam kaydı Win'de aynı kullanıcıya görünür
// (Mac kapalı olsa da sunucudan), başka kullanıcıya görünmez ve onun tarafından ezilemez; öbür cihaz alınca kaynak cihaz
// bunu görür; bitirilen kayıt listeden düşer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const OTURUM = 'aaaaaaaa-1111-2222-3333-444444444444';

test('devam kaydı: cihazlar arası görünür, alınır ve bitirilir', async () => {
  const t = await kullaniciOrtami();
  try {
    const mac = t.makine('Mac'), win = t.makine('Win');
    await mac.yokla(); await win.yokla();
    const yaz = await t.istek('POST', '/devam', { anahtar: mac.anahtar, govde: {
      cihaz: 'Mac', kullanici: 'yerel', oturum: OTURUM, makine: 'Mac', baslik: 'Kurgu revizesi', cwd: '/Volumes/MEDYA/proje',
      disk: { etiket: 'MEDYA', ic: ['proje'] }, git: { dal: 'wip/mac', sha: 'abc' }, not: '- Konu: kurgu', jsonl: true, ev: '/Users/kullanici', platform: 'darwin', zaman: Date.now(),
    } });
    assert.equal(yaz.kod, 200);

    // Win'de Orhan: kayıt (notu, disk etiketi ve git bilgisiyle) görünür.
    const winYerel = await t.istek('GET', '/devam?cihaz=Win&kullanici=yerel', { anahtar: win.anahtar });
    assert.equal(winYerel.kod, 200);
    assert.equal(winYerel.veri.kayitlar.length, 1);
    const k = winYerel.veri.kayitlar[0];
    assert.equal(k.oturum, OTURUM);
    assert.equal(k.not, '- Konu: kurgu');
    assert.deepEqual(k.disk, { etiket: 'MEDYA', ic: ['proje'] });
    assert.equal(k.git.dal, 'wip/mac');
    assert.equal(k.jsonl, true);
    assert.equal(k.cihaz, 'Mac');

    // Eski istemcinin gönderdiği kullanici alanı yok sayılır: kayıt herkese (tek kullanıcı) aynı görünür.
    const eski = await t.istek('GET', '/devam?cihaz=Win&kullanici=sema', { anahtar: win.anahtar });
    assert.equal(eski.veri.kayitlar.length, 1);

    // Win'de Orhan işi alır: Mac listeyi okuyunca alan cihazı görür.
    assert.equal((await t.istek('POST', `/devam/${OTURUM}/al`, { anahtar: win.anahtar, govde: { cihaz: 'Win', kullanici: 'yerel' } })).kod, 200);
    const macYerel = await t.istek('GET', '/devam?cihaz=Mac&kullanici=yerel', { anahtar: mac.anahtar });
    assert.equal(macYerel.veri.kayitlar[0].alan_cihaz, 'Win');

    // Geçersiz oturum kimliği reddedilir.
    assert.equal((await t.istek('POST', '/devam', { anahtar: mac.anahtar, govde: { cihaz: 'Mac', kullanici: 'yerel', oturum: '../x' } })).kod, 400);

    // Bitirilen kayıt listeden düşer.
    assert.equal((await t.istek('POST', `/devam/${OTURUM}/bitir`, { anahtar: win.anahtar, govde: { cihaz: 'Win', kullanici: 'yerel' } })).kod, 200);
    assert.deepEqual((await t.istek('GET', '/devam?cihaz=Win&kullanici=yerel', { anahtar: win.anahtar })).veri.kayitlar, []);

    // Yeni not yazılınca kayıt yeniden açılır ve alan cihaz sıfırlanır.
    await t.istek('POST', '/devam', { anahtar: mac.anahtar, govde: { cihaz: 'Mac', kullanici: 'yerel', oturum: OTURUM, not: 'yeni not', zaman: Date.now() } });
    const son = (await t.istek('GET', '/devam?cihaz=Win&kullanici=yerel', { anahtar: win.anahtar })).veri.kayitlar;
    assert.equal(son.length, 1);
    assert.equal(son[0].not, 'yeni not');
    assert.equal(son[0].alan_cihaz, null);
  } finally { t.kapat(); }
});

test('devam kaydı: anahtarsız istek reddedilir', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const r = await t.istek('GET', '/devam?cihaz=Mac&kullanici=yerel');
    assert.ok(r.kod >= 400);
  } finally { t.kapat(); }
});
