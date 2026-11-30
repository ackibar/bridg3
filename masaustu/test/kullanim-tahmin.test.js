const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { oku } = require('../ana/kullanim-tahmin');

test('taze cachedUsageUtilization yüzdesini ağırlıklı token temposuyla kalan tahminine çevirir', t => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-limit-'));
  t.after(() => fs.rmSync(ev, { recursive: true, force: true }));
  const claude = path.join(ev, '.claude'), ikinci = path.join(ev, '.claude-ikinci');
  for (const d of [claude, ikinci]) fs.mkdirSync(path.join(d, 'projects'), { recursive: true });
  const simdi = Date.now();
  fs.writeFileSync(path.join(ev, '.claude.json'), JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: simdi, utilization: { seven_day: { utilization: 25 } } } }));
  fs.mkdirSync(path.join(claude, 'projects', 'p'));
  fs.writeFileSync(path.join(claude, 'projects', 'p', 's.jsonl'), JSON.stringify({ type: 'assistant', timestamp: new Date(simdi).toISOString(), message: { id: 'm', usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 50, cache_creation: { ephemeral_1h_input_tokens: 20 } } } }));
  const r = oku({ claudeDizinleri: [claude, ikinci], simdi, ev });
  assert.equal(r[0].yuzde, 25);
  assert.equal(r[0].kalan, Math.round((100 + 40 + 5 + 50) / 25 * 75));
  assert.equal(r[1].tahmin, false);
});
