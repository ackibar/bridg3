require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Makine dili (yerel/dil.js): ayar.dil 'en' iken bildirim ve ret metinleri İngilizce, yoksa Türkçe; "kopru dil" kalıcı yazar.
// kopru.js geçici bir ev dizininde çalışır (ağ ve servis yok). node --test yerel/dil.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { mt, makineDili } = require('./dil');
const denetim = require('./denetim');

test('makine dili: varsayılan tr; en iken metinler İngilizce', () => {
  assert.equal(makineDili({}), 'tr');
  assert.equal(makineDili(null), 'tr');
  assert.equal(makineDili({ dil: 'en' }), 'en');
  assert.equal(makineDili({ dil: 'de' }), 'tr');
  assert.equal(mt({}, 'makine.bildirim.tam_kilit'), 'Bridg3: TAM KİLİT');
  assert.equal(mt({ dil: 'en' }, 'makine.bildirim.tam_kilit'), 'Bridg3: Full lock is on');
  assert.equal(mt({ dil: 'en' }, 'makine.bildirim.telefondan', { cihaz: 'Mac' }), 'From phone (Mac)');
  assert.equal(mt({ dil: 'en' }, 'makine.bildirim.ssh_geri_metin', { n: 1 }), '1 line. SSH now stays open.');
});

test('sınır reddi makinenin dilinde', () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-dil-'));
  const ayar = { dil: 'en', terminal_saatlik_sinir: 5 };
  for (let i = 0; i < 5; i++) assert.equal(denetim.terminalSinirDenetle(dizin, ayar, 'tel'), null);
  assert.equal(denetim.terminalSinirDenetle(dizin, ayar, 'tel'), 'Terminal hourly limit (5 commands) reached. Try again later.');
  assert.match(denetim.terminalSinirDenetle(dizin, { terminal_saatlik_sinir: 5 }, 'tel'), /^Terminal saatlik sınırı \(5 komut\)/);
  fs.rmSync(dizin, { recursive: true, force: true });
});

test('kopru dil en: ayar.json\'a yazılır, yardım ve çıktı İngilizce olur', () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-ev-'));
  const dizin = path.join(ev, '.cihaz-koprusu');
  fs.mkdirSync(dizin);
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ anahtar: 'deneme', cihaz: 'Deneme', sunucu: 'http://127.0.0.1:9' }));
  const kopru = (...a) => execFileSync(process.execPath, [path.join(__dirname, 'kopru.js'), ...a], { encoding: 'utf8', env: { ...process.env, HOME: ev, USERPROFILE: ev } });
  assert.match(kopru('dil'), /Makine dili: tr/);
  assert.match(kopru(), /Köprü komut aracı/);
  assert.match(kopru('dil', 'en'), /Machine language: en/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8')).dil, 'en');
  assert.match(kopru(), /Bridge command tool/);
  assert.match(kopru('dil'), /Machine language: en/);
  assert.throws(() => kopru('dil', 'de'), /usage: kopru dil/);
  fs.rmSync(ev, { recursive: true, force: true });
});

// --- Kodlu hata (yerel/dil.js KodluHata): message Türkçe eski metin, kod sunucuya gider; telefon kendi dilinde gösterir ---

test('kodlu hata: imza hatası kodla; üst nedenin değişkeni olarak iki dilde çözülür; kodsuz hata metniyle', () => {
  const { KodluHata, hataDegeri, trMetin, nedenKodu } = require('./dil');
  const imza = require('./imza');
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-kodlu-'));
  const hata = f => { try { f(); } catch (e) { return e; } assert.fail('hata bekleniyordu'); };
  const a = hata(() => imza.dogrula(dizin, null, null));
  assert.ok(a instanceof KodluHata);
  assert.deepEqual([a.message, a.kod], ['imzasız', { k: 'neden.imzasiz' }]);
  const b = hata(() => imza.dogrula(dizin, JSON.stringify({ v: 1, id: 'a'.repeat(16), telefon: 'yok' }), 'x'));
  assert.deepEqual([b.message, b.kod], ['niyet güvenilen bir telefondan değil', { k: 'neden.niyet_guvenilmeyen' }]);
  const c = hata(() => imza.dogrula(dizin, JSON.stringify({ v: 1, id: 'a'.repeat(16), tur: 'yeni' }), 'x', { turler: ['terminal'] }));
  assert.deepEqual([c.message, c.kod], ['beklenmeyen niyet türü: yeni', { k: 'neden.niyet_turu_beklenmeyen', d: { tur: 'yeni' } }]);
  const ust = nedenKodu('imza_dogrulanamadi_mac', { hata: hataDegeri(b) });
  assert.deepEqual(ust, { k: 'neden.imza_dogrulanamadi_mac', d: { hata: { k: 'neden.niyet_guvenilmeyen' } } });
  assert.equal(trMetin(ust.k, ust.d), 'İmza doğrulanamadı (niyet güvenilen bir telefondan değil). Telefon Mac\'te "kopru telefon-guven" ile onaylı mı?');
  assert.equal(mt({ dil: 'en' }, ust.k, ust.d), 'The signature couldn’t be verified (the intent isn’t from a trusted phone). Is the phone approved on the Mac with “kopru telefon-guven”?');
  assert.equal(hataDegeri(new Error('düz hata')), 'düz hata');
  assert.equal(new KodluHata('cikis_kodu', { kod: 3 }).message, 'çıkış kodu 3');
  fs.rmSync(dizin, { recursive: true, force: true });
});

test('komut ve sınır reddi kodla: Türkçesi eski metinle aynı', () => {
  const { trMetin } = require('./dil');
  const yk = require('./yerel-kullanici');
  const canMac = { kullanici: 'yerel', ad: 'Orhan' };
  assert.equal(trMetin('neden.erisim_reddi', { ad: 'Orhan' }), yk.erisimReddi(canMac));
  assert.equal(trMetin('neden.ortak_ayar_reddi'), yk.ORTAK_AYAR_REDDI);
  assert.equal(yk.komutReddiKodu({ tur: 'erisim', ac: false, kullanici: 'yerel' }, canMac), null);
  const s = denetim.sinirKodu({ saatlik_sinir: 3 }), ts = denetim.terminalSinirKodu({});
  assert.deepEqual([s, ts], [{ k: 'neden.sinir_ret', d: { sinir: 3 } }, { k: 'neden.terminal_sinir_ret', d: { sinir: 200 } }]);
  assert.equal(trMetin(s.k, s.d), mt({}, 'makine.sinir.ret', { sinir: 3 }));
  assert.equal(trMetin(ts.k, ts.d), mt({}, 'makine.sinir.terminal_ret', { sinir: 200 }));
});

test('makineDili: ayarda dil yoksa BRIDG3_DIL (kurulum adımı arayüz dilini verir); ayardaki dil önce gelir', () => {
  assert.equal(makineDili({}, { BRIDG3_DIL: 'en' }), 'en');
  assert.equal(makineDili({ dil: 'tr' }, { BRIDG3_DIL: 'en' }), 'tr');
  assert.equal(makineDili({}, {}), 'tr');
  assert.match(mt({}, 'makine.cli.kuruldu', { servis: 's', komut: 'k' }), /Kuruldu/);
});
