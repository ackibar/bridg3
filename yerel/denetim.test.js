// Sınırlar: node --test yerel/denetim.test.js
// Genel sınır (telefon başına saatte 150, yalnız ret), terminalin ayrı sınırı (telefon başına saatte 200,
// yalnız ret) ve kesin kural: hiçbir sayaç ya da sınır acil kilidi ya da tam kilidi (SSH anahtarlarını
// kilitleme) kendiliğinden tetiklemez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const denetim = require('./denetim');

const dizinAc = () => fs.mkdtempSync(path.join(os.tmpdir(), 'denetim-test-'));
const acilVar = dizin => fs.existsSync(path.join(dizin, 'acil.kilit'));

test('terminal sınırı: telefon başına saatte 200; 201. komut yalnız reddedilir', () => {
  const dizin = dizinAc();
  for (let i = 0; i < 200; i++) assert.equal(denetim.terminalSinirDenetle(dizin, {}, 'telefonA'), null, `${i + 1}. komut geçmeli`);
  assert.match(denetim.terminalSinirDenetle(dizin, {}, 'telefonA'), /Terminal saatlik sınırı \(200/);
  // Başka telefonun sayacı ayrı.
  assert.equal(denetim.terminalSinirDenetle(dizin, {}, 'telefonB'), null);
  // Sınırın çok üstüne çıkılsa da acil durdurma tetiklenmez.
  for (let i = 0; i < 300; i++) assert.ok(denetim.terminalSinirDenetle(dizin, {}, 'telefonA'));
  assert.ok(!acilVar(dizin), 'terminal sınırı acil.kilit yazmamalı');
  // Genel telefon sayacına sayılmaz.
  assert.ok(!fs.existsSync(path.join(dizin, 'komut-sayac.json')));
});

test('terminal sınırı: saat dolunca açılır; ayar.terminal_saatlik_sinir uygulanır', () => {
  const dizin = dizinAc();
  const ayar = { terminal_saatlik_sinir: 3 };
  const t0 = Date.now() - 2 * 3600 * 1000;
  for (let i = 0; i < 3; i++) assert.equal(denetim.terminalSinirDenetle(dizin, ayar, 'T', t0 + i), null);
  assert.ok(denetim.terminalSinirDenetle(dizin, ayar, 'T', t0 + 10));
  // Bir saat sonra eski kayıtlar düşer.
  assert.equal(denetim.terminalSinirDenetle(dizin, ayar, 'T'), null);
  // Bozuk sayaç dosyası denetimi bozmaz.
  fs.writeFileSync(path.join(dizin, 'terminal-sayac.json'), '[1,2,3]');
  assert.equal(denetim.terminalSinirDenetle(dizin, ayar, 'T'), null);
});

test('genel sınır: 1000 iş sonrasında bile acil.kilit yazılmaz; yalnız ret', () => {
  const dizin = dizinAc();
  for (let i = 0; i < 1000; i++) {
    const ret = denetim.sinirDenetle(dizin, {}, `iş ${i}`, 'telefonA');
    if (i < 150) assert.equal(ret, null, `${i + 1}. iş geçmeli`);
    else assert.match(ret, /Saatlik sınır \(150\)/);
  }
  assert.ok(!acilVar(dizin), 'hiçbir sayaç acil.kilit yazmamalı');
  // Köprü dizininde kilit kaydı ya da anahtar dosyası oluşmaz; yalnız sayaç.
  assert.deepEqual(fs.readdirSync(dizin), ['komut-sayac.json']);
  // Reddedilen işler sayılmaz.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dizin, 'komut-sayac.json'), 'utf8')).telefonA.length, 150);
});

test('genel sınır: telefon başına sayılır; A sınırdayken B çalışır; telefonsuz işler "bilinmeyen" kovada', () => {
  const dizin = dizinAc();
  const ayar = { saatlik_sinir: 5 };
  for (let i = 0; i < 5; i++) assert.equal(denetim.sinirDenetle(dizin, ayar, 'a', 'yerel'), null);
  assert.match(denetim.sinirDenetle(dizin, ayar, 'a', 'yerel'), /Saatlik sınır \(5\)/);
  for (let i = 0; i < 5; i++) assert.equal(denetim.sinirDenetle(dizin, ayar, 'b', 'sema'), null, 'B, A sınırdayken çalışmalı');
  assert.match(denetim.sinirDenetle(dizin, ayar, 'b', 'sema'), /Saatlik sınır/);
  for (let i = 0; i < 5; i++) assert.equal(denetim.sinirDenetle(dizin, ayar, 'x'), null);
  assert.match(denetim.sinirDenetle(dizin, ayar, 'x', null), /Saatlik sınır/);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dizin, 'komut-sayac.json'), 'utf8'))).sort(), ['bilinmeyen', 'sema', 'yerel']);
  assert.ok(!acilVar(dizin));
});

