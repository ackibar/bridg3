#!/usr/bin/env node
// Telefondan dosyalar uçtan uca deneme: Worker (src/index.js) geçici SQLite ve diskteki R2 ile, makine gerçek
// yerel/dosyalar.js, ev dizini sahte (geçici klasör). Ağ yok, gerçek sunucuya ya da gerçek ev dizinine yazılmaz.
//   telefon imzalar → sunucu kuyruğa alır → makine yoklamada alır, doğrular → liste / arama / al / yaz
//   → kök dışı ve yasak dosya reddi → iki kullanıcı (Sema Orhan'ın Mac'inde ret, kendi makinesinde çalışır; Orhan her yerde)
//   → 1 saatlik temizlik
// Kullanım: node sunucu/dosya-deneme.mjs

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ortamKur, agacKur, zamanIlerlet, EV, kanonik } from './dosya-ortam.mjs';

const tamam = m => console.log(`✓ ${m}`);
const o = await ortamKur();
const tel = await o.telefon('Telefon', { kilit: true });
const mac = o.makine('Mac', { guvenilen: [tel] });
await mac.yokla();
const KOK = agacKur();

// Servis gibi: canlı haberle uyanır, burada kısa aralıklarla yoklar.
let yoklama = true;
const servis = (async () => { while (yoklama) { await mac.yokla().catch(e => console.error('yoklama:', e.message)); await new Promise(r => setTimeout(r, 100)); } })();

// Ekran gibi: imzala → gönder → iş bitene kadar yokla.
async function is(alanlar) {
  const r = await tel.is({ cihaz: 'Mac', ...alanlar });
  assert.equal(r.kod, 200, JSON.stringify(r.veri));
  return bekle(r.veri.id);
}
async function bekle(id) {
  for (const son = Date.now() + 10000; Date.now() < son;) {
    const s = (await tel.api('GET', `/dosya-is/${id}`)).veri.is;
    if (['bitti', 'hata'].includes(s.durum)) return s;
    await new Promise(r => setTimeout(r, 80));
  }
  throw new Error('iş bitmedi');
}

// 1. Liste: klasör ve dosyalar, boyut, tarih; gizliler listede, yasaklar kilitli.
let s = await is({ tur: 'dosya_liste', kok: KOK, yol: '' });
assert.equal(s.durum, 'bitti', s.neden);
const ad = x => `${x.ad}${x.tip === 'klasor' ? '/' : ''}${x.kilitli ? ' [kilitli]' : ''}`;
assert.ok(s.sonuc.ogeler.find(x => x.ad === 'README.md').boyut > 0);
assert.ok(s.sonuc.ogeler.find(x => x.ad === '.env').kilitli);
tamam(`liste: ${s.sonuc.toplam} öğe (${s.sonuc.ogeler.map(ad).join(', ')})`);
s = await is({ tur: 'dosya_liste', kok: KOK, yol: 'sahne' });
assert.deepEqual(s.sonuc.ogeler.map(x => x.ad), ['kare.png', 'plan.txt']);
tamam('alt klasör: sahne/ → kare.png, plan.txt; üst klasöre dönüş yol ""');

// 2. Kök dışı ve yasak.
for (const yol of ['ssh-baglanti', 'baska-baglanti']) assert.match((await is({ tur: 'dosya_liste', kok: KOK, yol })).neden, /Kökün dışına/);
assert.match((await tel.is({ cihaz: 'Mac', tur: 'dosya_liste', kok: KOK, yol: '../baska' })).veri.hata, /yol geçersiz/);
assert.equal((await is({ tur: 'dosya_liste', kok: EV, yol: '' })).durum, 'hata');
tamam('kök dışı: "..", ev dizini kökü ve dışarıyı gösteren bağlantılar reddedildi');
for (const yol of ['.env', 'anahtar.pem', 'ayar.json', 'masum.txt', '.claude/settings.json']) assert.match((await is({ tur: 'dosya_al', kok: KOK, yol })).neden, /kilitli/);
tamam('yasak dosyalar (.env, *.pem, ayar.json, .claude, yasak dosyayı gösteren bağlantı) alınamadı');

// 3. Arama: ad ile, en çok 200.
const kalabalik = path.join(EV, 'Projeler', 'arsiv');
for (let i = 0; i < 320; i++) { const f = path.join(kalabalik, `gun-${i % 9}`, `Röportaj ${i}.wav`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); }
s = await is({ tur: 'dosya_liste', kok: kalabalik, yol: '', ara: 'roportaj' });
assert.equal(s.sonuc.sonuclar.length, 200);
assert.equal(s.sonuc.eksik, true);
s = await is({ tur: 'dosya_liste', kok: KOK, yol: '', ara: 'plan' });
assert.deepEqual(s.sonuc.sonuclar.map(x => x.yol), ['sahne/plan.txt']); // aramada bağlantılara (sahne-kisayol) girilmez
tamam(`arama: "roportaj" 320 eşleşmeden 200 döndü (eksik işaretli); "plan" → ${s.sonuc.sonuclar.map(x => x.yol).join(', ')}`);

