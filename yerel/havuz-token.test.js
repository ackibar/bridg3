'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const token = require('./havuz-token');

test('Claude sahte JSONL akışındaki tüm assistant usage toplamını çıkarır', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-token-'));
  const f = path.join(d, 'oturum.jsonl');
  fs.writeFileSync(f, [
    JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 4, cache_creation_input_tokens: 2, output_tokens: 3 } } }),
    JSON.stringify({ type: 'assistant', isSidechain: true, message: { usage: { input_tokens: 900 } } }),
    JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 1, output_tokens: 5 } } }),
  ].join('\n'));
  assert.deepEqual(token.claudeJsonl(f), { girdi: 11, onbellek_okuma: 4, onbellek_yazma: 2, cikti: 8, toplam: 25 });
});

test('Codex turn.completed usage toplanır ve önbellek girdiden ayrılır', () => {
  assert.deepEqual(token.codexOlaylari([
    { type: 'turn.completed', usage: { input_tokens: 20, cached_input_tokens: 7, output_tokens: 4 } },
    { type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 1 } },
  ]), { girdi: 18, onbellek_okuma: 7, onbellek_yazma: 0, cikti: 5, toplam: 30 });
});

test('Claude aynı message.id satırlarını tek sayar, requestId yedeğini kullanır; usage yoksa null', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-token-')), f = path.join(d, 'a.jsonl');
  const row = { type: 'assistant', message: { id: 'm-1', usage: { input_tokens: 2, output_tokens: 3 } } };
  fs.writeFileSync(f, [row, row, { type: 'assistant', requestId: 'r-1', message: { usage: { input_tokens: 4 } } }, { type: 'assistant', requestId: 'r-1', message: { usage: { input_tokens: 4 } } }].map(JSON.stringify).join('\n'));
  assert.equal(token.claudeJsonl(f).toplam, 9);
  fs.writeFileSync(f, JSON.stringify({ type: 'assistant', message: { usage: { irrelevant: 42 } } }));
  assert.equal(token.claudeJsonl(f), null);
});

test('Gemini gerçek usage alanlarını eşler, bilinmeyen şemayı null bırakır', () => {
  assert.deepEqual(token.kayit({ promptTokenCount: 10, candidatesTokenCount: 3, cachedContentTokenCount: 2 }, 'gemini'),
    { girdi: 10, onbellek_okuma: 2, onbellek_yazma: 0, cikti: 3, toplam: 15 });
  assert.equal(token.kayit({ unknownTokenCount: 10 }, 'gemini'), null);
  assert.equal(token.kayit({ input_tokens: 'x', output_tokens: null }), null);
});

test('Claude oturum ayarı özel config dizininin projects altını seçer', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-config-')), p = path.join(d, 'projects', 'project');
  fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'session.jsonl'), JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 6 } } }));
  assert.equal(token.claudeOturumAyar('session', { claude_dizin: d }).toplam, 6);
});
