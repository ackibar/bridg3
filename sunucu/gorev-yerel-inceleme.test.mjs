// Mac içi görev özeti, inceleme düzeltmeleri: sahiplik, gönderen alanı, eski özetin atlanması, seyrek nabız ve oturum,
// telefonun reddi. Geçici SQLite ve deneme Worker'ı; gerçek sunucuya yazılmaz. node --test sunucu/gorev-yerel-inceleme.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const ID = 'y-0123456789abcdef';
const ozet = (ek = {}) => ({ id: ID, kimden: 'Mac', kime: 'Mac-2', baslik: 'Yerel iş', metin: 'ayrıntı', durum: 'bekliyor', olusma: 1000, guncel: 1000, imzali: true, ...ek });

// Mac ve Mac-2 aynı makinenin yuvaları, Win-2 başka makine.
async function kur() {
  const t = await kullaniciOrtami({ sema: false });
  const m = { Mac: t.makine('Mac'), 'Mac-2': t.makine('Mac-2'), 'Win-2': t.makine('Win-2') };
  for (const x of Object.values(m)) await x.yokla();
  t.db.prepare("UPDATE cihazlar SET makine = 'Studio' WHERE ad IN ('Mac', 'Mac-2')").run();
  t.db.prepare("UPDATE cihazlar SET makine = 'Ofis' WHERE ad = 'Win-2'").run();
  const yaz = (cihaz, g) => t.istek('POST', '/gorev-yerel', { anahtar: m[cihaz].anahtar, govde: g });
  const satir = () => t.db.prepare('SELECT * FROM gorevler WHERE id = ?').get(ID);
  return { t, yaz, satir };
}

test('2. başka makine var olan y- satırını güncelleyemez; gönderen ve alıcı yuva güncelleyebilir', async () => {
  const { t, yaz, satir } = await kur();
  try {
    assert.equal((await yaz('Mac', ozet())).kod, 200);
    const r = await yaz('Win-2', ozet({ durum: 'iptal', guncel: 2000 }));
    assert.equal(r.kod, 403);
    assert.equal((await yaz('Win-2', ozet({ durum: 'bitti', rapor: 'ezildi', guncel: 2000 }))).kod, 403);
    assert.equal(satir().durum, 'bekliyor');
    assert.equal(satir().rapor, null);
    assert.equal((await yaz('Mac-2', ozet({ durum: 'basladi', guncel: 2000 }))).kod, 200);
    assert.equal(satir().durum, 'basladi');
  } finally { await t.kapat?.(); }
});

test('2. yeni satırda kimden ve kime aynı makinenin yuvası olmalı, yazan taraflardan biri olmalı', async () => {
  const { t, yaz, satir } = await kur();
  try {
    assert.equal((await yaz('Win-2', ozet({ kimden: 'Win-2', kime: 'Mac' }))).kod, 403, 'farklı makineler');
    assert.equal((await yaz('Win-2', ozet({ kimden: 'Mac', kime: 'Mac-2' }))).kod, 403, 'yazan taraf değil');
    assert.equal(satir(), undefined);
    assert.equal((await yaz('Mac', ozet())).kod, 200);
  } finally { await t.kapat?.(); }
});

test('3. özeti ilk alıcı yazarsa gönderen alanı kimden olur', async () => {
  const { t, yaz, satir } = await kur();
  try {
    assert.equal((await yaz('Mac-2', ozet({ gonderen: 'Mac', durum: 'basladi' }))).kod, 200);
    assert.deepEqual([satir().kimden, satir().kime], ['Mac', 'Mac-2']);
    // Sonraki özetlerde gövdedeki gonderen satırı değiştirmez.
    await yaz('Mac-2', ozet({ gonderen: 'Win-2', durum: 'bitti', guncel: 3000 }));
    assert.equal(satir().kimden, 'Mac');
  } finally { await t.kapat?.(); }
});

test('4. satırdakinden eski guncel taşıyan özet atlanır', async () => {
  const { t, yaz, satir } = await kur();
  try {
    await yaz('Mac', ozet());
    await yaz('Mac-2', ozet({ durum: 'bitti', rapor: 'tamam', guncel: 5000 }));
    const r = await yaz('Mac-2', ozet({ durum: 'basladi', guncel: 3000 }));
    assert.equal(r.kod, 200);
    assert.equal(satir().durum, 'bitti');
    assert.equal(satir().guncel, 5000);
  } finally { await t.kapat?.(); }
});

test('6. seyrek nabız özeti aynı durumda guncel ve oturumu yazar; işçi oturumu tanınır', async () => {
  const { t, yaz, satir } = await kur();
  try {
    await yaz('Mac', ozet());
    await yaz('Mac-2', ozet({ durum: 'basladi', guncel: 2000 }));
    assert.equal(satir().oturum, null);
    const simdi = Date.now();
    await yaz('Mac-2', ozet({ durum: 'basladi', guncel: simdi - 5000, oturum: 'oturum-9', rapor: 'adım 4' }));
    assert.equal(satir().oturum, 'oturum-9');
    assert.equal(satir().guncel, simdi - 5000);
    assert.equal(satir().rapor, 'adım 4');
    const { takiliMi } = await import('./src/takili.js');
    assert.equal(takiliMi(satir(), simdi), false);
    assert.equal((await yaz('Mac-2', ozet({ durum: 'basladi', guncel: simdi - 4000, oturum: '../kotu' }))).kod, 200);
    assert.equal(satir().oturum, 'oturum-9', 'geçersiz oturum yok sayılır');
  } finally { await t.kapat?.(); }
});

test('5. telefonun reddi makinenin eski özetiyle ezilmez, makine reddi öğrenir', async () => {
  const { t, yaz, satir } = await kur();
  try {
    await yaz('Mac', ozet());
    t.db.prepare("UPDATE gorevler SET durum = 'reddedildi' WHERE id = ?").run(ID);
    const r = await yaz('Mac-2', ozet({ durum: 'basladi', guncel: Date.now() }));
    assert.equal(r.veri.durum, 'reddedildi');
    assert.equal(satir().durum, 'reddedildi');
  } finally { await t.kapat?.(); }
});
