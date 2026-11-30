'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const n = x => x != null && Number.isFinite(Number(x)) ? Number(x) : 0;
function kayit(usage, tur = 'claude') {
  if (!usage || typeof usage !== 'object') return null;
  const alanlar = tur === 'gemini' ? ['promptTokenCount', 'candidatesTokenCount', 'cachedContentTokenCount'] : tur === 'codex' ? ['input_tokens', 'cached_input_tokens', 'output_tokens'] : ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'];
  if (!alanlar.some(k => usage[k] != null && Number.isFinite(Number(usage[k])))) return null;
  let girdi, onbellek_okuma, onbellek_yazma, cikti;
  if (tur === 'gemini') {
    girdi = n(usage.promptTokenCount); onbellek_okuma = n(usage.cachedContentTokenCount);
    onbellek_yazma = 0; cikti = n(usage.candidatesTokenCount);
  } else if (tur === 'codex') {
    girdi = n(usage.input_tokens); onbellek_okuma = n(usage.cached_input_tokens);
    onbellek_yazma = 0; cikti = n(usage.output_tokens);
    girdi = Math.max(0, girdi - onbellek_okuma);
  } else {
    girdi = n(usage.input_tokens); onbellek_okuma = n(usage.cache_read_input_tokens);
    onbellek_yazma = n(usage.cache_creation_input_tokens); cikti = n(usage.output_tokens);
  }
  return { girdi, onbellek_okuma, onbellek_yazma, cikti, toplam: girdi + onbellek_okuma + onbellek_yazma + cikti };
}
function claudeJsonl(dosya) {
  let fd;
  try {
    fd = fs.openSync(dosya, 'r'); const st = fs.fstatSync(fd), b = Buffer.alloc(64 * 1024);
    let carry = '', bulundu = false, ids = new Set(), toplam = { girdi: 0, onbellek_okuma: 0, onbellek_yazma: 0, cikti: 0, toplam: 0 };
    for (let pos = 0; pos < st.size;) {
      const len = fs.readSync(fd, b, 0, Math.min(b.length, st.size - pos), pos); pos += len;
      const lines = (carry + b.toString('utf8', 0, len)).split('\n'); carry = lines.pop();
      for (const line of lines) { let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.type !== 'assistant' || o.isSidechain) continue;
        const u = kayit(o.message?.usage); if (u) { const id = o.message?.id || o.requestId; if (id && ids.has(id)) continue; if (id) ids.add(id); bulundu = true; for (const k of Object.keys(toplam)) toplam[k] += u[k]; }
      }
    }
    if (carry) { let o; try { o = JSON.parse(carry); } catch {} if (o?.type === 'assistant' && !o.isSidechain) { const u = kayit(o.message?.usage); if (u) { const id = o.message?.id || o.requestId; if (!id || !ids.has(id)) { if (id) ids.add(id); bulundu = true; for (const k of Object.keys(toplam)) toplam[k] += u[k]; } } } }
    return bulundu ? toplam : null;
  } catch { return null; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
}
function claudeOturum(oturum, kok = path.join(os.homedir(), '.claude')) {
  if (!/^[\w-]{1,100}$/.test(String(oturum || ''))) return null;
  let dirs; try { dirs = fs.readdirSync(kok, { withFileTypes: true }); } catch { return null; }
  for (const d of dirs) if (d.isDirectory()) { const f = path.join(kok, d.name, `${oturum}.jsonl`); if (fs.existsSync(f)) return claudeJsonl(f); }
  return null;
}
function claudeOturumAyar(oturum, ayar = {}) {
  return claudeOturum(oturum, path.join(ayar.claude_dizin || path.join(os.homedir(), '.claude'), 'projects'));
}
function codexOlaylari(olaylar) {
  let sum = null;
  for (const o of olaylar || []) if (o?.type === 'turn.completed' && o.usage) {
    const u = kayit(o.usage, 'codex'); if (!sum) sum = u; else for (const k of Object.keys(sum)) sum[k] += u[k];
  }
  return sum;
}
module.exports = { kayit, claudeJsonl, claudeOturum, claudeOturumAyar, codexOlaylari };
