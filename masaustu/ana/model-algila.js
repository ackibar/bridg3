// İlk kurulum sihirbazı (ana/sihirbaz.js) "Modeller" adımı: bu bilgisayarda hangi model araçları (CLI) kurulu ve giriş yapılmış.
// Yol: önce giriş kabuğunun PATH'i (tek çağrı, Mac'te zsh -lc; Windows'ta where.exe), sonra bilinen kurulum yerleri
// (kurulum.js claudeBul, yerel/codex-ayar.js codexBul, yerel/opencode-arka.js, yerel/gm-baslat.js ile aynı adaylar).
// Giriş durumu yalnız aracın kendi dosyasının VARLIĞIYLA anlaşılır; dosya içeriği (anahtar, hesap) okunmaz, yol arayüze dönmez.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// saglayici: ortak/roller.cjs SAGLAYICILAR adı. giris: null = denetlenemiyor (aracın kendi uygulamasında). ucretsiz: hesapsız çalışır.
const ARACLAR = Object.freeze([
  { id: 'claude', saglayici: 'claude', komutlar: ['claude'],
    adaylar: ({ ev, win }) => (win ? [path.win32.join(ev, '.local', 'bin', 'claude.exe')] : [path.join(ev, '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']),
    giris: ({ ev, env }) => [env.CLAUDE_CONFIG_DIR && path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'), path.join(ev, '.claude.json'), path.join(ev, '.claude', '.credentials.json')] },
  { id: 'codex', saglayici: 'codex', komutlar: ['codex'],
    adaylar: ({ ev, env, win }) => (win ? [path.win32.join(env.APPDATA || '', 'npm', 'codex.cmd'), path.win32.join(ev, '.local', 'bin', 'codex.exe')] : [path.join(ev, '.local', 'bin', 'codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex']),
    giris: ({ ev, env }) => [path.join(env.CODEX_HOME || path.join(ev, '.codex'), 'auth.json')] },
  // Gemini: Gemini CLI (gemini ikilisi; ana/cli-oturum.js, yerel/gm-baslat.js).
  { id: 'gemini', saglayici: 'gemini', komutlar: ['gemini'],
    adaylar: ({ ev, env, win }) => (win ? [path.win32.join(env.APPDATA || '', 'npm', 'gemini.cmd')] : ['/opt/homebrew/bin/gemini', '/usr/local/bin/gemini', path.join(ev, '.local', 'bin', 'gemini')]),
    giris: ({ ev }) => [path.join(ev, '.gemini', 'oauth_creds.json'), path.join(ev, '.gemini', 'google_accounts.json')] },
  { id: 'opencode', saglayici: 'opencode', komutlar: ['opencode'], ucretsiz: true,
    adaylar: ({ ev, env, win }) => (win ? [path.win32.join(ev, '.opencode', 'bin', 'opencode.exe'), path.win32.join(env.APPDATA || '', 'npm', 'opencode.cmd')] : [path.join(ev, '.opencode', 'bin', 'opencode'), '/opt/homebrew/bin/opencode', '/usr/local/bin/opencode']),
    giris: null },
]);

const AD_DESENI = /^[a-z][a-z0-9-]{0,31}$/;

// Kabuk PATH'inde bulunan komutlar: { ad: mutlak yol }. Tek alt süreç (Mac/Linux); hata ya da zaman aşımında boş.
function kabuktaAra(adlar, { platform = process.platform, calistir = execFileSync } = {}) {
  const temiz = adlar.filter(a => AD_DESENI.test(a));
  const o = {};
  if (!temiz.length) return o;
  try {
    if (platform === 'win32') {
      for (const ad of temiz) {
        try { const y = String(calistir('where.exe', [ad], { encoding: 'utf8', timeout: 4000, windowsHide: true })).split(/\r?\n/)[0].trim(); if (y) o[ad] = y; } catch {}
      }
      return o;
    }
    const betik = temiz.map(a => `p=$(command -v ${a} 2>/dev/null) && printf '%s\\t%s\\n' ${a} "$p"`).join('; ');
    const cikti = String(calistir('/bin/zsh', ['-lc', `${betik}; true`], { encoding: 'utf8', timeout: 6000 }));
    for (const satir of cikti.split(/\r?\n/)) {
      const [ad, y] = satir.split('\t');
      if (temiz.includes(ad) && y && path.isAbsolute(y.trim())) o[ad] = y.trim();
    }
  } catch {}
  return o;
}

// Döner: [{ id, saglayici, bulundu, giris: true|false|null, ucretsiz }]. Yol dönmez.
function algila({ platform = process.platform, ev = os.homedir(), env = process.env, varMi = f => { try { return fs.existsSync(f); } catch { return false; } }, kabuk } = {}) {
  const win = platform === 'win32';
  const kabukta = kabuk ? kabuk(ARACLAR.flatMap(a => a.komutlar)) : kabuktaAra(ARACLAR.flatMap(a => a.komutlar), { platform });
  return ARACLAR.map(a => {
    const bulundu = a.komutlar.some(k => kabukta[k] && varMi(kabukta[k])) || a.adaylar({ ev, env, win }).some(varMi);
    const giris = !bulundu ? false : a.ucretsiz ? true : a.giris ? a.giris({ ev, env }).filter(Boolean).some(varMi) : null;
    return { id: a.id, saglayici: a.saglayici, bulundu, giris, ucretsiz: !!a.ucretsiz };
  });
}

module.exports = { ARACLAR, kabuktaAra, algila };
