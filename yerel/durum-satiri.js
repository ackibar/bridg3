#!/usr/bin/env node
// Claude Code durum satırı komutu: girdideki güncel kullanım limitlerini (rate_limits) köprü servisi
// okusun diye <claude dizini>/kopru-limit.json'a yazar ve kısa bir durum satırı basar.
// Kullanım (settings.json → statusLine.command): node durum-satiri.js <claude dizini>

const fs = require('fs');
const path = require('path');
const baglam = require('./baglam');
try { process.umask(0o077); } catch {}

const dizin = process.argv[2] || process.env.CLAUDE_CONFIG_DIR || path.join(require('os').homedir(), '.claude');
let girdi = '';
process.stdin.on('data', p => { girdi += p; });
process.stdin.on('end', () => {
  let d = {};
  try { d = JSON.parse(girdi); } catch {}
  const r = d.rate_limits;
  if (r && (r.five_hour || r.seven_day)) {
    try {
      const gecici = path.join(dizin, `.kopru-limit.${process.pid}.tmp`);
      fs.writeFileSync(gecici, JSON.stringify({ zaman: Date.now(), rate_limits: r }), { mode: 0o600 });
      fs.renameSync(gecici, path.join(dizin, 'kopru-limit.json'));
    } catch {}
  }
  const y = w => (w && w.used_percentage != null ? `%${Math.round(w.used_percentage)}` : '–');
  let ek = '';
  if (d.session_id && d.transcript_path) {
    try {
      const id = path.basename(String(d.session_id));
      let onceki = null;
      try { onceki = JSON.parse(fs.readFileSync(path.join(dizin, 'kopru-baglam', `${id}.json`), 'utf8')); } catch {}
      const kayit = baglam.oturumBaglami(d.transcript_path, onceki);
      if (kayit) {
        const yuzde = d.context_window?.context_window_size ? Math.round(kayit.token / d.context_window.context_window_size * 100) : null;
        const hedef = path.join(dizin, 'kopru-baglam'); fs.mkdirSync(hedef, { recursive: true, mode: 0o700 });
        const veri = { zaman: Date.now(), token: kayit.token, yuzde, ttlDk: kayit.ttlDk, onbellekBitis: kayit.onbellekBitis };
        const gecici = path.join(hedef, `.${id}.${process.pid}.tmp`);
        fs.writeFileSync(gecici, JSON.stringify(veri), { mode: 0o600 }); fs.renameSync(gecici, path.join(hedef, `${id}.json`));
        ek = ` · bağlam ${Math.round(kayit.token / 1000)}k${kayit.token > 150000 ? ' ⚠' : ''}`;
        if (kayit.token > 150000) ek += ' /compact';
      }
    } catch {}
  }
  process.stdout.write((r ? `5s ${y(r.five_hour)} · 7g ${y(r.seven_day)}` : '') + ek);
});
