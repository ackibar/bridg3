import { istasyonMakine } from './istasyon.js';
import { panoMakine } from './pano.js';
import { kutuphaneYonlendir, makineKutuphaneKullanicisi } from './kutuphane.js';
import { rutinYonlendir } from './rutin.js';
import { yetenekTemizle } from './yetenek.js';
import { yuvaDoldur, hesapKaydet } from './hesap.js';
// Makine tarafı uçları (ortak ANAHTAR ile): Claude hook olayları, izin istekleri,
// telefondan gelen mesajların teslimi, arka plan servisinin komut kuyruğu ve eşleştirme.

import { json, hata, yeniId, kisalt, cihazAdi, oturumId, ayarAl, ayarYaz, kaydet, acilKuyrukBosalt, telefonKuyrugunuTemizle, kodluSakla, kodluGecerli, sunucuNedeni, kullaniciAl, VARSAYILAN_KULLANICI } from './ortak.js';
import { olayli } from './yayin.js';
import { herkeseBildir } from './push.js';
import { acilAcildiBildir } from './kullanici.js';
import { ekIndir } from './ekler.js';
import { erisimMakine, tamKilitOku, tamKilitYaz, tamKilitSil, makineTamKilidi } from './erisim.js';
import { terminalTeslim, terminalMakine } from './terminal.js';
import { dosyaTeslim, dosyalarMakine } from './dosyalar.js';
import { bildirimYaz, bildirimDurumGuncelle, diskBildirimiDenetle, izinOzetHash } from './bildirim.js';
import { kullaniciTuruMu, ISCI_OTURUM_KAYNAKLARI, TUR_OLAYLARI, bildirimKarari } from './bildirim-kural.js';