test('genel sınır: varsayılan 150; ayar.saatlik_sinir uygulanır; saat dolunca açılır', () => {
  const dizin = dizinAc();
  const ayar = { saatlik_sinir: 3 };
  const t0 = Date.now() - 2 * 3600 * 1000;
  for (let i = 0; i < 3; i++) assert.equal(denetim.sinirDenetle(dizin, ayar, 'a', 'T', t0 + i), null);
  assert.match(denetim.sinirDenetle(dizin, ayar, 'a', 'T', t0 + 10), /Saatlik sınır \(3\)/);
  // Bir saat sonra eski kayıtlar düşer.
  assert.equal(denetim.sinirDenetle(dizin, ayar, 'a', 'T'), null);
  // Geçersiz ayar varsayılana döner.
  const d2 = dizinAc();
  for (let i = 0; i < 150; i++) assert.equal(denetim.sinirDenetle(d2, { saatlik_sinir: 'x' }, 'a', 'T'), null);
  assert.ok(denetim.sinirDenetle(d2, { saatlik_sinir: 0 }, 'a', 'T'));
});

test('genel sınır: eski biçim (düz dizi) ve bozuk sayaç dosyası hata vermez', () => {
  const dizin = dizinAc();
  const f = path.join(dizin, 'komut-sayac.json');
  fs.writeFileSync(f, JSON.stringify(Array.from({ length: 500 }, () => Date.now())));
  assert.equal(denetim.sinirDenetle(dizin, { saatlik_sinir: 5 }, 'a', 'T'), null, 'eski dizi sayılmamalı');
  // Yeni biçime yazılır: { telefon: [zaman] }.
  const yeni = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.deepEqual(Object.keys(yeni), ['T']);
  assert.equal(yeni.T.length, 1);
  for (const bozuk of ['{', 'null', '42', '{"T": "x", "U": [1]}']) {
    fs.writeFileSync(f, bozuk);
    assert.equal(denetim.sinirDenetle(dizin, {}, 'a', 'T'), null, `bozuk: ${bozuk}`);
  }
  assert.ok(!acilVar(dizin));
});

test('muaf işler: erişimi kapatmak ve cihazı atmak sayılmaz', () => {
  assert.equal(denetim.sinirdenMuaf({ tur: 'erisim', ac: false }), true);
  assert.equal(denetim.sinirdenMuaf({ tur: 'cihaz_at', makine: 'PC1' }), true);
  assert.equal(denetim.sinirdenMuaf({ tur: 'erisim', ac: true }), false);
  assert.equal(denetim.sinirdenMuaf({ tur: 'gorev' }), false);
  assert.equal(denetim.sinirdenMuaf(undefined), false);
  // servis.js muaf işte sinirDenetle'yi hiç çağırmaz; çağrı imzalayan telefonla yapılır.
  const servis = fs.readFileSync(path.join(__dirname, 'servis.js'), 'utf8');
  assert.match(servis, /sinirdenMuaf\(k\) \? null : sinirDenetle\(dizin, ayar, ozet, telefon\)/);
  assert.match(servis, /telefon = n\.telefon;/);
});

test('kural: oturum mesajları sayılmaz; denetim.js acil.kilit yazmaz', () => {
  const oku = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  assert.ok(!oku('kanca.js').includes('sinirDenetle'), 'kanca.js mesajları saymamalı');
  assert.ok(!oku('denetim.js').includes("'acil.kilit'"), 'denetim.js acil.kilit yazmamalı');
});

// Kaynak denetimi: tam kilit yalnız imzalı açık istekten gelir. Sayaç/sınır modülleri ssh-kilit'e erişemez;
// servis.js'te sshKilit.tamKilit tek yerde (tamKilitUygula) çağrılır, o da yalnız sunucunun ilettiği imzalı
// tamKilitIstek ile ve tamKilitDogrula'dan geçince çalışır.
test('kural: hiçbir sayaç ya da sınır tam kilidi kendiliğinden tetikleyemez', () => {
  const oku = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  for (const f of ['denetim.js', 'terminal.js', 'limit.js']) {
    const s = oku(f);
    assert.ok(!/require\(['"]\.\/(ssh-kilit|erisim)['"]\)|tamKilit\(|anahtarlariYaz|\.ssh['"/]/.test(s),`${f} tam kilide ya da authorized_keys'e erişmemeli`);
  }
  const servis = oku('servis.js');
  assert.equal((servis.match(/sshKilit\.tamKilit\(/g) || []).length, 1);
  const govde = servis.slice(servis.indexOf('async function tamKilitUygula('));
  assert.ok(govde.slice(0, govde.indexOf('sshKilit.tamKilit(')).includes('tamKilitDogrula('), 'tam kilit imza doğrulamasından sonra uygulanmalı');
  const cagrilar = servis.split('\n').filter(s => s.includes('tamKilitUygula(') && !s.includes('async function'));
  assert.equal(cagrilar.length, 1);
  assert.match(cagrilar[0], /r\.tamKilitIstek/);
});
