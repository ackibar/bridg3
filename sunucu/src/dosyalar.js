// Telefondan dosyalar: makinenin izinli klasörlerinde göz atma, ad ile arama, dosya alma ve gönderme.
//   telefon imzalar → sunucu (/t/dosya-is, yalnız taşır) → servis yoklaması (/cihaz → dosyaIsler) → makine
//   doğrular, yapar → sonuç (/dosya-is/:id/sonuc) ve içerik (R2, ≤100 MB) buradan telefona döner.
// Niyet türleri (imza.js): dosya_liste (liste ya da "ara" ile arama), dosya_al, dosya_yaz. Asıl doğrulama ve
// bütün yol denetimleri makinededir (yerel/dosyalar.js); sunucu bozuk ya da eski isteği kuyruğa almaz.
// Parmak izi (kilidi sunucuda olan telefonda): okuma için son 10 dakikada alınmış olmalı (terminal kalıbı);
// yazma için her seferinde yeni: onay bu telefonun önceki dosya_yaz işinden sonra alınmış olmalı.
// Kullanıcı (çok kullanıcı §3): niyet v2 kullanici taşır (imza.js telefon satırıyla karşılaştırır). Dosyalar makinenin
// başındaki kişinindir: yalnız makinenin yerel kullanıcısı ya da yönetici erişebilir.
// Burada erken reddedilir; asıl denetim makinededir (yerel/dosyalar.js, yerel/yerel-kullanici.js).
// Saklama (goc-029-dosyalar.sql): niyet makine işi alınca silinir; iş ve içeriği en çok 1 saat durur.
// Canlı haber (yayin.js): yeni iş herkese gider (cihaz alanıyla: yalnız hedef makinenin servisi uyanır); işin
// alınması ve sonucu yalnız işi başlatan telefona {kaynak: 'dosya_is', id} olarak gider. Yükleme haber vermez.

import { json, hata, cihazAdi, ayarAl, kaydet, yeniId, GUVENLIK_BASLIKLARI, telefonKim } from './ortak.js';
import { imzaDenetle } from './imza.js';
import { olayli, telefonaYayinla, olay } from './yayin.js';

const OMUR = 3600 * 1000;
const BEKLEME = 2 * 60 * 1000; // makine niyeti en çok 2 dk eski kabul eder
const ONAY_TAZE = 10 * 60 * 1000;
const CEVRIMICI = 5 * 60 * 1000;
const AZAMI_BOYUT = 100 * 1024 * 1024;
const AZAMI_SONUC = 1024 * 1024;
const ID = /^[0-9a-f]{16,32}$/;
const TURLER = ['dosya_liste', 'dosya_al', 'dosya_yaz'];
const BITIS = ['bitti', 'hata'];
export const YAZ_ONAYI = 'klasore-yaz';

const isGetir = (env, id) => env.DB.prepare('SELECT * FROM dosya_isler WHERE id = ?').bind(id).first();
const alAnahtari = id => `dosya-is/al/${id}`;
const yuklemeAnahtari = id => `dosya-is/yukle/${id}`;
function disari(s) {
  let sonuc = null;
  try { sonuc = s.sonuc ? JSON.parse(s.sonuc) : null; } catch {}
  return { id: s.id, tur: s.tur, cihaz: s.cihaz, durum: s.durum, sonuc, neden: s.neden, olusma: s.olusma, guncel: s.guncel };
}

// Köke göre yol: boş olabilir; mutlak yol, "..", "." ve NUL olamaz (makine ayrıca gerçek yolu denetler).
const goreliYolMu = y => typeof y === 'string' && y.length <= 2000 && !y.includes('\0') && !/^([\\/]|[A-Za-z]:)/.test(y)
  && !y.split(/[\\/]/).some(p => p === '..' || p === '.');
const dosyaAdiMi = a => typeof a === 'string' && a.length >= 1 && a.length <= 255 && !/[\\/\0\x01-\x1f]/.test(a) && a !== '.' && a !== '..';

