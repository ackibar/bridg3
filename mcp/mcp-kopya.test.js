// MCP kopyasının tazelenmesi (mcp/mcp-kopya.js) ve mcp.js'in isci-sec.js'i yeniden yüklemesi.
// node --test mcp/mcp-kopya.test.js — yalnız geçici dizinler; gerçek köprü dizinlerine dokunulmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MCP_DOSYALARI, TAZELE_MS, mcpTazele, mcpZamanla } = require('./mcp-kopya');

const gecici = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-kopya-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
// Sahte kaynak: her MCP dosyası için küçük içerik.
function kaynak(t, ek = '') {
  const d = gecici(t);
  for (const f of MCP_DOSYALARI) fs.writeFileSync(path.join(d, f), `// ${f}${ek}\n`);
  return d;
}

test('eksik hedef klasörü oluşturulur, tüm dosyalar yazılır', t => {
  const k = kaynak(t), kopru = path.join(gecici(t), 'yok', '.cihaz-koprusu');
  assert.deepEqual(mcpTazele(kopru, k), MCP_DOSYALARI);
  for (const f of MCP_DOSYALARI) assert.equal(fs.readFileSync(path.join(kopru, 'mcp', f), 'utf8'), `// ${f}\n`);
});

test('aynı içerik: hiçbir dosyaya dokunulmaz', t => {
  const k = kaynak(t), kopru = gecici(t);
  mcpTazele(kopru, k);
  const hedef = path.join(kopru, 'mcp', 'mcp.js');
  const eski = new Date(Date.now() - 3600e3);
  fs.utimesSync(hedef, eski, eski);
  const once = fs.statSync(hedef);
  assert.deepEqual(mcpTazele(kopru, k), []);
  const sonra = fs.statSync(hedef);
  assert.equal(sonra.mtimeMs, once.mtimeMs);
  assert.equal(sonra.ino, once.ino);
});

test('farklı içerik: yalnız değişen dosya yazılır', t => {
  const k = kaynak(t), kopru = gecici(t);
  mcpTazele(kopru, k);
  fs.writeFileSync(path.join(k, 'isci-sec.js'), '// yeni seçim\n');
  assert.deepEqual(mcpTazele(kopru, k), ['isci-sec.js']);
  assert.equal(fs.readFileSync(path.join(kopru, 'mcp', 'isci-sec.js'), 'utf8'), '// yeni seçim\n');
  // Hedefte elle bozulmuş dosya da düzelir.
  fs.writeFileSync(path.join(kopru, 'mcp', 'ekip.js'), 'bozuk');
  assert.deepEqual(mcpTazele(kopru, k), ['ekip.js']);
});

test('atomik yazım: hedefe doğrudan yazılmaz; rename düşerse eski dosya bütün kalır, geçici dosya kalmaz', t => {
  const k = kaynak(t), kopru = gecici(t);
  mcpTazele(kopru, k);
  fs.writeFileSync(path.join(k, 'mcp.js'), '// yeni ve uzun içerik\n'.repeat(1000));
  const yazilan = [];
  const yaz = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (f, ...a) => { yazilan.push(String(f)); return yaz(f, ...a); });
  t.mock.method(fs, 'renameSync', () => { throw new Error('disk dolu'); });
  assert.throws(() => mcpTazele(kopru, k), /disk dolu/);
  const hedef = path.join(kopru, 'mcp', 'mcp.js');
  assert.ok(!yazilan.includes(hedef), 'hedef dosyaya doğrudan yazılmamalı');
  assert.equal(fs.readFileSync(hedef, 'utf8'), '// mcp.js\n');
  assert.deepEqual(fs.readdirSync(path.join(kopru, 'mcp')).filter(f => f.endsWith('.tmp')), []);
  t.mock.restoreAll();
  assert.deepEqual(mcpTazele(kopru, k), ['mcp.js']);
  assert.equal(fs.readFileSync(hedef, 'utf8').length, '// yeni ve uzun içerik\n'.length * 1000);
});

