require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Ortak Chrome MCP kurulumu (yerel/chrome-mcp-ayar.js ve kopru chrome-mcp kur) testleri.
// node --test yerel/chrome-mcp-ayar.test.js — yalnız geçici dizinler kullanılır, gerçek ayarlara dokunulmaz.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const cm = require('./chrome-mcp-ayar');

function geciciEv(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-mcp-ev-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

test('--deneme: gerçek dosyalara dokunmaz, ne yazacağını döndürür', t => {
  const ev = geciciEv(t);
  const kopru = path.join(ev, '.cihaz-koprusu');
  for (const d of Object.values(cm.hedefDosyalar(ev, { HOME: ev }))) fs.mkdirSync(path.dirname(d), { recursive: true });
  const sonuclar = cm.kur({ ev, ortam: { HOME: ev }, kopruDizini: kopru, node: '/usr/bin/node', deneme: true });
  assert.equal(sonuclar.length, 5);
  for (const r of sonuclar) {
    assert.equal(r.durum, 'eklenecek');
    assert.ok(r.yazilacak.includes('bridg3-chrome'));
    assert.equal(fs.existsSync(r.dosya), false, `${r.dosya} deneme kipinde oluşturulmamalı`);
  }
  assert.equal(fs.existsSync(path.join(kopru, 'mcp', 'mcp-chrome.js')), false);
});

test('kurulu olmayan istemcinin ayar dizini yaratılmaz', t => {
  const ev = geciciEv(t);
  const sonuclar = cm.kur({ ev, ortam: { HOME: ev }, kopruDizini: path.join(ev, '.cihaz-koprusu'), node: '/usr/bin/node' });
  const atlanan = sonuclar.filter(r => r.durum === 'atlandi').map(r => r.istemci);
  assert.deepEqual(atlanan, ['claude-2', 'codex', 'gemini', 'opencode']);
  for (const d of ['.claude-ikinci', '.codex', '.gemini', '.config']) assert.equal(fs.existsSync(path.join(ev, d)), false);
});

test('var olan ayar dosyalarına yedek alarak ekler, JSONC yorumlarını bozmaz ve ikinci çalıştırmada dokunmaz', t => {
  const ev = geciciEv(t);
  const kopru = path.join(ev, '.cihaz-koprusu');
  const dosyalar = cm.hedefDosyalar(ev, { HOME: ev });

  for (const f of Object.values(dosyalar)) fs.mkdirSync(path.dirname(f), { recursive: true });

  const eskiClaude1 = JSON.stringify({ mcpServers: { 'cihaz-koprusu': { command: 'node' } }, tema: 'koyu' }, null, 2) + '\n';
  const eskiClaude2 = JSON.stringify({ oauthAccount: { emailAddress: 'ikinci@ornek.com' } }, null, 2) + '\n';
  const eskiCodex = 'model = "gpt-5"\n\n[mcp_servers.cihaz-koprusu]\ncommand = "node"\n';
  const eskiGemini = JSON.stringify({ mcpServers: { mevcut: { command: 'node' } } }, null, 2) + '\n';
  const eskiOpencode = [
    '// Üst başlık yorumu korunmalı',
    '{',
    '  /* blok yorumu */',
    '  "$schema": "https://opencode.ai/config.json",',
    '  "mcp": {',
    '    // mevcut sunucu yorumu',
    '    "eski-mcp": {',
    '      "type": "local",',
    '      "command": ["node", "eski.js"] // satır sonu yorumu',
    '    }',
    '  }',
    '}',
    '',
  ].join('\n');

  fs.writeFileSync(dosyalar.claude1, eskiClaude1);
  fs.writeFileSync(dosyalar.claude2, eskiClaude2);
  fs.writeFileSync(dosyalar.codex, eskiCodex);
  fs.writeFileSync(dosyalar.gemini, eskiGemini);
  fs.writeFileSync(dosyalar.opencode, eskiOpencode);

  const simdi = new Date(2026, 9, 22, 10, 30, 15);
  const ilk = cm.kur({
    ev,
    ortam: { HOME: ev },
    kopruDizini: kopru,
    node: '/opt/homebrew/bin/node',
    simdi,
  });

  // 1. Tüm istemcilere eklendi ve her birinin .yedek-<tarih> kopyası alındı.
  for (const r of ilk) {
    assert.equal(r.durum, 'eklendi', r.istemci);
    assert.ok(r.yedek && fs.existsSync(r.yedek), `${r.istemci} yedeği alınmalı`);
    assert.match(path.basename(r.yedek), /\.yedek-2026-10-22-103015$/);
  }
  assert.equal(fs.readFileSync(ilk[0].yedek, 'utf8'), eskiClaude1);
  assert.equal(fs.readFileSync(ilk[2].yedek, 'utf8'), eskiCodex);
  assert.equal(fs.readFileSync(ilk[4].yedek, 'utf8'), eskiOpencode);

  // 2. Her istemciye ayrı BRIDG3_MODEL değeri verildi ve önceki ayarlar korundu.
  const c1 = JSON.parse(fs.readFileSync(dosyalar.claude1, 'utf8'));
  assert.equal(c1.tema, 'koyu');
  assert.ok(c1.mcpServers['cihaz-koprusu']);
  assert.equal(c1.mcpServers['bridg3-chrome'].env.BRIDG3_MODEL, 'Claude-1');

  const c2 = JSON.parse(fs.readFileSync(dosyalar.claude2, 'utf8'));
  assert.equal(c2.oauthAccount.emailAddress, 'ikinci@ornek.com');
  assert.equal(c2.mcpServers['bridg3-chrome'].env.BRIDG3_MODEL, 'Claude-2');

  const cx = fs.readFileSync(dosyalar.codex, 'utf8');
  assert.ok(cx.startsWith(eskiCodex));
  assert.match(cx, /\[mcp_servers\.bridg3-chrome\]/);
  assert.match(cx, /BRIDG3_MODEL = "Codex"/);

  const gm = JSON.parse(fs.readFileSync(dosyalar.gemini, 'utf8'));
  assert.ok(gm.mcpServers.mevcut);
  assert.equal(gm.mcpServers['bridg3-chrome'].env.BRIDG3_MODEL, 'Gemini');

  // 3. OpenCode JSONC: tüm yorumlar korundu ve yorumlar temizlenince geçerli JSON oluştu.
  const ocMetin = fs.readFileSync(dosyalar.opencode, 'utf8');
  assert.match(ocMetin, /\/\/ Üst başlık yorumu korunmalı/);
  assert.match(ocMetin, /\/\* blok yorumu \*\//);
  assert.match(ocMetin, /\/\/ mevcut sunucu yorumu/);
  assert.match(ocMetin, /\/\/ satır sonu yorumu/);
  const oc = JSON.parse(cm.jsoncYorumTemizle(ocMetin));
  assert.ok(oc.mcp['eski-mcp']);
  assert.equal(oc.mcp['bridg3-chrome'].environment.BRIDG3_MODEL, 'OpenCode');

  // 4. mcp-chrome.js köprü dizinine kopyalandı.
  assert.ok(fs.existsSync(path.join(kopru, 'mcp', 'mcp-chrome.js')));

  // 5. İkinci çalıştırmada hiçbir dosyaya dokunulmaz.
  const oncekiIcerikler = Object.fromEntries(Object.entries(dosyalar).map(([k, f]) => [k, fs.readFileSync(f, 'utf8')]));
  const ikinci = cm.kur({
    ev,
    ortam: { HOME: ev },
    kopruDizini: kopru,
    node: '/opt/homebrew/bin/node',
    simdi: new Date(2026, 9, 22, 11, 0, 0),
  });
  for (const r of ikinci) {
    assert.equal(r.durum, 'var', r.istemci);
    assert.equal(r.yedek, undefined);
  }
  for (const [k, f] of Object.entries(dosyalar)) {
    assert.equal(fs.readFileSync(f, 'utf8'), oncekiIcerikler[k], `${k} değişmemeli`);
  }
});

test('kopru chrome-mcp kur CLI komutu --deneme ve kurulum olarak geçici dizinde çalışır', t => {
  const ev = geciciEv(t);
  const kopru = path.join(ev, '.cihaz-koprusu');
  fs.mkdirSync(kopru, { recursive: true });
  fs.writeFileSync(path.join(kopru, 'ayar.json'), JSON.stringify({ anahtar: 'deneme', cihaz: 'Mac', sunucu: 'http://127.0.0.1:9' }));
  // opencode.jsonc içinde henüz "mcp" bölümü yokken yorumlu dosya
  const ocDosya = path.join(ev, '.config', 'opencode', 'opencode.jsonc');
  fs.mkdirSync(path.dirname(ocDosya), { recursive: true });
  fs.writeFileSync(ocDosya, '// ayar yorumu\n{\n  "theme": "dark" // tema yorumu\n}\n');

  const calistir = (...arg) => execFileSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'chrome-mcp', ...arg], {
    encoding: 'utf8',
    env: { ...process.env, HOME: ev, USERPROFILE: ev, CODEX_HOME: path.join(ev, '.codex') },
  });

  const denemeCikti = calistir('kur', '--deneme');
  assert.match(denemeCikti, /eklenecek \(deneme\)/);
  assert.equal(fs.existsSync(path.join(ev, '.claude.json')), false);

  const kurCikti = calistir('kur');
  assert.match(kurCikti, /eklendi/);
  const ocMetin = fs.readFileSync(ocDosya, 'utf8');
  assert.match(ocMetin, /\/\/ ayar yorumu/);
  assert.match(ocMetin, /\/\/ tema yorumu/);
  const oc = JSON.parse(cm.jsoncYorumTemizle(ocMetin));
  assert.equal(oc.theme, 'dark');
  assert.equal(oc.mcp['bridg3-chrome'].environment.BRIDG3_MODEL, 'OpenCode');

  const tekrarCikti = calistir('kur');
  assert.match(tekrarCikti, /zaten var/);
});
