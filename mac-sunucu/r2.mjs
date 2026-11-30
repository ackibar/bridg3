// Cloudflare R2'nin sunucu kodunun kullandığı kadarı, diskte: put/get/delete/list.
// Her nesne <kök>/<anahtar> dosyası, türü ve zamanı yanındaki .meta dosyasında.

import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export class R2 {
  constructor(kok) { this.kok = kok; fs.mkdirSync(kok, { recursive: true, mode: 0o700 }); }

  yol(anahtar) {
    if (!/^[\w-]+(\/[\w-]+)*$/.test(String(anahtar))) throw new Error('geçersiz nesne anahtarı');
    return path.join(this.kok, anahtar);
  }

  async put(anahtar, govde, secenek = {}) {
    const dosya = this.yol(anahtar), gecici = `${dosya}.${process.pid}.${Date.now()}.tmp`;
    fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
    if (govde && typeof govde.getReader === 'function') await pipeline(Readable.fromWeb(govde), fs.createWriteStream(gecici, { mode: 0o600 }));
    else fs.writeFileSync(gecici, typeof govde === 'string' ? govde : new Uint8Array(govde instanceof ArrayBuffer ? govde : govde?.buffer ?? []), { mode: 0o600 });
    fs.renameSync(gecici, dosya);
    fs.writeFileSync(`${dosya}.meta`, JSON.stringify({ contentType: secenek.httpMetadata?.contentType || null, yuklendi: Date.now() }), { mode: 0o600 });
  }

  async get(anahtar) {
    const dosya = this.yol(anahtar);
    let bilgi;
    try { bilgi = fs.statSync(dosya); } catch { return null; }
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(`${dosya}.meta`, 'utf8')); } catch {}
    return {
      key: anahtar, size: bilgi.size, uploaded: new Date(meta.yuklendi || bilgi.mtimeMs),
      httpMetadata: { contentType: meta.contentType || undefined },
      get body() { return Readable.toWeb(fs.createReadStream(dosya)); },
      arrayBuffer: async () => { const b = fs.readFileSync(dosya); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
      text: async () => fs.readFileSync(dosya, 'utf8'),
    };
  }

  async delete(anahtar) {
    const dosya = this.yol(anahtar);
    for (const f of [dosya, `${dosya}.meta`]) fs.rmSync(f, { force: true });
  }

  async list({ prefix = '' } = {}) {
    const objects = [];
    const gez = dizin => {
      let girdiler = [];
      try { girdiler = fs.readdirSync(dizin, { withFileTypes: true }); } catch { return; }
      for (const g of girdiler) {
        const tam = path.join(dizin, g.name);
        if (g.isDirectory()) gez(tam);
        else if (!g.name.endsWith('.meta') && !g.name.endsWith('.tmp')) {
          const key = path.relative(this.kok, tam).split(path.sep).join('/');
          if (key.startsWith(prefix)) { const s = fs.statSync(tam); objects.push({ key, size: s.size, uploaded: new Date(s.mtimeMs) }); }
        }
      }
    };
    gez(this.kok);
    return { objects, truncated: false };
  }
}
