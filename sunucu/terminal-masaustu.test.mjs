// Masaüstünden terminal, sunucu tarafı: node --test sunucu/terminal-masaustu.test.mjs
// Bridg3 masaüstü telefon gibi eşleşir (tur 'masaustu', Windows Hello RSA anahtarı); belirteci yalnız terminal
// uçlarına girer; niyeti Hello oturum belgesiyle doğrulanır. Telefon akışı (eşleşme, imza) değişmez.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ortamKur } from './terminal-ortam.mjs';

async function kur({ onayla = true, kayma = 0 } = {}) {
  const o = await ortamKur();
  const tel = await o.telefon();
  const mac = o.makine('Mac', { guvenilen: [tel], ayar: { terminal_telefon: true } });
  await mac.yokla();
  const m = o.masaustu({ makine: mac, simdi: () => Date.now() + kayma });
  const k = await m.ut.kaydol({ ad: m.ad, cihaz: 'Mac' });
  if (onayla) assert.equal((await tel.api('POST', `/telefon/${k.id}/onay`, { karar: 'onay' })).kod, 200);
  const belirtec = m.ut._belirtec();
  const api = (y, yol, g) => o.istek(y, `/t${yol}`, { anahtar: belirtec, govde: g });
  return { ...o, tel, mac, m, k, api };
}

test('eşleşme: masaüstü tur ve Hello anahtarıyla kaydolur, kayıtlı telefon onaylar; Mac listesinde tür görünür', async () => {
  const { k, m, sql, istek, mac, api } = await kur({ onayla: false });
  assert.equal(k.onayBekliyor, true);
  assert.equal((await api('GET', '/ben')).kod, 403);
  const satir = { ...sql('SELECT tur, imza_acik, onayli FROM telefonlar WHERE id = ?', k.id)[0] };
  assert.deepEqual(satir, { tur: 'masaustu', imza_acik: m.acik, onayli: 0 });
  const liste = (await istek('GET', '/telefonlar', { anahtar: mac.anahtar })).veri;
  assert.equal(liste.find(t => t.id === k.id).tur, 'masaustu');
  assert.equal(liste.find(t => t.id !== k.id).tur, 'telefon');
  assert.equal(k.kod, (await import('../yerel/imza.js')).default.guvenlikKodu(m.acik));
});

test('eşleşme: masaüstü EC ya da bozuk anahtarla kaydolamaz; telefon eşleşmesi eskisi gibi', async () => {
  const o = await ortamKur();
  const mac = o.makine('Mac');
  const kod = async (tur = 'telefon') => (await o.istek('POST', '/eslestir', { anahtar: mac.anahtar, govde: { cihaz: 'Mac', tur } })).veri.kod;
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  for (const imza_acik of [ec, 'bozuk', '']) {
    const r = await o.istek('POST', '/t/eslestir', { govde: { kod: await kod('masaustu'), ad: 'x', tur: 'masaustu', imza_acik } });
    assert.match(r.veri.hata, /masaüstü imza anahtarı geçersiz/);
  }
  const t = await o.istek('POST', '/t/eslestir', { govde: { kod: await kod(), ad: 'Telefon' } });
  assert.equal(t.kod, 200);
  assert.deepEqual({ ...o.sql('SELECT tur, imza_acik FROM telefonlar WHERE id = ?', t.veri.id)[0] }, { tur: 'telefon', imza_acik: null });
});

test('göç 030 uygulanmamışsa telefon eşleşmesi ve Mac\'in telefon listesi bozulmaz', async () => {
  const o = await ortamKur();
  o.env.DB.db.exec('ALTER TABLE telefonlar DROP COLUMN tur');
  o.env.DB.db.exec('ALTER TABLE eslestirmeler DROP COLUMN tur');
  const mac = o.makine('Mac');
  const kod = (await o.istek('POST', '/eslestir', { anahtar: mac.anahtar, govde: { cihaz: 'Mac' } })).veri.kod;
  assert.equal((await o.istek('POST', '/t/eslestir', { govde: { kod, ad: 'Telefon' } })).kod, 200);
  const liste = await o.istek('GET', '/telefonlar', { anahtar: mac.anahtar });
  assert.equal(liste.kod, 200);
  assert.equal(liste.veri.length, 1);
});

