// Telefondan dosyalar, sunucu ve makine birlikte: node --test sunucu/dosyalar.test.mjs
// Niyet doğrulama (sunucu ve makine), parmak izi (okuma 10 dk, yazma her seferinde), yazma onayı, yasak
// dosyalar, sınır sayacı (yalnız alma ve yazma), 100 MB sınırı, sahiplik ve 1 saatlik temizlik.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ortamKur, calistir, agacKur, zamanIlerlet, EV, dosyalar } from './dosya-ortam.mjs';

const KOK = agacKur();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

async function kur(secenek = {}) {
  const o = await ortamKur();
  const tel = await o.telefon('Telefon', secenek);
  const mac = o.makine('Mac', { guvenilen: [tel], ...secenek });
  await mac.yokla(); // çevrimiçi olsun
  return { ...o, tel, mac };
}

test('niyet doğrulama (sunucu): imzasız, başka türde, değiştirilmiş, eski ya da tekrarlanan niyet kuyruğa girmez', async () => {
  const { tel, sql } = await kur();
  assert.equal((await tel.api('POST', '/dosya-is', { tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '' })).kod, 400);
  assert.equal((await tel.api('POST', '/dosya-is', { imzali: await tel.imzala({ tur: 'terminal', cihaz: 'Mac', komut: 'ls', sure: 60000 }) })).kod, 400);
  const i = await tel.imzala({ tur: 'dosya_al', cihaz: 'Mac', kok: KOK, yol: 'README.md' });
  i.niyet.yol = 'anahtar.pem';
  assert.equal((await tel.api('POST', '/dosya-is', { imzali: i })).kod, 403);
  const eski = await tel.imzala({ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '', zaman: Date.now() - 3 * 60 * 1000 });
  assert.match((await tel.api('POST', '/dosya-is', { imzali: eski })).veri.hata, /eski/);
  // Başka anahtarla imzalanmış niyet.
  const yabanci = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  assert.equal((await tel.api('POST', '/dosya-is', { imzali: await tel.imzala({ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '' }, yabanci.privateKey) })).kod, 403);
  // Alan denetimi: kök dışı yol, eksik kök, uzun arama, çevrimdışı cihaz.
  for (const [alanlar, beklenen] of [
    [{ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '../baska' }, /yol geçersiz/],
    [{ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '/etc' }, /yol geçersiz/],
    [{ tur: 'dosya_liste', cihaz: 'Mac', yol: '' }, /kök geçersiz/],
    [{ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '', ara: 'x'.repeat(101) }, /arama geçersiz/],
    [{ tur: 'dosya_al', cihaz: 'Mac', kok: KOK, yol: '' }, /dosya seçilmedi/],
    [{ tur: 'dosya_liste', cihaz: 'PC1', kok: KOK, yol: '' }, /çevrimdışı/],
  ]) assert.match((await tel.is(alanlar)).veri.hata, beklenen, JSON.stringify(alanlar));
  // Aynı nonce ikinci kez.
  const bir = await tel.imzala({ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '' });
  assert.equal((await tel.api('POST', '/dosya-is', { imzali: bir })).kod, 200);
  assert.equal((await tel.api('POST', '/dosya-is', { imzali: bir })).kod, 409);
  assert.equal(sql('SELECT COUNT(*) AS n FROM dosya_isler')[0].n, 1);
});

