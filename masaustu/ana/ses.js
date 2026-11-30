// Mikrofon kaydını yazıya çevirme. Telefonun deşifresiyle aynı yol: mac-sunucu/ai.mjs (whisper.cpp + ffmpeg),
// ama bu makinede doğrudan çalışır — ses ağa çıkmaz, ücretsizdir ve sunucu gidiş-dönüşü yoktur.
// Dil uygulama/sistem diline göre: tr ya da en.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { t } = require('./dil');

const SINIR = 25 * 1024 * 1024;
const IPUCU = 'Claude, Claude Code, commit, push, npm, test, VS Code, Mac, Mac-2, Bridg3.';
const dilSec = d => (/^tr/i.test(String(d || '')) ? 'tr' : 'en');

// Yerel whisper hazır mı: whisper-cli ve model dosyası.
function yerelWhisper({ model, whisper } = {}) {
  model ||= path.join(os.homedir(), '.cache', 'whisper-cpp', 'ggml-large-v3-turbo-q5_0.bin');
  whisper ||= ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find(y => fs.existsSync(y));
  return whisper && fs.existsSync(model) ? { model, whisper } : null;
}

// ses: Buffer/Uint8Array; tur: audio/*. ai verilmezse yerel whisper (mac-sunucu/ai.mjs) kurulur.
async function desifre({ ses, tur, dil }, { ai, depo, model } = {}) {
  const veri = Buffer.from(ses || []);
  if (!veri.length) throw new Error(t('masaustu.hata.kayit_bos'));
  if (veri.length > SINIR) throw new Error(t('masaustu.hata.kayit_uzun'));
  if (!/^(audio|video)\//.test(String(tur || ''))) throw new Error(t('masaustu.hata.ses_bekleniyor'));
  if (!ai) {
    const w = yerelWhisper({ model });
    if (!w) throw new Error(t('masaustu.hata.whisper_yok', { model: '~/.cache/whisper-cpp/ggml-large-v3-turbo-q5_0.bin' }));
    const { yerelAI } = await import(pathToFileURL(path.join(depo, 'mac-sunucu', 'ai.mjs')).href);
    ai = yerelAI(w);
  }
  const r = await ai.run('whisper', { audio: veri.toString('base64'), language: dilSec(dil), initial_prompt: IPUCU });
  return { metin: String(r?.text || '').replace(/\s+/g, ' ').trim() };
}

module.exports = { desifre, dilSec, yerelWhisper, IPUCU };
