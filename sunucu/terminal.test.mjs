// Telefondan terminal, sunucu tarafı: node --test sunucu/terminal.test.mjs
// Sunucu yalnız taşır ama bozuk ya da yetkisiz isteği kuyruğa almaz; komut metni D1'de kalmaz.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ortamKur, zamanIlerlet } from './terminal-ortam.mjs';

async function kur() {
  const o = await ortamKur();
  const tel = await o.telefon();
  const mac = o.makine('Mac', { guvenilen: [tel], ayar: { terminal_telefon: true } });
  await mac.yokla(); // çevrimiçi olsun
  return { ...o, tel, mac };
}

test('imzasız, başka türde, değiştirilmiş ya da eski niyet kuyruğa girmez', async () => {
  const { tel, sql } = await kur();
  assert.equal((await tel.api('POST', '/terminal', { komut: 'ls' })).kod, 400);
  assert.equal((await tel.api('POST', '/terminal', { imzali: await tel.imzala({ tur: 'yeni', cihaz: 'Mac', komut: 'ls', sure: 60000 }) })).kod, 400);
  const i = await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo a' });
  i.niyet.komut = 'echo b';
  assert.equal((await tel.api('POST', '/terminal', { imzali: i })).kod, 403);
  const eski = await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls', zaman: Date.now() - 3 * 60 * 1000 });
  assert.match((await tel.api('POST', '/terminal', { imzali: eski })).veri.hata, /eski/);
  assert.equal((await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls', sure: 1000 }) })).kod, 400);
  assert.equal(sql('SELECT COUNT(*) AS n FROM terminal_isler')[0].n, 0);
});

test('çevrimdışı cihaz 409; aynı nonce ikinci kez 409; kayıt tablosunda komut metni yok', async () => {
  const { tel, sql } = await kur();
  const r1 = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'PC1', komut: 'ls' }) });
  assert.equal(r1.kod, 409);
  const i = await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo gizli-komut-metni' });
  assert.equal((await tel.api('POST', '/terminal', { imzali: i })).kod, 200);
  assert.equal((await tel.api('POST', '/terminal', { imzali: i })).kod, 409);
  assert.ok(!JSON.stringify(sql('SELECT * FROM kayit')).includes('gizli-komut-metni'));
});

test('makine alınca niyet (komut metni) silinir; durdurulan bekleyen iş hiç teslim edilmez', async () => {
  const { tel, mac, sql, istek } = await kur();
  const { veri: { id } } = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo gizli-komut-metni' }) });
  assert.ok(JSON.stringify(sql('SELECT * FROM terminal_isler')).includes('gizli-komut-metni'));
  const r = await istek('GET', '/cihaz?cihaz=Mac', { anahtar: mac.anahtar });
  assert.deepEqual(r.veri.terminal.map(x => x.id), [id]);
  assert.match(r.veri.terminal[0].niyet, /gizli-komut-metni/);
  assert.ok(!JSON.stringify(sql('SELECT * FROM terminal_isler')).includes('gizli-komut-metni'));
  // Bekleyen iş durdurulursa hiç teslim edilmez.
  const { veri: { id: id2 } } = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) });
  assert.equal((await tel.api('POST', `/terminal/${id2}/durdur`)).kod, 200);
  assert.deepEqual((await istek('GET', '/cihaz?cihaz=Mac', { anahtar: mac.anahtar })).veri.terminal, []);
  assert.equal((await tel.api('GET', `/terminal/${id2}`)).veri.is.durum, 'durduruldu');
});

test('işi yalnız başlatan telefon okur/durdurur; yalnız hedef makine yazar', async () => {
  const o = await kur();
  const diger = await o.telefon('Öbür');
  const sema = o.makine('PC1', { guvenilen: [o.tel] });
  await sema.yokla();
  const { veri: { id } } = await o.tel.api('POST', '/terminal', { imzali: await o.tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) });
  assert.equal((await diger.api('GET', `/terminal/${id}`)).kod, 404);
  assert.equal((await diger.api('POST', `/terminal/${id}/durdur`)).kod, 409);
  await assert.rejects(sema.gonder(`/terminal/${id}/cikti`, { parcalar: [{ sira: 1, akis: 'stdout', veri: 'sahte' }] }), /başka cihaz/);
  await assert.rejects(sema.gonder(`/terminal/${id}/bitti`, { durum: 'bitti', kod: 0 }), /başka cihaz/);
  assert.equal((await o.tel.api('GET', `/terminal/${id}`)).veri.parcalar.length, 0);
});

