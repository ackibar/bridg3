#!/usr/bin/env node
// Mac sunucusunu kurar ya da dış adresini günceller:
//   node kur.mjs <https://mac-adi.tailnet.ts.net>
// - ~/.cihaz-koprusu-sunucu/ayar.json: port, dış adres, VAPID anahtarları (yoksa üretilir)
// - Her köprü kimliğine (Mac, Mac-2) yeni makine anahtarı; ayar.json'ları yerel sunucuya döner
//   (eski hali ayar.json.cloudflare olarak saklanır). Telefonlar yeniden eşleştirilir.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { D1 } from './d1.mjs';
import { createRequire } from 'node:module';

process.umask(0o077);
// Klasör adları ve varsayılan port ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketi ayrı kök).
const KIMLIK = createRequire(import.meta.url)('../ortak/kimlik.cjs');
const VERI = process.env.KOPRU_SUNUCU_DIZIN || KIMLIK.sunucuDizini();
const KOPRULER = [KIMLIK.veriKoku(), KIMLIK.kopruDizini('2')];
const dis = String(process.argv[2] || '').replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9.-]+\.ts\.net$/.test(dis)) { console.error('kullanım: node kur.mjs https://<mac>.<tailnet>.ts.net'); process.exit(1); }

const oku = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const yaz = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2), { mode: 0o600 });
const b64url = b => Buffer.from(b).toString('base64url');

fs.mkdirSync(VERI, { recursive: true, mode: 0o700 });
const ayarDosyasi = path.join(VERI, 'ayar.json');
const ayar = oku(ayarDosyasi, {});
ayar.port ||= KIMLIK.durumKimligi().sunucuPort;
ayar.dis_adres = dis;
if (!ayar.vapid_ozel) {
  const cift = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', cift.privateKey);
  ayar.vapid_ozel = JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d });
  ayar.vapid_acik = b64url(await crypto.subtle.exportKey('raw', cift.publicKey));
}
yaz(ayarDosyasi, ayar);

const vt = new D1(path.join(VERI, 'kopru.db'));
vt.db.exec(fs.readFileSync(new URL('../sunucu/sema.sql', import.meta.url), 'utf8'));
// Ortak anahtar dönemi bitti: yalnız makine başına anahtarlar geçerli.
await vt.prepare("INSERT INTO ayarlar (anahtar, deger) VALUES ('ortak_kapali', '1') ON CONFLICT(anahtar) DO UPDATE SET deger = '1'").run();

for (const kopru of KOPRULER) {
  const dosya = path.join(kopru, 'ayar.json');
  const a = oku(dosya, null);
  if (!a?.cihaz) continue;
  if (!a.sunucu?.startsWith('http://127.0.0.1') && !fs.existsSync(`${dosya}.cloudflare`)) fs.copyFileSync(dosya, `${dosya}.cloudflare`);
  const anahtar = crypto.randomBytes(32).toString('hex');
  await vt.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?) ON CONFLICT(cihaz) DO UPDATE SET ozet = excluded.ozet, olusma = excluded.olusma')
    .bind(a.cihaz, crypto.createHash('sha256').update(anahtar).digest('hex'), Date.now()).run();
  delete a.cf_erisim;
  yaz(dosya, { ...a, sunucu: `http://127.0.0.1:${ayar.port}`, telefon_adresi: dis, anahtar });
  console.log(`${a.cihaz}: yerel sunucuya bağlandı`);
}
console.log(`Sunucu ayarı: ${ayarDosyasi}\nTelefon adresi: ${dis}`);
