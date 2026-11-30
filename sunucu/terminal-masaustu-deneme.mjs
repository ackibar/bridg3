#!/usr/bin/env node
// Masaüstünden terminal uçtan uca deneme: gerçek masaüstü modülü (masaustu/ana/uzak-terminal.js; Windows Hello
// yerine Node'da RSA anahtarı), Worker (src/index.js) geçici SQLite ile, makine gerçek yerel/terminal.js ve
// platformun gerçek kabuğu. Ağ yok, gerçek sunucuya yazılmaz.
//   masaüstü kaydolur (tur masaustu) → telefon onaylar → Mac güvenmeden önce red → kopru telefon-guven
//   → Hello kilidi açılır → komut canlı akar → Durdur → çıkış kodu → 10 dk sonra kilit → kaynak başına sınır
// Kullanım: node sunucu/terminal-masaustu-deneme.mjs

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ortamKur, izle, yavasKomut } from './terminal-ortam.mjs';

const require = createRequire(import.meta.url);
const imza = require('../yerel/imza.js');
const tamam = m => console.log(`✓ ${m}`);
let kayma = 0;
const o = await ortamKur();
const tel = await o.telefon();
const mac = o.makine('Mac', { guvenilen: [tel], ayar: { terminal_telefon: true } });
await mac.yokla();
const m = o.masaustu({ makine: mac, simdi: () => Date.now() + kayma });
const ut = m.ut;

// Masaüstünün arayüzdeki izlemesi gibi (ekranlar/terminal.js yokla): ut.oku ile.
const masaustuIzle = async (id, her = () => {}) => {
  let sonra = 0, cikti = '';
  const son = Date.now() + 30000;
  for (;;) {
    const r = await ut.oku(id, sonra);
    for (const p of r.parcalar) { cikti += p.veri; sonra = p.sira; }
    await her(r, cikti);
    if (['bitti', 'hata', 'durduruldu', 'zaman_asimi'].includes(r.is.durum) && !r.parcalar.length) return { is: r.is, cikti };
    if (Date.now() > son) throw new Error(`iş bitmedi: ${r.is.durum}`);
    await new Promise(c => setTimeout(c, 150));
  }
};

// 1. Kayıt: telefon varken onay bekler; onaydan önce terminal kullanılamaz.
const k = await ut.kaydol({ ad: m.ad, cihaz: 'Mac' });
assert.equal(k.onayBekliyor, true);
assert.equal((await ut.durum()).onay, 'bekliyor');
await ut.kilidiAc();
await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'echo x' }), /onay bekliyor/);
assert.equal((await tel.api('POST', `/telefon/${k.id}/onay`, { karar: 'onay' })).kod, 200);
assert.equal((await ut.durum()).onay, 'onayli');
tamam(`masaüstü kaydoldu (tur masaustu, güvenlik kodu ${k.kod}); telefon onaylayana kadar terminal kapalı`);

let yoklama = true;
const servis = (async () => { while (yoklama) { await mac.yokla().catch(e => console.error('yoklama:', e.message)); await new Promise(r => setTimeout(r, 200)); } })();

// 2. Mac henüz güvenmiyor: sunucu kuyruğa alır, Mac reddeder.
let r = await ut.calistir({ cihaz: 'Mac', komut: 'echo guvenilmeyen' });
let s = await masaustuIzle(r.id);
assert.equal(s.is.durum, 'hata');
assert.match(s.is.neden, /güvenilen bir telefondan değil/);
tamam(`Mac'te telefon-guven yokken red: "${s.is.neden.slice(0, 80)}…"`);

// 3. "kopru telefon-guven" gibi: Mac listeden türü ve anahtarı okur, kullanıcı kodu karşılaştırıp onaylar.
const liste = (await o.istek('GET', '/telefonlar', { anahtar: mac.anahtar })).veri;
const kayit = liste.find(t => t.id === k.id);
assert.equal(kayit.tur, 'masaustu');
assert.equal(imza.guvenlikKodu(kayit.imza_acik), k.kod);
imza.guvenEkle(mac.dizin, kayit.id, kayit.ad, kayit.imza_acik, kayit.kullanici, { tur: kayit.tur });
tamam(`Mac güvenlik kodunu doğruladı ve masaüstünü güvenilenlere ekledi (${k.kod})`);

