'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const baglam = require('./baglam');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'baglam-'));
const assistant = (timestamp, usage, model = 'claude-test', stop_reason) => JSON.stringify({ type: 'assistant', timestamp, message: { model, usage, ...(stop_reason ? { stop_reason } : {}) } });

test('son assistant usage ve 1 saat / 5 dakika TTL okunur', () => {
  const d = tmp(), f = path.join(d, 'oturum.jsonl'), t = '2026-10-20T10:00:00Z';
  fs.writeFileSync(f, `${assistant(t, { input_tokens: 10, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, cache_creation: { ephemeral_1h_input_tokens: 5 } }, 'claude-test', 'end_turn')}\n`);
  assert.deepEqual(baglam.oturumBaglami(f), { oturum: 'oturum', token: 60, ttlDk: 60, sonZaman: Date.parse(t), onbellekBitis: Date.parse(t) + 3600000, model: 'claude-test', endTurn: true });
  fs.writeFileSync(f, `${assistant(t, { input_tokens: 1, cache_creation: { ephemeral_5m_input_tokens: 1 } })}\n`);
  assert.equal(baglam.oturumBaglami(f).ttlDk, 5);
  fs.writeFileSync(f, `${assistant(t, { input_tokens: 1 })}\n`);
  assert.equal(baglam.oturumBaglami(f, { ttlDk: 5 }).ttlDk, 5);
});

test('bozuk satırlar atlanır; boş döküm null verir', () => {
  const f = path.join(tmp(), 'x.jsonl'); fs.writeFileSync(f, '\nbozuk\n{"type":"user"}\n');
  assert.equal(baglam.oturumBaglami(f), null);
  fs.writeFileSync(f, ''); assert.equal(baglam.oturumBaglami(f), null);
});

test('büyük döküm sondan okunur ve yeni assistant bulunur', () => {
  const f = path.join(tmp(), 'large.jsonl');
  fs.writeFileSync(f, `${' '.repeat(1024 * 1024)}\n${assistant('2026-10-20T10:00:00Z', { input_tokens: 99 })}\n`);
  const read = fs.readSync; let baslangic = Infinity;
  fs.readSync = function (fd, b, o, n, pos) { baslangic = Math.min(baslangic, pos); return read.call(this, fd, b, o, n, pos); };
  try { assert.equal(baglam.oturumBaglami(f).token, 99); } finally { fs.readSync = read; }
  assert.ok(baslangic > 0, `dosyanın başına kadar okunmamalı: ${baslangic}`);
});

test('renk eşikleri ve önbellek kalan süresi', () => {
  const t = 1_800_000_000_000;
  const renkler = [[74999, 'koyu-yesil'], [75000, 'acik-yesil'], [150000, 'sari'], [250000, 'turuncu'], [400000, 'kirmizi']];
  for (const [token, renk] of renkler) assert.equal(baglam.durumu({ token, ttlDk: 60, onbellekBitis: t + 600000 }, {}, t).renk, renk);
  assert.equal(baglam.durumu({ token: 1, ttlDk: 60, onbellekBitis: t + 10 * 60000 }, {}, t).onbellek, 'bitiyor');
  assert.equal(baglam.durumu({ token: 1, ttlDk: 5, onbellekBitis: t + 60000 }, {}, t).onbellek, 'bitiyor');
  assert.equal(baglam.durumu({ token: 1, ttlDk: 5, onbellekBitis: t }, {}, t).onbellek, 'bitti');
  assert.equal(baglam.durumu({ token: 150000, ttlDk: 60, onbellekBitis: t + 3600000 }, { sari: 200000, kirmizi: 300000 }, t).renk, 'acik-yesil');
});

test('durum satırı ölçümü atomik JSON olarak yazar ve uyarır', () => {
  const d = tmp(), claude = path.join(d, 'claude'), transcript = path.join(d, 'session.jsonl'); fs.mkdirSync(claude);
  fs.writeFileSync(transcript, `${assistant('2026-10-20T10:00:00Z', { input_tokens: 180001 })}\n`);
  const girdi = { session_id: 'session', transcript_path: transcript, context_window: { context_window_size: 200000 }, rate_limits: { five_hour: { used_percentage: 17 }, seven_day: { used_percentage: 21 } } };
  const r = spawnSync(process.execPath, [path.join(__dirname, 'durum-satiri.js'), claude], { input: JSON.stringify(girdi), encoding: 'utf8' });
  assert.equal(r.status, 0); assert.match(r.stdout, /5s %17 · 7g %21 · bağlam 180k ⚠ \/compact/);
  const yazilan = JSON.parse(fs.readFileSync(path.join(claude, 'kopru-baglam', 'session.json'), 'utf8'));
  assert.equal(yazilan.token, 180001); assert.equal(yazilan.yuzde, 90); assert.equal(yazilan.ttlDk, 60);
  assert.equal(fs.readdirSync(path.join(claude, 'kopru-baglam')).some(n => n.endsWith('.tmp')), false);
});

test('tumOturumlar: değişmeyen döküm yeniden okunmaz, büyüyünce okunur (hafiflik m.3)', () => {
  const d = tmp(), p = path.join(d, 'projects', 'p'); fs.mkdirSync(p, { recursive: true });
  const f = path.join(p, 'oturum.jsonl'), simdi = Date.now();
  fs.writeFileSync(f, `${assistant(new Date(simdi).toISOString(), { input_tokens: 10 })}\n`);
  const onbellek = new Map();
  const r1 = baglam.tumOturumlar({ claudeDizinleri: [d], simdi, onbellek });
  assert.equal(r1[0].token, 10);
  const oku = fs.readSync; let okuma = 0;
  fs.readSync = function (...a) { okuma++; return oku.apply(this, a); };
  try {
    const r2 = baglam.tumOturumlar({ claudeDizinleri: [d], simdi, onbellek });
    assert.equal(r2[0].token, 10);
    assert.equal(okuma, 0, 'boyut+mtime aynıysa döküm açılmaz');
    fs.appendFileSync(f, `${assistant(new Date(simdi).toISOString(), { input_tokens: 40 })}\n`);
    const r3 = baglam.tumOturumlar({ claudeDizinleri: [d], simdi, onbellek });
    assert.equal(r3[0].token, 40, 'yeni son satır okunur');
    assert.ok(okuma > 0, 'değişen döküm okunur');
  } finally { fs.readSync = oku; }
});

test('tumOturumlar: 24 saatten eski mtime süzgeci dosyayı okumadan atlar (hafiflik m.3)', () => {
  const d = tmp(), p = path.join(d, 'projects', 'p'); fs.mkdirSync(p, { recursive: true });
  const f = path.join(p, 'eski.jsonl'), simdi = Date.now();
  fs.writeFileSync(f, `${assistant(new Date(simdi).toISOString(), { input_tokens: 10 })}\n`);
  const eski = (simdi - 48 * 3600000) / 1000;
  fs.utimesSync(f, eski, eski);
  const oku = fs.readSync; let okuma = 0;
  fs.readSync = function (...a) { okuma++; return oku.apply(this, a); };
  try {
    assert.deepEqual(baglam.tumOturumlar({ claudeDizinleri: [d], simdi, onbellek: new Map() }), []);
    assert.equal(okuma, 0, 'eski dosya hiç açılmaz');
  } finally { fs.readSync = oku; }
});
