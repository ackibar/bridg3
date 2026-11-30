// Görev başlatma onayı (yerel/gorev-onay.js): işçi yuvasına gelen görev "GorevOnay" izin kaydı olarak telefona düşer.
// Sahte oturum oluşmaz; bekleyen onaylar listesinde görünür, push "kimden → kime · Görev onayı" başlığıyla gider,
// telefon reddedince kayıt "red" olur, makine vazgeçince "gecti" ve telefondaki bildirim kapanır.
// Gerçek sunucuya yazılmaz, push gönderilmez (kullanici-ortam.mjs). node --test sunucu/gorev-onay.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const OZET = 'Rapor yaz\nMac → Mac-GM\n\nHaftalık raporu hazırla.';

test('görev onayı: telefona bildirim ve bekleyen listesi; sahte oturum yok; telefon reddedince kayıt red olur', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const yerel = await t.telefon('Orhan telefonu', 'yerel');
    const mac = t.makine('Mac-GM', { guvenilen: [yerel] });
    await mac.yokla();
    t.bildirimAl();
    const { id } = await mac.gonder('/izin', { oturum: 'gorev-g1', arac: 'GorevOnay', gonderen: 'Mac', ozet: OZET });
    assert.ok(id);
    assert.deepEqual(t.sql("SELECT id FROM oturumlar WHERE id = 'gorev-g1'"), []);
    assert.deepEqual(t.sql("SELECT oturum FROM olaylar WHERE oturum = 'gorev-g1'"), []);
    const b = t.bildirimAl().filter(x => x.veri.tur === 'izin');
    assert.equal(b.length, 1);
    assert.equal(b[0].veri.baslik, 'Mac → Mac-GM');
    assert.equal(b[0].veri.govde, 'İzin: Rapor yaz (+3 satır)');
    assert.equal(b[0].veri.tam, false, 'bildirimden onay düğmesi konmaz: görev metni uygulamada okunur');
    const liste = (await yerel.api('GET', '/durum')).veri.izinler;
    assert.deepEqual(liste.map(i => [i.id, i.arac, i.durum]), [[id, 'GorevOnay', 'bekliyor']]);
    // Telefon reddeder (imzasız red geçerli).
    assert.equal((await yerel.api('POST', `/izin/${id}`, { karar: 'red' })).kod, 200);
    const oku = await t.istek('GET', `/izin/${id}`, { anahtar: mac.anahtar });
    assert.equal(oku.veri.durum, 'red');
    assert.deepEqual((await yerel.api('GET', '/durum')).veri.izinler, []);
  } finally { t.kapat(); }
});

test('görev onayı: makine vazgeçince kayıt "gecti" olur ve telefondaki bildirim kapanır', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const yerel = await t.telefon('Orhan telefonu', 'yerel');
    const mac = t.makine('Mac-GM', { guvenilen: [yerel] });
    await mac.yokla();
    const { id } = await mac.gonder('/izin', { oturum: 'gorev-g2', arac: 'GorevOnay', gonderen: 'Mac', ozet: OZET });
    t.bildirimAl();
    assert.equal((await mac.gonder(`/izin/${id}/vazgec`, {})).ok, true);
    assert.equal((await t.istek('GET', `/izin/${id}`, { anahtar: mac.anahtar })).veri.durum, 'gecti');
    assert.ok(t.bildirimAl().some(x => x.veri.tur === 'kapat' && x.veri.etiket === `izin-${id}`));
    assert.deepEqual((await yerel.api('GET', '/durum')).veri.izinler, []);
  } finally { t.kapat(); }
});
