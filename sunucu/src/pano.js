// Ortak pano (Mac ↔ Windows): aynı kullanıcının cihazları arasında uçtan uca şifreli pano geçmişi (son 20).
// İçerik istemcide ekip anahtarından türetilen kullanıcıya özel AES-256-GCM ile şifrelenir ve ekip HMAC imzasıyla
// imzalanır; sunucu şifresiz metni ya da görseli görmez (yalnız kullanıcı "Telefona da ilet" seçtiyse telefon için
// metin önizlemesi telefon_metin alanında saklanır).

import { json, hata, yeniId, kisalt, cihazAdi, kullaniciAl, sahipZorunlu, VARSAYILAN_KULLANICI } from './ortak.js';
import { olayli } from './yayin.js';
import { herkeseBildir } from './push.js';

export const AZAMI_PANO_BOYUT = 5 * 1024 * 1024; // 5 MB (şifresiz üst sınır)
export const DOGRUDAN_SINIR = 64 * 1024; // <= 64 KB şifreli veri doğrudan D1'de, üstü R2'de (pano/<id>)
export const GECMIS_SINIR = 20;

const r2Anahtar = id => `pano/${id}`;

function base64Coz(b64) {
  if (typeof b64 !== 'string' || !b64.length) return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}

function base64Kodla(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  const adim = 0x8000;
  for (let i = 0; i < b.length; i += adim) s += String.fromCharCode(...b.subarray(i, i + adim));
  return btoa(s);
}

