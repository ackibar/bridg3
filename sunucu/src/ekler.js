// Telefondan gelen ekler (referans görsel, PDF) ve sesin yazıya dökülmesi (Workers AI Whisper).
// Ek içeriği R2'de "ek/<id>" anahtarında durur; Mac tarafı mesaj teslim edilirken indirir.

import { json, hata, yeniId, kisalt, GUVENLIK_BASLIKLARI } from './ortak.js';

const EK_SINIRI = 15 * 1024 * 1024;
const SES_SINIRI = 25 * 1024 * 1024;
const EK_TURLERI = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/;
const EK_OMRU = 7 * 24 * 3600 * 1000;

function boyutAl(istek, sinir) {
  const boyut = Number(istek.headers.get('content-length'));
  if (!Number.isFinite(boyut) || boyut <= 0) return [null, hata('hata.boyut_gerekli', 411)];
  if (boyut > sinir) return [null, hata('hata.dosya_buyuk', 413, { mb: Math.round(sinir / 1048576) })];
  return [boyut, null];
}

export async function ekYukle(env, t, istek, url) {
  const tur = (istek.headers.get('content-type') || '').split(';')[0].trim();
  if (!EK_TURLERI.test(tur)) return hata('hata.ek_turu', 415);
  const [boyut, h] = boyutAl(istek, EK_SINIRI);
  if (h) return h;
  const ad = kisalt(String(url.searchParams.get('ad') || 'ek').replace(/[^\p{L}\p{N}._-]+/gu, '_'), 80) || 'ek';
  const id = yeniId();
  await env.DOSYA.put(`ek/${id}`, istek.body, { httpMetadata: { contentType: tur } });
  await env.DB.prepare('INSERT INTO ekler (id, telefon, ad, tur, boyut, olusma, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, t.id, ad, tur, boyut, Date.now(), t.kullanici || 'yerel').run();
  return json({ id, ad, tur, boyut });
}

// Mesaj/komutla gelen ek kimliklerini doğrular; [ekler, hata] döner.
export async function ekleriDogrula(env, t, ids) {
  if (ids == null) return [null, null];
  if (!Array.isArray(ids) || ids.length > 10) return [null, hata('hata.ek_sayisi')];
  if (!ids.length) return [null, null];
  const yer = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT id, ad, tur FROM ekler WHERE telefon = ? AND id IN (${yer})`).bind(t.id, ...ids.map(String)).all();
  if (results.length !== new Set(ids).size) return [null, hata('hata.ek_bulunamadi', 404)];
  return [JSON.stringify(results), null];
}

export async function ekIndir(env, id) {
  if (!/^[0-9a-f]{16}$/.test(String(id || ''))) return hata('hata.ek_yok', 404);
  const nesne = await env.DOSYA.get(`ek/${id}`);
  if (!nesne) return hata('hata.ek_yok', 404);
  return new Response(nesne.body, { headers: { ...GUVENLIK_BASLIKLARI, 'content-type': nesne.httpMetadata?.contentType || 'application/octet-stream' } });
}

function base64(baytlar) {
  let s = '';
  for (let i = 0; i < baytlar.length; i += 0x8000) s += String.fromCharCode(...baytlar.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function desifre(env, istek) {
  if (!env.AI) return hata('hata.ai_yok', 501);
  const tur = (istek.headers.get('content-type') || '').split(';')[0].trim();
  if (!/^(audio|video)\//.test(tur)) return hata('hata.ses_bekleniyor', 415);
  const [, h] = boyutAl(istek, SES_SINIRI);
  if (h) return h;
  const ses = new Uint8Array(await istek.arrayBuffer());
  try {
    const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
      audio: base64(ses), language: 'tr', vad_filter: true,
      initial_prompt: 'Claude, Claude Code, commit, push, npm, test, VS Code, Mac, Mac-2.',
    });
    return json({ metin: String(r.text || '').trim() });
  } catch (e) {
    const ham = String(e?.message || 'AI hatası').split('\n')[0].replace(/\/[\w./-]+/g, '<yol>');
    return hata('hata.desifre', 502, { mesaj: kisalt(ham, 120) });
  }
}

export async function ekleriTemizle(env) {
  const sinir = Date.now() - EK_OMRU;
  const { results } = await env.DB.prepare('SELECT id FROM ekler WHERE olusma < ?').bind(sinir).all();
  for (const { id } of results) await env.DOSYA.delete(`ek/${id}`);
  await env.DB.prepare('DELETE FROM ekler WHERE olusma < ?').bind(sinir).run();
}
