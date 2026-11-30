// Mac içi görevlerin telefon özeti (sunucu/src/gorev-yerel.js): görev sunucuda yalnız özet olarak durur; yazma yalnız durum
// değişince gelir, telefon iptali makinenin eski durumuyla ezilmez, haber yalnız telefonlara gider.
// Geçici SQLite ve deneme Worker'ı (kullanici-ortam.mjs); gerçek sunucuya yazılmaz. node --test sunucu/gorev-yerel.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const ID = 'y-0123456789abcdef';
const ozet = (ek = {}) => ({ id: ID, kimden: 'Mac', kime: 'Mac-2', baslik: 'Yerel iş', metin: 'ayrıntı', durum: 'bekliyor', olusma: 1000, guncel: 1000, imzali: true, ...ek });

test('özet eklenir, durum değişince güncellenir, aynı durum tekrarında satır değişmez', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const mac = t.makine('Mac');
    await mac.yokla();
    await t.makine('Mac-2').yokla();
    t.db.prepare("UPDATE cihazlar SET makine = 'Studio' WHERE ad IN ('Mac', 'Mac-2')").run(); // aynı makinenin yuvaları
    const yaz = g => t.istek('POST', '/gorev-yerel', { anahtar: mac.anahtar, govde: { cihaz: 'Mac', ...g } });
    let r = await yaz(ozet());
    assert.equal(r.kod, 200, r.veri.hata);
    assert.equal(t.db.prepare('SELECT durum FROM gorevler WHERE id = ?').get(ID).durum, 'bekliyor');
    r = await yaz(ozet({ durum: 'basladi', guncel: 2000 }));
    assert.equal(r.kod, 200);
    assert.equal(t.db.prepare('SELECT durum FROM gorevler WHERE id = ?').get(ID).durum, 'basladi');
    const once = t.db.prepare('SELECT guncel FROM gorevler WHERE id = ?').get(ID).guncel;
    await yaz(ozet({ durum: 'basladi', guncel: 3000 }));
    assert.equal(t.db.prepare('SELECT guncel FROM gorevler WHERE id = ?').get(ID).guncel, once, 'aynı durum satırı değiştirmez');
    await yaz(ozet({ durum: 'bitti', rapor: 'tamam', guncel: 4000 }));
    assert.equal(t.db.prepare('SELECT durum, rapor FROM gorevler WHERE id = ?').get(ID).rapor, 'tamam');
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM gorevler WHERE id = ?').get(ID).n, 1);
  } finally { await t.kapat?.(); }
});

test('telefonun iptali makinenin eski durumuyla ezilmez; geçersiz kimlik ve durum reddedilir', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const mac = t.makine('Mac');
    await mac.yokla();
    await t.makine('Mac-2').yokla();
    t.db.prepare("UPDATE cihazlar SET makine = 'Studio' WHERE ad IN ('Mac', 'Mac-2')").run(); // aynı makinenin yuvaları
    const yaz = g => t.istek('POST', '/gorev-yerel', { anahtar: mac.anahtar, govde: { cihaz: 'Mac', ...g } });
    await yaz(ozet({ durum: 'basladi', guncel: 2000 }));
    t.db.prepare("UPDATE gorevler SET durum = 'iptal' WHERE id = ?").run(ID); // telefon iptal etti
    const r = await yaz(ozet({ durum: 'bitti', guncel: 5000 }));
    assert.equal(r.veri.durum, 'iptal', 'makine iptali öğrenir');
    assert.equal(t.db.prepare('SELECT durum FROM gorevler WHERE id = ?').get(ID).durum, 'iptal');
    assert.equal((await yaz(ozet({ id: 'abc' }))).kod, 400);
    assert.equal((await yaz(ozet({ durum: 'yok' }))).kod, 400);
    assert.equal((await yaz(ozet({ baslik: '' }))).kod, 400);
  } finally { await t.kapat?.(); }
});