// 4. Komut canlı akar; masaüstünden Durdur.
const helloOnce = m.hello.sor;
r = await ut.calistir({ cihaz: 'Mac', komut: yavasKomut(200, 100), cwd: '~' });
let parcali = 0, sonBoy = 0, durdurulan = false;
s = await masaustuIzle(r.id, async (v, cikti) => {
  if (cikti.length > sonBoy && v.is.durum === 'calisiyor') parcali++;
  sonBoy = cikti.length;
  if (!durdurulan && /satir 12\b/.test(cikti)) { durdurulan = true; await ut.durdur(r.id); }
});
assert.equal(s.is.durum, 'durduruldu');
assert.match(s.is.neden, /Durdur: komut öldürüldü/);
assert.ok(parcali >= 3, `çıktı parça parça gelmeli (${parcali})`);
assert.ok(!/satir 200\b/.test(s.cikti));
tamam(`masaüstü imzaladı → Mac çalıştırdı → çıktı ${parcali} yoklamada aktı → Durdur ile öldürüldü (${s.is.sure} ms)`);

// 5. İkinci komut: çıkış kodu; Hello yeniden sorulmadı (10 dakikalık oturum).
const komut2 = process.platform === 'win32' ? 'Write-Output "merhaba"; exit 3' : 'echo merhaba; exit 3';
r = await ut.calistir({ cihaz: 'Mac', komut: komut2, sure: 60000 });
s = await masaustuIzle(r.id);
assert.equal(s.is.durum, 'bitti');
assert.equal(s.is.kod, 3);
assert.match(s.cikti, /merhaba/);
assert.equal(m.hello.sor, helloOnce, 'oturum içinde Hello yeniden sorulmamalı');
assert.deepEqual(ut.gecmis().slice(0, 2).map(x => [x.komut === komut2, x.durum]), [[true, 'bitti'], [false, 'durduruldu']]);
tamam(`ikinci komut çıkış kodu ${s.is.kod}; Hello oturumu sürdü (toplam ${m.hello.sor} Hello imzası); geçmiş: ${ut.gecmis().length} komut`);

// 6. 10 dakika sonra kilit: imzalamaz, Hello yeniden ister.
kayma += 10 * 60 * 1000 + 1000;
await assert.rejects(() => ut.calistir({ cihaz: 'Mac', komut: 'echo x' }), /kilitli/);
kayma = 0;
await ut.kilidiAc();
tamam('10 dakika dolunca masaüstü kilitlendi; Hello yeniden soruldu');

// 7. Sınır: masaüstü kendi kimliğine sayılır (deneme için saatte 5); telefon etkilenmez.
mac.ayar.terminal_saatlik_sinir = 5; // 2'si yukarıda kullanıldı
const sonuclar = [];
for (let i = 0; i < 4; i++) {
  r = await ut.calistir({ cihaz: 'Mac', komut: 'echo s', sure: 60000 });
  sonuclar.push(await masaustuIzle(r.id));
}
assert.deepEqual(sonuclar.map(x => x.is.durum), ['bitti', 'bitti', 'bitti', 'hata']);
assert.match(sonuclar[3].is.neden, /Terminal saatlik sınırı \(5 komut\)/);
const tr = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo telefon', sure: 60000 }) });
assert.equal((await izle(tel, tr.veri.id)).is.durum, 'bitti');
tamam(`sınır kaynak başına: masaüstünün 6. komutu reddedildi ("${sonuclar[3].is.neden}"); telefon çalışmaya devam etti`);

// 8. Makine günlüğü: masaüstü kimliğiyle, çıktısız.
const g = mac.gunluk();
assert.ok(g.some(x => x.olay === 'bitti' && x.telefon === k.id && x.komut === komut2 && x.kod === 3));
tamam(`makine günlüğü: masaüstü komutları kendi kimliğiyle (${g.filter(x => x.telefon === k.id).length} satır)`);

yoklama = false; await servis;
console.log('\nMasaüstü terminal uçtan uca deneme tamam.');
process.exit(0);
