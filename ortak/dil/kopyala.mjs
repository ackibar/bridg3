// Sözlüğü telefon arayüzüne kopyalar: ortak/dil → sunucu/public/dil (Worker'ın ve Mac sunucusunun yayınladığı klasör;
// masaüstü arayüzü aynı dosyaları /ortak/dil/ yolundan okur). Sözlük değişince çalıştır: node ortak/dil/kopyala.mjs
// Ortak veri dosyası ortak/gorsel.json da sunucu/public/ altına kopyalanır: masaüstü arayüzü onu /ortak/gorsel.json yolundan içe aktarır
// (bridg3:// /ortak/ köküdür sunucu/public; kopya yoksa arayüz modülü yüklenemez ve pencere hata paneline düşer).
// dil.test.mjs kopyaların kaynakla aynı olduğunu denetler.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOSYALAR = ['dil.js', 'tr.js', 'en.js'];
const BURASI = path.dirname(fileURLToPath(import.meta.url));
export const HEDEF = path.join(BURASI, '..', '..', 'sunucu', 'public', 'dil');

fs.mkdirSync(HEDEF, { recursive: true });
for (const f of DOSYALAR) fs.copyFileSync(path.join(BURASI, f), path.join(HEDEF, f));
for (const f of ['gorsel.json', 'modeller.json', 'guvenlik-maddeleri.js']) fs.copyFileSync(path.join(BURASI, '..', f), path.join(HEDEF, '..', f));
console.log('telefon kopyası yazıldı:', path.relative(process.cwd(), HEDEF));
