const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const BETIK = path.join(__dirname, 'durum-satiri.js');

function calistir(dizin, girdi, envEk) {
  let kod = 0, cikti = '', hata = '';
  try {
    cikti = execFileSync(process.execPath, [BETIK, dizin].filter(Boolean), {
      input: girdi == null ? null : Buffer.from(String(girdi), 'utf8'),
      encoding: 'utf8',
      timeout: 10000,
      env: Object.assign({}, process.env, envEk || {}),
    });
  } catch (err) {
    kod = err && typeof err.status === 'number' ? err.status : 1;
    hata = err && err.stderr ? String(err.stderr) : String(err && (err.message || err));
    if (typeof err.stdout === 'string') cikti = err.stdout;
  }
  return { kod, cikti: cikti == null ? '' : String(cikti), hata };
}

function tempDizin() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'durum-satiri-test-'));
}

function temizle(dizin) {
  try { fs.rmSync(dizin, { recursive: true, force: true }); } catch {}
}

test('geçerli rate_limits: kopru-limit.json yazar ve durum satırı basar', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(dizin, JSON.stringify({
      rate_limits: { five_hour: { used_percentage: 30 }, seven_day: { used_percentage: 10 } },
    }));
    assert.equal(sonuc.kod, 0, sonuc.hata);
    assert.equal(sonuc.cikti, '5s %30 · 7g %10');
    const yazilim = JSON.parse(fs.readFileSync(path.join(dizin, 'kopru-limit.json'), 'utf8'));
    assert.ok(Number.isFinite(yazilim.zaman));
    assert.deepEqual(yazilim.rate_limits, { five_hour: { used_percentage: 30 }, seven_day: { used_percentage: 10 } });
  } finally { temizle(dizin); }
});

test('rate_limits yoksa dosya yazılmaz ve çıkış boş kalır', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(dizin, JSON.stringify({ session_id: 'abc' }));
    assert.equal(sonuc.kod, 0, sonuc.hata);
    assert.equal(sonuc.cikti, '');
    assert.equal(fs.existsSync(path.join(dizin, 'kopru-limit.json')), false);
  } finally { temizle(dizin); }
});

test('rate_limits ile ama sınır yoksa dosya yazılmaz', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(dizin, JSON.stringify({ rate_limits: {} }));
    assert.equal(sonuc.kod, 0, sonuc.hata);
    assert.equal(fs.existsSync(path.join(dizin, 'kopru-limit.json')), false);
  } finally { temizle(dizin); }
});

test('bozuk JSON girdisiyle çökmemiş, çıkış kodu 0', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(dizin, '{bu json degil');
    assert.equal(sonuc.kod, 0, sonuc.hata);
    assert.equal(fs.existsSync(path.join(dizin, 'kopru-limit.json')), false);
  } finally { temizle(dizin); }
});

test('boş girdiyle çökmemiş', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(dizin, '');
    assert.equal(sonuc.kod, 0, sonuc.hata);
    assert.equal(fs.existsSync(path.join(dizin, 'kopru-limit.json')), false);
  } finally { temizle(dizin); }
});

test('girdi yoksa (stdin kapalı) çökmemiş', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(dizin, null);
    assert.equal(sonuc.kod, 0, sonuc.hata);
  } finally { temizle(dizin); }
});

test('oturum bağlamı varsa satıra eklenir ve kopru-baglam yazılır', () => {
  const dizin = tempDizin();
  try {
    const transcript = path.join(dizin, 'transcript.jsonl');
    fs.writeFileSync(transcript, JSON.stringify({
      type: 'assistant',
      message: { usage: { input_tokens: 12345, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, model: 'claude-3-sonnet' },
      timestamp: '2026-11-09T00:00:00Z',
    }) + '\n');
    const sonuc = calistir(dizin, JSON.stringify({
      rate_limits: { five_hour: { used_percentage: 20 }, seven_day: { used_percentage: 50 } },
      session_id: 'oturum-abc-123',
      transcript_path: transcript,
      context_window: { context_window_size: 200000 },
    }));
    assert.equal(sonuc.kod, 0, sonuc.hata);
    assert.ok(sonuc.cikti.includes('5s %20 · 7g %50 · bağlam 12k'), sonuc.cikti);
    const kayit = JSON.parse(fs.readFileSync(path.join(dizin, 'kopru-baglam', 'oturum-abc-123.json'), 'utf8'));
    assert.equal(kayit.token, 12345);
    assert.ok(Number.isFinite(kayit.onbellekBitis));
  } finally { temizle(dizin); }
});

test('CLAUDE_CONFIG_DIR ortam değişkeni dizin olarak kullanılır', () => {
  const dizin = tempDizin();
  try {
    const sonuc = calistir(null, JSON.stringify({
      rate_limits: { five_hour: { used_percentage: 7 } },
    }), { CLAUDE_CONFIG_DIR: dizin });
    assert.equal(sonuc.kod, 0, sonuc.hata);
    const yazilim = JSON.parse(fs.readFileSync(path.join(dizin, 'kopru-limit.json'), 'utf8'));
    assert.equal(yazilim.rate_limits.five_hour.used_percentage, 7);
  } finally { temizle(dizin); }
});
