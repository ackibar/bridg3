// Ortak telefon arayüzünü (../sunucu/public) www/ klasörüne kopyalar, Android eklentilerini
// www/yerel.js olarak paketler. Web sürümüne ait service worker ve manifest alınmaz.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const kok = path.dirname(fileURLToPath(import.meta.url));
const kaynak = path.join(kok, '..', 'sunucu', 'public');
const hedef = path.join(kok, 'www');
const ATLA = new Set(['sw.js', 'manifest.webmanifest', '_headers']);

fs.rmSync(hedef, { recursive: true, force: true });
fs.mkdirSync(hedef);
for (const ad of fs.readdirSync(kaynak)) if (!ATLA.has(ad)) fs.cpSync(path.join(kaynak, ad), path.join(hedef, ad), { recursive: true });

await build({ entryPoints: [path.join(kok, 'yerel', 'giris.js')], bundle: true, format: 'iife', minify: true, target: 'chrome110', outfile: path.join(hedef, 'yerel.js'), logLevel: 'warning' });

let html = fs.readFileSync(path.join(hedef, 'index.html'), 'utf8');
html = html.replace(/<link rel="manifest"[^>]*>\n?/, '').replace('<title>Köprü</title>', '<title>Bridg3</title>')
  .replace('<script src="/uygulama.js"', '<script src="/yerel.js"></script>\n<script src="/uygulama.js"');
fs.writeFileSync(path.join(hedef, 'index.html'), html);
console.log('www hazır');
