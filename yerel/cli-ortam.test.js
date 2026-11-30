'use strict';
// Kural E5: abonelik CLI'larını (claude -p, codex exec, gemini -p) başlatan yerlerde giriş tokenı alt süreç ortamına geçmez.
// API işçilerinin kendi anahtar mekanizması (ANTHROPIC_API_KEY vb.) dokunulmadan kalır.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { TOKEN_DEGISKENLERI, tokenlariSil } = require('../ortak/cli-ortam.cjs');

const SAHTE = Object.fromEntries(TOKEN_DEGISKENLERI.map(k => [k, 'sahte-deger']));

test('cli-ortam: token değişkenleri silinir, diğerleri ve API anahtarı kalır', () => {
  assert.ok(TOKEN_DEGISKENLERI.includes('CLAUDE_CODE_OAUTH_TOKEN'));
  assert.ok(TOKEN_DEGISKENLERI.includes('ANTHROPIC_AUTH_TOKEN'));
  const o = { ...SAHTE, PATH: '/bin', ANTHROPIC_API_KEY: 'api' };
  assert.equal(tokenlariSil(o), o);
  assert.deepEqual(o, { PATH: '/bin', ANTHROPIC_API_KEY: 'api' });
  assert.equal(tokenlariSil(null), null);
});

test('gemini işçisi (gemini -p): ortamKur token taşımaz', () => {
  const gm = require('./gm-baslat');
  const o = gm.ortamKur({ ...SAHTE, PATH: '/bin' }, 'd', 'g1');
  for (const k of TOKEN_DEGISKENLERI) assert.equal(k in o, false, k);
  assert.equal(o.PATH, '/bin');
});

test('codex işçisi (codex exec): başlatılan sürecin ortamında token yok', async () => {
  const cx = require('./codex');
  const dizin = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev', 'e5-codex');
  const kok = fs.existsSync(path.dirname(dizin)) ? dizin : path.join(__dirname, '.e5-codex-deneme');
  fs.mkdirSync(kok, { recursive: true });
  const eski = {};
  for (const k of TOKEN_DEGISKENLERI) { eski[k] = process.env[k]; process.env[k] = 'sahte-deger'; }
  let gorulen;
  try {
    await new Promise(coz => {
      cx.baslat({
        dizin: kok, ayar: { codex_yol: process.execPath }, g: { id: 'g-e5' }, istem: 'x', cwd: kok,
        istemci: { gorevNabiz: async () => {} },
        bildir: t => { if (t !== 'calisiyor') coz(); },
        calistir: (komut, arglar, secenek) => {
          gorulen = secenek.env;
          const s = new EventEmitter();
          s.stdout = new EventEmitter(); s.stderr = new EventEmitter();
          s.stdin = { write() {}, end() {}, on() {} };
          s.pid = 0; s.kill = () => {};
          setImmediate(() => { s.emit('exit', 1); s.emit('close', 1); });
          return s;
        },
      });
    });
  } finally {
    for (const k of TOKEN_DEGISKENLERI) { if (eski[k] === undefined) delete process.env[k]; else process.env[k] = eski[k]; }
    fs.rmSync(kok, { recursive: true, force: true });
  }
  assert.ok(gorulen);
  for (const k of TOKEN_DEGISKENLERI) assert.equal(k in gorulen, false, k);
});

test('servis claude -p başlatıcısı tokenları API anahtarı eklenmeden önce siler (kaynak denetimi; servis.js yüklenmez)', () => {
  const s = fs.readFileSync(path.join(__dirname, 'servis.js'), 'utf8');
  const i = s.indexOf("require('../ortak/cli-ortam.cjs').tokenlariSil(ortam)");
  const j = s.indexOf('k.ortamDuzenle?.(ortam)');
  assert.ok(i > 0 && j > i);
});

test('API işçileri anahtar mekanizmasını korur: tokenlariSil ANTHROPIC_API_KEY / GEMINI_API_KEY silmez', () => {
  const o = tokenlariSil({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'b', OPENAI_API_KEY: 'c' });
  assert.deepEqual(o, { ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'b', OPENAI_API_KEY: 'c' });
});
