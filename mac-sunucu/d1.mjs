// Cloudflare D1'in sunucu kodunun kullandığı kadarı, Node'un yerleşik SQLite'ı üzerinde:
// prepare().bind().first()/all()/run(), batch() (tek işlem içinde), exec().

import { DatabaseSync } from 'node:sqlite';

const donustur = v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0)
  : v instanceof ArrayBuffer ? new Uint8Array(v) : v;

class Ifade {
  constructor(vt, sql, degerler = []) { this.vt = vt; this.sql = sql; this.degerler = degerler; }
  bind(...d) { return new Ifade(this.vt, this.sql, d.map(donustur)); }
  hazir() { return this.vt.hazirla(this.sql); }
  calistir() {
    const results = this.hazir().all(...this.degerler);
    return { success: true, results, meta: { changes: Number(this.vt.db.prepare('SELECT changes() AS c').get().c) } };
  }
  async first(kolon) {
    const satir = this.hazir().get(...this.degerler) ?? null;
    return kolon ? (satir ? satir[kolon] ?? null : null) : satir;
  }
  async all() { return this.calistir(); }
  async run() {
    const r = this.hazir().run(...this.degerler);
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async raw() { return this.hazir().all(...this.degerler).map(s => Object.values(s)); }
}

export class D1 {
  constructor(dosya) {
    this.db = new DatabaseSync(dosya);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.onbellek = new Map();
  }
  hazirla(sql) {
    let s = this.onbellek.get(sql);
    if (!s) { s = this.db.prepare(sql); this.onbellek.set(sql, s); }
    return s;
  }
  prepare(sql) { return new Ifade(this, sql); }
  async batch(ifadeler) {
    this.db.exec('BEGIN');
    try {
      const sonuc = ifadeler.map(i => i.calistir());
      this.db.exec('COMMIT');
      return sonuc;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  async exec(sql) { this.db.exec(sql); return { count: 1 }; }
}

// Şemayı yeniden açılışta da uygulanabilir kılar: ifadeler tek tek çalışır, var olan sütunu yeniden ekleyen
// ALTER TABLE hatası ("duplicate column name") geçilir. Yalnız kendi sunucun modunda kullanılır (sunucu.mjs).
export function semaUygula(db, sql) {
  for (const ifade of String(sql).split(/;[ \t]*(?:--[^\n]*)?\r?\n/)) {
    if (!ifade.replace(/--[^\n]*/g, '').trim()) continue;
    try { db.exec(ifade); } catch (e) { if (!/duplicate column name/i.test(e.message)) throw e; }
  }
}
