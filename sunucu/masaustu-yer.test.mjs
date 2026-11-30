// VS Code'dan çıkış: telefon komutunun yeri 'masaustu' (Bridg3 masaüstü) ya da 'arka'; eski istemcinin 'vscode'u
// masaüstünün takma adıdır. node --test sunucu/masaustu-yer.test.mjs — geçici SQLite (kullanici-ortam.mjs), ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const oku = ad => fs.readFileSync(new URL(ad, import.meta.url), 'utf8');

async function kur() {
  const t = await kullaniciOrtami({ sema: false });
  const yerel = await t.telefon('Orhan telefonu', 'yerel');
  const mac = t.makine('Mac', { guvenilen: [yerel] });
  await mac.yokla();
  await mac.gonder('/olay', { oturum: 'o1', olay: 'basladi', cwd: '/ev/proje', zaman: Date.now() });
  const komut = async (yol, govde, niyet) => {
    const r = await yerel.api('POST', yol, { ...govde, imzali: await yerel.imzala(niyet) });
    assert.equal(r.kod, 200, r.veri.hata);
    return t.sql('SELECT yer, tur FROM komutlar WHERE id = ?', r.veri.id)[0];
  };
  return { t, mac, komut };
}

test('yeni oturum: yer verilmezse ya da eski "vscode" gelirse masaustu; "arka" korunur', async () => {
  const { t, komut } = await kur();
  try {
    const yeni = yer => komut('/komut', { cihaz: 'Mac', cwd: '/ev/proje', metin: 'iş', yer }, { tur: 'yeni', cihaz: 'Mac', cwd: '/ev/proje', metin: 'iş', yer });
    assert.equal((await yeni(undefined)).yer, 'masaustu');
    assert.equal((await yeni('masaustu')).yer, 'masaustu');
    assert.equal((await yeni('vscode')).yer, 'masaustu');
    assert.equal((await yeni('arka')).yer, 'arka');
  } finally { t.kapat(); }
});

test('sürdürme: "masaustu" ve eski "vscode" masaüstünde sürdürür; yer yoksa arka planda', async () => {
  const { t, komut } = await kur();
  try {
    const surdur = yer => komut('/oturum/o1/surdur', { metin: 'devam', yer }, { tur: 'surdur', oturum: 'o1', metin: 'devam', yer });
    assert.deepEqual({ ...(await surdur('masaustu')) }, { yer: 'masaustu', tur: 'surdur' });
    assert.deepEqual({ ...(await surdur('vscode')) }, { yer: 'masaustu', tur: 'surdur' });
    assert.equal((await surdur(undefined)).yer, 'arka');
  } finally { t.kapat(); }
});

test('masaüstünde gönderilen istem telefon komutuna bağlanır; eski "vscode" kayıtları da', async () => {
  const { t, mac } = await kur();
  try {
    const simdi = Date.now();
    t.ekle("INSERT INTO komutlar (id, cihaz, tur, metin, yer, durum, olusma, guncel, kullanici) VALUES ('k-yeni', 'Mac', 'yeni', 'masaüstü işi', 'masaustu', 'alindi', ?, ?, 'yerel')", simdi, simdi);
    t.ekle("INSERT INTO komutlar (id, cihaz, tur, metin, yer, durum, olusma, guncel, kullanici) VALUES ('k-eski', 'Mac', 'yeni', 'eski istemci işi', 'vscode', 'alindi', ?, ?, 'yerel')", simdi, simdi);
    await mac.gonder('/olay', { oturum: 'o2', olay: 'istem', metin: 'masaüstü işi', cwd: '/ev/proje', zaman: simdi });
    await mac.gonder('/olay', { oturum: 'o3', olay: 'istem', metin: 'eski istemci işi', cwd: '/ev/proje', zaman: simdi });
    const k = id => t.sql('SELECT oturum, durum, sonuc FROM komutlar WHERE id = ?', id)[0];
    assert.equal(k('k-yeni').oturum, 'o2');
    assert.equal(k('k-yeni').durum, 'bitti');
    assert.match(k('k-yeni').sonuc, /neden\.masaustu_calisiyor/);
    assert.equal(k('k-eski').oturum, 'o3');
    assert.equal(t.sql("SELECT kaynak FROM oturumlar WHERE id = 'o2'")[0].kaynak, 'telefon');
  } finally { t.kapat(); }
});

test('arayüz masaüstü değerini gönderir; yeni anahtarlar iki dilde, eskiler de masaüstü dilinde duruyor', async () => {
  const ekranlar = oku('./public/ekranlar.js'), sw = oku('./public/sw.js');
  assert.ok(ekranlar.includes(`<option value="masaustu">\${t('yeni.yer.masaustu')}</option>`));
  assert.ok(!/['"]vscode['"]/.test(ekranlar) && !/['"]vscode['"]/.test(sw));
  assert.ok(sw.includes("yer: 'masaustu'"));
  const { default: tr } = await import('../ortak/dil/tr.js');
  const { default: en } = await import('../ortak/dil/en.js');
  const yeni = ['oturum.not.masaustu', 'oturum.ad_degisti_masaustu', 'oturum.masaustu_aciliyor', 'yeni.yer.masaustu', 'neden.masaustu_aciliyor', 'neden.masaustu_calisiyor'];
  const eski = ['oturum.not.vscode', 'oturum.ad_degisti_vscode', 'oturum.vscode_aciliyor', 'yeni.yer.vscode', 'neden.vscode_aciliyor', 'neden.vscode_calisiyor',
    'oturum.not.kapandi', 'oturum.yeni_ad', 'yeni.ipucu', 'eklenti.sikistir_sor', 'makine.cli.kurulmamis'];
  for (const s of [tr, en]) {
    for (const k of yeni) assert.ok(s[k], k);
    for (const k of [...yeni, ...eski]) assert.ok(!/VS Code/.test(s[k]), k);
  }
  for (const [e, y] of [['oturum.vscode_aciliyor', 'oturum.masaustu_aciliyor'], ['neden.vscode_calisiyor', 'neden.masaustu_calisiyor']]) assert.equal(tr[e], tr[y]);
});