// Niyetin alanları; geçmezse hata kodu (sözlükte hata.*) döner.
export function niyetDenetle(n) {
  const cihaz = cihazAdi(n.cihaz);
  if (!cihaz || n.cihaz !== cihaz) return 'hata.dosya_hedef_cihaz';
  if (n.tur === 'dosya_yaz') {
    if (!['gelen', 'klasor'].includes(n.hedef)) return 'hata.dosya_hedef';
    if (!dosyaAdiMi(n.ad)) return 'hata.dosya_ad';
    if (!Number.isSafeInteger(n.boyut) || n.boyut < 0 || n.boyut > AZAMI_BOYUT) return 'hata.dosya_buyuk';
    if (!/^[0-9a-f]{64}$/.test(String(n.ozet))) return 'hata.dosya_ozet';
    if (!ID.test(String(n.yukleme))) return 'hata.dosya_yukleme';
    if (n.hedef === 'gelen') return n.kok === undefined && n.yol === undefined ? null : 'hata.dosya_gelen_kok';
    // Göz atılan klasöre yazmak ayrıca onaylanır: telefon onay penceresinden sonra imzalar.
    if (n.onay !== YAZ_ONAYI) return 'hata.dosya_klasor_onay';
  }
  if (typeof n.kok !== 'string' || !n.kok.trim() || n.kok.length > 1000) return 'hata.dosya_kok';
  if (!goreliYolMu(n.yol)) return 'hata.dosya_yol';
  if (n.tur === 'dosya_al' && !n.yol) return 'hata.dosya_secilmedi';
  if (n.tur === 'dosya_liste' && n.ara !== undefined && (typeof n.ara !== 'string' || !n.ara.trim() || n.ara.length > 100)) return 'hata.dosya_arama';
  return null;
}

// Parmak izi kilidi sunucuda olan telefon (web): okuma için 10 dakikalık onay; yazma için bu telefonun
// son dosya_yaz işinden sonra alınmış onay (her yazmada yeniden parmak izi). Bridg3 uygulamasında kilit
// telefondadır (sunucuda kilit_id yok): orada ekran her yazmada Android parmak izini sorar.
async function parmakIziDenetle(env, t, yazma) {
  if (!t.kilit_id) return null;
  const gerekli = kod => hata(kod, 403, undefined, { onayGerekli: true });
  if (Date.now() - (t.onay_bas || 0) > ONAY_TAZE) return gerekli('hata.dosya_parmak_okuma');
  if (!yazma) return null;
  const son = await env.DB.prepare("SELECT MAX(olusma) AS z FROM dosya_isler WHERE telefon = ? AND tur = 'dosya_yaz'").bind(t.id).first();
  return son?.z && son.z >= (t.onay_bas || 0) ? gerekli('hata.dosya_parmak_yazma') : null;
}

// --- Telefon uçları (/t/dosya-is..., /t/dosya-yukle). Buraya onaylı, kimliği doğrulanmış telefon gelir. ---
export async function dosyalarTelefon(env, t, istek, y, parca, govde) {
  if (y === 'POST' && parca[0] === 'dosya-yukle' && parca.length === 1) return yukle(env, t, istek);
  if (parca[0] !== 'dosya-is') return null;
  if (y === 'POST' && parca.length === 1) return yeniIs(env, t, await govde());
  const id = parca[1];
  if (!ID.test(String(id || ''))) return hata('hata.dosya_is_kimligi');
  if (y !== 'GET') return null;
  const s = await isGetir(env, id);
  if (!s || s.telefon !== t.id) return hata('hata.dosya_is_yok', 404);
  if (parca.length === 2) return json({ is: disari(s) });
  if (parca[2] === 'icerik' && parca.length === 3) {
    if (s.tur !== 'dosya_al' || s.durum !== 'bitti') return hata('hata.dosya_icerik_hazir_degil', 409);
    const nesne = await env.DOSYA.get(alAnahtari(id));
    if (!nesne) return hata('hata.dosya_icerik_yok', 404);
    // Tür telefonda belirlenir; içerik hiçbir zaman bu kökende belge olarak açılmaz.
    return new Response(nesne.body, { headers: { ...GUVENLIK_BASLIKLARI, 'content-type': 'application/octet-stream', 'content-length': String(nesne.size), 'content-disposition': 'attachment' } });
  }
  return null;
}

// Gönderilecek içerik önce yüklenir (ham gövde); dosya_yaz niyeti bu yüklemenin id'sini ve özetini imzalar.
async function yukle(env, t, istek) {
  if ((await ayarAl(env)).acil) return hata('hata.dosya_acil', 423);
  if (!t.imza_acik) return hata('hata.dosya_imza_gonder', 400);
  const h = await parmakIziDenetle(env, t, true);
  if (h) return h;
  const boyut = Number(istek.headers.get('content-length'));
  if (!Number.isFinite(boyut)) return hata('hata.boyut_gerekli', 411);
  if (boyut > AZAMI_BOYUT) return hata('hata.dosya_buyuk', 413, { mb: 100 });
  const id = yeniId();
  await env.DOSYA.put(yuklemeAnahtari(id), istek.body);
  await env.DB.prepare('INSERT INTO dosya_yuklemeler (id, telefon, boyut, olusma) VALUES (?, ?, ?, ?)').bind(id, t.id, boyut, Date.now()).run();
  return olayli(json({ yukleme: id }), { yok: true });
}

