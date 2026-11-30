// Parmak izi kilidi (WebAuthn geçiş anahtarı), sunucuda doğrulanır. Telefon kilidi kurunca açık
// anahtarı buraya kaydedilir; o andan sonra telefonun anahtarı (token) tek başına yetmez: her istek
// parmak iziyle alınmış kısa ömürlü bir "onay" da taşımalıdır (x-onay başlığı). Onay yalnız
// uygulamanın belleğinde durur; telefonun deposundan token çalınsa bile işe yaramaz.

import { json, hata, sha256, kaydet, telefonKim } from './ortak.js';
import { zamanliYayinla, olay } from './yayin.js';

const MEYDAN_OMRU = 2 * 60 * 1000;
const ONAY_BOSTA = 15 * 60 * 1000; // bu kadar istek gelmezse onay düşer
const ONAY_AZAMI = 12 * 3600 * 1000;

const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlCoz = s => Uint8Array.from(atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const rastgele = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

// Kilidi olan telefonun her isteği geçerli onay taşımalı. Döner: null (geçti) ya da hata yanıtı.
export async function onayDenetle(env, t, istek) {
  if (!t.kilit_id) return null;
  const onay = istek.headers.get('x-onay') || '';
  const simdi = Date.now();
  const gecerli = /^[\w-]{43}$/.test(onay) && t.onay_ozet && (await sha256(onay)) === t.onay_ozet
    && simdi - (t.onay_son || 0) < ONAY_BOSTA && simdi - (t.onay_bas || 0) < ONAY_AZAMI;
  if (!gecerli) return hata('hata.parmak_izi_gerekli', 403, undefined, { onayGerekli: true });
  if (simdi - t.onay_son > 60000) await env.DB.prepare('UPDATE telefonlar SET onay_son = ? WHERE id = ?').bind(simdi, t.id).run();
  return null;
}

async function onayVer(env, t) {
  const onay = rastgele(32), simdi = Date.now();
  await env.DB.prepare('UPDATE telefonlar SET onay_ozet = ?, onay_bas = ?, onay_son = ? WHERE id = ?').bind(await sha256(onay), simdi, simdi, t.id).run();
  // Onayın en uzun ömrü dolunca yalnız bu telefona haber: yenilerken kilit ekranı hemen gelir (boşta düşme
  // telefonun kendi isteğiyle anlaşılır; her istek onu uzattığı için zamanlanmaz).
  await zamanliYayinla(env, simdi + ONAY_AZAMI + 1000, olay('/t/kilit', { kaynak: 'kilit' }), [`telefon:${t.id}`]);
  return onay;
}

async function meydanAl(env, t, deger, tur) {
  const r = await env.DB.prepare('DELETE FROM meydanlar WHERE deger = ? AND telefon = ? AND tur = ? AND bitis > ? RETURNING deger')
    .bind(String(deger), t.id, tur, Date.now()).all();
  return r.results.length > 0;
}

// clientDataJSON: tür, meydan okuma ve köken bu sunucuya ait olmalı.
async function istemciVerisi(env, t, istek, ham, tur) {
  let v;
  try { v = JSON.parse(new TextDecoder().decode(b64urlCoz(ham))); } catch { return null; }
  if (v.type !== tur || v.origin !== new URL(istek.url).origin) return null;
  return (await meydanAl(env, t, v.challenge, tur)) ? v : null;
}

// ES256 imzası DER (SEQUENCE { r, s }) gelir; WebCrypto ham r||s ister.
function derdenHam(der) {
  let i = 2;
  const oku = () => {
    if (der[i++] !== 0x02) throw new Error('imza biçimi');
    let n = der[i++], b = der.slice(i, i + n); i += n;
    while (b.length > 32 && b[0] === 0) b = b.slice(1);
    const c = new Uint8Array(32); c.set(b, 32 - b.length); return c;
  };
  const r = oku(), s = oku(), ham = new Uint8Array(64);
  ham.set(r); ham.set(s, 32);
  return ham;
}

function algoritma(alg) {
  if (alg === -7) return { ice: { name: 'ECDSA', namedCurve: 'P-256' }, imza: { name: 'ECDSA', hash: 'SHA-256' } };
  if (alg === -257) return { ice: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, imza: { name: 'RSASSA-PKCS1-v1_5' } };
  return null;
}

export async function kilitYonlendir(env, t, istek, p, govde) {
  // Meydan okuma: kayıt ya da doğrulama için tek kullanımlık, 2 dk.
  if (p === '/kilit/meydan') {
    const tur = (await govde()).tur === 'kayit' ? 'webauthn.create' : 'webauthn.get';
    const deger = rastgele(32);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM meydanlar WHERE bitis < ?').bind(Date.now()),
      env.DB.prepare('INSERT INTO meydanlar (deger, telefon, tur, bitis) VALUES (?, ?, ?, ?)').bind(deger, t.id, tur, Date.now() + MEYDAN_OMRU),
    ]);
    return json({ meydan: deger, kullanici: b64url(new TextEncoder().encode(t.id)), anahtar: t.kilit_id || null });
  }

  // Kayıt: telefonun açık anahtarı (SPKI) saklanır. Kilit zaten varsa önce onay gerekir.
  if (p === '/kilit/kayit') {
    if (t.kilit_id) { const h = await onayDenetle(env, t, istek); if (h) return h; }
    const g = await govde();
    const alg = Number(g.alg), a = algoritma(alg);
    if (!a || !/^[\w-]{16,400}$/.test(String(g.id || ''))) return hata('hata.anahtar_gecersiz');
    if (!(await istemciVerisi(env, t, istek, g.istemci, 'webauthn.create'))) return hata('hata.dogrulama_gecersiz', 403);
    try { await crypto.subtle.importKey('spki', b64urlCoz(g.acik), a.ice, false, ['verify']); } catch { return hata('hata.acik_anahtar_okunamadi'); }
    await env.DB.prepare('UPDATE telefonlar SET kilit_id = ?, kilit_acik = ?, kilit_alg = ? WHERE id = ?').bind(g.id, String(g.acik), alg, t.id).run();
    await kaydet(env, telefonKim(t), 'kilit_kur', null);
    return json({ onay: await onayVer(env, t) });
  }

  // Doğrulama: imza sunucuda denetlenir, geçerse yeni onay verilir.
  if (p === '/kilit/dogrula') {
    if (!t.kilit_id) return hata('hata.kilit_kurulu_degil', 409);
    const g = await govde();
    if (g.id !== t.kilit_id) return hata('hata.anahtar_baska_telefon', 403);
    const istemci = await istemciVerisi(env, t, istek, g.istemci, 'webauthn.get');
    if (!istemci) return hata('hata.dogrulama_gecersiz', 403);
    const dogrulayici = b64urlCoz(g.dogrulayici);
    const rpOzet = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(new URL(istek.url).hostname)));
    if (dogrulayici.length < 37 || rpOzet.some((b, i) => b !== dogrulayici[i])) return hata('hata.koken_uyusmuyor', 403);
    if ((dogrulayici[32] & 0x05) !== 0x05) return hata('hata.kullanici_dogrulanmadi', 403); // UP ve UV bayrakları
    const a = algoritma(t.kilit_alg);
    const anahtar = await crypto.subtle.importKey('spki', b64urlCoz(t.kilit_acik), a.ice, false, ['verify']);
    const istemciOzet = new Uint8Array(await crypto.subtle.digest('SHA-256', b64urlCoz(g.istemci)));
    const veri = new Uint8Array(dogrulayici.length + 32);
    veri.set(dogrulayici); veri.set(istemciOzet, dogrulayici.length);
    let imza = b64urlCoz(g.imza);
    try { if (t.kilit_alg === -7) imza = derdenHam(imza); } catch { return hata('hata.imza_okunamadi', 403); }
    if (!(await crypto.subtle.verify(a.imza, anahtar, imza, veri))) {
      await kaydet(env, telefonKim(t), 'kilit_hata', null);
      return hata('hata.imza_gecersiz', 403);
    }
    return json({ onay: await onayVer(env, t) });
  }

  // Kilidi kaldırmak da onay ister (yoksa çalınan token önce kilidi kaldırırdı).
  if (p === '/kilit/kaldir') {
    const h = await onayDenetle(env, t, istek);
    if (h) return h;
    await env.DB.prepare('UPDATE telefonlar SET kilit_id = NULL, kilit_acik = NULL, kilit_alg = NULL, onay_ozet = NULL WHERE id = ?').bind(t.id).run();
    await kaydet(env, telefonKim(t), 'kilit_kaldir', null);
    return json({ ok: true });
  }
  return null;
}
