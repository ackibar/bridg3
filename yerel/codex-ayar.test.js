'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// yerel/codex-ayar.js: saf işlevler (mcpBolumu, bolumVar) ve geçici config.toml üzerinden mcpKaydet.
// Gerçek ~/.codex'e ASLA dokunulmaz; codexBul test edilmez.
// node --test yerel/codex-ayar.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ayarli = require('./codex-ayar');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'codex-ayar-test-'));
const kaynak = path.join(__dirname, '..', 'mcp');

test('mcpBolumu: [mcp_servers.cihaz-koprusu] bölümü, komut/args, zaman aşımı ve onay modları', () => {
  const kopru = gecici();
  const bolum = ayarli.mcpBolumu(kopru, '/usr/bin/node');
  assert.ok(bolum.includes(`# Cihaz Köprüsü (Bridg3): Codex işçisinin görev raporu ve dosya araçları. Ekleyen: kopru kur (yerel/codex-ayar.js).`));
  assert.ok(bolum.includes(`[mcp_servers.${ayarli.MCP_ADI}]`));
  assert.ok(bolum.includes(`command = ${JSON.stringify('/usr/bin/node')}`));
  assert.ok(bolum.includes(`args = [${JSON.stringify(path.join(kopru, 'mcp', 'mcp.js'))}]`));
  assert.ok(bolum.includes('startup_timeout_sec = 20'));
  assert.ok(bolum.includes('tool_timeout_sec = 600'));
  assert.ok(bolum.includes('default_tools_approval_mode = "prompt"'));
  assert.ok(bolum.includes(`[mcp_servers.${ayarli.MCP_ADI}.env]`));
  assert.ok(bolum.includes(`KOPRU_DIZIN = ${JSON.stringify(kopru)}`));
  assert.equal(bolum.split('\n').pop(), '', 'bölüm metni boş satırla biter');
});

test('mcpBolumu: onaylı araçlar approve, gorev_gonder için araç bölümü yok', () => {
  const bolum = ayarli.mcpBolumu(gecici());
  for (const a of ayarli.ONAYSIZ_ARACLAR) {
    assert.ok(bolum.includes(`[mcp_servers.${ayarli.MCP_ADI}.tools.${a}]\napproval_mode = "approve"`), a);
  }
  assert.doesNotMatch(bolum, /tools\.gorev_gonder\]/, 'başka cihaza iş açmak için onaylı araç yok');
});

test('bolumVar: köprü bölümü bulunur (köşeli / tırnaklı anahtar), diğer bölümler değil', () => {
  assert.equal(ayarli.bolumVar(`[mcp_servers.${ayarli.MCP_ADI}]`), true);
  assert.equal(ayarli.bolumVar(`[mcp_servers."${ayarli.MCP_ADI}"]`), true);
  assert.equal(ayarli.bolumVar(`[mcp_servers.${ayarli.MCP_ADI}]   `), true);
  assert.equal(ayarli.bolumVar(`[mcp_servers.baska]`), false);
  assert.equal(ayarli.bolumVar(`# [mcp_servers.${ayarli.MCP_ADI}]`), false);
  assert.equal(ayarli.bolumVar(''), false);
  assert.equal(ayarli.bolumVar(`[mcp_servers.cihaz-koprusu.env]`), false);
});

test('mcpKaydet: bölüm yoksa eklenir, mevcut içerik korunur, yedek yazılır, mcp/ kopyalanır', () => {
  const ev = gecici(), kopru = path.join(gecici(), 'kopru');
  const dosya = path.join(ev, 'config.toml');
  const eski = 'model = "x"\n\n[mcp_servers.baska]\ncommand = "y"\n';
  fs.writeFileSync(dosya, eski);
  const simdi = new Date(2026, 9, 18, 23, 0, 42);
  const r = ayarli.mcpKaydet(kopru, { ortam: { CODEX_HOME: ev }, node: '/usr/bin/node', kaynakKok: kaynak, simdi });
  assert.equal(r.durum, 'eklendi');
  assert.equal(r.dosya, dosya);
  assert.equal(path.basename(r.yedek), 'config.toml.yedek-2026-10-18-230042');
  assert.equal(fs.readFileSync(r.yedek, 'utf8'), eski);
  assert.equal((fs.statSync(r.yedek).mode & 0o777), 0o600);
  const icerik = fs.readFileSync(dosya, 'utf8');
  assert.ok(icerik.startsWith(eski), 'eski satırlar korunur ve başta boş satır eklenmez');
  assert.match(icerik, /\[mcp_servers\.cihaz-koprusu\]\ncommand = "\/usr\/bin\/node"\nargs = \[".*mcp\.js"\]/);
  assert.match(icerik, /KOPRU_DIZIN = ".*"/);
  assert.match(icerik, /\[mcp_servers\.cihaz-koprusu\.tools\.gorev_guncelle\]\napproval_mode = "approve"/);
  assert.ok(fs.existsSync(path.join(kopru, 'mcp', 'mcp.js')), 'MCP dosyaları köprü dizinine kopyalanır');
});

test('mcpKaydet: bölüm zaten varsa dosyaya hiç dokunulmaz, yedek yazılmaz', () => {
  const ev = gecici(), kopru = path.join(gecici(), 'kopru');
  const dosya = path.join(ev, 'config.toml');
  const mevcut = `[mcp_servers.cihaz-koprusu]\ncommand = "eski"\nargs = ["eski"]\n`;
  fs.writeFileSync(dosya, mevcut);
  const once = fs.readFileSync(dosya);
  const r = ayarli.mcpKaydet(kopru, { ortam: { CODEX_HOME: ev }, kaynakKok: kaynak });
  assert.equal(r.durum, 'var');
  assert.equal(r.dosya, dosya);
  assert.equal(r.yedek, undefined);
  assert.equal(fs.readFileSync(dosya, 'utf8'), once.toString('utf8'), 'config.toml bayt ağzı aynı kalır');
});

test('mcpKaydet: config.toml yoksa dizin oluşturulur, bölüm eklenir, yedek yok; CODEX_HOME kullanılır', () => {
  const ev = gecici(), kopru = path.join(gecici(), 'kopru');
  assert.equal(fs.readdirSync(ev).length, 0);
  const r = ayarli.mcpKaydet(kopru, { ortam: { CODEX_HOME: ev }, kaynakKok: kaynak, simdi: new Date(2026, 0, 1, 0, 0, 0) });
  assert.equal(r.durum, 'eklendi');
  assert.equal(r.yedek, undefined);
  assert.equal(ayarli.ayarDosyasi({ CODEX_HOME: ev }), path.join(ev, 'config.toml'));
  const icerik = fs.readFileSync(path.join(ev, 'config.toml'), 'utf8');
  assert.ok(icerik.includes('[mcp_servers.cihaz-koprusu]'));
  assert.equal(icerik[0], '#', 'boş dosyanın başında boş satır yok');
});
