'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Kendi kurulumunda (MCP adı bizimkinden farklı) araç tanımlarında bizim hesap/makine adlarımız geçmez; bizimde aynı kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const path = require('path');

const tanim = env => JSON.parse(execFileSync(process.execPath, ['-e',
  `const a = require(${JSON.stringify(path.join(__dirname, 'mcp.js'))}).ARACLAR.find(x => x.name === 'gorev_gonder'); process.stdout.write(JSON.stringify(a.inputSchema.properties));`],
  { env: { ...process.env, BRIDG3_MCP_ADI: '', ...env }, encoding: 'utf8' }));

test('gorev_gonder örnek adları: bizimde Claude Max/Teams ve PC1, kendi kurulumunda genel', () => {
  const b = tanim({});
  assert.match(b.kime.description, /"Claude Max", "Claude Teams"/);
  assert.match(b.makine.description, /"PC1"/);
  const k = tanim({ BRIDG3_MCP_ADI: 'bridg3' });
  assert.doesNotMatch(k.kime.description + k.makine.description, /Max|Teams|PC1/);
  assert.match(k.kime.description, /"Claude", "Gemini", "Codex"/);
});