async function yeniIs(env, t, g) {
  if ((await ayarAl(env)).acil) return hata('hata.dosya_acil', 423);
  if (!t.imza_acik) return hata('hata.dosya_imza', 400);
  const tur = g?.imzali?.niyet?.tur;
  if (!TURLER.includes(tur)) return hata('hata.niyet_turu');
  const h = await parmakIziDenetle(env, t, tur === 'dosya_yaz');
  if (h) return h;
  const [imzali, ih] = await imzaDenetle(env, t, g, TURLER);
  if (ih) return ih;
  const n = imzali.niyet;
  const neden = niyetDenetle(n);
  if (neden) return hata(neden, 400, neden === 'hata.dosya_buyuk' ? { mb: 100 } : undefined);
  if (Math.abs(Date.now() - Number(n.zaman)) > BEKLEME) return hata('hata.niyet_eski');
  const c = await env.DB.prepare('SELECT son FROM cihazlar WHERE ad = ?').bind(n.cihaz).first();
  if (!c || Date.now() - c.son > CEVRIMICI) return hata('hata.cevrimdisi', 409, { cihaz: n.cihaz });
  let yukleme = null;
  if (tur === 'dosya_yaz') {
    const yk = await env.DB.prepare('SELECT * FROM dosya_yuklemeler WHERE id = ?').bind(n.yukleme).first();
    if (!yk || yk.telefon !== t.id) return hata('hata.dosya_yukleme_yok', 404);
    if (yk.boyut !== n.boyut) return hata('hata.dosya_yukleme_boyut');
    yukleme = yk.id;
  }
  const simdi = Date.now();
  const r = await env.DB.prepare("INSERT INTO dosya_isler (id, cihaz, telefon, tur, niyet, imza, durum, yukleme, boyut, olusma, guncel) VALUES (?, ?, ?, ?, ?, ?, 'bekliyor', ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING")
    .bind(n.id, n.cihaz, t.id, tur, imzali.ham, imzali.imza, yukleme, tur === 'dosya_yaz' ? n.boyut : null, simdi, simdi).run();
  if (!r.meta.changes) return hata('hata.niyet_kullanildi', 409);
  // Listeleme kayda geçmez (sık ve zararsız); alma ve yazma geçer.
  if (tur !== 'dosya_liste') await kaydet(env, telefonKim(t), tur, { id: n.id, cihaz: n.cihaz, yol: tur === 'dosya_yaz' ? `${n.hedef}:${n.yol ?? ''}/${n.ad}` : n.yol });
  return olayli(json({ id: n.id }), { kaynak: 'dosya_is', id: n.id, cihaz: n.cihaz });
}

// --- Makine tarafı ---

// Yoklamada (/cihaz) makineye teslim: bekleyen işler alınır alınmaz niyetleri silinir. Acil açıkken teslim
// yok, bekleyenler düşer. Tablo yoksa (göç uygulanmadıysa) yoklama bozulmaz.
export async function dosyaTeslim(env, cihaz, acil = false) {
  try {
    const simdi = Date.now();
    if (acil) {
      // Neden makinedeki gibi: Türkçe metin ve kodu (sonuc.nedenKod; telefon kendi dilinde gösterir).
      await env.DB.prepare("UPDATE dosya_isler SET durum = 'hata', neden = 'acil durdurma ile iptal', sonuc = '{\"nedenKod\":\"acil_iptal\"}', niyet = NULL, imza = NULL, guncel = ? WHERE cihaz = ? AND durum = 'bekliyor'").bind(simdi, cihaz).run();
      return { dosyaIsler: [] };
    }
    const alinan = (await env.DB.prepare(`UPDATE dosya_isler SET durum = 'alindi', guncel = ?
      WHERE cihaz = ? AND durum = 'bekliyor' AND olusma > ? RETURNING id, niyet, imza, telefon`).bind(simdi, cihaz, simdi - BEKLEME).all()).results;
    if (alinan.length) await env.DB.prepare(`UPDATE dosya_isler SET niyet = NULL, imza = NULL WHERE id IN (${alinan.map(() => '?').join(', ')})`).bind(...alinan.map(s => s.id)).run();
    // "Alındı" telefona hemen görünsün (yoklama GET'tir, genel yayına girmez).
    await Promise.all(alinan.map(s => telefonaYayinla(env, s.telefon, olay(`/dosya-is/${s.id}`, { kaynak: 'dosya_is', id: s.id }))));
    return { dosyaIsler: alinan.map(s => ({ id: s.id, niyet: s.niyet, imza: s.imza })) };
  } catch (e) {
    console.error('dosya işleri teslim edilemedi', e.message);
    return { dosyaIsler: [] };
  }
}