test('niyet doğrulama (makine): güvenilmeyen telefon, başka cihaz ve tekrar reddedilir; niyet D1\'de kalmaz', async () => {
  const o = await ortamKur();
  const guvenilen = await o.telefon('Güvenilen'), yabanci = await o.telefon('Yabancı');
  const mac = o.makine('Mac', { guvenilen: [guvenilen] });
  await mac.yokla();
  // Sunucu anahtarı tanır ama makine bu telefonu "kopru telefon-guven" ile onaylamadı.
  const r = await calistir(o, yabanci, mac, { tur: 'dosya_liste', kok: KOK, yol: '' });
  assert.equal(r.is.durum, 'hata');
  assert.match(r.is.neden, /güvenilen bir telefondan değil/);
  // Sonuçta veri yok; yalnız nedenin kodu (telefon kendi dilinde gösterir).
  assert.deepEqual(r.is.sonuc, { nedenKod: 'imza_dogrulanamadi', nedenD: { hata: { k: 'neden.niyet_guvenilmeyen' } } });
  // Başka cihaz için imzalanmış niyet bu makinede çalışmaz (sunucu yanlış teslim etse bile).
  const i = await guvenilen.imzala({ tur: 'dosya_liste', cihaz: 'Mac-2', kok: KOK, yol: '' });
  const sonuc = [];
  await mac.dosyalar.isle(mac.dizin, mac.ayar, { id: i.niyet.id, niyet: JSON.stringify(i.niyet), imza: i.imza }, { gonder: async (y, g) => sonuc.push(g), ham: null });
  assert.match(sonuc[0].neden, /başka cihaz/);
  // Aynı niyet makinede ikinci kez yürümez.
  const ikinci = await guvenilen.imzala({ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '' });
  const is = { id: ikinci.niyet.id, niyet: JSON.stringify(ikinci.niyet), imza: ikinci.imza };
  const s2 = [];
  for (let k = 0; k < 2; k++) await mac.dosyalar.isle(mac.dizin, mac.ayar, is, { gonder: async (y, g) => s2.push(g), ham: null });
  assert.equal(s2[0].durum, 'bitti');
  assert.match(s2[1].neden, /daha önce kullanıldı/);
  assert.ok(o.sql('SELECT niyet, imza FROM dosya_isler').every(s => s.niyet === null && s.imza === null), 'niyet teslimde silinmeli');
});

test('kök dışına kaçış ve yasak dosyalar uçtan uca: liste kilitli gösterir, alma reddedilir', async () => {
  const o = await kur();
  const { tel, mac } = o;
  const l = await calistir(o, tel, mac, { tur: 'dosya_liste', kok: KOK, yol: '' });
  assert.equal(l.is.durum, 'bitti');
  const kilitli = l.is.sonuc.ogeler.filter(x => x.kilitli).map(x => x.ad);
  for (const ad of ['.env', '.env.local', 'anahtar.pem', 'sunucu.KEY', 'ayar.json', '.claude', 'masum.txt', 'ssh-baglanti', 'anahtar-baglanti']) assert.ok(kilitli.includes(ad), ad);
  for (const yol of ['.env', 'anahtar.pem', 'ayar.json', '.claude/settings.json', 'masum.txt', 'anahtar-baglanti', 'ssh-baglanti/id_ed25519', 'baska-baglanti/sir.txt']) {
    const r = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol });
    assert.equal(r.is.durum, 'hata', yol);
    assert.match(r.is.neden, /kilitli|Kökün dışına/, yol);
  }
  for (const kok of [EV, path.join(EV, '.ssh'), '/etc']) {
    const r = await calistir(o, tel, mac, { tur: 'dosya_liste', kok, yol: '' });
    assert.equal(r.is.durum, 'hata', kok);
  }
  assert.equal(o.sql("SELECT COUNT(*) AS n FROM dosya_isler WHERE tur = 'dosya_al' AND durum = 'bitti'")[0].n, 0);
  assert.equal((await o.env.DOSYA.list({ prefix: 'dosya-is/al/' })).objects.length, 0, 'hiçbir içerik R2\'ye gitmemeli');
});

