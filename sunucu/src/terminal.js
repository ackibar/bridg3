// Telefondan terminal (1. aşama): telefon imzalı komut gönderir, hedef makinenin servisi yoklamada
// alır, kendisi doğrulayıp çalıştırır (yerel/terminal.js), çıktıyı parça parça buraya yazar; telefon
// buradan okur. Sunucu yalnız taşır: imzayı bozuk istek kuyruğa girmesin diye denetler ama asıl
// doğrulama makinededir.
// Saklama: geçici iki tablo (goc-025-terminal.sql). Niyet (komut metni) makine işi alınca silinir;
// çıktı canlı akış için en çok 1 saat durur, 5 dakikalık cron (terminalTemizle) siler. Kayıt (kayit
// tablosu) komut metnini içermez; komutun kalıcı kaydı makinededir.
// Canlı haber (yayin.js): yeni iş ve durdurma herkese gider (cihaz alanıyla: yalnız hedef makinenin servisi uyanır);
// yeni çıktı parçası ve durum değişimi yalnız işi başlatan telefona {kaynak: 'terminal', id} olarak gider.

import { json, hata, cihazAdi, ayarAl, kaydet, telefonKim, alanAc, kodluSakla, sunucuNedeni } from './ortak.js';
import { imzaDenetle } from './imza.js';
import { olayli, telefonaYayinla, olay } from './yayin.js';

const OMUR = 3600 * 1000; // son etkinlikten sonra
const BEKLEME = 2 * 60 * 1000; // makine niyeti en çok 2 dk eski kabul eder
const ONAY_TAZE = 10 * 60 * 1000; // parmak izi kilidi olan telefonda terminal için onay bu kadar taze olmalı
const CEVRIMICI = 5 * 60 * 1000;
const AZAMI_KOMUT = 20000, AZAMI_CIKTI = 1024 * 1024 + 8192, AZAMI_PARCA = 64 * 1024;
const SURE_ALT = 5 * 1000, SURE_UST = 60 * 60 * 1000;
const ID = /^[0-9a-f]{16,32}$/;
const ACIK_DURUMLAR = "('bekliyor', 'alindi', 'calisiyor')";
const BITIS_DURUMLARI = ['bitti', 'hata', 'durduruldu', 'zaman_asimi'];
const AKISLAR = ['stdout', 'stderr', 'sistem'];

const isGetir = (env, id) => env.DB.prepare('SELECT * FROM terminal_isler WHERE id = ?').bind(id).first();
// neden kodlu saklanabilir (ortak.js kodluSakla): dışarıya Türkçe metin (neden) ve kodu (nedenKod).
const disari = s => alanAc({ id: s.id, cihaz: s.cihaz, durum: s.durum, durdur: !!s.durdur, kod: s.kod, sure: s.sure, kesildi: !!s.kesildi, neden: s.neden, olusma: s.olusma, guncel: s.guncel }, 'neden');

// --- Telefon uçları (/t/terminal...). Buraya onaylı, kimliği doğrulanmış telefon gelir (telefon.js). ---
export async function terminalTelefon(env, t, y, parca, govde, url) {
  if (parca[0] !== 'terminal') return null;
  const id = parca[1];
  if (y === 'POST' && parca.length === 1) return yeniIs(env, t, await govde());
  if (!ID.test(String(id || ''))) return hata('hata.terminal_is_kimligi');
  if (y === 'GET' && parca.length === 2) return isOku(env, t, id, url);
  if (y === 'POST' && parca[2] === 'durdur' && parca.length === 3) return durdurIste(env, t, id);
  return null;
}

async function yeniIs(env, t, g) {
  if ((await ayarAl(env)).acil) return hata('hata.terminal_acil', 423);
  if (!t.imza_acik) return hata('hata.terminal_imza', 400);
  // Parmak izi kilidi sunucuda olan telefonda (web) onay 10 dakikadan eskiyse yeniden parmak izi istenir.
  if (t.kilit_id && Date.now() - (t.onay_bas || 0) > ONAY_TAZE) return hata('hata.terminal_parmak_izi', 403, undefined, { onayGerekli: true });
  const [imzali, h] = await imzaDenetle(env, t, g, 'terminal');
  if (h) return h;
  const n = imzali.niyet;
  const cihaz = cihazAdi(n.cihaz), sure = Number(n.sure);
  if (!cihaz || n.cihaz !== cihaz) return hata('hata.terminal_hedef');
  if (typeof n.komut !== 'string' || !n.komut.trim() || n.komut.length > AZAMI_KOMUT) return hata('hata.terminal_komut');
  if (n.cwd != null && (typeof n.cwd !== 'string' || n.cwd.length > 1000)) return hata('hata.terminal_klasor');
  if (!Number.isInteger(sure) || sure < SURE_ALT || sure > SURE_UST) return hata('hata.terminal_sure');
  if (Math.abs(Date.now() - Number(n.zaman)) > BEKLEME) return hata('hata.niyet_eski');
  const c = await env.DB.prepare('SELECT son FROM cihazlar WHERE ad = ?').bind(cihaz).first();
  if (!c || Date.now() - c.son > CEVRIMICI) return hata('hata.cevrimdisi', 409, { cihaz });
  const simdi = Date.now();
  const r = await env.DB.prepare("INSERT INTO terminal_isler (id, cihaz, telefon, niyet, imza, durum, olusma, guncel) VALUES (?, ?, ?, ?, ?, 'bekliyor', ?, ?) ON CONFLICT(id) DO NOTHING")
    .bind(n.id, cihaz, t.id, imzali.ham, imzali.imza, simdi, simdi).run();
  if (!r.meta.changes) return hata('hata.niyet_kullanildi', 409);
  await kaydet(env, telefonKim(t), 'terminal', { id: n.id, cihaz });
  return olayli(json({ id: n.id }), { kaynak: 'terminal', id: n.id, cihaz });
}

