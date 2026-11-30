// Canlı yayının haber türleri: node --test sunucu/yayin.test.mjs
// Worker geçici SQLite ile (terminal-ortam.mjs, dosya-ortam.mjs); Durable Object yerine kayıt (yayin-kayit.mjs). Ağ yok.
//   haber biçimi eski alanları korur (tur 'degisti', yol, zaman) ve kaynak/id/cihaz/kim ekler
//   terminal ve dosya işi: yeni iş herkese (cihaz alanıyla), alındı/çıktı/sonuç yalnız işi başlatan telefona
//   kütüphane: makinenin tek tek yazmaları sessiz, senkron turu bitince tek haber

import test from 'node:test';
import assert from 'node:assert/strict';
import { ortamKur } from './terminal-ortam.mjs';
import { ortamKur as dosyaOrtami, agacKur } from './dosya-ortam.mjs';

const { olayKaynagi, olay } = await import('./src/yayin.js');

async function kur() {
  const o = await ortamKur();
  const tel = await o.telefon();
  const mac = o.makine('Mac', { guvenilen: [tel], ayar: { terminal_telefon: true } });
  await mac.yokla(); // çevrimiçi olsun
  o.yayin.temizle();
  // Makine, servisin yaptığını adım adım: /cihaz (iş alınır, çalıştırılmaz), sonra çıktı uçları.
  const cihaz = () => o.istek('GET', '/cihaz?cihaz=Mac', { anahtar: mac.anahtar });
  const makineYaz = (yol, govde) => o.istek('POST', yol, { anahtar: mac.anahtar, govde: { cihaz: 'Mac', ...govde } });
  return { ...o, tel, mac, cihaz, makineYaz };
}

test('kaynak yoldan çıkar; haber eski alanları (tur, yol, zaman) korur', () => {
  const beklenen = {
    '/t/gorev': 'gorev', '/gorev/abc': 'gorev', '/gorev/abc/nabiz': 'gorev', '/t/terminal': 'terminal', '/terminal/ab12/cikti': 'terminal',
    '/t/dosya-is': 'dosya_is', '/dosya-is/ab/sonuc': 'dosya_is', '/t/dosya-yukle': 'dosya_is', '/t/kutuphane': 'kutuphane',
    '/kutuphane/esitlendi': 'kutuphane', '/dosya': 'dosya', '/dosya/x/alindi': 'dosya', '/t/acil': 'acil', '/acil': 'acil',
    '/t/erisim': 'erisim', '/erisim/durum': 'erisim', '/t/kilit/onay': 'kilit', '/olay': 'oturum', '/t/izin/x': 'oturum',
    '/t/rutin': 'rutin', '/t/hesap/h1/ad': 'ayar', '/nabiz': 'diger', '/t/uzakta': 'diger',
  };
  for (const [yol, k] of Object.entries(beklenen)) assert.equal(olayKaynagi(yol), k, yol);
  const o = olay('/t/terminal', { id: 'ab', cihaz: 'Mac', kim: undefined, hedef: ['telefon:x'] });
  assert.equal(o.tur, 'degisti');
  assert.equal(o.yol, '/t/terminal');
  assert.ok(Number.isFinite(o.zaman));
  assert.deepEqual({ kaynak: o.kaynak, id: o.id, cihaz: o.cihaz }, { kaynak: 'terminal', id: 'ab', cihaz: 'Mac' });
  assert.ok(!('kim' in o) && !('hedef' in o), 'boş alan ve hedef habere girmez');
});

test('genel yazma: kaynaklı haber herkese; makinenin yazdığında kim alanı', async () => {
  const { tel, makineYaz, yayin } = await kur();
  assert.equal((await tel.api('POST', '/uzakta', { kip: '1' })).kod, 200);
  const n = await makineYaz('/nabiz', {});
  assert.equal(n.kod, 200, JSON.stringify(n.veri));
  const [u, m] = yayin.yayinlar;
  assert.deepEqual([u.veri.tur, u.veri.yol, u.veri.kaynak, u.etiketler], ['degisti', '/t/uzakta', 'diger', null]);
  assert.deepEqual([m.veri.yol, m.veri.kaynak, m.veri.kim, m.etiketler], ['/nabiz', 'diger', 'Mac', null]);
  // GET yayınlanmaz.
  yayin.temizle();
  await tel.api('GET', '/durum');
  assert.equal(yayin.yayinlar.length, 0);
});

