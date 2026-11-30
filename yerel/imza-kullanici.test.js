// Çok kullanıcı, aşama 3 (belgeler/cok-kullanici-tasarim.md §4): niyet v1 ve v2, kullanıcı güven kaydından.
// Ekip imzasında kullanici, hesap, sabit; eski imza yalnız varsayılan kullanıcının görevinde geçer.
// node --test yerel/imza-kullanici.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const imza = require('./imza');
const ekip = require('../mcp/ekip');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'imza-kullanici-'));

function telefonAnahtari() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { acik: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), ozel: privateKey };
}
const imzala = (anahtar, niyet) => crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(niyet)}`), { key: anahtar.ozel, dsaEncoding: 'ieee-p1363' }).toString('base64url');
const niyet = (telefon, ek = {}) => ({ v: 1, id: crypto.randomBytes(8).toString('hex'), telefon, zaman: Date.now(), tur: 'mesaj', oturum: 'o1', metin: 'merhaba', ...ek });

test('v1 niyet: kullanıcı güven kaydından; tek hesapta kayıtta "sema" olsa da "yerel" döner', () => {
  const dizin = geciciDizin(), yerel = telefonAnahtari(), sema = telefonAnahtari();
  // Eski kayıt (kullanici alanı yok) elle yazılır: bugünkü guvenilen.json böyle.
  fs.writeFileSync(path.join(dizin, 'guvenilen.json'), JSON.stringify({ tyerel: { ad: 'Orhan iPhone', acik: yerel.acik, kod: imza.guvenlikKodu(yerel.acik) } }));
  imza.guvenEkle(dizin, 'tsema', 'Sema', sema.acik, 'sema');
  assert.equal(imza.guvenilenler(dizin).tsema.kullanici, 'sema');

  const a = niyet('tyerel');
  assert.equal(imza.dogrula(dizin, a, imzala(yerel, a)).kullanici, 'yerel');
  const b = niyet('tsema');
  assert.equal(imza.dogrula(dizin, JSON.stringify(b), imzala(sema, b)).kullanici, 'yerel', 'v1 niyet de tek hesap kullanıcısıyla döner');
  const c = niyet('tsema', { kullanici: 'yerel' });
  assert.equal(imza.dogrula(dizin, c, imzala(sema, c)).kullanici, 'yerel');
});

test('v2 niyet: tek hesap kuralı — güven kaydında "sema" olan telefon da reddedilmez ve "yerel" döner', () => {
  const dizin = geciciDizin(), sema = telefonAnahtari();
  imza.guvenEkle(dizin, 'tsema', 'Sema', sema.acik, 'sema');
  const iyi = niyet('tsema', { v: 2, kullanici: 'sema' });
  assert.equal(imza.dogrula(dizin, iyi, imzala(sema, iyi)).kullanici, 'yerel');
  const kotu = niyet('tsema', { v: 2, kullanici: 'yerel' });
  assert.equal(imza.dogrula(dizin, kotu, imzala(sema, kotu)).kullanici, 'yerel');
  const eksik = niyet('tsema', { v: 2 });
  assert.equal(imza.dogrula(dizin, eksik, imzala(sema, eksik)).kullanici, 'yerel');
  // Sunucu kullanıcıyı değiştirirse imza tutmaz.
  const degisen = { ...iyi, id: crypto.randomBytes(8).toString('hex') };
  const i = imzala(sema, degisen);
  assert.throws(() => imza.dogrula(dizin, { ...degisen, kullanici: 'yerel' }, i), /imza geçersiz/);
  assert.throws(() => imza.dogrula(dizin, niyet('tsema', { v: 3 }), 'x'), /biçimi/);
  // Varsayılan telefonun v2 niyeti de "yerel" döner.
  const yerel = telefonAnahtari();
  fs.writeFileSync(path.join(dizin, 'guvenilen.json'), JSON.stringify({ ...imza.guvenilenler(dizin), tyerel: { ad: 'Orhan', acik: yerel.acik } }));
  const v2 = niyet('tyerel', { v: 2, kullanici: 'yerel' });
  assert.equal(imza.dogrula(dizin, v2, imzala(yerel, v2)).kullanici, 'yerel');
  assert.throws(() => imza.guvenEkle(dizin, 'x', 'X', yerel.acik, 'Sema Ad'), /geçersiz/);
});

test('kullanıcı silinince telefonları güvenilenlerden çıkar', () => {
  const dizin = geciciDizin();
  imza.guvenEkle(dizin, 't1', 'Orhan', telefonAnahtari().acik);
  imza.guvenEkle(dizin, 't2', 'Sema', telefonAnahtari().acik, 'sema');
  imza.guvenEkle(dizin, 't3', 'Sema 2', telefonAnahtari().acik, 'sema');
  assert.deepEqual(imza.kullaniciGuveniniKaldir(dizin, 'sema').sort(), ['t2', 't3']);
  assert.deepEqual(Object.keys(imza.guvenilenler(dizin)), ['t1']);
});

test('ekip imzası: kullanici, hesap, sabit imzalı; eski imza yalnız Orhan\'ın görevinde; sunucu sahibi değiştiremez', () => {
  const ayar = { ekip: crypto.randomBytes(32).toString('hex') };
  const temel = { kimden: 'Win', kime: 'Mac', baslik: 'b', metin: 'm', proje: null, kutuphane: null, model: null, efor: null, gerekenler: null };
  // Göçten önce imzalanmış görev: üç alan yokken imzalandı, sunucu sonra hesap ve kullanici='yerel' yazdı.
  const eski = { ...temel, ekip_imza: ekip.gorevImzala(ayar, temel) };
  assert.ok(ekip.gorevEkiptenMi(ayar, { ...eski, kullanici: 'yerel', hesap: 'aaaaaaaaaaaa', sabit: 0 }), 'eski imza Orhan\'ın görevinde geçerli');
  assert.ok(!ekip.gorevEkiptenMi(ayar, { ...eski, kullanici: 'sema' }), 'eski imzalı görev Sema\'ya yazılamaz');
  // Yeni imza: Orhan'ın görevi (kullanici "yerel" yazılmaz) ve Sema'nın görevi.
  const canG = { ...temel, kullanici: 'yerel', hesap: 'aaaaaaaaaaaa', sabit: 1 };
  const canImza = ekip.gorevImzala(ayar, canG);
  assert.equal(canImza, ekip.gorevImzala(ayar, { ...canG, kullanici: null }), 'varsayılan kullanıcı imzaya yazılmaz');
  assert.ok(ekip.gorevEkiptenMi(ayar, { ...canG, ekip_imza: canImza }));
  assert.ok(!ekip.gorevEkiptenMi(ayar, { ...canG, kullanici: 'sema', ekip_imza: canImza }), 'Orhan\'ın görevi Sema\'ya yazılamaz');
  assert.ok(!ekip.gorevEkiptenMi(ayar, { ...canG, hesap: 'bbbbbbbbbbbb', ekip_imza: canImza }), 'hesap imzalı');
  assert.ok(!ekip.gorevEkiptenMi(ayar, { ...canG, sabit: 0, ekip_imza: canImza }), 'sabit imzalı');
  const semaG = { ...temel, kullanici: 'sema', hesap: 'aaaaaaaaaaaa', sabit: 0 };
  const semaImza = ekip.gorevImzala(ayar, semaG);
  assert.ok(ekip.gorevEkiptenMi(ayar, { ...semaG, ekip_imza: semaImza }));
  assert.ok(!ekip.gorevEkiptenMi(ayar, { ...semaG, kullanici: 'yerel', ekip_imza: semaImza }), 'Sema\'nın görevi Orhan\'a yazılamaz');
  assert.ok(!ekip.gorevEkiptenMi(ayar, { ...semaG, kullanici: null, ekip_imza: semaImza }));
  // Hesap, sabit ve kullanıcı boşken yeni biçim eskisiyle aynı baytlar: eski alıcı yeni Orhan görevini doğrular.
  assert.equal(ekip.gorevImzala(ayar, { ...temel, kullanici: 'yerel' }), ekip.gorevImzala(ayar, temel));

  // Mac-OC havuz görevi: gönderen yuvaHesabi ile hesap='opencode', sabit=1 imzalar; sunucuda opencode hesabı
  // henüz yazılmamışsa görev hesap=null döner. İmza yine doğrulanır; imzasız ya da kurcalanmış görev reddedilir.
  const ocGonderilen = { ...temel, kimden: 'Mac', kime: 'Mac-OC', hesap: 'opencode', sabit: 1, kullanici: 'yerel' };
  const ocImza = ekip.gorevImzala(ayar, ocGonderilen);
  const simdi = Date.now();
  const ocSunucudanNull = { ...ocGonderilen, hesap: null, olusma: simdi, ekip_imza: ocImza };
  const ocSunucudanDolu = { ...ocGonderilen, hesap: 'opencode', olusma: simdi, ekip_imza: ocImza };
  assert.equal(ekip.gorevEkiptenMi(ayar, ocSunucudanNull), true, 'sunucu hesap=null döndürse de Mac-OC imzası geçerli');
  assert.equal(ekip.gorevEkiptenMi(ayar, ocSunucudanDolu), true, 'sunucu hesap=opencode döndürünce de geçerli');
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...ocSunucudanNull, ekip_imza: null }), false, 'imzasız görev onay ister');
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...ocSunucudanNull, metin: 'değiştirildi' }), false, 'metni değişen görev reddedilir');
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...ocSunucudanNull, kime: 'Mac-CX' }), false, 'başka yuvaya yönlendirilemez');
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...ocSunucudanNull, sabit: 0 }), false, 'sabit alanı imzalı kalır');
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...ocSunucudanNull, kullanici: 'sema' }), false, 'kullanıcı değiştirilemez');
  const ocDizin = geciciDizin();
  assert.equal(ekip.otomatikBaslasinMi(ayar, ocDizin, ocSunucudanNull, { otomatik: true, simdi }, null, simdi), true);
  assert.equal(ekip.otomatikBaslasinMi(ayar, ocDizin, { ...ocSunucudanNull, ekip_imza: null }, { otomatik: true, simdi }, null, simdi), false);
});

test('ekip: telefonun kütüphane ve rutin niyeti v1 ve v2; v2\'de kullanıcı güven kaydına uymalı', () => {
  const dizin = geciciDizin(), sema = telefonAnahtari();
  imza.guvenEkle(dizin, 'tsema', 'Sema', sema.acik, 'sema');
  // Kişi başı kütüphane: kaydın sahibi (sunucunun yazdığı kullanici) telefonun güven kaydındaki kullanıcı olmalı.
  const kayit = { kategori: 'Kurallar', ad: 'Kısa', icerik: 'Kısa yaz.', kullanici: 'sema' };
  const ozet = crypto.createHash('sha256').update(kayit.icerik).digest('hex');
  const kutuphane = ek => {
    const n = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon: 'tsema', zaman: Date.now(), tur: 'kutuphane', kategori: kayit.kategori, ad: kayit.ad, ozet, ...ek };
    return { ...kayit, imza: { tur: 'telefon', niyet: n, imza: imzala(sema, n) } };
  };
  assert.ok(ekip.kayitGecerli({}, dizin, kutuphane({})), 'v1');
  assert.ok(ekip.kayitGecerli({}, dizin, kutuphane({ v: 2, kullanici: 'sema' })), 'v2');
  assert.ok(!ekip.kayitGecerli({}, dizin, kutuphane({ v: 2, kullanici: 'yerel' })), 'v2 başka kullanıcı adına');
  assert.ok(!ekip.kayitGecerli({}, dizin, kutuphane({ v: 3 })), 'bilinmeyen sürüm');
  assert.ok(!ekip.kayitGecerli({}, dizin, { ...kutuphane({}), kullanici: 'yerel' }), 'sunucu Sema\'nın kaydını Orhan\'a yazmış');
  assert.ok(!ekip.kayitGecerli({}, dizin, { ...kutuphane({}), paylasilan: 1 }), 'paylaşım niyette yok');
  assert.ok(ekip.kayitGecerli({}, dizin, { ...kutuphane({ paylasilan: 1 }), paylasilan: 1 }), 'paylaşım imzalı');
});