// Yalnız işi başlatan telefon okur. sonra: son alınan parça sırası.
async function isOku(env, t, id, url) {
  const s = await isGetir(env, id);
  if (!s || s.telefon !== t.id) return hata('hata.terminal_is_yok', 404);
  const sonra = Math.max(0, Number(url.searchParams.get('sonra')) || 0);
  const { results } = await env.DB.prepare('SELECT sira, akis, veri FROM terminal_cikti WHERE is_id = ? AND sira > ? ORDER BY sira LIMIT 200').bind(id, sonra).all();
  return json({ is: disari(s), parcalar: results });
}

// Durdurma imza istemez (yalnız durdurur; acil durdurma gibi). Henüz alınmamış iş hiç teslim edilmez.
async function durdurIste(env, t, id) {
  const simdi = Date.now();
  const r = (await env.DB.prepare(`UPDATE terminal_isler SET durdur = 1,
      durum = CASE WHEN durum = 'bekliyor' THEN 'durduruldu' ELSE durum END,
      niyet = CASE WHEN durum = 'bekliyor' THEN NULL ELSE niyet END,
      imza = CASE WHEN durum = 'bekliyor' THEN NULL ELSE imza END, guncel = ?
    WHERE id = ? AND telefon = ? AND durum IN ${ACIK_DURUMLAR} RETURNING cihaz`).bind(simdi, id, t.id).all()).results[0];
  if (!r) return hata('hata.terminal_calisan_yok', 409);
  await kaydet(env, telefonKim(t), 'terminal_durdur', id);
  return olayli(json({ ok: true }), { kaynak: 'terminal', id, cihaz: r.cihaz });
}

// --- Makine tarafı ---

// Yoklamada (/cihaz) makineye teslim: bekleyen işler alınır alınmaz niyetleri silinir. Acil açıkken
// teslim yok, çalışanlar durdurulur. Tablo yoksa (göç uygulanmadıysa) yoklama bozulmaz.
export async function terminalTeslim(env, cihaz, acil = false) {
  try {
    const simdi = Date.now();
    const alinan = acil ? [] : (await env.DB.prepare(`UPDATE terminal_isler SET durum = 'alindi', guncel = ?
      WHERE cihaz = ? AND durum = 'bekliyor' AND olusma > ? RETURNING id, niyet, imza, telefon`).bind(simdi, cihaz, simdi - BEKLEME).all()).results;
    if (alinan.length) await env.DB.prepare(`UPDATE terminal_isler SET niyet = NULL, imza = NULL WHERE id IN (${alinan.map(() => '?').join(', ')})`).bind(...alinan.map(s => s.id)).run();
    // "Alındı" telefona hemen görünsün (yoklama GET'tir, genel yayına girmez).
    await Promise.all(alinan.map(s => telefonaYayinla(env, s.telefon, olay(`/terminal/${s.id}`, { kaynak: 'terminal', id: s.id }))));
    const durdur = (await env.DB.prepare(`SELECT id FROM terminal_isler WHERE cihaz = ? AND durum IN ('alindi', 'calisiyor') AND (durdur = 1 OR ?)`)
      .bind(cihaz, acil ? 1 : 0).all()).results.map(s => s.id);
    return { terminal: alinan.map(s => ({ id: s.id, niyet: s.niyet, imza: s.imza })), terminalDurdur: durdur };
  } catch (e) {
    console.error('terminal teslim edilemedi', e.message);
    return { terminal: [], terminalDurdur: [] };
  }
}