test('yazma onayı: göz atılan klasöre onaysız yazılmaz (sunucu ve makine); gelen klasörüne onaysız yazılır', async () => {
  const o = await kur();
  const { tel, mac } = o;
  const veri = Buffer.from('sahne notu');
  assert.match((await tel.gonder(veri, { cihaz: 'Mac', hedef: 'klasor', kok: KOK, yol: 'sahne', ad: 'not.txt' })).veri.hata, /onay gerekli/);
  // Sunucu atlatılsa da makine onaysız klasör yazısını reddeder.
  const y = await tel.ham('POST', '/dosya-yukle', veri);
  const i = await tel.imzala({ tur: 'dosya_yaz', cihaz: 'Mac', hedef: 'klasor', kok: KOK, yol: 'sahne', ad: 'not.txt', boyut: veri.length, ozet: sha(veri), yukleme: y.veri.yukleme });
  const s = [];
  await mac.dosyalar.isle(mac.dizin, mac.ayar, { id: i.niyet.id, niyet: JSON.stringify(i.niyet), imza: i.imza }, { gonder: async (yol, g) => s.push(g), ham: null });
  assert.match(s[0].neden, /onay gerekli/);
  assert.ok(!fs.existsSync(path.join(KOK, 'sahne', 'not.txt')));
  // Onaylı: yazılır; ikinci kez aynı adla yazınca üzerine yazılmaz.
  for (const beklenen of ['not.txt', 'not (2).txt']) {
    const r = await tel.gonder(veri, { cihaz: 'Mac', hedef: 'klasor', kok: KOK, yol: 'sahne', ad: 'not.txt', onay: 'klasore-yaz' });
    assert.equal(r.kod, 200, JSON.stringify(r.veri));
    await mac.yokla();
    const is = (await tel.api('GET', `/dosya-is/${r.veri.id}`)).veri.is;
    assert.equal(is.durum, 'bitti', is.neden);
    assert.equal(is.sonuc.ad, beklenen);
    assert.equal(is.sonuc.yol, `sahne/${beklenen}`);
  }
  // Gelen klasörüne onay gerekmez.
  const g = await tel.gonder(Buffer.from('foto'), { cihaz: 'Mac', hedef: 'gelen', ad: 'foto.jpg' });
  await mac.yokla();
  assert.equal((await tel.api('GET', `/dosya-is/${g.veri.id}`)).veri.is.durum, 'bitti');
  assert.equal(fs.readFileSync(path.join(EV, 'Kopru-Gelen', 'foto.jpg'), 'utf8'), 'foto');
  // Gelen klasörüne yazarken kök verilemez; gizli klasöre onayla da yazılmaz.
  assert.match((await tel.gonder(veri, { cihaz: 'Mac', hedef: 'gelen', kok: KOK, yol: '', ad: 'a.txt' })).veri.hata, /kök verilmez/);
  const gizli = await tel.gonder(veri, { cihaz: 'Mac', hedef: 'klasor', kok: KOK, yol: '.git', ad: 'hook', onay: 'klasore-yaz' });
  await mac.yokla();
  assert.match((await tel.api('GET', `/dosya-is/${gizli.veri.id}`)).veri.is.neden, /Gizli klasör/);
  // Makinenin yazdığı ya da reddettiği işin yüklemesi sunucuda kalmaz (kuyruğa hiç girmeyenler 1 saatte silinir).
  assert.equal(o.sql("SELECT COUNT(*) AS n FROM dosya_yuklemeler WHERE id IN (SELECT yukleme FROM dosya_isler WHERE durum IN ('bitti', 'hata'))")[0].n, 0);
  assert.ok(o.sql("SELECT COUNT(*) AS n FROM dosya_isler WHERE tur = 'dosya_yaz' AND durum IN ('bitti', 'hata')")[0].n >= 3);
});

test('yazma: içerik imzalı özetle uyuşmazsa yazılmaz', async () => {
  const o = await kur();
  const { tel, mac } = o;
  const gercek = Buffer.from('AAAA'), sahte = Buffer.from('BBBB');
  const y = await tel.ham('POST', '/dosya-yukle', gercek);
  const r = await tel.is({ tur: 'dosya_yaz', cihaz: 'Mac', hedef: 'gelen', ad: 'ozet.txt', boyut: 4, ozet: sha(sahte), yukleme: y.veri.yukleme });
  await mac.yokla();
  assert.match((await tel.api('GET', `/dosya-is/${r.veri.id}`)).veri.is.neden, /özetle uyuşmuyor/);
  assert.ok(!fs.existsSync(path.join(EV, 'Kopru-Gelen', 'ozet.txt')));
  // Başka telefonun yüklemesi kullanılamaz; boyut uyuşmalı.
  const baska = await o.telefon('Başka');
  assert.equal((await baska.is({ tur: 'dosya_yaz', cihaz: 'Mac', hedef: 'gelen', ad: 'a', boyut: 4, ozet: sha(gercek), yukleme: (await tel.ham('POST', '/dosya-yukle', gercek)).veri.yukleme })).kod, 404);
  assert.match((await tel.is({ tur: 'dosya_yaz', cihaz: 'Mac', hedef: 'gelen', ad: 'a', boyut: 5, ozet: sha(gercek), yukleme: (await tel.ham('POST', '/dosya-yukle', gercek)).veri.yukleme })).veri.hata, /boyutu/);
});

