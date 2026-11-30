// Claude oturumlarının son bağlam ve prompt-cache ölçümü. Transkriptler geriye doğru bloklarla okunur.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const BLOK = 64 * 1024;
const sayi = n => Number.isFinite(Number(n)) ? Number(n) : 0;

function sonAssistant(jsonlYolu) {
  let fd;
  try {
    const st = fs.statSync(jsonlYolu);
    if (!st.size) return null;
    fd = fs.openSync(jsonlYolu, 'r');
    let pos = st.size, parca = '';
    // İlk 512 KB sondan taranır. Bulunamazsa geçmişe 64 KB bloklarla genişler.
    while (pos > 0) {
      const n = Math.min(BLOK, pos), b = Buffer.allocUnsafe(n);
      fs.readSync(fd, b, 0, n, pos - n); pos -= n;
      const satirlar = (b.toString('utf8') + parca).split('\n');
      parca = satirlar.shift();
      for (let i = satirlar.length - 1; i >= 0; i--) {
        let o; try { o = JSON.parse(satirlar[i]); } catch { continue; }
        const u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
        if (u) return { o, u, mtime: st.mtimeMs };
      }
    }
    if (parca) { try { const o = JSON.parse(parca), u = o.type === 'assistant' && !o.isSidechain && o.message?.usage; if (u) return { o, u, mtime: st.mtimeMs }; } catch {} }
  } catch {} finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
  return null;
}

function oturumBaglami(jsonlYolu, onceki = null) {
  const a = sonAssistant(jsonlYolu);
  if (!a) return null;
  const u = a.u, c = u.cache_creation || {};
  const token = sayi(u.input_tokens) + sayi(u.cache_read_input_tokens) + sayi(u.cache_creation_input_tokens);
  const ttlDk = sayi(c.ephemeral_1h_input_tokens) > 0 ? 60 : sayi(c.ephemeral_5m_input_tokens) > 0 ? 5 : sayi(onceki?.ttlDk) || 60;
  const sonZaman = Date.parse(a.o.timestamp) || a.mtime;
  return { oturum: path.basename(jsonlYolu, '.jsonl'), token, ttlDk, sonZaman, onbellekBitis: sonZaman + ttlDk * 60000, model: a.o.message?.model || a.o.model || null,
    endTurn: a.o.message?.stop_reason === 'end_turn' };
}

// Dosya başına ölçüm önbelleği: {boyut, mtime, kayit}. Döküm değişmedikçe son 64-512 KB yeniden okunmaz.
const olcumBellek = new Map();

function tumOturumlar({ claudeDizinleri = require('../ortak/roller.cjs').claudeDizinleri() /* Kural A: ikinci dizin yalnız bizim kipinde */, sonSaat = 24, simdi = Date.now(), onbellek = olcumBellek } = {}) {
  const sonuc = [], altLimit = simdi - sonSaat * 3600000;
  for (const kok of claudeDizinleri) {
    let projeler; try { projeler = fs.readdirSync(path.join(kok, 'projects'), { withFileTypes: true }); } catch { continue; }
    for (const p of projeler) {
      if (!p.isDirectory()) continue;
      let dosyalar; try { dosyalar = fs.readdirSync(path.join(kok, 'projects', p.name)); } catch { continue; }
      for (const f of dosyalar) {
        if (!f.endsWith('.jsonl')) continue;
        const yol = path.join(kok, 'projects', p.name, f);
        let st; try { st = fs.statSync(yol); } catch { continue; }
        if (st.mtimeMs < altLimit) continue; // 24 saatten eski dosya hiç açılmaz (süzgeç okumadan önce)
        const b = onbellek.get(yol);
        let kayit;
        if (b && b.boyut === st.size && b.mtime === st.mtimeMs) kayit = b.kayit;
        else {
          kayit = oturumBaglami(yol);
          onbellek.set(yol, { boyut: st.size, mtime: st.mtimeMs, kayit });
          while (onbellek.size > 1000) onbellek.delete(onbellek.keys().next().value);
        }
        if (!kayit || kayit.sonZaman < altLimit || kayit.sonZaman > simdi) continue;
        sonuc.push({ ...kayit, proje: p.name, yol, claudeDizini: kok });
      }
    }
  }
  return sonuc.sort((a, b) => b.sonZaman - a.sonZaman);
}

function durumu(kayit, esik = { sari: 150000, kirmizi: 250000 }, simdi = Date.now()) {
  const n = sayi(kayit?.token);
  const sari = sayi(esik?.sari) || 150000, kirmizi = sayi(esik?.kirmizi) || 250000;
  const renk = n < 75000 ? 'koyu-yesil' : n < sari ? 'acik-yesil' : n < kirmizi ? 'sari' : n < 400000 ? 'turuncu' : 'kirmizi';
  const kalanDk = Math.ceil((sayi(kayit?.onbellekBitis) - simdi) / 60000);
  const esikDk = sayi(kayit?.ttlDk) === 5 ? 1 : 10;
  return { renk, onbellek: kalanDk <= 0 ? 'bitti' : kalanDk <= esikDk ? 'bitiyor' : 'sicak', kalanDk: Math.max(0, kalanDk) };
}

module.exports = { oturumBaglami, tumOturumlar, durumu };