const OLAY_DURUMU = { yazi: 'calisiyor', basladi: 'bosta', istem: 'calisiyor', arac: 'calisiyor', degisim: 'calisiyor', onay: 'onay', bosta: 'bosta', bitti: 'bitti', hata: 'hata', kapandi: 'kapandi' };
// Bildirimde sade metin: kod blokları "‹kod›" olur, markdown işaretleri silinir.
const sade = m => (m == null ? m : String(m)
  .replace(/```[\s\S]*?(```|$)/g, ' ‹kod› ').replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/`([^`\n]+)`/g, '$1').replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim());
const MODEL_KIMLIGI = /^[\w.\-[\]]{1,64}$/;
const projeAdi = cwd => (cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : '?');

// Oturumun sahip alanı ilk kayıtta belirlenir (süzgeç değil, yalnız kayıt): oturumu açan görevin ya da telefon komutunun
// kullanıcısı, yoksa varsayılan (yerel).
const SAHIP_SQL = `COALESCE(
  (SELECT kullanici FROM gorevler WHERE oturum = ?1 LIMIT 1),
  (SELECT kullanici FROM komutlar WHERE oturum = ?1 AND kullanici IS NOT NULL ORDER BY olusma DESC LIMIT 1),
  (SELECT CASE WHEN COUNT(DISTINCT COALESCE(kullanici, 'yerel')) = 1 THEN MAX(COALESCE(kullanici, 'yerel')) END FROM komutlar
    WHERE ?3 = 'telefon' AND cihaz = ?2 AND oturum IS NULL AND tur IN ('yeni', 'kopya', 'surdur') AND durum IN ('alindi', 'calisiyor') AND guncel > ?4),
  'yerel')`;

async function oturumYaz(env, o) {
  // Eş zamansız hook'lar geç gelebilir: durum yalnız daha yeni bir olayla değişir.
  await env.DB.prepare(`INSERT INTO oturumlar (id, cihaz, cwd, baslik, durum, son_mesaj, kaynak, olusma, guncel, hesap, kullanici)
    VALUES (?1, ?2, ?5, ?6, ?7, ?8, COALESCE((SELECT kaynak FROM gorevler WHERE oturum = ?1 LIMIT 1), ?3), ?9, ?9, (SELECT hesap FROM cihazlar WHERE ad = ?2), ${SAHIP_SQL})
    ON CONFLICT(id) DO UPDATE SET
      cihaz = excluded.cihaz,
      hesap = COALESCE(oturumlar.hesap, excluded.hesap),
      kullanici = COALESCE(oturumlar.kullanici, excluded.kullanici),
      cwd = COALESCE(excluded.cwd, oturumlar.cwd),
      baslik = COALESCE(oturumlar.baslik, excluded.baslik),
      son_mesaj = COALESCE(excluded.son_mesaj, oturumlar.son_mesaj),
      kaynak = COALESCE(oturumlar.kaynak, excluded.kaynak),
      durum = CASE WHEN excluded.guncel >= oturumlar.guncel THEN excluded.durum ELSE oturumlar.durum END,
      guncel = MAX(excluded.guncel, oturumlar.guncel)`)
    .bind(o.id, o.cihaz, o.kaynak, Date.now() - 10 * 60 * 1000, o.cwd, o.baslik, o.durum, o.son_mesaj, o.zaman).run();
}

// Görev ya da telefon komutu oturumunu bildirince oturum o kişiye bağlanır (ilk olaydan önce de, sonra da).
export function oturumSahipYaz(env, oturum, kullanici) {
  return env.DB.prepare('UPDATE oturumlar SET kullanici = ? WHERE id = ? AND kullanici IS NOT ?').bind(kullanici, oturum, kullanici).run();
}

// Oturum adı (VS Code'dakiyle aynı): /rename ile verilen ('ozel') her zaman geçerli; Claude'un
// verdiği ('ai') yalnız elle verilmiş bir ad yoksa.
// Satır ilk kez burada açılıyorsa sahibi de yazılır (SAHIP_SQL; boş kalsa Orhan'ın sayılırdı); var olanın sahibine dokunulmaz.
export function adYaz(env, id, cihaz, ad, tur) {
  return env.DB.prepare(`INSERT INTO oturumlar (id, cihaz, baslik, baslik_tur, durum, olusma, guncel, kullanici) VALUES (?1, ?2, ?5, ?6, 'bosta', ?7, ?7, ${SAHIP_SQL})
    ON CONFLICT(id) DO UPDATE SET baslik = excluded.baslik, baslik_tur = excluded.baslik_tur
    WHERE excluded.baslik_tur = 'ozel' OR IFNULL(oturumlar.baslik_tur, '') != 'ozel'`)
    .bind(id, cihaz, null, Date.now() - 10 * 60 * 1000, kisalt(ad, 120), tur === 'ozel' ? 'ozel' : 'ai', Date.now()).run();
}

// Oturumun modeli (Mac servisi oturum dökümündeki message.model'den bildirir, bkz. yerel/izleyici.js satirModeli).
// Ham kimlik saklanır ("claude-opus-5-5"); telefon kısa adı (Opus, Sonnet, Haiku…) kendisi çıkarır.
export const oturumModeli = m => (typeof m === 'string' && MODEL_KIMLIGI.test(m) ? m : null);
function modelYaz(env, id, cihaz, model) {
  return env.DB.prepare(`INSERT INTO oturumlar (id, cihaz, model, durum, olusma, guncel, kullanici) VALUES (?1, ?2, ?5, 'bosta', ?6, ?6, ${SAHIP_SQL})
    ON CONFLICT(id) DO UPDATE SET model = excluded.model WHERE oturumlar.cihaz = excluded.cihaz`)
    .bind(id, cihaz, null, Date.now() - 10 * 60 * 1000, model, Date.now()).run();
}

const olayEkle = (env, oturum, tur, metin, zaman = Date.now()) =>
  env.DB.prepare('INSERT INTO olaylar (oturum, tur, metin, zaman) VALUES (?, ?, ?, ?)').bind(oturum, tur, kisalt(metin, 8000), zaman).run();

// Bekleyen telefon mesajlarını alır ve teslim edildi işaretler. Ara teslimde (tur ortası) 'birak'
// bayrağına dokunulmaz: o, tur sonundaki bekleyişe aittir.
async function mesajlariAl(env, oturum, { ara = false } = {}) {
  const { acil } = await ayarAl(env);
  if (acil) return { mesajlar: [], birak: false };
  const simdi = Date.now();
  const { results } = await env.DB.prepare(
    "UPDATE mesajlar SET durum = 'iletildi', guncel = ? WHERE oturum = ? AND durum = 'bekliyor' RETURNING id, metin, ekler, olusma, telefon, niyet, imza"
  ).bind(simdi, oturum).all();
  const o = ara ? null : await env.DB.prepare('SELECT birak FROM oturumlar WHERE id = ?').bind(oturum).first();
  if (o?.birak) await env.DB.prepare('UPDATE oturumlar SET birak = 0 WHERE id = ?').bind(oturum).run();
  const mesajlar = results.sort((a, b) => a.olusma - b.olusma).map(m => ({ id: m.id, metin: m.metin, ekler: m.ekler ? JSON.parse(m.ekler) : [], telefon: m.telefon, niyet: m.niyet, imza: m.imza }));
  if (mesajlar.length) {
    await env.DB.prepare("UPDATE oturumlar SET durum = 'calisiyor', guncel = ? WHERE id = ?").bind(simdi, oturum).run();
  }
  return { mesajlar, birak: !!o?.birak };
}

// Ara teslim için yalnız sayı: mesaj tüketilmez (async kanca yanıtı tur ortasında Claude'a ulaşmaz).
async function bekleyenSayisi(env, oturum) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM mesajlar WHERE oturum = ? AND durum = 'bekliyor'").bind(oturum).first();
  return Number(r?.n) || 0;
}

// Telefondan "masaüstünde" verilen komut, masaüstünde (Bridg3) gönderilen istemle o oturuma bağlanır:
// telefondaki "Oturumu aç" doğru yazışmayı açar, oturum telefondan başlatılmış sayılır.
async function masaustuKomutuBagla(env, cihaz, oturum, cwd, istem) {
  const { results } = await env.DB.prepare(
    "SELECT id, oturum, metin FROM komutlar WHERE cihaz = ? AND yer IN ('masaustu', 'vscode') AND durum IN ('alindi', 'calisiyor') AND guncel > ?"
  ).bind(cihaz, Date.now() - 15 * 60 * 1000).all();
  const k = results.find(r => r.oturum ? r.oturum === oturum : (r.metin || '').trim().slice(0, 40) && istem.trim().startsWith((r.metin || '').trim().slice(0, 40)));
  if (!k) return;
  await env.DB.batch([
    env.DB.prepare("UPDATE komutlar SET oturum = ?, durum = 'bitti', sonuc = ?, guncel = ? WHERE id = ?").bind(oturum, sunucuNedeni('neden.masaustu_calisiyor'), Date.now(), k.id),
    env.DB.prepare("UPDATE oturumlar SET kaynak = 'telefon', kullanici = COALESCE((SELECT kullanici FROM komutlar WHERE id = ?), kullanici) WHERE id = ?").bind(k.id, oturum),
  ]);
}

async function olay(env, govde, ctx) {
  const cihaz = cihazAdi(govde.cihaz), id = oturumId(govde.oturum);
  if (!cihaz || !id) return hata('cihaz/oturum geçersiz');
  const tur = String(govde.olay || '');
  if (tur === 'ad' && govde.metin) { await adYaz(env, id, cihaz, String(govde.metin), govde.adTur); return olayli(json({ ok: true, mesajlar: [] }), { kaynak: 'oturum', id, cihaz }); }
  if (tur === 'model') {
    const model = oturumModeli(govde.metin);
    if (!model) return hata('model geçersiz');
    await modelYaz(env, id, cihaz, model);
    return json({ ok: true, mesajlar: [] });
  }
  if (!(tur in OLAY_DURUMU)) return hata('olay geçersiz');
  const zaman = Math.min(Number(govde.zaman) || Date.now(), Date.now());
  const metin = kisalt(govde.metin, 8000);
  const durum = tur === 'bitti' && govde.bekleyecek ? 'yanit' : OLAY_DURUMU[tur];
  await oturumYaz(env, {
    id, cihaz, zaman, durum,
    cwd: kisalt(govde.cwd, 500),
    baslik: kisalt(govde.baslik, 120),
    son_mesaj: ['bitti', 'hata', 'yazi'].includes(tur) && metin ? metin : null,
    kaynak: kisalt(govde.kaynak, 32),
  });
  // Turun son ara mesajı (transcript izleyicisinden) ile Stop'taki son mesaj aynıdır: ikinci kez yazılmaz.
  const onceki = tur === 'bitti' && metin
    ? await env.DB.prepare("SELECT id FROM olaylar WHERE oturum = ? AND tur = 'yazi' AND metin = ? AND zaman > ? ORDER BY id DESC LIMIT 1").bind(id, metin, zaman - 10 * 60 * 1000).first()
    : null;
  // Tersi: izleyicinin ara mesajı Stop'tan sonra gelirse zaten "bitti" olarak yazılmıştır.
  const sonra = tur === 'yazi' && metin
    ? await env.DB.prepare("SELECT id FROM olaylar WHERE oturum = ? AND tur = 'bitti' AND metin = ? AND zaman > ? LIMIT 1").bind(id, metin, zaman - 10 * 60 * 1000).first()
    : null;
  if (sonra) return json({ ok: true, mesajlar: [] });
  // Turu kim açtı (bildirim-kural.js kullaniciTuruMu): son 'bitti'den sonraki istem/telefon olayları. Bu turun 'bitti'si
  // (ve izleyicinin 'yazi'dan çevrilen satırı) yazılmadan önce okunur.
  const tetikler = TUR_OLAYLARI.has(tur)
    ? (await env.DB.prepare(`SELECT tur, metin FROM olaylar WHERE oturum = ?1 AND tur IN ('istem', 'telefon')
        AND id > IFNULL((SELECT MAX(id) FROM olaylar WHERE oturum = ?1 AND tur = 'bitti'), 0) ORDER BY id DESC LIMIT 20`).bind(id).all()).results || []
    : null;
  if (onceki) await env.DB.prepare("UPDATE olaylar SET tur = 'bitti' WHERE id = ?").bind(onceki.id).run();
  else if (tur !== 'bitti' || metin) await olayEkle(env, id, tur, metin, zaman);
  if (tur === 'istem') await masaustuKomutuBagla(env, cihaz, id, kisalt(govde.cwd, 500), metin || '');

  // Araç adımında (async kanca) mesaj tüketilmez, yalnız bekleyen sayısı döner: kanca işaret bırakır,
  // senkron kanca mesajı GET /mesaj?ara_teslim=1 ile alır. Eski kancanın 'ara_teslim' bayrağı yok
  // sayılır (async kancaya verilen mesaj tur ortasında Claude'a ulaşmıyordu); mesaj tur sonunda verilir.
  const sonuc = tur === 'bitti' ? await mesajlariAl(env, id) : { mesajlar: [] };
  if (tur === 'arac' || tur === 'degisim') sonuc.bekleyen = await bekleyenSayisi(env, id);
  if (['yazi', 'bitti', 'hata', 'basladi', 'kapandi'].includes(tur) && !sonuc.mesajlar.length && (tur !== 'bitti' || metin || govde.bekleyecek)) {
    const o = await env.DB.prepare("SELECT cwd, baslik, kullanici, kaynak, (SELECT kaynak FROM gorevler WHERE oturum = ?1 LIMIT 1) AS gorev_kaynagi FROM oturumlar WHERE id = ?1").bind(id).first();
    const bildirimTuru = tur === 'bitti' && govde.bekleyecek ? 'yanit' : tur;
    // Oturum olayları yalnız oturum sahibinin telefonlarına. Başlıktaki simge ve metni yoksa varsayılan gövde, olay türüne göre (sözlük push.oturum.*).
    // isci: görevi yürüten oturum (görev nabzı bağlamıştır); "Yalnız önemli"de olayları gitmez, görevin kendi bildirimi gider.
    const icerik = sade(metin);
    const sahip = o?.kullanici || VARSAYILAN_KULLANICI;
    const baslikObj = { k: `push.oturum.baslik_${bildirimTuru}`, d: { proje: projeAdi(o?.cwd), ad: o?.baslik || cihaz } };
    const govdeObj = icerik ? kisalt(icerik, 300) : { k: `push.oturum.govde_${bildirimTuru}` };
    if (tur === 'hata') {
      await bildirimYaz(env, { id: `olay:${id}:${zaman}`, kullanici: sahip, cihaz, tur: 'hata', durum: 'hata', oturum: id, baslik: baslikObj, govde: govdeObj, zaman });
    } else if (tur === 'bitti' && (!o?.gorev_kaynagi || govde.bekleyecek)) {
      await bildirimYaz(env, { id: `oturum:${id}`, kullanici: sahip, cihaz, tur: 'oturum', durum: bildirimTuru, oturum: id, baslik: baslikObj, govde: govdeObj, zaman });
    }
    // Kullanıcı kuralı (bildirim-kural.js): işçi/görev/havuz/rutin oturumunun ve kullanıcının açmadığı turun (alt ajan bitişi,
    // çapraz oturum iletisi, kanca geri bildirimi) tur sonu ve ara mesajı telefona/saate hiç gitmez. Hata her durumda gider.
    const isci = !!(o?.gorev_kaynagi && o.gorev_kaynagi !== 'devir') || ISCI_OTURUM_KAYNAKLARI.has(o?.kaynak);
    const kullaniciTuru = !isci && !!(tetikler && kullaniciTuruMu(tetikler));
    const karar = bildirimKarari({ tur: bildirimTuru, isci, kullaniciTuru, acil: tur === 'hata' }, 'onemli');
    if (karar === 'yok') {
      const neden = isci ? 'kural: isci_oturumu' : (!kullaniciTuru ? 'kural: kullanici_turu_degil' : `kural: yasakli_tur (${bildirimTuru})`);
      return olayli(json({ ok: true, mesajlar: sonuc.mesajlar, bildirim: { gonderildi: false, karar: 'yok', neden }, ...(sonuc.bekleyen != null ? { bekleyen: sonuc.bekleyen } : {}) }), { kaynak: 'oturum', id, cihaz });
    }
    ctx.waitUntil(herkeseBildir(env, {
      tur: bildirimTuru, oturum: id, cihaz, etiket: `oturum-${id}`, ...(isci ? { isci: true } : {}),
      baslik: baslikObj,
      govde: govdeObj,
    }));
    return olayli(json({ ok: true, mesajlar: sonuc.mesajlar, bildirim: { gonderildi: true, karar, neden: `kural: ${bildirimTuru}` }, ...(sonuc.bekleyen != null ? { bekleyen: sonuc.bekleyen } : {}) }), { kaynak: 'oturum', id, cihaz });
  }
  return olayli(json({ ok: true, mesajlar: sonuc.mesajlar, ...(sonuc.bekleyen != null ? { bekleyen: sonuc.bekleyen } : {}) }), { kaynak: 'oturum', id, cihaz });
}

// Mac servisi Claude'un geçmiş oturumlarını (transcript dosyalarından) toplu bildirir; zaten
// bilinen oturumlara dokunulmaz.
async function gecmisOturumlar(env, govde) {
  const cihaz = cihazAdi(govde.cihaz);
  if (!cihaz || !Array.isArray(govde.oturumlar)) return hata('geçersiz');
  // Bilinen oturumlara dokunulmaz; yalnız adı (VS Code'daki ad) güncellenir. Yeni satırın sahibi SAHIP_SQL'den (geçmiş
  // oturum görevin ya da komutun değilse yuvanın yerel kullanıcısının; boş kalsa Orhan'ın sayılırdı).
  const satirlar = govde.oturumlar.slice(0, 100).filter(o => oturumId(o.id)).map(o => env.DB.prepare(
    `INSERT INTO oturumlar (id, cihaz, cwd, baslik, baslik_tur, durum, son_mesaj, kaynak, olusma, guncel, kullanici)
     VALUES (?1, ?2, ?5, ?6, ?7, 'kapandi', ?8, ?3, ?9, ?10, ${SAHIP_SQL}) ON CONFLICT(id) DO UPDATE SET baslik = excluded.baslik, baslik_tur = excluded.baslik_tur
     WHERE oturumlar.cihaz = excluded.cihaz AND excluded.baslik_tur IS NOT NULL AND (excluded.baslik_tur = 'ozel' OR IFNULL(oturumlar.baslik_tur, '') != 'ozel')`
  ).bind(o.id, cihaz, 'gecmis', Date.now() - 10 * 60 * 1000, kisalt(o.cwd, 500), kisalt(o.baslik, 120), ['ozel', 'ai'].includes(o.baslik_tur) ? o.baslik_tur : null, kisalt(o.son_mesaj, 8000), Number(o.olusma) || Date.now(), Number(o.guncel) || Date.now()));
  const n = satirlar.length;
  // Model ayrıca: bilinen oturumda da güncellenir (yalnız değiştiyse).
  for (const o of govde.oturumlar.slice(0, 100)) {
    const model = oturumId(o.id) && oturumModeli(o.model);
    if (model) satirlar.push(env.DB.prepare('UPDATE oturumlar SET model = ? WHERE id = ? AND cihaz = ? AND model IS NOT ?').bind(model, o.id, cihaz, model));
  }
  // Bağlam ölçümü (token, renk, önbellek bitişi; masaüstü baglam-izle.js): yalnız bilinen oturumda ve aynı makinenin yuvasından.
  const baglamSirasi = [];
  for (const b of Array.isArray(govde.baglam) ? govde.baglam.slice(0, 100) : []) {
    const k = baglamAlanlari(b);
    if (k) { satirlar.push(baglamYaz(env, cihaz, b.id, k)); baglamSirasi.push(satirlar.length - 1); }
  }
  const sonuclar = satirlar.length ? await env.DB.batch(satirlar) : [];
  // Canlı haber: yalnız bağlam satırı gerçekten değiştiyse (telefon çipi hemen yeniler); yalnız bağlam gelip hiçbiri
  // değişmediyse haber hiç gitmez. Oturum listesi de geldiyse genel yayın davranışı (olayli yok) aynen sürer.
  const degisti = baglamSirasi.some(i => Number(sonuclar[i]?.meta?.changes) > 0);
  if (!n && Array.isArray(govde.baglam) && govde.baglam.length) return olayli(json({ ok: true, n }), degisti ? { kaynak: 'baglam', cihaz } : { yok: true });
  return json({ ok: true, n });
}

export const BAGLAM_RENKLERI = ['koyu-yesil', 'acik-yesil', 'sari', 'turuncu', 'kirmizi'];
// Geçersiz kayıt null; önbellek: bitti ise 0, değilse şimdi + kalanDk (mutlak zaman; telefon kalanı kendi saatinden bulur).
export function baglamAlanlari(b, simdi = Date.now()) {
  if (!b || !oturumId(b.id) || !BAGLAM_RENKLERI.includes(b.renk)) return null;
  const token = Math.round(Number(b.token));
  if (!Number.isFinite(token) || token < 0 || token > 100000000) return null;
  const dk = Math.min(Math.max(Math.round(Number(b.kalanDk)) || 0, 0), 1440);
  return { token, renk: b.renk, bitis: b.onbellek === 'bitti' ? 0 : simdi + dk * 60000, zaman: simdi };
}
// Önbellek bitişi her gönderimde şimdi + kalanDk ile yeniden hesaplanır (dakika yuvarlaması); bu pay içindeki fark değişiklik sayılmaz.
const BITIS_PAYI = 90000;
function baglamYaz(env, cihaz, id, k) {
  return env.DB.prepare(`UPDATE oturumlar SET baglam_token = ?3, baglam_renk = ?4, baglam_bitis = ?5, baglam_zaman = ?6
    WHERE id = ?1 AND (cihaz = ?2 OR cihaz IN (SELECT ad FROM cihazlar WHERE makine IS NOT NULL AND makine = (SELECT makine FROM cihazlar WHERE ad = ?2)))
    AND (baglam_token IS NOT ?3 OR baglam_renk IS NOT ?4 OR ABS(IFNULL(baglam_bitis, -1) - ?5) > ${BITIS_PAYI})`)
    .bind(id, cihaz, k.token, k.renk, k.bitis, k.zaman);
}

// Geçmiş bir oturumun yazışması (telefon açınca istenir): canlı kayıtlardan eski olanlar eklenir.
async function gecmisOlaylar(env, govde) {
  const id = oturumId(govde.oturum);
  if (!id || !Array.isArray(govde.olaylar)) return hata('geçersiz');
  const ilk = await env.DB.prepare('SELECT MIN(zaman) AS z FROM olaylar WHERE oturum = ?').bind(id).first();
  const sinir = ilk?.z || Infinity;
  const satirlar = govde.olaylar.slice(-400)
    .filter(o => ['istem', 'yazi', 'arac'].includes(o.tur) && Number(o.zaman) < sinir)
    .map(o => env.DB.prepare('INSERT INTO olaylar (oturum, tur, metin, zaman) VALUES (?, ?, ?, ?)').bind(id, o.tur, kisalt(o.metin, 8000), Number(o.zaman)));
  for (let i = 0; i < satirlar.length; i += 50) await env.DB.batch(satirlar.slice(i, i + 50));
  return olayli(json({ ok: true, n: satirlar.length }), { kaynak: 'oturum', id });
}

// Görev başlatma onayının izin kaydındaki araç adı (yerel/gorev-onay.js ARAC ile aynı).
const GOREV_ONAY = 'GorevOnay'; // govde.gonderen: görevi gönderen yuva (yalnız bildirim başlığı; sunucu makine isteklerinde kimden'i kendi cihazına çevirir)

async function izinIste(env, govde, ctx) {
  const cihaz = cihazAdi(govde.cihaz), oturum = oturumId(govde.oturum);
  if (!cihaz || !oturum) return hata('cihaz/oturum geçersiz');
  if ((await ayarAl(env)).acil) return hata('acil durdurma açık', 423);
  const id = yeniId(), simdi = Date.now();
  const arac = kisalt(govde.arac, 100) || '?';
  const sahibi = VARSAYILAN_KULLANICI;
  // Özet kesilmeden saklanır: telefon onayı bu metnin özetine bağlanır, Mac aynısını hesaplar.
  const ozet = kisalt(govde.ozet, arac === 'ExitPlanMode' ? 21000 : 4000);
  // Claude'un seçenekli sorusu (AskUserQuestion): sorular telefonda düğme olarak gösterilir.
  const veri = Array.isArray(govde.sorular) ? kisalt(JSON.stringify(govde.sorular.slice(0, 4)), 20000) : null;
  await env.DB.prepare('INSERT INTO izinler (id, oturum, cihaz, arac, ozet, durum, olusma, guncel, veri, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, oturum, cihaz, arac, ozet, 'bekliyor', simdi, simdi, veri, sahibi).run();
  // Görev başlatma onayı (arac GorevOnay, yerel/gorev-onay.js): gerçek bir oturum yoktur; telefonun bekleyen onaylar listesine
  // düşer ama oturum listesinde sahte oturum belirmez. Kart ve karar yolu araç izniyle aynıdır (izinKarar).
  const gorevOnay = arac === GOREV_ONAY;
  const isciOturumu = !gorevOnay && !!(await env.DB.prepare('SELECT 1 FROM gorevler WHERE oturum = ? LIMIT 1').bind(oturum).first());
  if (!gorevOnay) {
    await oturumYaz(env, { id: oturum, cihaz, zaman: simdi, durum: 'onay', cwd: kisalt(govde.cwd, 500), baslik: null, son_mesaj: null, kaynak: null });
    await olayEkle(env, oturum, 'izin', `${arac}: ${ozet || ''}`, simdi);
  }
  const o = gorevOnay ? null : await env.DB.prepare('SELECT cwd, baslik FROM oturumlar WHERE id = ?').bind(oturum).first();
  // Bildirimde komutun tamamı görünmüyorsa (çok satır ya da uzun) onay düğmesi konmaz; uygulamada okunur.
  const satirlar = (ozet || arac).trim().split('\n');
  const tam = !gorevOnay && !veri && arac !== 'ExitPlanMode' && satirlar.length === 1 && satirlar[0].length <= 200;
  const gorevBaslik = gorevOnay ? { k: 'push.izin.baslik_gorev', d: { kimden: kisalt(govde.gonderen, 40) || '?', kime: cihaz } } : null;
  const baslikObj = gorevBaslik || { k: veri ? 'push.izin.baslik_soru' : arac === 'ExitPlanMode' ? 'push.izin.baslik_plan' : 'push.izin.baslik_arac', d: { proje: projeAdi(o?.cwd), arac } };
  const govdeObj = !veri && satirlar.length > 1 ? { k: 'push.izin.govde_cok_satir', d: { ozet: kisalt(satirlar[0], 200), n: satirlar.length - 1 } }
    : kisalt(veri ? govde.sorular[0]?.question || ozet : satirlar[0], 200);
  const gorevId = gorevOnay && oturum.startsWith('gorev-') ? oturum.slice(6) : null;
  const ozetHash = await izinOzetHash(ozet);
  await bildirimYaz(env, {
    id: gorevId ? `gorev-onay:${gorevId}` : `izin:${id}`,
    kullanici: sahibi,
    cihaz,
    tur: 'onay',
    durum: 'bekliyor',
    oturum: gorevOnay ? null : oturum,
    gorevId,
    izinId: id,
    ozetHash,
    baslik: baslikObj,
    govde: ozet || govdeObj,
    zaman: simdi,
  });
  ctx.waitUntil(herkeseBildir(env, {
    tur: 'izin', id, oturum, cihaz, ...(isciOturumu ? { isci: true } : {}), etiket: `izin-${id}`, acil: true, soru: !!veri, plan: arac === 'ExitPlanMode', tam,
    baslik: baslikObj,
    govde: govdeObj,
  }));
  return json({ id });
}

async function izinOku(env, id) {
  const i = await env.DB.prepare('SELECT durum, mesaj, yanit, niyet, imza FROM izinler WHERE id = ?').bind(id).first();
  return i ? json(i) : hata('izin yok', 404);
}

async function izinVazgec(env, id, ctx) {
  const r = await env.DB.prepare("UPDATE izinler SET durum = 'gecti', guncel = ? WHERE id = ? AND durum = 'bekliyor' RETURNING oturum, cihaz").bind(Date.now(), id).all();
  const i = r.results?.[0];
  await bildirimDurumGuncelle(env, { izinId: id }, { durum: 'gecti', okundu: 1 });
  if (i) ctx.waitUntil(herkeseBildir(env, { tur: 'kapat', etiket: `izin-${id}` }));
  return json({ ok: true });
}

const TAILSCALE_IP = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;

// Servis açılışta ve saatte bir makinenin yeteneklerini bildirir (yerel/yetenek.js); cihaz satırı
// /cihaz yoklamasıyla zaten vardır. Yalnız bilinen alanlar, kısaltılarak saklanır.
async function yetenekYaz(env, govde) {
  const cihaz = cihazAdi(govde.cihaz);
  if (!cihaz) return hata('cihaz adı geçersiz');
  const y = yetenekTemizle(govde.yetenek);
  if (!y) return hata('yetenek geçersiz');
  const r = await env.DB.prepare('UPDATE cihazlar SET yetenek = ? WHERE ad = ?').bind(JSON.stringify(y), cihaz).run();
  if (!r.meta?.changes) return hata('cihaz yok', 404);
  if (y.disk) await diskBildirimiDenetle(env, cihaz, y.disk);
  return json({ ok: true });
}

// Arka plan servisi her yoklamada çağırır: nabız + ayarlar + bekleyen komutlar.
async function cihazDurum(env, url) {
  const cihaz = cihazAdi(url.searchParams.get('cihaz'));
  if (!cihaz) return hata('cihaz adı geçersiz');
  const simdi = Date.now();
  // tailscale: servisin doğrudan aktarım dinleyicisinin adresi (yalnız 100.64.0.0/10; yoksa silinir).
  const ts = url.searchParams.get('tailscale') || '';
  await env.DB.prepare(
    'INSERT INTO cihazlar (ad, platform, son, bosta, tailscale) VALUES (?, ?, ?, ?, ?) ON CONFLICT(ad) DO UPDATE SET son = excluded.son, bosta = excluded.bosta, tailscale = excluded.tailscale'
  ).bind(cihaz, kisalt(url.searchParams.get('platform'), 32) || '', simdi, Number(url.searchParams.get('bosta')) || 0, TAILSCALE_IP.test(ts) ? ts : null).run();
  // Hesap odaklı model: yuvanın makinesi (servisin bildirdiği bilgisayar adından) ve Gemini CLI / Codex ise hesabı (Gemini / Codex).
  await yuvaDoldur(env, cihaz, { bilgisayar: url.searchParams.get('makine'), tur: url.searchParams.get('tur') });
  const ayar = await ayarAl(env);
  // Acil durdurma açıkken yalnız koruyucu "cihaz_at" komutu teslim edilir; tam kilit isteği de (imzalı,
  // Mac doğrular) yanıta eklenir. Çalışan terminal komutları durdurulur, yeni terminal işi teslim edilmez.
  if (ayar.acil) {
    const { results } = await env.DB.prepare(
      "UPDATE komutlar SET durum = 'alindi', guncel = ? WHERE cihaz = ? AND durum = 'bekliyor' AND tur = 'cihaz_at' RETURNING *"
    ).bind(simdi, cihaz).all();
    const tk = await tamKilitOku(env);
    return json({ simdi, ...ayar, komutlar: results, ...(await terminalTeslim(env, cihaz, true)), ...(await dosyaTeslim(env, cihaz, true)), ...(tk && { tamKilitIstek: { kaynak: tk.kaynak, niyet: tk.niyet, imza: tk.imza } }) });
  }
  const { results } = await env.DB.prepare(
    "UPDATE komutlar SET durum = 'alindi', guncel = ? WHERE cihaz = ? AND durum = 'bekliyor' RETURNING *"
  ).bind(simdi, cihaz).all();
  return json({ simdi, ...ayar, komutlar: results.sort((a, b) => a.olusma - b.olusma), ...(await terminalTeslim(env, cihaz)), ...(await dosyaTeslim(env, cihaz)) });
}

async function komutGuncelle(env, id, govde, ctx) {
  const k = await env.DB.prepare('SELECT * FROM komutlar WHERE id = ?').bind(id).first();
  if (!k) return hata('komut yok', 404);
  if (cihazAdi(govde.cihaz) !== k.cihaz) return hata('başka cihazın komutu', 403);
  const durum = ['calisiyor', 'bitti', 'hata'].includes(govde.durum) ? govde.durum : null;
  if (!durum) return hata('durum geçersiz');
  await env.DB.prepare('UPDATE komutlar SET durum = ?, oturum = COALESCE(?, oturum), sonuc = COALESCE(?, sonuc), guncel = ? WHERE id = ?')
    .bind(durum, oturumId(govde.oturum), govde.sonuc == null ? null : kodluSakla(kisalt(govde.sonuc, 4000), govde.sonucKod), Date.now(), id).run();
  const sahibi = k.kullanici || VARSAYILAN_KULLANICI;
  if (oturumId(govde.oturum) && ['yeni', 'kopya', 'surdur'].includes(k.tur)) await oturumSahipYaz(env, oturumId(govde.oturum), sahibi);
  if (durum === 'hata') {
    const baslikObj = { k: 'push.komut.baslik_hata', d: { cihaz: k.cihaz } };
    const govdeObj = kodluGecerli(govde.sonucKod) ? govde.sonucKod : kisalt(govde.sonuc || '', 300);
    await bildirimYaz(env, { id: `komut:${id}`, kullanici: k.kullanici || 'yerel', cihaz: k.cihaz, tur: 'hata', durum: 'hata', oturum: oturumId(govde.oturum) || k.oturum || null, baslik: baslikObj, govde: govdeObj });
    ctx.waitUntil(herkeseBildir(env, { tur: 'komut', id, cihaz: k.cihaz, etiket: `komut-${id}`, baslik: baslikObj, govde: govdeObj }));
  }
  return json({ ok: true });
}

const KOD_HARFLERI = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Telefon eşleştirme kodu (tek kullanıcı: kod her zaman varsayılan kullanıcı için).
async function eslestirmeOlustur(env, govde) {
  const cihaz = cihazAdi(govde.cihaz) || '?';
  const kullanici = VARSAYILAN_KULLANICI;
  // Eşit dağılım için 248 ve üstü baytlar atılır (248 = 31 × 8).
  let kod = '';
  while (kod.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && kod.length < 8) kod += KOD_HARFLERI[b % KOD_HARFLERI.length];
  const bitis = Date.now() + 10 * 60 * 1000;
  // Türü başına tek geçerli kod olur: Bridg3 masaüstünün kaydı (tur 'masaustu', göç 030) bekleyen telefon kodunu silmez,
  // yeni telefon kodu da masaüstününkini. Kod yalnız kendi türüyle kullanılır (telefon.js eslestir).
  const masaustu = govde.tur === 'masaustu';
  if (masaustu) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM eslestirmeler WHERE tur = 'masaustu'"),
      env.DB.prepare("INSERT INTO eslestirmeler (kod, cihaz, bitis, kullanici, tur) VALUES (?, ?, ?, ?, 'masaustu')").bind(kod, cihaz, bitis, kullanici),
    ]);
  } else {
    // Göç 030 uygulanmadıysa (tur sütunu yok) eski davranış: tek kod.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM eslestirmeler WHERE tur = 'telefon'"),
      env.DB.prepare('INSERT INTO eslestirmeler (kod, cihaz, bitis, kullanici) VALUES (?, ?, ?, ?)').bind(kod, cihaz, bitis, kullanici),
    ]).catch(() => env.DB.batch([
      env.DB.prepare('DELETE FROM eslestirmeler'),
      env.DB.prepare('INSERT INTO eslestirmeler (kod, cihaz, bitis, kullanici) VALUES (?, ?, ?, ?)').bind(kod, cihaz, bitis, kullanici),
    ]));
  }
  await kaydet(env, cihaz, 'eslestirme_kodu', kullanici === 'yerel' && !masaustu ? null : { kullanici, ...(masaustu ? { tur: 'masaustu' } : {}) });
  return json({ kod, bitis, kullanici });
}

// tur: 'telefon' | 'masaustu' (göç 030); göç uygulanmadıysa sütunsuz okunur.
async function telefonlar(env) {
  const sorgu = ek => env.DB.prepare(`SELECT id, ad, olusma, son, iptal, onayli, imza_acik, COALESCE(kullanici, 'yerel') AS kullanici${ek} FROM telefonlar ORDER BY olusma`).all();
  const { results } = await sorgu(', tur').catch(() => sorgu(''));
  return json(results);
}

async function telefonIptal(env, id, govde, ctx) {
  // Önce haber: iptal edilen telefon da dahil herkes görür (anahtar sızdıysa sahibi fark etsin).
  const t = await env.DB.prepare('SELECT ad FROM telefonlar WHERE id = ? AND iptal = 0').bind(id).first();
  if (!t) return hata('telefon yok', 404);
  const cihaz = cihazAdi(govde.cihaz);
  await herkeseBildir(env, { tur: 'guvenlik', etiket: `iptal-${id}`, baslik: { k: 'push.telefon_iptal.baslik' }, govde: { k: 'push.telefon_iptal.govde', d: { ad: t.ad, cihaz: cihaz || '?' } } });
  await env.DB.batch([
    env.DB.prepare('UPDATE telefonlar SET iptal = 1 WHERE id = ?').bind(id),
    env.DB.prepare('DELETE FROM abonelikler WHERE telefon = ?').bind(id),
  ]);
  await kaydet(env, cihaz || '?', 'telefon_iptal', id);
  ctx.waitUntil(telefonKuyrugunuTemizle(env, id));
  return json({ ok: true });
}

// Acil durdurma (kopru acil-kapat / kilit-ac kaldırır; masaüstü uygulaması açar). tam: Windows'tan "Tam kilit"
// (kopru tam-kilit): ekip anahtarıyla imzalı niyet saklanır, Mac doğrulayıp SSH anahtarlarını kilitler.
// Acil kalkınca saklı tam kilit isteği de silinir (Mac'teki kilit yalnız Mac'in başında açılır).
async function acilAyarla(env, govde, ctx) {
  const cihaz = cihazAdi(govde.cihaz) || '?';
  let tam = null;
  if (govde.acik && govde.tam) {
    tam = makineTamKilidi(govde.tam, cihaz);
    if (!tam) return hata('tam kilit isteği geçersiz (niyet, zaman ya da imza)');
    await tamKilitYaz(env, tam);
  }
  const zatenAcik = (await ayarAl(env)).acil;
  await ayarYaz(env, 'acil', !!govde.acik);
  if (govde.acik) {
    await acilKuyrukBosalt(env);
    if (!tam && !zatenAcik) ctx.waitUntil(acilAcildiBildir(env, { k: 'push.acil.nereden_makine', d: { cihaz } }, cihaz));
  } else {
    await tamKilitSil(env);
    ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: 'acil', baslik: { k: 'push.acil.kaldirildi_baslik' }, govde: { k: 'push.acil.kaldirildi_govde', d: { cihaz } } }));
  }
  if (tam) ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: 'tam-kilit', git: '#acil', baslik: { k: 'push.tam_kilit.baslik' }, govde: { k: 'push.tam_kilit.govde_makine', d: { cihaz } } }));
  await kaydet(env, cihaz, tam ? 'tam_kilit' : govde.acik ? 'acil_ac' : 'acil_kapat', null);
  return json({ ok: true, tam: !!tam });
}

// Denetim günlüğü (kopru kayit): tek kullanıcı, hepsi görünür.
async function kayitlar(env, url) {
  const n = Math.min(Number(url.searchParams.get('n')) || 50, 500);
  const { results } = await env.DB.prepare('SELECT * FROM kayit ORDER BY id DESC LIMIT ?').bind(n).all();
  return json(results);
}

// Mac servisi VS Code eklentilerinin (Önbellek Bekçisi, Claude Ekip) durumunu bildirir.
async function eklentiDurum(env, govde) {
  const cihaz = cihazAdi(govde.cihaz);
  if (!cihaz || typeof govde.veri !== 'object') return hata('geçersiz');
  await env.DB.prepare('INSERT INTO eklenti (cihaz, veri, guncel) VALUES (?, ?, ?) ON CONFLICT(cihaz) DO UPDATE SET veri = excluded.veri, guncel = excluded.guncel')
    .bind(cihaz, kisalt(JSON.stringify(govde.veri), 200000), Date.now()).run();
  await hesapKaydet(env, cihaz, govde.veri?.kullanim?.hesap);
  return json({ ok: true });
}

// Eklenti uyarısı (önbellek soğuyacak/soğudu, bekçi engelledi, disk uyarısı): oturum akışına yazılır, bildirim gider.
const UYARI_TURLERI = new Set(['onbellek', 'bekci', 'ekip', 'limit', 'yayin', 'disk']);
// Makinenin verdiği uyarı kodu ({ k: 'push.uyari.*', d }; d değeri metin, sayı ya da değişkensiz kod): bildirim telefonun
// dilinde kurulur (push.js metinCoz). Geçmezse null; o zaman Türkçe metin gider.
const UYARI_KODU = /^push\.uyari\.[a-z_]{1,40}$/;
function uyariKodu(x) {
  if (!x || typeof x !== 'object' || !UYARI_KODU.test(String(x.k))) return null;
  if (x.d === undefined) return { k: x.k };
  if (!x.d || typeof x.d !== 'object' || Array.isArray(x.d) || Object.keys(x.d).length > 6) return null;
  const d = {};
  for (const [a, v] of Object.entries(x.d)) {
    if (typeof v === 'string' && v.length <= 200) d[a] = v;
    else if (Number.isFinite(v)) d[a] = v;
    else if (v && typeof v === 'object' && UYARI_KODU.test(String(v.k)) && v.d === undefined) d[a] = { k: v.k };
    else return null;
  }
  return { k: x.k, d };
}
async function uyari(env, govde, ctx) {
  const cihaz = cihazAdi(govde.cihaz), tur = String(govde.tur || '');
  if (!cihaz || !UYARI_TURLERI.has(tur)) return hata('geçersiz');
  const metinKod = uyariKodu(govde.metinKod), baslikKod = uyariKodu(govde.baslikKod);
  const id = govde.oturum ? oturumId(govde.oturum) : null;
  const metin = kisalt(govde.metin, 2000) || '';
  const o = id ? await env.DB.prepare('SELECT cwd, baslik FROM oturumlar WHERE id = ?').bind(id).first() : null;
  // Akıştaki satır: kod varsa { m: Türkçe satır, k, d } JSON'u (telefon kendi dilinde gösterir; telefon.js
  // uyariAc ayırır), yoksa düz Türkçe satır.
  if (id && o) await olayEkle(env, id, 'uyari', metinKod ? JSON.stringify({ m: metin, ...metinKod }) : metin);
  const kime = VARSAYILAN_KULLANICI;
  // Yayın Merkezi uyarısı dokununca kendi ekranını açar; adres yalnız tanımlı Yayın Merkezi kökeninde olabilir.
  const adres = tur === 'yayin' && env.YAYIN_KOKEN && String(govde.adres || '').startsWith(`${env.YAYIN_KOKEN}/`) ? kisalt(govde.adres, 300) : undefined;
  const baslikObj = { k: `push.uyari.baslik_${tur}`, d: { metin: baslikKod || kisalt(govde.baslik, 80) || (o ? `${projeAdi(o.cwd)} · ${o.baslik || cihaz}` : cihaz) } };
  const govdeObj = metinKod || kisalt(metin, 300);
  const bmTur = tur === 'bekci' ? 'bekci' : tur === 'disk' ? 'disk' : 'uyari';
  await bildirimYaz(env, {
    id: tur === 'disk' ? `disk:${cihaz}` : `uyari:${tur}:${id || cihaz}:${Date.now()}`,
    kullanici: kime,
    cihaz,
    tur: bmTur,
    durum: 'uyari',
    oturum: o ? id : null,
    baslik: baslikObj,
    govde: govdeObj,
  });
  const karar = bildirimKarari({ tur, acil: tur === 'limit' }, 'onemli');
  if (karar !== 'yok') {
    ctx.waitUntil(herkeseBildir(env, {
      tur, oturum: o ? id : undefined, cihaz, sikistir: !!govde.sikistir, modelGecis: !!govde.modelGecis, adres,
      // Dokununca Bridg3'teki Yayın Merkezi istasyon ekranı açılır (FCM ve sw.js data.git); adres yalnız bilgi.
      git: tur === 'yayin' ? '#istasyon/yayin' : undefined,
      etiket: tur === 'yayin' ? `yayin-${kisalt(govde.etiket, 40) || cihaz}` : `${tur}-${id || cihaz}`,
      baslik: baslikObj,
      govde: govdeObj,
    }));
  }
  return json({ ok: true, bildirim: { gonderildi: karar !== 'yok', karar, neden: karar === 'yok' ? `kural: yasakli_tur (${tur})` : `kural: ${tur}` } });
}

// Yetki doğrulandıktan sonra çağrılır; eşleşmeyen yol için null döner.
export async function makineYonlendir(istek, env, ctx, url, govde) {
  const y = istek.method, p = url.pathname, parca = p.split('/').filter(Boolean);
  if (parca[0] === 'kutuphane') {
    const k = await makineKutuphaneKullanicisi(env, url);
    if (!k) return hata('hata.kutuphane_kullanici', 403);
    const kutup = await kutuphaneYonlendir(env, `makine:${url.searchParams.get('cihaz') || '?'}`, y, parca, govde, url, k);
    if (kutup) return kutup;
  }
  const rutin = parca[0] === 'rutin' ? await rutinYonlendir(env, { kaynak: `makine:${url.searchParams.get('cihaz') || '?'}`, cihaz: cihazAdi(url.searchParams.get('cihaz')) }, y, parca, govde) : null;
  if (rutin) return rutin;
  if (y === 'POST' && p === '/olay') return olay(env, await govde(), ctx);
  const ist = await istasyonMakine(env, ctx, y, p, govde);
  if (ist) return ist;
  const pano = await panoMakine(env, ctx, y, parca, url, govde);
  if (pano) return pano;
  if (y === 'POST' && p === '/izin') return izinIste(env, await govde(), ctx);
  if (parca[0] === 'izin' && parca.length === 2 && y === 'GET') return izinOku(env, parca[1]);
  if (parca[0] === 'izin' && parca[2] === 'vazgec' && y === 'POST') return izinVazgec(env, parca[1], ctx);
  if (y === 'GET' && p === '/mesaj') {
    const id = oturumId(url.searchParams.get('oturum'));
    return id ? json(await mesajlariAl(env, id, { ara: url.searchParams.get('ara_teslim') === '1' })) : hata('oturum geçersiz');
  }
  if (y === 'POST' && p === '/mesaj/teslim') {
    // Hook mesajı oturuma verdiğinde olay akışına işler.
    const g = await govde();
    const id = oturumId(g.oturum);
    if (id) await olayEkle(env, id, 'telefon', g.metin);
    return json({ ok: true });
  }
  if (y === 'GET' && p === '/cihaz') return cihazDurum(env, url);
  if (y === 'POST' && p === '/cihaz/yetenek') return yetenekYaz(env, await govde());
  if (y === 'POST' && p === '/gecmis/oturumlar') return gecmisOturumlar(env, await govde());
  if (y === 'POST' && p === '/gecmis/olaylar') return gecmisOlaylar(env, await govde());
  if (parca[0] === 'ek' && parca.length === 2 && y === 'GET') return ekIndir(env, parca[1]);
  if (parca[0] === 'komut' && parca.length === 2 && y === 'POST') return komutGuncelle(env, parca[1], await govde(), ctx);
  if (y === 'POST' && p === '/eslestir') return eslestirmeOlustur(env, await govde());
  if (y === 'GET' && p === '/telefonlar') return telefonlar(env);
  if (parca[0] === 'telefon' && parca[2] === 'iptal' && y === 'POST') return telefonIptal(env, parca[1], await govde(), ctx);
  if (y === 'POST' && p === '/acil') return acilAyarla(env, await govde(), ctx);
  if (y === 'GET' && p === '/kayit') return kayitlar(env, url);
  if (y === 'POST' && p === '/eklenti') return eklentiDurum(env, await govde());
  if (y === 'POST' && p === '/uyari') return uyari(env, await govde(), ctx);
  const term = await terminalMakine(env, y, parca, govde);
  if (term) return term;
  const dosya = await dosyalarMakine(env, istek, y, parca, url, govde);
  if (dosya) return dosya;
  const erisim = await erisimMakine(env, ctx, y, parca, url, govde);
  if (erisim) return erisim;
  // Ekran görüntüsü (ham JPEG gövde); bir gün sonra temizlenir (index.js temizle).
  if (parca[0] === 'goruntu' && parca.length === 2 && y === 'POST') {
    const k = await env.DB.prepare("SELECT id FROM komutlar WHERE id = ? AND tur = 'ekran'").bind(parca[1]).first();
    if (!k) return hata('komut yok', 404);
    await env.DOSYA.put(`goruntu/${k.id}`, istek.body, { httpMetadata: { contentType: 'image/jpeg' } });
    return json({ ok: true });
  }
  return null;
}