test('parmak izi: okuma 10 dakikalık kilitle; yazma her seferinde yeni parmak izi ister', async () => {
  const o = await kur({ kilit: true });
  const { tel, mac } = o;
  assert.equal((await calistir(o, tel, mac, { tur: 'dosya_liste', kok: KOK, yol: '' })).is.durum, 'bitti');
  tel.parmakIzi(Date.now() - 11 * 60 * 1000);
  const eski = await tel.is({ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '' });
  assert.equal(eski.kod, 403);
  assert.equal(eski.veri.onayGerekli, true);
  tel.parmakIzi();
  assert.equal((await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'README.md' })).is.durum, 'bitti');
  // İlk yazma bu parmak iziyle olur; ikincisi yeni parmak izi ister (yükleme de reddedilir).
  const bir = await tel.gonder(Buffer.from('1'), { cihaz: 'Mac', hedef: 'gelen', ad: 'bir.txt' });
  assert.equal(bir.kod, 200, JSON.stringify(bir.veri));
  zamanIlerlet(1000);
  const iki = await tel.gonder(Buffer.from('2'), { cihaz: 'Mac', hedef: 'gelen', ad: 'iki.txt' });
  assert.equal(iki.kod, 403);
  assert.equal(iki.veri.onayGerekli, true);
  // Okuma sürer (10 dakikalık kilit açık).
  assert.equal((await tel.is({ tur: 'dosya_liste', cihaz: 'Mac', kok: KOK, yol: '' })).kod, 200);
  tel.parmakIzi();
  assert.equal((await tel.gonder(Buffer.from('2'), { cihaz: 'Mac', hedef: 'gelen', ad: 'iki.txt' })).kod, 200);
});

test('sınır sayacı: yalnız alma ve yazma sayılır, listeleme ve arama sayılmaz', async () => {
  const o = await ortamKur();
  const tel = await o.telefon();
  const sayilan = [];
  const mac = o.makine('Mac', { guvenilen: [tel], secenek: { sinirDenetle: (dizin, ayar, ne, telefon) => { sayilan.push([ne, telefon]); return sayilan.length > 2 ? 'Saatlik sınır (2) aşıldı; biraz sonra deneyin.' : null; } } });
  await mac.yokla();
  for (let k = 0; k < 5; k++) assert.equal((await calistir(o, tel, mac, { tur: 'dosya_liste', kok: KOK, yol: 'sahne' })).is.durum, 'bitti');
  assert.equal((await calistir(o, tel, mac, { tur: 'dosya_liste', kok: KOK, yol: '', ara: 'plan' })).is.durum, 'bitti');
  assert.equal(sayilan.length, 0, 'listeleme sayılmamalı');
  assert.equal((await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'README.md' })).is.durum, 'bitti');
  const g = await tel.gonder(Buffer.from('x'), { cihaz: 'Mac', hedef: 'gelen', ad: 'sayac.txt' });
  await mac.yokla();
  assert.equal((await tel.api('GET', `/dosya-is/${g.veri.id}`)).veri.is.durum, 'bitti');
  assert.deepEqual(sayilan.map(s => s[1]), [tel.id, tel.id], 'sayaç imzalayan telefona yazılır');
  const ucuncu = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'README.md' });
  assert.match(ucuncu.is.neden, /Saatlik sınır/);
  // Reddedilen (kilitli) alma sayılmaz.
  const once = sayilan.length;
  await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: '.env' });
  assert.equal(sayilan.length, once);
});

test('100 MB üstü dosya alınmaz: boyutla birlikte bilgi döner', async () => {
  const o = await kur();
  const buyuk = path.join(KOK, 'ham-kayit.mov');
  fs.closeSync(fs.openSync(buyuk, 'w'));
  fs.truncateSync(buyuk, 101 * 1024 * 1024);
  const r = await calistir(o, o.tel, o.mac, { tur: 'dosya_al', kok: KOK, yol: 'ham-kayit.mov' });
  assert.equal(r.is.durum, 'hata');
  assert.equal(r.is.sonuc.buyuk, true);
  assert.equal(r.is.sonuc.boyut, 101 * 1024 * 1024);
  fs.rmSync(buyuk);
});

