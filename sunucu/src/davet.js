// Makine daveti: yeni bir bilgisayar köprüye kodla katılır, her cihaz adı için kendi anahtarını alır.
// Davet, anahtarı olan bir makineden (kopru davet) çıkar; 10 dakika geçerli ve tek kullanımlıktır.
// Kodun kendisi saklanmaz, karması saklanır. Katılan cihaz adları önceden kayıtlı olamaz.

import { json, hata, cihazAdi, sha256, kaydet, kisalt } from './ortak.js';
import { herkeseBildir } from './push.js';

const KOD_HARFLERI = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SURE_MS = 10 * 60 * 1000;

function rastgeleKod(uzunluk) {
  // Eşit dağılım için 248 ve üstü baytlar atılır (248 = 31 × 8).
  let kod = '';
  while (kod.length < uzunluk) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && kod.length < uzunluk) kod += KOD_HARFLERI[b % KOD_HARFLERI.length];
  return kod;
}

export async function davetOlustur(env, kimlik, govde) {
  if (!kimlik.cihaz) return hata('davet yalnız kendi anahtarı olan makineden çıkar', 403);
  const adlar = [...new Set((Array.isArray(govde.cihazlar) ? govde.cihazlar : []).map(cihazAdi))];
  if (!adlar.length || adlar.length > 4 || adlar.some(a => !a)) return hata('1-4 geçerli cihaz adı gerekir');
  const var_ = await env.DB.prepare(`SELECT cihaz FROM makineler WHERE cihaz IN (${adlar.map(() => '?').join(',')})`).bind(...adlar).all();
  if (var_.results.length) return hata(`zaten kayıtlı: ${var_.results.map(r => r.cihaz).join(', ')}`, 409);
  const kod = rastgeleKod(12);
  const bitis = Date.now() + SURE_MS;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM makine_davetleri WHERE bitis < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO makine_davetleri (ozet, cihazlar, olusturan, bitis) VALUES (?, ?, ?, ?)').bind(await sha256(kod), JSON.stringify(adlar), kimlik.cihaz, bitis),
  ]);
  await kaydet(env, kimlik.cihaz, 'makine_daveti', adlar.join(', '));
  return json({ kod, bitis, cihazlar: adlar });
}

// Kimliksiz uç (yalnız Worker kapısının arkasında): kodu verene anahtarları döner.
export async function davetKullan(env, govde, ctx, istek = null) {
  const simdi = Date.now(), ip = kisalt(istek?.headers?.get('cf-connecting-ip') || '?', 64);
  const [ipHata, tumHata] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM kayit WHERE islem = 'davet_hata' AND ayrinti = ? AND zaman > ?").bind(ip, simdi - SURE_MS),
    env.DB.prepare("SELECT COUNT(*) AS n FROM kayit WHERE islem = 'davet_hata' AND zaman > ?").bind(simdi - SURE_MS),
  ]);
  if (ipHata.results[0].n >= 5 || tumHata.results[0].n >= 100) return hata('çok fazla hatalı deneme, 10 dk bekleyin', 429);
  const kod = String(govde.kod || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (kod.length !== 12) return hata('davet geçersiz', 400);
  const ozet = await sha256(kod);
  // Silme ile okuma tek adımda: aynı kod iki kez kullanılamaz.
  const d = await env.DB.prepare('DELETE FROM makine_davetleri WHERE ozet = ? RETURNING cihazlar, olusturan, bitis').bind(ozet).first();
  if (!d || d.bitis < simdi) {
    await kaydet(env, 'makine?', 'davet_hata', ip);
    return hata('davet geçersiz ya da süresi doldu', 403);
  }
  const adlar = JSON.parse(d.cihazlar);
  const anahtarlar = {};
  const yazmalar = [];
  for (const ad of adlar) {
    anahtarlar[ad] = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
    yazmalar.push(env.DB.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?)').bind(ad, await sha256(anahtarlar[ad]), simdi));
  }
  try { await env.DB.batch(yazmalar); } catch { return hata('cihaz adı bu arada kaydedilmiş', 409); }
  await kaydet(env, d.olusturan, 'makine_katildi', adlar.join(', '));
  ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: `davet-${ozet.slice(0, 8)}`, baslik: { k: 'push.davet.baslik' }, govde: { k: 'push.davet.govde', d: { adlar: adlar.join(', '), kim: d.olusturan } } }));
  return json({ anahtarlar });
}