// /dosya-is/:id/sonuc (JSON), /dosya-is/:id/icerik (PUT: alınan dosya; GET: gönderilecek dosya).
export async function dosyalarMakine(env, istek, y, parca, url, govde) {
  if (parca[0] !== 'dosya-is' || parca.length !== 3) return null;
  const id = parca[1];
  if (!ID.test(String(id || ''))) return hata('iş kimliği geçersiz');
  const s = await isGetir(env, id);
  if (!s) return hata('iş yok', 404);
  const g = y === 'POST' ? await govde() : {};
  if (cihazAdi(y === 'POST' ? g.cihaz : url.searchParams.get('cihaz')) !== s.cihaz) return hata('başka cihazın işi', 403);
  if (s.durum !== 'alindi') return hata(BITIS.includes(s.durum) ? 'iş bitmiş' : 'iş henüz alınmadı', 409);

  if (parca[2] === 'icerik' && y === 'PUT') {
    if (s.tur !== 'dosya_al') return hata('bu işe içerik yüklenmez', 409);
    const boyut = Number(istek.headers.get('content-length'));
    if (!Number.isFinite(boyut)) return hata('content-length gerekli', 411);
    if (boyut > AZAMI_BOYUT) return hata('dosya 100 MB sınırını aşıyor', 413);
    await env.DOSYA.put(alAnahtari(id), istek.body);
    await env.DB.prepare('UPDATE dosya_isler SET boyut = ?, guncel = ? WHERE id = ?').bind(boyut, Date.now(), id).run();
    return olayli(json({ ok: true }), { yok: true }); // haberi ardından gelen sonuç verir
  }
  if (parca[2] === 'icerik' && y === 'GET') {
    if (s.tur !== 'dosya_yaz' || !s.yukleme) return hata('bu işin içeriği yok', 409);
    const nesne = await env.DOSYA.get(yuklemeAnahtari(s.yukleme));
    if (!nesne) return hata('içerik yok ya da süresi doldu', 404);
    return new Response(nesne.body, { headers: { ...GUVENLIK_BASLIKLARI, 'content-type': 'application/octet-stream', 'content-length': String(nesne.size) } });
  }
  if (parca[2] === 'sonuc' && y === 'POST') {
    const durum = g.durum === 'bitti' ? 'bitti' : 'hata';
    let sonuc = g.sonuc == null ? null : JSON.stringify(g.sonuc);
    if (sonuc && sonuc.length > AZAMI_SONUC) return hata('sonuç çok büyük', 413);
    if (durum === 'bitti' && s.tur === 'dosya_al' && !(await env.DOSYA.get(alAnahtari(id)))) return hata('içerik yüklenmedi', 409);
    await env.DB.prepare('UPDATE dosya_isler SET durum = ?, sonuc = ?, neden = ?, guncel = ? WHERE id = ?')
      .bind(durum, sonuc, g.neden == null ? null : String(g.neden).slice(0, 1000), Date.now(), id).run();
    // Gönderilen içerik makineye geçti (ya da reddedildi): sunucuda tutulmaz.
    if (s.tur === 'dosya_yaz' && s.yukleme) {
      await env.DOSYA.delete(yuklemeAnahtari(s.yukleme));
      await env.DB.prepare('DELETE FROM dosya_yuklemeler WHERE id = ?').bind(s.yukleme).run();
    }
    return olayli(json({ ok: true }), { kaynak: 'dosya_is', id, hedef: [`telefon:${s.telefon}`] });
  }
  return null;
}

// 5 dakikalık cron: 2 dakikada alınmayan iş düşer; 1 saattir etkinliği olmayan iş ve içeriği silinir;
// kullanılmamış yüklemeler 1 saat sonra silinir.
export async function dosyaIsTemizle(env) {
  try {
    const simdi = Date.now(), sinir = simdi - OMUR;
    await env.DB.prepare("UPDATE dosya_isler SET durum = 'hata', neden = 'makine almadı', sonuc = '{\"nedenKod\":\"makine_almadi\"}', niyet = NULL, imza = NULL, guncel = ? WHERE durum = 'bekliyor' AND olusma < ?").bind(simdi, simdi - BEKLEME).run();
    const eski = (await env.DB.prepare('SELECT id, tur, yukleme FROM dosya_isler WHERE guncel < ?').bind(sinir).all()).results;
    const yuklemeler = (await env.DB.prepare('SELECT id FROM dosya_yuklemeler WHERE olusma < ?').bind(sinir).all()).results;
    for (const s of eski) if (s.tur === 'dosya_al') await env.DOSYA.delete(alAnahtari(s.id));
    for (const y of yuklemeler) await env.DOSYA.delete(yuklemeAnahtari(y.id));
    await env.DB.batch([
      env.DB.prepare('DELETE FROM dosya_isler WHERE guncel < ?').bind(sinir),
      env.DB.prepare('DELETE FROM dosya_yuklemeler WHERE olusma < ?').bind(sinir),
    ]);
  } catch (e) { console.error('dosya işleri temizlenemedi', e.message); }
}