test('terminal: yeni iş herkese (cihaz ile); alındı, çıktı, durum ve bitiş yalnız işi başlatan telefona', async () => {
  const { tel, cihaz, makineYaz, yayin } = await kur();
  const r = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo a' }) });
  assert.equal(r.kod, 200, JSON.stringify(r.veri));
  const id = r.veri.id, hedef = [`telefon:${tel.id}`];
  assert.deepEqual(yayin.yayinlar.map(y => [y.veri.kaynak, y.veri.id, y.veri.cihaz, y.etiketler]), [['terminal', id, 'Mac', null]]);

  yayin.temizle();
  const c = await cihaz();
  assert.equal(c.veri.terminal.length, 1);
  assert.deepEqual(yayin.yayinlar.map(y => [y.veri.kaynak, y.veri.id, y.etiketler]), [['terminal', id, hedef]], 'alındı telefona');

  yayin.temizle();
  assert.equal((await makineYaz(`/terminal/${id}/durum`, { durum: 'calisiyor' })).kod, 200);
  assert.equal((await makineYaz(`/terminal/${id}/cikti`, { parcalar: [{ sira: 1, akis: 'stdout', veri: 'a\n' }] })).kod, 200);
  assert.equal((await makineYaz(`/terminal/${id}/cikti`, { parcalar: [] })).kod, 200); // nabız: haber yok
  assert.equal((await makineYaz(`/terminal/${id}/durum`, { durum: 'calisiyor' })).kod, 200); // değişmedi: haber yok
  assert.equal((await makineYaz(`/terminal/${id}/bitti`, { durum: 'bitti', kod: 0, sure: 5 })).kod, 200);
  assert.equal((await makineYaz(`/terminal/${id}/cikti`, { parcalar: [{ sira: 2, akis: 'stdout', veri: 'b' }] })).kod, 200); // bitmiş: haber yok
  assert.equal(yayin.yayinlar.length, 3, JSON.stringify(yayin.yayinlar));
  for (const y of yayin.yayinlar) {
    assert.deepEqual(y.etiketler, hedef, 'hedefli');
    assert.deepEqual([y.veri.tur, y.veri.kaynak, y.veri.id], ['degisti', 'terminal', id]);
  }

  // Durdurma: herkese, cihaz alanıyla (servis yalnız hedef makinede uyanır).
  const r2 = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'sleep 9' }) });
  yayin.temizle();
  assert.equal((await tel.api('POST', `/terminal/${r2.veri.id}/durdur`)).kod, 200);
  assert.deepEqual(yayin.yayinlar.map(y => [y.veri.kaynak, y.veri.id, y.veri.cihaz, y.etiketler]), [['terminal', r2.veri.id, 'Mac', null]]);
});

test('kütüphane: makinenin yazmaları sessiz; senkron turu sonunda tek haber; telefondan yazma kimlikle', async () => {
  const { tel, makineYaz, yayin } = await kur();
  for (let i = 0; i < 5; i++) {
    const r = await makineYaz('/kutuphane', { kategori: 'K', ad: `a${i}`, icerik: 'x', imza: { tur: 'ekip', hmac: '0'.repeat(64) } });
    assert.equal(r.kod, 200, JSON.stringify(r.veri));
  }
  assert.equal(yayin.yayinlar.length, 0, 'tek tek yazma yayınlanmaz');
  assert.equal((await makineYaz('/kutuphane/esitlendi', { degisiklik: 0 })).kod, 200);
  assert.equal((await makineYaz('/kutuphane/esitlendi', {})).kod, 200); // eski makine
  assert.equal(yayin.yayinlar.length, 0, 'değişiklik yoksa haber yok');
  assert.equal((await makineYaz('/kutuphane/esitlendi', { degisiklik: 5 })).kod, 200);
  assert.deepEqual(yayin.yayinlar.map(y => [y.veri.tur, y.veri.kaynak, y.veri.kim, y.etiketler]), [['degisti', 'kutuphane', 'Mac', null]]);

  yayin.temizle();
  const r = await tel.api('POST', '/kutuphane', { kategori: 'K', ad: 'telefondan', icerik: 'y', imza: { tur: 'telefon' } });
  assert.equal(r.kod, 200);
  assert.deepEqual(yayin.yayinlar.map(y => [y.veri.kaynak, y.veri.id]), [['kutuphane', r.veri.id]]);
});