test('acil durdurma: yeni istek 423, bekleyen iptal, çalışana durdurma işareti', async () => {
  const { tel, mac, istek } = await kur();
  const { veri: { id } } = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) });
  await istek('GET', '/cihaz?cihaz=Mac', { anahtar: mac.anahtar }); // alındı (çalışıyor sayılır)
  const { veri: { id: id2 } } = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) });
  assert.equal((await tel.api('POST', '/acil')).kod, 200);
  assert.equal((await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) })).kod, 423);
  assert.equal((await tel.api('GET', `/terminal/${id2}`)).veri.is.durum, 'hata');
  assert.equal((await tel.api('GET', `/terminal/${id}`)).veri.is.durdur, true);
  const y = await istek('GET', '/cihaz?cihaz=Mac', { anahtar: mac.anahtar });
  assert.deepEqual(y.veri.terminal, []);
  assert.deepEqual(y.veri.terminalDurdur, [id]);
  assert.deepEqual(await mac.gonder(`/terminal/${id}/cikti`, { parcalar: [] }), { durdur: true, acil: true });
});

test('parmak izi kilidi olan telefonda onay 10 dakikadan eskiyse terminal yeniden parmak izi ister', async () => {
  const { tel, env, istek } = await kur();
  const onay = 'a'.repeat(43);
  const ozet = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(onay)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const kilitle = bas => env.DB.db.prepare('UPDATE telefonlar SET kilit_id = ?, onay_ozet = ?, onay_bas = ?, onay_son = ? WHERE id = ?').run('k'.repeat(20), ozet, bas, Date.now(), tel.id);
  // Geçerli genel onay (x-onay, kilit.js) var ama 11 dakika önce alınmış: terminal yeniden parmak izi ister.
  const gonder = async () => istek('POST', '/t/terminal', { anahtar: tel.token, basliklar: { 'x-onay': onay }, govde: { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) } });
  kilitle(Date.now() - 11 * 60 * 1000);
  const r = await gonder();
  assert.equal(r.kod, 403);
  assert.equal(r.veri.onayGerekli, true);
  // Taze onayla geçer.
  kilitle(Date.now() - 60 * 1000);
  assert.equal((await gonder()).kod, 200);
});

test('cron: 2 dakikada alınmayan iş düşer; 1 saat etkinliği olmayan iş çıktısıyla silinir', async () => {
  const { tel, mac, cron, sql, istek } = await kur();
  const { veri: { id } } = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) });
  zamanIlerlet(3 * 60 * 1000);
  await cron();
  assert.equal(sql('SELECT durum, niyet FROM terminal_isler WHERE id = ?', id)[0].durum, 'hata');
  assert.equal(sql('SELECT niyet FROM terminal_isler WHERE id = ?', id)[0].niyet, null);
  await mac.yokla();
  const { veri: { id: id2 } } = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'ls' }) });
  await assert.rejects(mac.gonder(`/terminal/${id2}/cikti`, { parcalar: [{ sira: 1, akis: 'stdout', veri: 'x' }] }), /alınmadı/);
  await istek('GET', '/cihaz?cihaz=Mac', { anahtar: mac.anahtar }); // makine aldı
  await mac.gonder(`/terminal/${id2}/cikti`, { parcalar: [{ sira: 1, akis: 'stdout', veri: 'x' }] });
  zamanIlerlet(30 * 60 * 1000);
  await cron();
  assert.equal(sql('SELECT COUNT(*) AS n FROM terminal_isler')[0].n, 2);
  zamanIlerlet(31 * 60 * 1000);
  await cron();
  assert.equal(sql('SELECT COUNT(*) AS n FROM terminal_isler')[0].n, 0);
  assert.equal(sql('SELECT COUNT(*) AS n FROM terminal_cikti')[0].n, 0);
});