test('masaüstü belirteci yalnız /ben ve terminal uçlarına girer', async () => {
  const { api, k } = await kur();
  assert.deepEqual((await api('GET', '/ben')).veri, { id: k.id, ad: 'Win masaüstü', tur: 'masaustu', kullanici: 'yerel', imzaAcik: (await api('GET', '/ben')).veri.imzaAcik });
  for (const [y, yol] of [['GET', '/durum'], ['GET', '/gecmis'], ['POST', '/komut'], ['POST', '/acil'], ['POST', '/imza-anahtari'], ['POST', '/cihaz-at'], ['GET', '/kutuphane'], ['POST', '/rutin']]) {
    const r = await api(y, yol, y === 'POST' ? {} : undefined);
    assert.equal(r.kod, 403, `${y} ${yol}`);
    assert.match(r.veri.hata, /masaüstü bu uca erişemez/);
  }
});

test('terminal: Hello oturumlu niyet kuyruğa girer; oturumsuz, dolmuş, başka anahtarlı ya da terminal dışı niyet girmez', async () => {
  const { m, api, sql } = await kur({ kayma: -9 * 60 * 1000 }); // oturum 9 dk önce açılmış, 1 dk kaldı
  await m.ut.kilidiAc();
  const { kanonik } = await import('./src/imza.js');
  const imzala = niyet => ({ niyet, imza: crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${kanonik(niyet)}`), { key: m.ut.oturum.ozel, dsaEncoding: 'ieee-p1363' }).toString('base64url') });
  const temel = () => ({ ...m.ut.niyetImzala({ tur: 'terminal', cihaz: 'Mac', komut: 'ls', cwd: '', sure: 60000 }).niyet, zaman: Date.now() });
  assert.equal((await api('POST', '/terminal', { imzali: imzala(temel()) })).kod, 200, 'oturum içinde, taze niyet');
  const { oturum, ...oturumsuz } = temel();
  for (const [ad, niyet] of [
    ['oturumsuz', oturumsuz],
    ['uzatılmış', { ...temel(), oturum: { ...oturum, bitis: oturum.bitis + 60000 } }],
    ['dolmuş', { ...temel(), zaman: oturum.bitis + 30000 }], // sunucu saatine göre taze, oturum bitmiş
  ]) {
    const r = await api('POST', '/terminal', { imzali: imzala({ ...niyet, id: crypto.randomBytes(8).toString('hex') }) });
    assert.equal(r.kod, 403, ad);
    assert.match(r.veri.hata, /Windows Hello oturumu/, ad);
  }
  const yeni = m.ut.niyetImzala({ tur: 'yeni', cihaz: 'Mac', metin: 'x' });
  assert.match((await api('POST', '/terminal', { imzali: yeni })).veri.hata, /niyet türü geçersiz/);
  assert.equal(sql('SELECT COUNT(*) AS n FROM terminal_isler')[0].n, 1);
});

test('terminal: telefon ve masaüstü işleri birbirini okuyamaz, durduramaz; telefon niyeti eskisi gibi', async () => {
  const { m, api, tel } = await kur();
  await m.ut.kilidiAc();
  const { id } = await m.ut.calistir({ cihaz: 'Mac', komut: 'echo masaustu' });
  const t = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo telefon' }) });
  assert.equal(t.kod, 200);
  assert.equal((await tel.api('GET', `/terminal/${id}`)).kod, 404);
  assert.equal((await api('GET', `/terminal/${t.veri.id}`)).kod, 404);
  assert.equal((await tel.api('POST', `/terminal/${id}/durdur`)).kod, 409);
  assert.equal((await api('POST', `/terminal/${id}/durdur`)).kod, 200);
});