test('kütüphane: kısmi tur (hata) damgayı değiştirmez ama haber verir', async () => {
  const { makineYaz, yayin, sql } = await kur();
  assert.equal((await makineYaz('/kutuphane/esitlendi', { degisiklik: 2, kismi: true })).kod, 200);
  assert.equal(sql("SELECT COUNT(*) AS n FROM ayarlar WHERE anahtar = 'kutuphane_esitlendi'")[0].n, 0);
  assert.equal(yayin.yayinlar.length, 1);
  await makineYaz('/kutuphane/esitlendi', { degisiklik: 0 });
  assert.equal(sql("SELECT COUNT(*) AS n FROM ayarlar WHERE anahtar = 'kutuphane_esitlendi'")[0].n, 1);
});

test('dosya işi: yeni iş herkese (cihaz ile); yükleme sessiz; alındı ve sonuç yalnız işi başlatan telefona', async () => {
  const o = await dosyaOrtami();
  const tel = await o.telefon('Telefon');
  const mac = o.makine('Mac', { guvenilen: [tel] });
  await mac.yokla();
  const KOK = agacKur();
  o.yayin.temizle();
  const r = await tel.is({ cihaz: 'Mac', tur: 'dosya_liste', kok: KOK, yol: '' });
  assert.equal(r.kod, 200, JSON.stringify(r.veri));
  const id = r.veri.id, hedef = [`telefon:${tel.id}`];
  assert.deepEqual(o.yayin.yayinlar.map(y => [y.veri.kaynak, y.veri.id, y.veri.cihaz, y.etiketler]), [['dosya_is', id, 'Mac', null]]);
  o.yayin.temizle();
  await mac.yokla();
  assert.equal((await tel.api('GET', `/dosya-is/${id}`)).veri.is.durum, 'bitti');
  const isHaberleri = o.yayin.yayinlar.filter(y => y.veri.kaynak === 'dosya_is');
  assert.deepEqual(isHaberleri.map(y => [y.veri.id, y.etiketler]), [[id, hedef], [id, hedef]], 'alındı ve sonuç');
  o.yayin.temizle();
  assert.equal((await tel.ham('POST', '/dosya-yukle', Buffer.from('abc'))).kod, 200);
  assert.equal(o.yayin.yayinlar.length, 0, 'yükleme haber vermez');
});

test('süre dolumu: süreli uzak erişim açılınca bitişte haber zamanlanır (süresizde yok)', async () => {
  const { makineYaz, yayin } = await kur();
  const bitis = Date.now() + 3600 * 1000;
  assert.equal((await makineYaz('/erisim/durum', { acik: true, bitis, hangileri: ['rustdesk'] })).kod, 200);
  assert.deepEqual(yayin.zamanlilar.map(z => [z.zaman, z.veri.kaynak, z.veri.cihaz]), [[bitis + 1000, 'erisim', 'Mac']]);
  yayin.temizle();
  assert.equal((await makineYaz('/erisim/durum', { acik: true, bitis, hangileri: ['rustdesk'] })).kod, 200);
  assert.equal(yayin.zamanlilar.length, 0, 'aynı bitiş yeniden zamanlanmaz');
  assert.equal((await makineYaz('/erisim/durum', { acik: true, bitis: null, hangileri: ['rustdesk'] })).kod, 200);
  assert.equal(yayin.zamanlilar.length, 0, 'süresiz açmada dolum yok');
});
