const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { topla } = require('../ana/token-maliyet');

test('son haftanın oturum/işçi tokenları ve ağırlıklı gün dağılımını hesaplar', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-cost-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'projects', 'demo'); fs.mkdirSync(dir, { recursive: true });
  const yol = path.join(dir, 'session-123.jsonl');
  const kayit = { type: 'assistant', timestamp: new Date().toISOString(), requestId: 'r1', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 20, cache_creation_input_tokens: 7, cache_creation: { ephemeral_1h_input_tokens: 3, ephemeral_5m_input_tokens: 4 } } } };
  fs.writeFileSync(yol, `${JSON.stringify(kayit)}\n${JSON.stringify(kayit)}\n${JSON.stringify({ ...kayit, requestId: 'r2', isSidechain: true })}\n`);
  const r = topla({ claudeDizinleri: [root] });
  assert.equal(r.oturumlar.length, 1);
  assert.equal(r.oturumlar[0].isci, 39);
  assert.equal(r.haftalik.length, 1);
  assert.equal(r.haftalik[0].agirlik, 2 * (10 + 6 + 5 + 2 + 10));
});

test('topla: değişmeyen döküm önbellekten okunur, yalnız "usage" satırları ayrıştırılır (hafiflik m.2)', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-cost-cache-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'projects', 'demo'); fs.mkdirSync(dir, { recursive: true });
  const yol = path.join(dir, 's.jsonl'), onbellekDosyasi = path.join(root, 'token-ozet.json');
  const dolgu = Array.from({ length: 40 }, (_, i) => JSON.stringify({ type: 'user', message: { content: `dolgu ${i}` } })).join('\n');
  const kullanim = usage => JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), requestId: usage.requestId, message: { id: usage.requestId, usage: { input_tokens: usage.n } } });
  fs.writeFileSync(yol, `${dolgu}\n${kullanim({ requestId: 'r1', n: 10 })}\n`);

  const jsonParse = JSON.parse; let ayristirma = 0;
  JSON.parse = s => { ayristirma++; return jsonParse(s); };
  try {
    const r = topla({ claudeDizinleri: [root], onbellekDosyasi, tazeMs: 0 });
    assert.equal(r.oturumlar[0].girdi, 10);
    assert.equal(ayristirma, 1, 'yalnız usage satırı ayrıştırılır');
  } finally { JSON.parse = jsonParse; }

  const oku = fs.readFileSync; let okuma = 0;
  fs.readFileSync = function (y, ...a) { if (y === yol) okuma++; return oku.call(this, y, ...a); };
  try {
    assert.equal(topla({ claudeDizinleri: [root], onbellekDosyasi, tazeMs: 0 }).oturumlar[0].girdi, 10);
    assert.equal(okuma, 0, 'boyut+mtime aynıysa döküm yeniden okunmaz');
    fs.appendFileSync(yol, `${kullanim({ requestId: 'r2', n: 5 })}\n`);
    assert.equal(topla({ claudeDizinleri: [root], onbellekDosyasi, tazeMs: 0 }).oturumlar[0].girdi, 15, 'yeni kullanım eklenir');
    assert.equal(okuma, 1, 'değişen döküm bir kez okunur');
  } finally { fs.readFileSync = oku; }
});

test('topla: panelin iki çağrısı kısa süre tek taramayı paylaşır (hafiflik m.2)', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-cost-paylas-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'projects', 'demo'); fs.mkdirSync(dir, { recursive: true });
  const yol = path.join(dir, 's.jsonl'), onbellekDosyasi = path.join(root, 'token-ozet.json');
  fs.writeFileSync(yol, `${JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), requestId: 'r', message: { id: 'r', usage: { input_tokens: 7 } } })}\n`);
  const ilk = topla({ claudeDizinleri: [root], onbellekDosyasi });
  assert.equal(ilk.oturumlar[0].girdi, 7);
  const oku = fs.readFileSync; let okuma = 0;
  fs.readFileSync = function (y, ...a) { if (y === yol) okuma++; return oku.call(this, y, ...a); };
  try {
    const ikinci = topla({ claudeDizinleri: [root], onbellekDosyasi });
    assert.equal(ikinci, ilk, 'aynı sonuç nesnesi döner');
    assert.equal(okuma, 0, 'ikinci çağrı disk okumaz');
  } finally { fs.readFileSync = oku; }
});