test('servis zamanlayıcısı: açılışta ve 30 dakikada bir her köprü dizini; değişince günlük', t => {
  assert.equal(TAZELE_MS, 30 * 60 * 1000);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const k = kaynak(t), d1 = gecici(t), d2 = gecici(t), satirlar = [];
  mcpZamanla({ dizinler: [d1, d2], kaynakKok: k, gunluk: (...p) => satirlar.push(p.join(' ')) });
  assert.deepEqual(satirlar, [`${d1} mcp güncellendi: ${MCP_DOSYALARI.join(', ')}`, `${d2} mcp güncellendi: ${MCP_DOSYALARI.join(', ')}`]);
  satirlar.length = 0;
  t.mock.timers.tick(TAZELE_MS);
  assert.deepEqual(satirlar, [], 'değişiklik yoksa günlük yok');
  fs.writeFileSync(path.join(k, 'isci-sec.js'), '// 0.2.24\n');
  t.mock.timers.tick(TAZELE_MS - 1);
  assert.deepEqual(satirlar, []);
  t.mock.timers.tick(1);
  assert.deepEqual(satirlar, [`${d1} mcp güncellendi: isci-sec.js`, `${d2} mcp güncellendi: isci-sec.js`]);
  assert.equal(fs.readFileSync(path.join(d2, 'mcp', 'isci-sec.js'), 'utf8'), '// 0.2.24\n');
});

test('servis zamanlayıcısı: bir dizindeki hata diğerlerini durdurmaz', t => {
  const k = kaynak(t), d = gecici(t), satirlar = [];
  const dosya = path.join(gecici(t), 'dosya');
  fs.writeFileSync(dosya, 'x'); // dizin değil: mkdir düşer
  let cagri;
  mcpZamanla({ dizinler: [dosya, d], kaynakKok: k, gunluk: (...p) => satirlar.push(p.join(' ')), zamanlayici: (f, ms) => { cagri = { f, ms }; } });
  assert.equal(cagri.ms, TAZELE_MS);
  assert.match(satirlar[0], /mcp güncellenemedi/);
  assert.match(satirlar[1], /mcp güncellendi/);
});

test('mcp.js: isci-sec.js değişince bir sonraki araç çağrısı yeni seçimi kullanır; bozuk/uyumsuz sürüm yüklenmez', async t => {
  const kopru = gecici(t);
  mcpTazele(kopru, __dirname); // gerçek eklenti dosyaları geçici köprü dizinine
  const mcpYolu = path.join(kopru, 'mcp', 'mcp.js'), isciYolu = path.join(kopru, 'mcp', 'isci-sec.js');
  const mcp = require(mcpYolu);
  t.after(() => { for (const f of Object.keys(require.cache)) if (f.startsWith(kopru)) delete require.cache[f]; });
  const SIMDI = Date.now();
  const k = {
    cihaz: 'Mac',
    async durum() { return { simdi: SIMDI, cihazlar: [{ ad: 'Mac', son: SIMDI, hesap: 'a' }, { ad: 'Mac-2', son: SIMDI, hesap: 'b' }], hesaplar: [{ id: 'a', ad: 'Hesap 1', tur: 'claude', sira: 1 }, { id: 'b', ad: 'Hesap 2', tur: 'claude', sira: 2 }] }; },
    async kullanim() { return { kullanim: {} }; },
    async gorevGonder() { return { id: 7 }; },
  };
  const gonder = () => mcp.gorevGonderAraci(k, { kime: 'otomatik', metin: 'x' });
  assert.equal(mcp.isciSecTazele(), false, 'değişmeden yeniden yüklenmez');
  const ilk = await gonder();
  assert.notEqual(ilk.secim_nedeni, 'YENİ SEÇİM');

  const asil = fs.readFileSync(isciYolu, 'utf8');
  fs.writeFileSync(isciYolu, `${asil}\nconst _sec = module.exports.sec;\nmodule.exports.sec = (...a) => ({ ..._sec(...a), neden: 'YENİ SEÇİM' });\n`);
  assert.equal(mcp.isciSecTazele(), true);
  assert.equal((await gonder()).secim_nedeni, 'YENİ SEÇİM');

  // Sözdizimi bozuk: eski (son iyi) sürüm sürer.
  fs.writeFileSync(isciYolu, 'module.exports = {');
  assert.equal(mcp.isciSecTazele(), false);
  assert.equal((await gonder()).secim_nedeni, 'YENİ SEÇİM');
  // mcp.js'in kullandığı bir ad yoksa (ör. yeniden adlandırılmış) yüklenmez.
  fs.writeFileSync(isciYolu, `${asil}\ndelete module.exports.kimeCoz;\n`);
  assert.equal(mcp.isciSecTazele(), false);
  assert.equal((await gonder()).secim_nedeni, 'YENİ SEÇİM');
  // Düzgün sürüm gelince alınır.
  fs.writeFileSync(isciYolu, asil);
  assert.equal(mcp.isciSecTazele(), true);
  assert.notEqual((await gonder()).secim_nedeni, 'YENİ SEÇİM');
});