test('sahiplik: iş ve içerik yalnız onu başlatan telefona ve hedef makineye açık', async () => {
  const o = await kur();
  const { tel, mac } = o;
  const baska = await o.telefon('Başka');
  const mac2 = o.makine('Mac-2', { guvenilen: [tel] });
  await mac2.yokla();
  const r = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'README.md' });
  assert.equal((await baska.api('GET', `/dosya-is/${r.id}`)).kod, 404);
  assert.equal((await baska.api('GET', `/dosya-is/${r.id}/icerik`)).kod, 404);
  assert.equal((await tel.api('GET', `/dosya-is/${r.id}/icerik`)).kod, 200);
  // Başka makine sonucu yazamaz.
  const yeni = await tel.is({ cihaz: 'Mac', tur: 'dosya_liste', kok: KOK, yol: '' });
  assert.equal((await o.istek('POST', `/dosya-is/${yeni.veri.id}/sonuc`, { anahtar: mac2.anahtar, govde: { durum: 'bitti', sonuc: { sahte: 1 } } })).kod, 403);
  // Alınmamış işe sonuç yazılmaz.
  assert.equal((await o.istek('POST', `/dosya-is/${yeni.veri.id}/sonuc`, { anahtar: mac.anahtar, govde: { durum: 'bitti' } })).kod, 409);
});

test('acil durdurma: yeni iş kabul edilmez, bekleyen teslim edilmez', async () => {
  const o = await kur();
  const { tel, mac } = o;
  const bekleyen = await tel.is({ cihaz: 'Mac', tur: 'dosya_liste', kok: KOK, yol: '' });
  o.env.DB.db.prepare("INSERT INTO ayarlar (anahtar, deger) VALUES ('acil', '1') ON CONFLICT(anahtar) DO UPDATE SET deger = '1'").run();
  assert.equal((await tel.is({ cihaz: 'Mac', tur: 'dosya_liste', kok: KOK, yol: '' })).kod, 423);
  const r = await mac.yokla();
  assert.deepEqual(r.dosyaIsler, []);
  assert.equal((await tel.api('GET', `/dosya-is/${bekleyen.veri.id}`)).veri.is.durum, 'hata');
});

test('temizlik: alınmayan iş 2 dakikada düşer; iş, içerik ve yüklemeler 1 saatte silinir', async () => {
  const o = await kur();
  const { tel, mac } = o;
  const al = await calistir(o, tel, mac, { tur: 'dosya_al', kok: KOK, yol: 'README.md' });
  const bekleyen = await tel.is({ cihaz: 'Mac', tur: 'dosya_liste', kok: KOK, yol: '' });
  await tel.ham('POST', '/dosya-yukle', Buffer.from('yetim'));
  zamanIlerlet(3 * 60 * 1000);
  await o.cron();
  assert.match((await tel.api('GET', `/dosya-is/${bekleyen.veri.id}`)).veri.is.neden, /makine almadı/);
  assert.equal((await tel.api('GET', `/dosya-is/${al.id}/icerik`)).kod, 200);
  zamanIlerlet(61 * 60 * 1000);
  await o.cron();
  assert.equal(o.sql('SELECT COUNT(*) AS n FROM dosya_isler')[0].n, 0);
  assert.equal(o.sql('SELECT COUNT(*) AS n FROM dosya_yuklemeler')[0].n, 0);
  assert.equal((await o.env.DOSYA.list({ prefix: 'dosya-is/' })).objects.length, 0);
});

test('modül sabitleri: arama sınırı 200, boyut sınırı 100 MB', () => {
  assert.equal(dosyalar.AZAMI_SONUC, 200);
  assert.equal(dosyalar.AZAMI_BOYUT, 100 * 1024 * 1024);
});

