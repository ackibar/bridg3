// "Kaldığın işler" kayıtları (goc-039-devam.sql): bir cihazda "Başka cihazda devam et" ya da yuvarlanan devam notu
// yazılınca kayıt buraya düşer; öbür cihaz (kaynak cihaz kapalı olsa da) listeyi buradan okur. Notun kendisi ve oturum
// dökümü Google Drive'da (Bridg3/Ortak/); burada kısa not, klasör, disk etiketi ve kimin aldığı tutulur.
// Tek kullanıcı: kayıtlar ortaktır (eski kayıtlardaki kullanici alanı yok sayılır, hepsi tek listede görünür).

import { json, hata, kisalt, cihazAdi, oturumId, VARSAYILAN_KULLANICI } from './ortak.js';

const AZAMI_NOT = 20000;

const ben = (url, g = {}) => ({ cihaz: cihazAdi(url.searchParams.get('cihaz') || g.cihaz), kim: VARSAYILAN_KULLANICI });

const jsonMetin = (v, n = 2000) => {
  if (v == null) return null;
  try { const s = JSON.stringify(v); return s.length <= n ? s : null; } catch { return null; }
};
const coz = s => { if (!s) return null; try { return JSON.parse(s); } catch { return null; } };

function satirCevir(r) {
  return {
    oturum: r.oturum, kullanici: r.kullanici, cihaz: r.cihaz, makine: r.makine, baslik: r.baslik, cwd: r.cwd,
    disk: coz(r.disk), git: coz(r.git), not: r.notu, jsonl: !!r.jsonl, ev: r.ev, platform: r.platform,
    zaman: r.zaman, alan_cihaz: r.alan_cihaz || null, alma_zaman: r.alma_zaman || null, bitti: !!r.bitti,
  };
}

async function liste(env, url) {
  try {
    const { results } = await env.DB.prepare('SELECT * FROM devam_kayit WHERE bitti = 0 ORDER BY zaman DESC LIMIT 100').all();
    return json({ kayitlar: results.map(satirCevir) });
  } catch {
    return json({ kayitlar: [] });
  }
}

async function yaz(env, url, g) {
  const { cihaz, kim } = ben(url, g);
  const oturum = oturumId(g.oturum);
  if (!cihaz || !oturum) return hata('devam kaydı geçersiz');
  const simdi = Date.now();
  const zaman = Math.min(Number(g.zaman) || simdi, simdi + 60000);
  await env.DB.prepare(`INSERT INTO devam_kayit (oturum, kullanici, cihaz, makine, baslik, cwd, disk, git, notu, jsonl, ev, platform, zaman, alan_cihaz, alma_zaman, bitti)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, NULL, NULL, 0)
    ON CONFLICT(oturum) DO UPDATE SET cihaz = ?3, makine = ?4, baslik = ?5, cwd = ?6, disk = ?7, git = ?8, notu = ?9, jsonl = ?10,
      ev = ?11, platform = ?12, zaman = ?13, alan_cihaz = NULL, alma_zaman = NULL, bitti = 0`).bind(
    oturum, kim, cihaz, kisalt(g.makine || cihaz, 64), kisalt(g.baslik || '', 200), kisalt(g.cwd || '', 1000),
    jsonMetin(g.disk), jsonMetin(g.git), kisalt(g.not || '', AZAMI_NOT), g.jsonl ? 1 : 0, kisalt(g.ev || '', 300),
    kisalt(g.platform || '', 16), zaman,
  ).run();
  return json({ ok: true, oturum, zaman });
}

// Öbür cihaz işi aldı: kaynak cihaz bundan sonra o oturuma yuvarlanan not yazmaz (alan_cihaz kendisi değil).
async function al(env, url, oturum, g) {
  const { cihaz } = ben(url, g);
  const oid = oturumId(oturum);
  if (!cihaz || !oid) return hata('devam kaydı geçersiz');
  const r = await env.DB.prepare('UPDATE devam_kayit SET alan_cihaz = ?, alma_zaman = ? WHERE oturum = ?').bind(cihaz, Date.now(), oid).run();
  if (!r.meta?.changes) return hata('hata.oturum_yok', 404);
  return json({ ok: true });
}

async function bitir(env, url, oturum, g) {
  const oid = oturumId(oturum);
  if (!oid) return hata('devam kaydı geçersiz');
  await env.DB.prepare('UPDATE devam_kayit SET bitti = 1 WHERE oturum = ?').bind(oid).run();
  return json({ ok: true });
}

export async function devamMakine(env, y, parca, url, govde) {
  if (parca[0] !== 'devam') return null;
  if (parca.length === 1 && y === 'GET') return liste(env, url);
  if (parca.length === 1 && y === 'POST') return yaz(env, url, await govde());
  if (parca.length === 3 && y === 'POST' && parca[2] === 'al') return al(env, url, parca[1], await govde());
  if (parca.length === 3 && y === 'POST' && parca[2] === 'bitir') return bitir(env, url, parca[1], await govde());
  return null;
}