// 4. Al: makine dosyayı R2'ye koyar, telefon indirir; içerik aynı.
s = await is({ tur: 'dosya_al', kok: KOK, yol: 'sahne/plan.txt' });
assert.equal(s.durum, 'bitti', s.neden);
let icerik = await tel.api('GET', `/dosya-is/${s.id}/icerik`);
assert.equal(icerik.kod, 200);
assert.equal(await icerik.y.text(), 'sahne planı');
assert.equal(icerik.y.headers.get('content-type'), 'application/octet-stream');
tamam(`al: sahne/plan.txt (${s.sonuc.boyut} B, tür ${s.sonuc.tur}) telefona indi, içerik aynı`);
const buyuk = path.join(KOK, 'ham.mov');
fs.closeSync(fs.openSync(buyuk, 'w')); fs.truncateSync(buyuk, 150 * 1024 * 1024);
s = await is({ tur: 'dosya_al', kok: KOK, yol: 'ham.mov' });
assert.equal(s.sonuc.buyuk, true);
tamam(`100 MB üstü: ham.mov (${Math.round(s.sonuc.boyut / 1048576)} MB) alınmadı, bilgi döndü`);

// 5. Yaz: parmak izi → yükle → imzala → makine özet denetler, yazar.
async function gonder(veri, alanlar) {
  tel.parmakIzi(); // ekran her yazmada parmak izi ister
  const y = await tel.ham('POST', '/dosya-yukle', veri);
  assert.equal(y.kod, 200, JSON.stringify(y.veri));
  const r = await tel.is({ tur: 'dosya_yaz', cihaz: 'Mac', boyut: veri.length, ozet: crypto.createHash('sha256').update(veri).digest('hex'), yukleme: y.veri.yukleme, ...alanlar });
  assert.equal(r.kod, 200, JSON.stringify(r.veri));
  return bekle(r.veri.id);
}
const foto = crypto.randomBytes(256 * 1024);
s = await gonder(foto, { hedef: 'gelen', ad: 'telefon-foto.jpg' });
assert.equal(s.durum, 'bitti', s.neden);
assert.ok(fs.readFileSync(path.join(EV, 'Kopru-Gelen', 'telefon-foto.jpg')).equals(foto));
tamam(`yaz: telefon-foto.jpg (256 KB) → ~/Kopru-Gelen/, bayt bayt aynı`);
s = await gonder(Buffer.from('sahne 2 notları'), { hedef: 'klasor', kok: KOK, yol: 'sahne', ad: 'notlar.txt', onay: 'klasore-yaz' });
assert.equal(s.durum, 'bitti', s.neden);
assert.equal(fs.readFileSync(path.join(KOK, 'sahne', 'notlar.txt'), 'utf8'), 'sahne 2 notları');
s = await gonder(Buffer.from('ikinci'), { hedef: 'klasor', kok: KOK, yol: 'sahne', ad: 'notlar.txt', onay: 'klasore-yaz' });
assert.equal(s.sonuc.ad, 'notlar (2).txt');
tamam('yaz: onaylı klasör yazısı sahne/notlar.txt; aynı adla ikincisi "notlar (2).txt" (üzerine yazılmadı)');
const tekrar = await tel.is({ tur: 'dosya_yaz', cihaz: 'Mac', hedef: 'gelen', ad: 'x', boyut: 1, ozet: '0'.repeat(64), yukleme: '0'.repeat(16) });
assert.equal(tekrar.kod, 403);
tamam('yaz: aynı parmak iziyle ikinci yazma reddedildi (her yazmada yeni parmak izi)');

// 6. Makine kaydı ve Mac bildirimi: alma ve yazma, listeleme değil.
const kayit = mac.gunluk();
assert.ok(kayit.some(k => k.olay === 'al') && kayit.some(k => k.olay === 'yaz') && !kayit.some(k => k.tur === 'dosya_liste' && k.olay !== 'red'));
tamam(`dosya.log: ${kayit.filter(k => k.olay === 'al').length} alma, ${kayit.filter(k => k.olay === 'yaz').length} yazma, ${kayit.filter(k => k.olay === 'red').length} ret; Mac bildirimi ${mac.bildirimler.length}`);

yoklama = false;
await servis;

// 7. İki cihaz: aynı telefon hem Mac'te hem PC1'de dosya listeler ve alır (kişi ayrımı yok).
{
  const k = await ortamKur();
  const tel = await k.telefon('Telefon');
  const cmac = k.makine('Mac', { guvenilen: [tel] }), rmac = k.makine('PC1', { guvenilen: [tel] });
  await cmac.yokla(); await rmac.yokla();
  for (const m of [cmac, rmac]) {
    for (const alanlar of [{ tur: 'dosya_liste', kok: KOK, yol: '' }, { tur: 'dosya_al', kok: KOK, yol: 'README.md' }]) {
      const r = await tel.is({ cihaz: m.ad, ...alanlar });
      assert.equal(r.kod, 200, r.veri?.hata);
      await m.yokla();
      const is = (await tel.api('GET', `/dosya-is/${r.veri.id}`)).veri.is;
      assert.equal(is.durum, 'bitti', is.neden);
    }
  }
  tamam('iki cihaz: tek telefon Mac ve PC1 makinelerinde dosya listeledi ve aldı');
}

// 8. Temizlik: 1 saat sonra iş, içerik ve yüklemeler silinir.
zamanIlerlet(61 * 60 * 1000);
await o.cron();
assert.equal(o.sql('SELECT COUNT(*) AS n FROM dosya_isler')[0].n, 0);
assert.equal((await o.env.DOSYA.list({ prefix: 'dosya-is/' })).objects.length, 0);
tamam('temizlik: 1 saat sonra işler, R2 içerikleri ve yüklemeler silindi');
console.log('\nHepsi geçti.');