test('fotoğraf çekme: fotoAdi/fotoDosyasi genel adları foto-YYYYAAGG-SSDDss.jpg yapar; ekAraclari ve Dosyalar kamera girdisini kullanır', async () => {
  globalThis.window ??= globalThis;
  globalThis.document ??= { getElementById: () => ({ textContent: '', hidden: true }) };
  const { fotoAdi, fotoDosyasi, ekAraclari } = await import('./public/ekleme.js');
  const { simge } = await import('./public/simge.js');
  const t0 = new Date(2026, 9, 18, 14, 5, 9);
  for (const g of ['', '  ', 'image.jpg', 'IMAGE.JPEG', 'photo.png', 'capture.jpg', 'camera.jpg', 'blob']) {
    assert.equal(fotoAdi(g, t0), 'foto-20261018-140509.jpg', g);
  }
  assert.equal(fotoAdi('belge-2.jpg', t0), 'belge-2.jpg');
  assert.equal(fotoAdi('IMG_20261018.jpg', t0), 'IMG_20261018.jpg');
  const d = fotoDosyasi(new File(['abc'], 'image.jpg', { type: '' }), t0);
  assert.equal(d.name, 'foto-20261018-140509.jpg');
  assert.equal(d.type, 'image/jpeg');
  assert.equal(await d.text(), 'abc');
  assert.match(simge('kamera'), /<circle/);

  // ekAraclari: artı menüsü (cihazdan seç / fotoğraf çek) ile #fotoGirdi (capture="environment") aynı yükleme yolunu kullanır.
  const dugmeler = {};
  const sahte = s => (dugmeler[s] ??= { files: [], value: '', hidden: true, click() { this.tiklandi = true; }, querySelector: sahte, contains: () => false });
  const araclarKutusu = { innerHTML: '', style: {}, querySelector: sahte };
  const eskiDoc = globalThis.document;
  globalThis.document = { ...eskiDoc, getElementById: eskiDoc?.getElementById ?? (() => ({})), addEventListener() {}, removeEventListener() {} };
  const listeKutusu = { hidden: true, innerHTML: '', querySelectorAll: () => [] };
  const istekler = [];
  const eskiFetch = globalThis.fetch;
  globalThis.fetch = async (yol, sec) => {
    istekler.push({ yol, tur: sec.headers['content-type'], boy: sec.body.size });
    return new Response(JSON.stringify({ id: `ek-${istekler.length}`, ad: decodeURIComponent(yol.split('ad=')[1]), tur: 'image/jpeg' }), { status: 200 });
  };
  try {
    const a = ekAraclari(araclarKutusu, listeKutusu, { value: '', classList: { remove() {}, add() {} } });
    assert.match(araclarKutusu.innerHTML, /id="ekMenu"/);
    assert.match(araclarKutusu.innerHTML, /data-ek="cihaz"/);
    assert.match(araclarKutusu.innerHTML, /data-ek="foto"/);
    dugmeler['#ekle'].onclick();
    assert.equal(dugmeler['#ekMenu'].hidden, false);
    assert.match(araclarKutusu.innerHTML, /id="fotoGirdi"[^>]*accept="image\/\*"[^>]*capture="environment"/);
    dugmeler['[data-ek="foto"]'].onclick();
    assert.equal(dugmeler['#ekMenu'].hidden, true);
    assert.equal(dugmeler['#fotoGirdi'].tiklandi, true);
    dugmeler['#fotoGirdi'].files = [new File(['kare'], 'image.jpg', { type: 'image/jpeg' })];
    await dugmeler['#fotoGirdi'].onchange();
    assert.equal(istekler.length, 1);
    assert.match(istekler[0].yol, /^\/t\/ek\?ad=foto-\d{8}-\d{6}\.jpg$/);
    assert.deepEqual(a.ekler(), ['ek-1']);
    assert.equal(a.ekImza()[0].ozet, sha(Buffer.from('kare')));
  } finally {
    globalThis.fetch = eskiFetch;
    globalThis.document = eskiDoc;
  }

  const dosyalarKaynak = fs.readFileSync(new URL('./public/dosyalar.js', import.meta.url), 'utf8');
  assert.match(dosyalarKaynak, /id="fotoDugme"/);
  assert.match(dosyalarKaynak, /capture:\s*'environment'/);
});