export async function terminalMakine(env, y, parca, govde) {
  if (parca[0] !== 'terminal' || parca.length !== 3 || y !== 'POST') return null;
  const id = parca[1];
  if (!ID.test(String(id || ''))) return hata('iş kimliği geçersiz');
  const g = await govde();
  const s = await isGetir(env, id);
  if (!s) return hata('iş yok', 404);
  if (cihazAdi(g.cihaz) !== s.cihaz) return hata('başka cihazın işi', 403);
  const simdi = Date.now();
  const bitmis = BITIS_DURUMLARI.includes(s.durum);
  // Telefona hedefli haber (yalnız bir şey değiştiyse; yoksa hiç haber gitmez).
  const haber = (yanit, degisti = true) => olayli(yanit, degisti ? { kaynak: 'terminal', id, hedef: [`telefon:${s.telefon}`] } : { yok: true });
  // Makinenin almadığı işe çıktı yazılamaz (yalnız reddi: bitti/hata).
  if (s.durum === 'bekliyor' && parca[2] !== 'bitti') return hata('iş henüz alınmadı', 409);

  if (parca[2] === 'durum') {
    if (g.durum !== 'calisiyor') return hata('durum geçersiz');
    if (!bitmis) await env.DB.prepare("UPDATE terminal_isler SET durum = 'calisiyor', guncel = ? WHERE id = ?").bind(simdi, id).run();
    return haber(json({ durdur: bitmis || !!s.durdur }), !bitmis && s.durum !== 'calisiyor');
  }

  if (parca[2] === 'cikti') {
    const acil = (await ayarAl(env)).acil;
    if (bitmis) return haber(json({ durdur: true, acil }), false);
    const parcalar = (Array.isArray(g.parcalar) ? g.parcalar : []).slice(0, 100)
      .filter(p => Number.isSafeInteger(p?.sira) && p.sira > 0 && AKISLAR.includes(p.akis) && typeof p.veri === 'string');
    let boyut = s.boyut, eklenen = 0;
    const yazilar = [];
    for (const p of parcalar) {
      if (boyut >= AZAMI_CIKTI) break;
      const veri = p.veri.slice(0, Math.min(AZAMI_PARCA, AZAMI_CIKTI - boyut));
      boyut += veri.length; eklenen += veri.length;
      yazilar.push(env.DB.prepare('INSERT INTO terminal_cikti (is_id, sira, akis, veri) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(id, p.sira, p.akis, veri));
    }
    yazilar.push(env.DB.prepare("UPDATE terminal_isler SET boyut = boyut + ?, durum = CASE WHEN durum = 'alindi' THEN 'calisiyor' ELSE durum END, guncel = ? WHERE id = ?").bind(eklenen, simdi, id));
    await env.DB.batch(yazilar);
    // Boş gönderi makinenin nabzıdır (guncel tazelenir): telefona haber gerekmez, onu yedek yoklama görür.
    return haber(json({ durdur: !!s.durdur || acil, acil }), yazilar.length > 1 || s.durum === 'alindi');
  }

  if (parca[2] === 'bitti') {
    const durum = BITIS_DURUMLARI.includes(g.durum) ? g.durum : 'hata';
    const kod = Number.isInteger(g.kod) ? g.kod : null, sure = Number.isFinite(g.sure) ? Math.round(g.sure) : null;
    await env.DB.prepare('UPDATE terminal_isler SET durum = ?, kod = ?, sure = ?, kesildi = ?, neden = ?, niyet = NULL, imza = NULL, guncel = ? WHERE id = ?')
      .bind(durum, kod, sure, g.kesildi ? 1 : 0, g.neden == null ? null : kodluSakla(String(g.neden).slice(0, 1000), g.nedenKod), simdi, id).run();
    return haber(json({ ok: true }));
  }
  return null;
}

// Acil durdurma ve telefon iptalinde (ortak.js): bekleyenler iptal, çalışanlara durdurma işareti.
// Tablo yoksa sessizce geçer: acil durdurma hiçbir koşulda bu yüzden başarısız olmasın.
export function terminalKuyrukDurdur(env, neden, telefon = null) {
  const simdi = Date.now(), kosul = telefon ? ' AND telefon = ?' : '', ek = telefon ? [telefon] : [];
  return env.DB.batch([
    env.DB.prepare(`UPDATE terminal_isler SET durum = 'hata', neden = ?, niyet = NULL, imza = NULL, guncel = ? WHERE durum = 'bekliyor'${kosul}`).bind(neden, simdi, ...ek),
    env.DB.prepare(`UPDATE terminal_isler SET durdur = 1, guncel = ? WHERE durum IN ('alindi', 'calisiyor')${kosul}`).bind(simdi, ...ek),
  ]).catch(e => console.error('terminal kuyruğu durdurulamadı', e.message));
}

// 5 dakikalık cron: 2 dakikada alınmayan iş düşer (niyeti makinede zaten geçersiz); 1 saattir
// etkinliği olmayan iş çıktısıyla silinir.
export async function terminalTemizle(env) {
  const simdi = Date.now(), sinir = simdi - OMUR;
  await env.DB.batch([
    env.DB.prepare("UPDATE terminal_isler SET durum = 'hata', neden = ?, niyet = NULL, imza = NULL, guncel = ? WHERE durum = 'bekliyor' AND olusma < ?").bind(sunucuNedeni('neden.makine_almadi'), simdi, simdi - BEKLEME),
    env.DB.prepare('DELETE FROM terminal_cikti WHERE is_id IN (SELECT id FROM terminal_isler WHERE guncel < ?)').bind(sinir),
    env.DB.prepare('DELETE FROM terminal_isler WHERE guncel < ?').bind(sinir),
  ]).catch(e => console.error('terminal temizlenemedi', e.message));
}