async function sha256Bayt(bayt) {
  const ozet = await crypto.subtle.digest('SHA-256', bayt);
  return [...new Uint8Array(ozet)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Tek ortak pano: kayıtlar tek kullanıcıya (varsayılan) yazılır, okuma süzgeçsizdir.
const panoKullanicisi = async () => ({ kullanici: VARSAYILAN_KULLANICI });

async function fazlalariSil(env, kullanici) {
  const { results } = await env.DB.prepare(
    'SELECT id, sifreli FROM pano ORDER BY zaman DESC, rowid DESC LIMIT -1 OFFSET ?'
  ).bind(GECMIS_SINIR).all();
  if (!results.length) return;
  for (const r of results) {
    if (!r.sifreli && env.DOSYA) { try { await env.DOSYA.delete(r2Anahtar(r.id)); } catch {} }
  }
  await env.DB.batch(results.map(r => env.DB.prepare('DELETE FROM pano WHERE id = ?').bind(r.id)));
}

const satirTemiz = r => ({
  id: r.id,
  cihaz: r.cihaz,
  kullanici: kullaniciAl(r),
  tur: r.tur,
  mime: r.mime || null,
  boyut: Number(r.boyut),
  ozet: r.ozet,
  imza: r.imza,
  sifreli: r.sifreli || null,
  telefon: r.telefon ? 1 : 0,
  zaman: Number(r.zaman),
});

async function panoEkle(env, ctx, g) {
  const cihaz = cihazAdi(g.cihaz);
  if (!cihaz) return hata('hata.pano_gecersiz');
  const { kullanici, hataYaniti } = await panoKullanicisi(env, cihaz, g.kullanici);
  if (hataYaniti) return hataYaniti;
  const tur = g.tur === 'gorsel' ? 'gorsel' : g.tur === 'metin' ? 'metin' : null;
  if (!tur) return hata('hata.pano_gecersiz');
  const boyut = Number(g.boyut);
  if (!Number.isSafeInteger(boyut) || boyut <= 0) return hata('hata.pano_boyut');
  if (boyut > AZAMI_PANO_BOYUT) return hata('hata.pano_buyuk', 413);
  const ozet = String(g.ozet || '');
  const imza = String(g.imza || '');
  if (!/^[0-9a-f]{64}$/.test(ozet) || !/^[0-9a-f]{64}$/.test(imza)) return hata('hata.pano_imza');
  const bayt = base64Coz(g.sifreli);
  if (!bayt || bayt.byteLength !== boyut + 28) return hata('hata.pano_boyut');
  if ((await sha256Bayt(bayt)) !== ozet) return hata('hata.pano_ozet');

  const id = /^[0-9a-f]{16}$/.test(String(g.id || '')) ? String(g.id) : yeniId();
  const zaman = Number.isSafeInteger(Number(g.zaman)) && Number(g.zaman) > 0 ? Number(g.zaman) : Date.now();
  const mime = tur === 'gorsel' ? kisalt(g.mime || 'image/png', 64) : 'text/plain';
  const telefon = g.telefon ? 1 : 0;
  const telefonMetin = telefon && tur === 'metin' && typeof g.telefonMetin === 'string' ? kisalt(g.telefonMetin, 4000) : null;

  let sifreliSutun = g.sifreli;
  if (env.DOSYA && bayt.byteLength > DOGRUDAN_SINIR) {
    await env.DOSYA.put(r2Anahtar(id), bayt);
    sifreliSutun = null;
  }

  await env.DB.prepare(
    'INSERT INTO pano (id, cihaz, kullanici, tur, mime, boyut, ozet, imza, sifreli, telefon, telefon_metin, zaman) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET cihaz = excluded.cihaz, kullanici = excluded.kullanici, tur = excluded.tur, mime = excluded.mime, boyut = excluded.boyut, ozet = excluded.ozet, imza = excluded.imza, sifreli = excluded.sifreli, telefon = excluded.telefon, telefon_metin = excluded.telefon_metin, zaman = excluded.zaman'
  ).bind(id, cihaz, sahipZorunlu(kullanici), tur, mime, boyut, ozet, imza, sifreliSutun, telefon, telefonMetin, zaman).run();

  await fazlalariSil(env, kullanici);

  if (telefon) {
    ctx.waitUntil(herkeseBildir(env, {
      tur: 'pano',
      kullanici,
      etiket: `pano-${id}`,
      baslik: { k: 'push.pano.baslik', d: { cihaz } },
      govde: telefonMetin ? kisalt(telefonMetin, 140) : { k: 'push.pano.gorsel' },
    }));
  }

  return olayli(json({ ok: true, id, zaman }), { kaynak: 'pano', id, cihaz });
}

async function panoListele(env, url) {
  const cihaz = cihazAdi(url.searchParams.get('cihaz'));
  const { kullanici, hataYaniti } = await panoKullanicisi(env, cihaz, url.searchParams.get('kullanici'));
  if (hataYaniti) return hataYaniti;
  const { results } = await env.DB.prepare(
    'SELECT id, cihaz, kullanici, tur, mime, boyut, ozet, imza, sifreli, telefon, zaman FROM pano ORDER BY zaman DESC, rowid DESC LIMIT ?'
  ).bind(GECMIS_SINIR).all();
  return json({ simdi: Date.now(), ogeler: results.map(satirTemiz) });
}

async function panoIndir(env, id, url) {
  const cihaz = cihazAdi(url.searchParams.get('cihaz'));
  const { kullanici, hataYaniti } = await panoKullanicisi(env, cihaz, url.searchParams.get('kullanici'));
  if (hataYaniti) return hataYaniti;
  const r = await env.DB.prepare(
    'SELECT id, cihaz, kullanici, tur, mime, boyut, ozet, imza, sifreli, telefon, zaman FROM pano WHERE id = ?'
  ).bind(String(id || '')).first();
  if (!r) return hata('hata.pano_yok', 404);
  const temiz = satirTemiz(r);
  if (!temiz.sifreli && env.DOSYA) {
    const nesne = await env.DOSYA.get(r2Anahtar(r.id));
    if (!nesne) return hata('hata.pano_yok', 404);
    temiz.sifreli = base64Kodla(await nesne.arrayBuffer());
  }
  return json(temiz);
}

async function panoSil(env, id, g) {
  const cihaz = cihazAdi(g.cihaz);
  const { kullanici, hataYaniti } = await panoKullanicisi(env, cihaz, g.kullanici);
  if (hataYaniti) return hataYaniti;
  const r = await env.DB.prepare('SELECT id, sifreli FROM pano WHERE id = ?').bind(String(id || '')).first();
  if (!r) return hata('hata.pano_yok', 404);
  if (!r.sifreli && env.DOSYA) { try { await env.DOSYA.delete(r2Anahtar(r.id)); } catch {} }
  await env.DB.prepare('DELETE FROM pano WHERE id = ?').bind(r.id).run();
  return olayli(json({ ok: true }), { kaynak: 'pano', id: r.id, cihaz });
}

async function panoTemizle(env, g) {
  const cihaz = cihazAdi(g.cihaz);
  const { kullanici, hataYaniti } = await panoKullanicisi(env, cihaz, g.kullanici);
  if (hataYaniti) return hataYaniti;
  const { results } = await env.DB.prepare('SELECT id, sifreli FROM pano').all();
  for (const r of results) {
    if (!r.sifreli && env.DOSYA) { try { await env.DOSYA.delete(r2Anahtar(r.id)); } catch {} }
  }
  await env.DB.prepare('DELETE FROM pano').run();
  return olayli(json({ ok: true }), { kaynak: 'pano', cihaz });
}

export async function panoMakine(env, ctx, y, parca, url, govde) {
  if (parca[0] !== 'pano') return null;
  if (y === 'POST' && parca.length === 1) return panoEkle(env, ctx, await govde());
  if (y === 'GET' && parca.length === 1) return panoListele(env, url);
  if (y === 'POST' && parca[1] === 'temizle' && parca.length === 2) return panoTemizle(env, await govde());
  if (y === 'GET' && parca.length === 2) return panoIndir(env, parca[1], url);
  if (y === 'POST' && parca[2] === 'sil' && parca.length === 3) return panoSil(env, parca[1], await govde());
  return null;
}

export async function panoTelefon(env, y, parca, t) {
  if (parca[0] !== 'pano') return null;
  if (y === 'GET' && parca.length === 1) {
    const { results } = await env.DB.prepare(
      'SELECT id, cihaz, kullanici, tur, mime, boyut, telefon_metin AS metin, zaman FROM pano WHERE telefon = 1 ORDER BY zaman DESC, rowid DESC LIMIT ?'
    ).bind(GECMIS_SINIR).all();
    return json({
      ogeler: results.map(r => ({
        id: r.id,
        cihaz: r.cihaz,
        kullanici: kullaniciAl(r),
        tur: r.tur,
        mime: r.mime || null,
        boyut: Number(r.boyut),
        metin: r.metin || null,
        zaman: Number(r.zaman),
      })),
    });
  }
  return null;
}
