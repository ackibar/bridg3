// Telefon (PWA) uçları: /t/ altında, eşleştirmeyle alınan telefon anahtarıyla girilir.
// Ortak makine ANAHTAR'ı telefona hiç verilmez; telefon anahtarı makineden iptal edilebilir.

import { adYaz } from './makine.js';
import { kutuphaneYonlendir, kutuphaneListesi, kutuphaneGorunmeyenler, kutuphaneEkReddi } from './kutuphane.js';
import { gerekenlerListesi, yetenekOku } from './yetenek.js';
import { gunlukOzet } from './ozet.js';
import { json, hata, yeniId, kisalt, cihazAdi, oturumId, sha256, ayarAl, ayarYaz, kaydet, govdeOku, GUVENLIK_BASLIKLARI, acilKuyrukBosalt, telefonKuyrugunuTemizle, kullaniciAl, telefonKim, alanAc, VARSAYILAN_KULLANICI } from './ortak.js';
import { takiliEkle } from './takili.js';
import { herkeseBildir, ORTAK_EK } from './push.js';
import { SEVIYELER, CIHAZ_SECIMLERI } from './bildirim-kural.js';
import { acilAcildiBildir } from './kullanici.js';
import { kilitYonlendir, onayDenetle } from './kilit.js';
import { dosyalarTelefon } from './dosyalar.js';
import { imzaDenetle, acikAnahtarGecerliMi, masaustuMu, niyetTuket } from './imza.js';
import { ekYukle, ekleriDogrula, desifre } from './ekler.js';
import { rutinYonlendir, rutinGorevDurumu } from './rutin.js';
import { erisimDurumu, erisimIstekleri, erisimKomutu, erisimReddet, cihazAt, makineListesi, tamKilitYaz } from './erisim.js';
import { terminalTelefon } from './terminal.js';
import { istasyonTelefon } from './istasyon.js';
import { panoTelefon } from './pano.js';
import { secimOrtami, hesapAlanlari, gorevYeri, nedenAc, hesapAdlandir, makineAdlandir } from './hesap.js';
import { sec, gerekenlerTemizle } from '../../mcp/isci-sec.js';
import { bildirimYaz, bildirimDurumGuncelle, bildirimTelefon } from './bildirim.js';

const CEVRIMICI_MS = 5 * 60 * 1000; // yedek yoklama 3 dk
const GUN = 24 * 3600 * 1000;
const IZIN_KIPLERI = ['auto', 'acceptEdits', 'default'];
const MODELLER = ['opus', 'sonnet', 'haiku', 'fable'];
const EFORLAR = ['low', 'medium', 'high', 'xhigh', 'max'];
// Claude Code'da "!" ile başlayan mesaj izin sormadan kabukta çalışır.
const kabukMu = m => /^\s*!/.test(String(m || ''));
const modelAl = g => (MODELLER.includes(g.model) ? g.model : null);
const eforAl = g => (EFORLAR.includes(g.efor) ? g.efor : null);

// Mac'te iş doğuran uçlar ve beklenen niyet türü.
function niyetTuru(p, parca) {
  if (p === '/komut') return 'yeni';
  if (p === '/eklenti') return 'eklenti';
  if (p === '/ekran') return 'ekran';
  if (p === '/model-gecis') return 'model';
  if (p === '/erisim') return 'erisim';
  if (parca[0] === 'komut' && parca[2] === 'durdur') return 'durdur';
  if (parca[0] === 'izin' && parca.length === 2) return 'izin';
  if (parca[0] === 'oturum' && parca.length === 3) return { mesaj: 'mesaj', surdur: 'surdur', ad: 'ad', gecmis: 'gecmis' }[parca[2]] || null;
  return null;
}

const TELEFON_OMRU = 30 * 24 * 3600 * 1000;

// Eşleştirme: kod tek kullanımlık ve 10 dk geçerli. Hatalı denemeler IP başına (5) ve toplamda (100)
// sınırlı. Kayıtlı (onaylı) bir telefon varsa yeni telefon onun onayına kadar hiçbir şey yapamaz:
// makine anahtarı sızsa bile tek başına telefon yetkisi üretemez.
async function eslestir(env, istek) {
  if (!/^application\/json\b/.test(istek.headers.get('content-type') || '')) return hata('hata.json_gerekli', 415);
  const govde = await govdeOku(istek);
  const simdi = Date.now(), ip = kisalt(istek.headers.get('cf-connecting-ip') || '?', 64);
  const [ipHata, tumHata] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM kayit WHERE islem = 'eslestirme_hata' AND ayrinti = ? AND zaman > ?").bind(ip, simdi - 10 * 60 * 1000),
    env.DB.prepare("SELECT COUNT(*) AS n FROM kayit WHERE islem = 'eslestirme_hata' AND zaman > ?").bind(simdi - 10 * 60 * 1000),
  ]);
  if (ipHata.results[0].n >= 5 || tumHata.results[0].n >= 100) return hata('hata.eslestirme_cok_deneme', 429);
  const kod = String(govde.kod || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  // Silme ile okuma tek adımda: aynı kodla eşzamanlı iki istekten yalnız biri kazanır. Kod yalnız kendi türüyle
  // kullanılır (göç 030: telefon kodu masaüstünü, masaüstü kodu telefonu eşleştirmez); sütun yoksa telefon eski yoldan.
  const masaustu = govde.tur === 'masaustu';
  const sil = tur => env.DB.prepare(`DELETE FROM eslestirmeler WHERE kod = ? AND bitis > ?${tur ? ' AND tur = ?' : ''} RETURNING cihaz, kullanici`)
    .bind(...[kod, simdi, ...(tur ? [tur] : [])]).all();
  const e = kod.length === 8
    ? (await sil(masaustu ? 'masaustu' : 'telefon').catch(e => (masaustu ? Promise.reject(e) : sil(null)))).results[0]
    : null;
  if (!e) {
    await kaydet(env, 'telefon?', 'eslestirme_hata', ip);
    return hata('hata.eslestirme_kod_gecersiz', 403);
  }
  // Tek kullanıcı: telefon kaydı varsayılan kullanıcıya yazılır.
  const kullanici = VARSAYILAN_KULLANICI;
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
  // Bridg3 masaüstü de telefon gibi eşleşir (tur 'masaustu'): Windows Hello anahtarını eşleşirken verir, yalnız
  // terminal uçlarını kullanabilir. Onay kuralı aynıdır (kayıtlı telefon onaylar), Mac'te "kopru telefon-guven".
  const acik = masaustu ? String(govde.imza_acik || '') : null;
  if (masaustu && (acik.length > 600 || !(await acikAnahtarGecerliMi(acik, 'masaustu')))) return hata('hata.masaustu_imza_gecersiz');
  const id = yeniId(), ad = kisalt(String(govde.ad || '').trim(), 40) || (masaustu ? 'Masaüstü' : 'Telefon');
  // Onay bekler: başka onaylı telefon varsa (ilk telefon kendiliğinden onaylanır). Bir telefon hem Mac'e hem Windows'a bağlı kalabilir.
  const onayliVar = !!(await env.DB.prepare('SELECT 1 FROM telefonlar WHERE iptal = 0 AND onayli = 1 LIMIT 1').first());
  // Sütun (tur) yalnız masaüstünde yazılır: göç 030 uygulanmadan telefon eşleştirmesi bozulmasın.
  await (masaustu
    ? env.DB.prepare("INSERT INTO telefonlar (id, ad, ozet, olusma, son, onayli, kullanici, imza_acik, tur) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'masaustu')")
      .bind(id, ad, await sha256(token), simdi, simdi, onayliVar ? 0 : 1, kullanici, acik)
    : env.DB.prepare('INSERT INTO telefonlar (id, ad, ozet, olusma, son, onayli, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, ad, await sha256(token), simdi, simdi, onayliVar ? 0 : 1, kullanici)).run();
  await kaydet(env, `${kullanici}@telefon:${id}`, 'eslesti', { ad, cihaz: e.cihaz, ip, onay: onayliVar ? 'bekliyor' : 'ilk', ...(masaustu ? { tur: 'masaustu' } : {}) });
  if (onayliVar) {
    await herkeseBildir(env, {
      tur: 'guvenlik', etiket: `telefon-${id}`, baslik: { k: masaustu ? 'push.masaustu_eslesme.baslik' : 'push.telefon_eslesme.baslik' },
      govde: { k: 'push.telefon_eslesme.govde', d: { ad, cihaz: e.cihaz } },
    });
  }
  return json({ token, id, ad, onayBekliyor: !!onayliVar });
}

export async function telefonKimligi(env, token) {
  if (!/^[0-9a-f]{64}$/.test(token || '')) return null;
  return env.DB.prepare('SELECT * FROM telefonlar WHERE ozet = ? AND iptal = 0').bind(await sha256(token)).first();
}

async function kimlik(env, istek) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(istek.headers.get('authorization') || '');
  if (!m) return null;
  const t = await telefonKimligi(env, m[1]);
  // Kayıtta (kayit.kim) kim: "yerel@telefon:<id>".
  if (t) t.kim = `${kullaniciAl(t)}@telefon:${t.id}`;
  // 30 gün kullanılmayan telefonun anahtarı kendiliğinden iptal olur.
  if (t && Date.now() - (t.son || t.olusma) > TELEFON_OMRU) {
    await env.DB.prepare('UPDATE telefonlar SET iptal = 1 WHERE id = ?').bind(t.id).run();
    await kaydet(env, telefonKim(t), 'sure_doldu', null);
    await telefonKuyrugunuTemizle(env, t.id);
    return null;
  }
  if (t && Date.now() - (t.son || 0) > 60000) await env.DB.prepare('UPDATE telefonlar SET son = ? WHERE id = ?').bind(Date.now(), t.id).run();
  return t;
}

// Durum: tek kullanıcı, tüm oturum, görev ve komutlar. Hesaplar, kota ve makineler ortak.
async function durum(env, url, t) {
  const simdi = Date.now();
  const once = Number(url.searchParams.get('since')) || 0;
  const [cihazlar, oturumlar, izinler, komutlar, gorevler, eklenti, bekleyenTelefon, telefonlar] = await env.DB.batch([
    env.DB.prepare('SELECT ad, platform, son, bosta, erisim, yetenek, makine, hesap, yerel, tailscale FROM cihazlar ORDER BY ad'),
    env.DB.prepare("SELECT * FROM oturumlar WHERE (guncel > ? OR baglam_zaman > ?) AND (durum != 'kapandi' OR guncel > ?) ORDER BY guncel DESC LIMIT 150")
      .bind(once, once, simdi - 3 * GUN),
    env.DB.prepare("SELECT i.*, o.cwd, o.baslik FROM izinler i LEFT JOIN oturumlar o ON o.id = i.oturum WHERE i.durum = 'bekliyor' ORDER BY i.olusma"),
    env.DB.prepare('SELECT * FROM komutlar WHERE guncel > ? ORDER BY guncel DESC LIMIT 30').bind(Math.max(once, simdi - GUN)),
    // Cihazlar (hesaplar) arası görev postası: VS Code eklentisinin gönderdiği görevler.
    env.DB.prepare('SELECT id, kimden, kime, baslik, durum, rapor, guncel, model, efor, oturum, hesap, makine, sabit, neden, kullanici FROM gorevler WHERE guncel > ? ORDER BY guncel DESC LIMIT 20')
      .bind(simdi - 3 * GUN),
    env.DB.prepare('SELECT * FROM eklenti ORDER BY cihaz'),
    // tur (göç 030: telefon | masaustu) için SELECT *: göç uygulanmadan da sorgu bozulmasın; dışarıya yalnız seçilen alanlar.
    env.DB.prepare('SELECT * FROM telefonlar WHERE onayli = 0 AND iptal = 0 ORDER BY olusma'),
    // "Cihazı at" listesindeki telefonlar ve masaüstü kayıtları (onaylı, iptal edilmemiş).
    env.DB.prepare('SELECT * FROM telefonlar WHERE onayli = 1 AND iptal = 0 ORDER BY ad'),
  ]);
  const bekleyenler = bekleyenTelefon.results.map(r => ({ id: r.id, ad: r.ad, olusma: r.olusma, tur: r.tur || 'telefon' }));
  const ayar = await ayarAl(env);
  return json({
    simdi, ...ayar,
    cihazlar: cihazlar.results.map(c => ({ ...c, cevrimici: simdi - c.son < CEVRIMICI_MS, erisim: erisimDurumu(c.erisim, simdi), yetenek: yetenekOku(c.yetenek) })),
    oturumlar: oturumlar.results, izinler: izinler.results, komutlar: komutlar.results.map(k => alanAc(k, 'sonuc')), gorevler: gorevler.results.map(g => takiliEkle(nedenAc(g), simdi)),
    // Klasör listesi büyük: durumda değil, istenince /t/klasorler?tumu=1 ile verilir.
    eklenti: eklenti.results.map(e => { let v = {}; try { v = JSON.parse(e.veri || '{}'); } catch {} return { cihaz: e.cihaz, guncel: e.guncel, ...v, klasorler: undefined }; }),
    bekleyenTelefonlar: bekleyenler,
    erisimIstekleri: await erisimIstekleri(env),
    makineler: await makineListesi(env, simdi, cihazlar.results),
    telefonlar: telefonlar.results.map(x => ({ id: x.id, ad: x.ad, tur: x.tur || 'telefon', ben: x.id === t.id, cevrimici: simdi - (x.son || 0) < CEVRIMICI_MS })),
    // Hesap odaklı arayüz: hesaplar (hesap başına tek kota, açık olduğu makineler), yuva → hesap, yuva başına iş.
    ...hesapAlanlari(await secimOrtami(env, { simdi, cihazSatirlari: cihazlar.results, eklentiSatirlari: eklenti.results, ayar })),
  });
}

// Oturuma erişim: tek kullanıcı, her oturum erişilebilir (yoksa 404).
async function oturumErisimi(env, t, id) {
  const o = await env.DB.prepare('SELECT * FROM oturumlar WHERE id = ?').bind(String(id || '')).first();
  return o ? [o, null] : [null, hata('hata.oturum_yok', 404)];
}

async function oturumDetay(env, t, id, url) {
  const [o, h] = await oturumErisimi(env, t, id);
  if (h) return h;
  const sonra = Number(url.searchParams.get('sonra')) || 0;
  const [olaylar, mesajlar] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM olaylar WHERE oturum = ? AND id > ? ORDER BY id DESC LIMIT 300').bind(id, sonra),
    env.DB.prepare("SELECT * FROM mesajlar WHERE oturum = ? AND durum = 'bekliyor' ORDER BY olusma").bind(id),
  ]);
  return json({ oturum: o, olaylar: olaylar.results.reverse().map(uyariAc), bekleyen: mesajlar.results });
}
// Uyarı satırı kodlu saklanabilir (makine.js uyari): dışarıya Türkçe satır (metin), simge ve kodu (metinKod).
function uyariAc(e) {
  if (e.tur !== 'uyari' || typeof e.metin !== 'string' || !e.metin.startsWith('{"m":')) return e;
  try {
    const { m, s, k, d } = JSON.parse(e.metin);
    return { ...e, metin: m ?? '', ...(typeof k === 'string' ? { metinKod: d ? { k, d } : { k }, simge: s || '' } : {}) };
  } catch { return { ...e, metin: '' }; }
}

async function mesajYaz(env, t, id, govde) {
  if (kabukMu(govde.metin)) return hata('hata.kabuk_komutu');
  const [o, oh] = await oturumErisimi(env, t, id);
  if (oh) return oh;
  if (o.durum === 'kapandi') return hata('hata.oturum_kapali', 409);
  const metin = String(govde.metin || '').trim().slice(0, 20000);
  const [ekler, h] = await ekleriDogrula(env, t, govde.ekler);
  if (h) return h;
  if (!metin && !ekler) return hata('hata.mesaj_bos');
  const mid = t.imzali?.niyet.id || yeniId(), simdi = Date.now();
  await env.DB.prepare("INSERT INTO mesajlar (id, oturum, metin, ekler, durum, olusma, guncel, telefon, niyet, imza, kullanici) VALUES (?, ?, ?, ?, 'bekliyor', ?, ?, ?, ?, ?, ?)")
    .bind(mid, id, metin, ekler, simdi, simdi, t.id, t.imzali?.ham || null, t.imzali?.imza || null, kullaniciAl(t)).run();
  await kaydet(env, telefonKim(t), 'mesaj', { oturum: id, metin: metin.slice(0, 200) });
  return json({ id: mid });
}

// İmzalı istekte komutun kimliği niyetinkidir; Mac işi sunucunun alanlarından değil imzalı niyetten yürütür.
// Komutun sahibi telefonun kullanıcısıdır; komutun açtığı oturum ona bağlanır (makine.js komutGuncelle).
async function komutEkle(env, t, k) {
  const id = t.imzali?.niyet.id || yeniId(), simdi = Date.now();
  await env.DB.prepare("INSERT INTO komutlar (id, cihaz, tur, cwd, oturum, hedef, metin, ekler, mod, yer, chrome, model, efor, durum, olusma, guncel, telefon, niyet, imza, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bekliyor', ?, ?, ?, ?, ?, ?)")
    .bind(id, k.cihaz, k.tur, k.cwd || null, k.oturum || null, k.hedef || null, k.metin || null, k.ekler || null, k.mod || null, k.yer || null, k.chrome ? 1 : null, k.model || null, k.efor || null, simdi, simdi, t.id, t.imzali?.ham || null, t.imzali?.imza || null, kullaniciAl(t)).run();
  await kaydet(env, telefonKim(t), `komut_${k.tur}`, { id, cihaz: k.cihaz, cwd: k.cwd, oturum: k.oturum, metin: (k.metin || '').slice(0, 200) });
  return json({ id });
}

// Komutun çalışacağı yer: 'masaustu' (Bridg3 masaüstü, görünür) ya da 'arka' (claude -p).
// Eski istemcilerin gönderdiği 'vscode' masaüstünün takma adıdır.
const MASAUSTU_YERLERI = ['masaustu', 'vscode'];

async function surdur(env, t, id, govde) {
  if (kabukMu(govde.metin)) return hata('hata.kabuk_komutu');
  const [o, oh] = await oturumErisimi(env, t, id);
  if (oh) return oh;
  const metin = String(govde.metin || '').trim().slice(0, 20000);
  const [ekler, h] = await ekleriDogrula(env, t, govde.ekler);
  if (h) return h;
  if (!metin && !ekler) return hata('hata.mesaj_bos');
  // Masaüstünde (Bridg3) aynı oturum açılır ve mesaj orada gönderilir. Arka planda ise açık bir oturum
  // iki yerden sürdürülürse kayıt karışır: açıksa kopyası sürdürülür.
  if (MASAUSTU_YERLERI.includes(govde.yer)) return komutEkle(env, t, { cihaz: o.cihaz, tur: 'surdur', yer: 'masaustu', cwd: o.cwd, oturum: id, metin, ekler, chrome: !!govde.chrome, model: modelAl(govde), efor: eforAl(govde) });
  return komutEkle(env, t, { cihaz: o.cihaz, tur: o.durum === 'kapandi' ? 'surdur' : 'kopya', yer: 'arka', cwd: o.cwd, oturum: id, metin, ekler, chrome: !!govde.chrome, model: modelAl(govde), efor: eforAl(govde) });
}

async function cihazKlasorleri(env, yuvalar) {
  const { results } = await env.DB.prepare(`SELECT veri FROM eklenti WHERE cihaz IN (${yuvalar.map(() => '?').join(', ')})`).bind(...yuvalar).all();
  return results.flatMap(e => { try { return JSON.parse(e?.veri || '{}').klasorler || []; } catch { return []; } });
}

const EV_KLASORU = '~';

async function yeniOturum(env, t, govde) {
  if (kabukMu(govde.metin)) return hata('hata.kabuk_komutu');
  const cihaz = cihazAdi(govde.cihaz);
  // Klasör seçilmediyse ev klasörü işareti: makine os.homedir()'e çevirir (yerel/servis.js niyettenKomut).
  const cwd = String(govde.cwd || '') || EV_KLASORU;
  const metin = String(govde.metin || '').trim().slice(0, 20000);
  const [ekler, h] = await ekleriDogrula(env, t, govde.ekler);
  if (h) return h;
  if (!cihaz || (!metin && !ekler)) return hata('hata.yeni_oturum_eksik');
  const mod = IZIN_KIPLERI.includes(govde.mod) ? govde.mod : null;
  const yer = govde.yer === 'arka' ? 'arka' : 'masaustu';
  // Ev klasörü bilinen-klasör denetimini atlar (makine yine ev dizini kurallarıyla denetler); başka her yol aşağıdaki denetimden geçer.
  if (cwd === EV_KLASORU) return komutEkle(env, t, { cihaz, tur: 'yeni', cwd, metin, ekler, mod, yer, chrome: !!govde.chrome, model: modelAl(govde), efor: eforAl(govde) });
  // Yalnız o makinede (aynı makinedeki herhangi bir yuvada) daha önce Claude açılmış ya da bildirilmiş klasörlerde oturum başlatılır.
  const kardesler = (await env.DB.prepare('SELECT ad FROM cihazlar WHERE ad = ?1 OR (makine IS NOT NULL AND makine = (SELECT makine FROM cihazlar WHERE ad = ?1))').bind(cihaz).all()).results.map(r => r.ad);
  const yuvalar = kardesler.length ? kardesler : [cihaz];
  const bilinen = await env.DB.prepare(`SELECT 1 FROM oturumlar WHERE cihaz IN (${yuvalar.map(() => '?').join(', ')}) AND cwd = ? LIMIT 1`).bind(...yuvalar, cwd).first();
  if (!bilinen && !(await cihazKlasorleri(env, yuvalar)).includes(cwd)) return hata('hata.klasor_bilinmiyor', 403);
  return komutEkle(env, t, { cihaz, tur: 'yeni', cwd, metin, ekler, mod, yer, chrome: !!govde.chrome, model: modelAl(govde), efor: eforAl(govde) });
}

// Eklenti yönetimi: işlem doğrulanır, Mac servisi uygular (bekci.json, ekipler.json, /compact).
const BEKCI_ANAHTARLARI = { yazmaBekcisi: 'b', gorselBekcisi: 'b', sessizBekcisi: 'b', durakSikistir: 'b', limitUyari: 'b', durakBaglam: 'n' };
const EKIP_ISLEMLERI = ['yeni', 'ad', 'sil', 'yonetici', 'ekle', 'cikar', 'rol'];
async function eklentiIslem(env, t, g) {
  const cihaz = cihazAdi(g.cihaz);
  if (!cihaz) return hata('hata.cihaz_gecersiz');
  let islem;
  if (g.islem === 'bekci') {
    const tip = BEKCI_ANAHTARLARI[g.anahtar];
    if (!tip) return hata('hata.ayar_gecersiz');
    const deger = tip === 'b' ? !!g.deger : Math.max(50000, Math.min(1000000, Number(g.deger) || 0));
    islem = { islem: 'bekci', anahtar: g.anahtar, deger };
  } else if (g.islem === 'ekip') {
    if (!EKIP_ISLEMLERI.includes(g.alt)) return hata('hata.ekip_islemi_gecersiz');
    islem = { islem: 'ekip', alt: g.alt, ekip: kisalt(g.ekip, 64) || null, oturum: oturumId(g.oturum), ad: kisalt(g.ad, 60) || null, rol: kisalt(g.rol, 60) || null };
  } else if (g.islem === 'sikistir') {
    const id = oturumId(g.oturum);
    if (!id) return hata('hata.oturum_yok', 404);
    const [o, oh] = await oturumErisimi(env, t, id);
    if (oh) return oh;
    return komutEkle(env, t, { cihaz, tur: 'sikistir', yer: 'masaustu', cwd: o.cwd, oturum: id });
  } else return hata('hata.islem_gecersiz');
  return komutEkle(env, t, { cihaz, tur: 'eklenti', metin: JSON.stringify(islem) });
}

async function izinKarar(env, t, id, govde) {
  const karar = ['izin', 'hep', 'red'].includes(govde.karar) ? govde.karar : null;
  if (!karar) return hata('hata.karar_gecersiz');
  // Soru kartında seçilen cevaplar: { "<soru metni>": "<cevap>" } (AskUserQuestion answers biçimi).
  const cevap = govde.cevaplar && typeof govde.cevaplar === 'object'
    ? kisalt(JSON.stringify(Object.fromEntries(Object.entries(govde.cevaplar).slice(0, 4).map(([k, v]) => [String(k).slice(0, 1000), String(v).slice(0, 2000)]))), 12000)
    : null;
  const i = await env.DB.prepare('SELECT oturum, cihaz FROM izinler WHERE id = ?').bind(String(id)).first();
  if (!i) return hata('hata.izin_yok', 404);
  const r = await env.DB.prepare("UPDATE izinler SET durum = ?, mesaj = ?, yanit = ?, niyet = ?, imza = ?, guncel = ? WHERE id = ? AND durum = 'bekliyor'")
    .bind(karar, kisalt(govde.mesaj, 2000), cevap, t.imzali?.ham || null, t.imzali?.imza || null, Date.now(), id).run();
  if (!r.meta.changes) return hata('hata.izin_beklemiyor', 409);
  await bildirimDurumGuncelle(env, { izinId: id }, { durum: karar === 'red' ? 'reddedildi' : 'onaylandi', okundu: 1 });
  await kaydet(env, telefonKim(t), `izin_${karar}`, id);
  return json({ ok: true });
}

// Yalnız bilinen push servislerine gönderilir (sunucu rastgele adrese istek atmasın).
const PUSH_SUNUCULARI = /^https:\/\/(fcm\.googleapis\.com|[\w.-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)\//;

// Bridg3 Android uygulaması: FCM kayıt jetonu "fcm:<jeton>" uç noktasıyla aynı tabloda saklanır.
async function fcmAbone(env, t, govde) {
  const jeton = String(govde.jeton || '');
  if (!/^[\w:.-]{20,4096}$/.test(jeton)) return hata('hata.jeton_gecersiz');
  return abone(env, t, { endpoint: `fcm:${jeton}`, keys: { p256dh: '-', auth: '-' } }, true);
}

async function abone(env, t, govde, fcm = false) {
  const endpoint = String(govde.endpoint || '');
  const p256dh = String(govde.keys?.p256dh || ''), auth = String(govde.keys?.auth || '');
  if ((!fcm && !PUSH_SUNUCULARI.test(endpoint)) || !p256dh || !auth) return hata('hata.abonelik_gecersiz');
  // Yeni bir alıcı (çalınan token'la açılmış bir dinleyici olabilir) mevcut aboneliklere haber verilir.
  const yeni = !(await env.DB.prepare('SELECT 1 FROM abonelikler WHERE endpoint = ?').bind(endpoint).first());
  if (yeni && await env.DB.prepare('SELECT 1 FROM abonelikler WHERE telefon = ?').bind(t.id).first()) {
    await herkeseBildir(env, { tur: 'guvenlik', etiket: 'abonelik', baslik: { k: 'push.abonelik.baslik' }, govde: { k: 'push.abonelik.govde', d: { ad: t.ad } } });
  }
  const anahtar = endpoint;
  await env.DB.prepare(`INSERT INTO abonelikler (endpoint, telefon, p256dh, auth, olusma, kullanici) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET telefon = excluded.telefon, p256dh = excluded.p256dh, auth = excluded.auth, kullanici = excluded.kullanici`)
    .bind(anahtar, t.id, p256dh, auth, Date.now(), kullaniciAl(t)).run();
  return json({ ok: true });
}

export async function telefonYonlendir(istek, env, ctx, url, govde) {
  const y = istek.method, parca = url.pathname.split('/').filter(Boolean).slice(1), p = '/' + parca.join('/');
  if (y === 'POST' && p === '/eslestir') return eslestir(env, istek);
  const t = await kimlik(env, istek);
  if (!t) return hata('hata.telefon_yetkisiz', 401);
  if (!t.onayli) return hata('hata.telefon_onay_bekliyor', 403, undefined, { onayBekliyor: true });
  // Masaüstü belirteci yalnız kimlik, çıkış ve terminal uçlarına girer (veri ve görevler makine anahtarıyla gelir).
  if (masaustuMu(t)) {
    if ((y === 'GET' && p === '/ben') || (y === 'POST' && p === '/cikis') || parca[0] === 'terminal') {
      if (p === '/ben') return json({ id: t.id, ad: t.ad, tur: 'masaustu', kullanici: kullaniciAl(t), imzaAcik: t.imza_acik || null });
    } else return hata('hata.masaustu_uc', 403);
  }
  if (y === 'POST' && p.startsWith('/kilit/')) { const r = await kilitYonlendir(env, t, istek, p, govde); if (r) return r; }
  // Kilidi olan telefonda parmak izi onayı gerekir; yalnız zararsız ya da koruyucu işlemler muaf
  // (kimlik, çıkış, bildirim aboneliği, dil, acil durdurma, izni reddetme, uzak erişimi kapatma, terminal
  // komutunu durdurma). Uzak erişimi kapatmak tek dokunuştur: imzalı niyet yine gerekir (Mac doğrular),
  // parmak izi istenmez. Tam kilit (/acil + tam) ve cihazı atmak muaf değildir.
  const muaf = (y === 'GET' && (p === '/ben' || p === '/pano'))
    || (y === 'POST' && ['/cikis', '/abone', '/abone/fcm', '/abone/sil', '/bildirim', '/bildirim/oku', '/test', '/dil'].includes(p))
    || (y === 'POST' && p === '/acil' && !(await govde()).tam)
    || (y === 'POST' && p === '/erisim' && (await govde()).imzali?.niyet?.ac === false)
    || (y === 'POST' && parca[0] === 'izin' && parca.length === 2 && (await govde()).karar === 'red')
    || (y === 'POST' && p === '/bildirim/onay' && ['red', 'reddet'].includes((await govde()).karar))
    || (y === 'POST' && parca[0] === 'erisim' && parca[2] === 'red' && parca.length === 3)
    || (y === 'POST' && parca[0] === 'terminal' && parca[2] === 'durdur' && parca.length === 3);
  if (!muaf) { const h = await onayDenetle(env, t, istek); if (h) return h; }
  const bm = await bildirimTelefon(env, ctx, t, y, parca, url, govde);
  if (bm) return bm;
  // Telefondan dosyalar (dosyalar.js): imzalı niyet; yükleme ham gövdeli olduğundan JSON okuyan yönlendiricilerden önce.
  const dosya = await dosyalarTelefon(env, t, istek, y, parca, govde);
  if (dosya) return dosya;
  // Kütüphane kişi başı: telefon sahibinin kayıtları ve paylaşılanlar; yalnız kendi kaydını yazar ve siler (kutuphane.js).
  const kutup = await kutuphaneYonlendir(env, telefonKim(t), y, parca, govde, url, kullaniciAl(t));
  if (kutup) return kutup;
  if (parca[0] === 'rutin') {
    if (y === 'POST' && (await ayarAl(env)).acil) return hata('hata.acil_acik', 423);
    const r = await rutinYonlendir(env, { kaynak: telefonKim(t), telefon: t }, y, parca, govde);
    if (r) return r;
  }
  // Telefondan terminal (terminal.js): imzalı komut; acil durdurmayı kendisi denetler, durdurma her zaman olur.
  const term = await terminalTelefon(env, t, y, parca, govde, url);
  if (term) return term;
  // İstasyon özetleri (istasyon.js): Mac'in yolladığı son bilinen değer; telefon anahtar tutmaz.
  const ist = await istasyonTelefon(env, y, p);
  if (ist) return ist;
  const pano = await panoTelefon(env, y, parca, t);
  if (pano) return pano;

  if (y === 'GET') {
    // kullanici: telefon niyeti v2'de imzalar (src/imza.js); Mac yine kendi güven kaydına bakar.
    if (p === '/ben') {
      // dil: telefonun bildirdiği arayüz dili (POST /t/dil; boşsa null: telefon kendi dilini bildirir).
      return json({ id: t.id, ad: t.ad, dil: t.dil || null, kilit: !!t.kilit_id, imzaAcik: t.imza_acik || null, vapid: env.VAPID_ACIK || null, bildirim: t.bildirim ? JSON.parse(t.bildirim) : {} });
    }
    if (p === '/gecmis') {
      // Kapanmış ve geçmişten alınmış oturumlar, sayfalı. Arama yazılınca açık oturumlar da dahil,
      // tüm yazışmanın içinde aranır; eşleşen yerden bir parça (eslesme) döner.
      const ham = (url.searchParams.get('q') || '').trim().slice(0, 80);
      const q = `%${ham}%`;
      const once = Number(url.searchParams.get('once')) || Date.now() + 1;
      const { results } = ham
        ? await env.DB.prepare(
          `SELECT o.*, (SELECT substr(e.metin, max(1, instr(lower(e.metin), lower(?)) - 60), 200) FROM olaylar e
             WHERE e.oturum = o.id AND e.tur IN ('istem', 'telefon', 'bitti', 'yazi') AND e.metin LIKE ? ORDER BY e.id DESC LIMIT 1) AS eslesme
           FROM oturumlar o WHERE o.guncel < ? AND (IFNULL(o.baslik, '') LIKE ? OR IFNULL(o.cwd, '') LIKE ? OR IFNULL(o.son_mesaj, '') LIKE ?
             OR EXISTS (SELECT 1 FROM olaylar e WHERE e.oturum = o.id AND e.tur IN ('istem', 'telefon', 'bitti', 'yazi') AND e.metin LIKE ?))
           ORDER BY o.guncel DESC LIMIT 40`
        ).bind(ham, q, once, q, q, q, q).all()
        : await env.DB.prepare(
          "SELECT * FROM oturumlar o WHERE durum = 'kapandi' AND guncel < ? ORDER BY guncel DESC LIMIT 40"
        ).bind(once).all();
      return json(results);
    }
    if (p === '/durum') return durum(env, url, t);
    // Hesap odaklı seçim (mcp/isci-sec.js sec): telefon hesabı (ya da "otomatik") ve isteğe bağlı makineyi seçer,
    // sunucu yuvayı önerir; telefon sonucu (kime yuvası) imzalar, sunucu sonradan işi başka yere kaydıramaz.
    if (p === '/sec') {
      const q = url.searchParams;
      let gerekenler = [];
      try { gerekenler = gerekenlerTemizle(q.get('gerekenler') || ''); } catch (e) { return hata(e.message); }
      const oturum = q.get('tur') === 'oturum';
      return json(sec({
        hesap: q.get('hesap') || 'otomatik', makine: q.get('makine') || undefined, sabit: q.get('sabit') === '1', gerekenler,
        cwd: q.get('cwd') || undefined, proje: q.get('proje') || undefined, dosyalar: (q.get('dosyalar') || '').split(',').filter(Boolean),
        klasorZorunlu: oturum, yalnizClaude: oturum,
      }, await secimOrtami(env, { klasorler: true })));
    }
    if (parca[0] === 'oturum' && parca.length === 2 && oturumId(parca[1])) return oturumDetay(env, t, parca[1], url);
    // Ekran görüntüsü yalnız isteyen kullanıcıya.
    if (parca[0] === 'goruntu' && parca.length === 2) {
      const k = await env.DB.prepare('SELECT durum, sonuc FROM komutlar WHERE id = ? AND tur = ?').bind(parca[1], 'ekran').first();
      if (!k) return hata('hata.goruntu_yok', 404);
      const nesne = await env.DOSYA.get(`goruntu/${parca[1]}`);
      if (nesne) return new Response(nesne.body, { headers: { ...GUVENLIK_BASLIKLARI, 'content-type': 'image/jpeg' } });
      return json(alanAc(k, 'sonuc'));
    }
    // Klasörler: kendi oturumlarının açıldığı klasörler ve makinenin bildirdikleri (ortak).
    if (p === '/klasorler') {
      const { results } = await env.DB.prepare('SELECT cwd, MAX(guncel) AS son FROM oturumlar WHERE cihaz = ? AND cwd IS NOT NULL GROUP BY cwd ORDER BY son DESC LIMIT 40')
        .bind(cihazAdi(url.searchParams.get('cihaz')) || '').all();
      if (!url.searchParams.get('tumu')) return json(results.map(r => r.cwd));
      // Tümü: oturum açılmış klasörler ve Mac'in bildirdiği diğer klasörler.
      const bilinen = results.map(r => r.cwd);
      return json({ bilinen, diger: (await cihazKlasorleri(env, cihazAdi(url.searchParams.get('cihaz')) || '')).filter(k => !bilinen.includes(k)) });
    }
    return hata('hata.bulunamadi', 404);
  }
  if (y !== 'POST') return hata('hata.bulunamadi', 404);

  // Bunlar acil durdurma açıkken de çalışır.
  // Acil durdurma: herkes açabilir (tek ve ortak anahtar), bildirimi herkese gider; kaldırmak yalnız makineden.
  // tam: true ise "Tam kilit": imzalı "tam_kilit" niyeti saklanır, Mac imzayı doğrulayıp bütün
  // SSH anahtarlarını kilit yedeğine taşır (geri açma yalnız Mac'in başında "kopru kilit-ac").
  if (p === '/acil') {
    const g = await govde();
    if (g.acik === false) return hata('hata.acil_yalniz_makine', 403);
    const zatenAcik = (await ayarAl(env)).acil;
    if (g.tam) {
      if (!t.imza_acik) return hata('hata.tam_kilit_imza');
      const [imzali, h] = await imzaDenetle(env, t, g, 'tam_kilit');
      if (h) return h;
      await tamKilitYaz(env, { kaynak: 'telefon', telefon: t.id, niyet: imzali.ham, imza: imzali.imza });
    }
    await ayarYaz(env, 'acil', true);
    await acilKuyrukBosalt(env);
    await kaydet(env, telefonKim(t), g.tam ? 'tam_kilit' : 'acil_ac', null);
    if (g.tam) ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: 'tam-kilit', git: '#acil', baslik: { k: 'push.tam_kilit.baslik' }, govde: { k: 'push.tam_kilit.govde_telefon', d: { ad: t.ad } } }));
    else if (!zatenAcik) ctx.waitUntil(acilAcildiBildir(env, { k: 'push.acil.nereden_telefon', d: { ad: t.ad } }));
    return json({ ok: true, tam: !!g.tam });
  }
  // Cihazı at: parmak izi (onay) ve imzalı "cihaz_at" niyeti; acil durdurma açıkken de çalışır (koruyucu).
  if (p === '/cihaz-at') {
    const [imzali, h] = await imzaDenetle(env, t, await govde(), 'cihaz_at');
    if (h) return h;
    // Aynı niyet ikinci kez kullanılamaz (sunucu doğrudan uygular).
    const th = imzali && await niyetTuket(env, imzali);
    if (th) return th;
    t.imzali = imzali;
    return cihazAt(env, t, await govde(), ctx, komutEkle, telefonKuyrugunuTemizle);
  }
  // Telefonun uçtan uca imza anahtarı (açık kısmı). Mac bunu "kopru telefon-guven" ile onaylar.
  if (p === '/imza-anahtari') {
    const acik = String((await govde()).acik || '');
    if (acik.length > 400 || !(await acikAnahtarGecerliMi(acik))) return hata('hata.anahtar_gecersiz');
    if (acik === t.imza_acik) return json({ ok: true });
    await env.DB.prepare('UPDATE telefonlar SET imza_acik = ? WHERE id = ?').bind(acik, t.id).run();
    await kaydet(env, telefonKim(t), 'imza_anahtari', null);
    if (t.imza_acik) ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: `imza-${t.id}`, baslik: { k: 'push.imza_degisti.baslik' }, govde: { k: 'push.imza_degisti.govde', d: { ad: t.ad } } }));
    return json({ ok: true });
  }
  // Yeni telefon onayı (buraya yalnız onaylı telefonlar ulaşır).
  if (parca[0] === 'telefon' && parca[2] === 'onay' && parca.length === 3) {
    const karar = (await govde()).karar === 'onay' ? 'onay' : 'red';
    const hedef = await env.DB.prepare('SELECT id FROM telefonlar WHERE id = ? AND iptal = 0 AND onayli = 0').bind(parca[1]).first();
    if (!hedef) return hata('hata.onay_bekleyen_telefon_yok', 404);
    const r = karar === 'onay'
      ? await env.DB.prepare('UPDATE telefonlar SET onayli = 1 WHERE id = ? AND iptal = 0 AND onayli = 0').bind(parca[1]).run()
      : await env.DB.prepare('UPDATE telefonlar SET iptal = 1 WHERE id = ? AND onayli = 0').bind(parca[1]).run();
    if (!r.meta.changes) return hata('hata.onay_bekleyen_telefon_yok', 404);
    await kaydet(env, telefonKim(t), `telefon_${karar}`, parca[1]);
    if (karar === 'red') ctx.waitUntil(telefonKuyrugunuTemizle(env, parca[1]));
    ctx.waitUntil(herkeseBildir(env, { tur: 'kapat', etiket: `telefon-${parca[1]}` }));
    return json({ ok: true });
  }
  if (p === '/abone') { const r = await abone(env, t, await govde()); if (r.ok) await kaydet(env, telefonKim(t), 'abone', null); return r; }
  if (p === '/abone/fcm') { const r = await fcmAbone(env, t, await govde()); if (r.ok) await kaydet(env, telefonKim(t), 'abone', 'fcm'); return r; }
  if (p === '/abone/sil') { const e = String((await govde()).endpoint || ''); await env.DB.prepare('DELETE FROM abonelikler WHERE endpoint IN (?, ?) AND telefon = ?').bind(e, `${e}${ORTAK_EK}${t.id}`, t.id).run(); return json({ ok: true }); }
  if (p === '/cikis') { await env.DB.prepare('UPDATE telefonlar SET iptal = 1 WHERE id = ?').bind(t.id).run(); await kaydet(env, telefonKim(t), 'cikis', null); ctx.waitUntil(telefonKuyrugunuTemizle(env, t.id)); return json({ ok: true }); }
  if (p === '/desifre') return desifre(env, istek);
  // Telefonun arayüz dili: bildirimler ve hata kodları bu dilde gider (push.js). Parmak izi istemez (muaf).
  if (p === '/dil') {
    const dil = (await govde()).dil;
    if (!['tr', 'en'].includes(dil)) return hata('hata.dil_gecersiz');
    if (dil !== t.dil) {
      await env.DB.prepare('UPDATE telefonlar SET dil = ? WHERE id = ?').bind(dil, t.id).run();
      await kaydet(env, telefonKim(t), 'dil', dil);
    }
    return json({ ok: true, dil });
  }
  if (p === '/bildirim') {
    const g = await govde();
    // Tür başına açık/kapalı, bildirim seviyesi ve bildirimin geleceği cihaz (mac | win | ikisi); bildirim-kural.js, şema değişmez, aynı JSON'da durur.
    const tercih = Object.fromEntries(Object.entries(g.tercih || {}).filter(([k, v]) => /^[a-z]{2,12}$/.test(k) && (typeof v === 'boolean' || (k === 'seviye' && SEVIYELER.includes(v)) || (k === 'cihaz' && CIHAZ_SECIMLERI.includes(v)))));
    await env.DB.prepare('UPDATE telefonlar SET bildirim = ? WHERE id = ?').bind(JSON.stringify(tercih), t.id).run();
    return json({ ok: true });
  }
  if (parca[0] === 'gorev' && parca[2] === 'iptal') {
    const r = await env.DB.prepare("UPDATE gorevler SET durum = 'iptal', guncel = ? WHERE id = ? AND durum IN ('bekliyor', 'basladi')").bind(Date.now(), parca[1]).run();
    if (r.meta.changes) {
      await bildirimDurumGuncelle(env, { id: `gorev-onay:${parca[1]}`, gorevId: parca[1] }, { durum: 'iptal', okundu: 1 });
      await kaydet(env, telefonKim(t), 'gorev_iptal', parca[1]);
      ctx.waitUntil(env.DB.prepare('SELECT * FROM gorevler WHERE id = ?').bind(parca[1]).first().then(g => rutinGorevDurumu(env, g, 'iptal')));
    }
    return r.meta.changes ? json({ ok: true }) : hata('hata.gorev_iptal_edilemez', 409);
  }
  if (p === '/ozet') { ctx.waitUntil(gunlukOzet(env)); return json({ ok: true }); }
  // Laptoptan gelen uzak erişim isteğini reddetmek (acil durdurma açıkken de olur, imza gerekmez).
  if (parca[0] === 'erisim' && parca[2] === 'red' && parca.length === 3) return erisimReddet(env, t, parca[1], ctx);
  if (p === '/test') { ctx.waitUntil(herkeseBildir(env, { tur: 'test', etiket: 'test', baslik: { k: 'push.test.baslik' }, govde: { k: 'push.test.govde' } })); return json({ ok: true }); }

  if ((await ayarAl(env)).acil) return hata('hata.acil_acik', 423);
  const beklenen = niyetTuru(p, parca);
  if (beklenen) {
    const g = await govde();
    // İzni reddetmek imzasız da olur (yalnız durdurur); Mac imzasız redde gerekçe metnini kullanmaz.
    if (!(beklenen === 'izin' && g.karar === 'red' && !g.imzali)) {
      const [imzali, h] = await imzaDenetle(env, t, g, beklenen);
      if (h) return h;
      const n = imzali?.niyet;
      if (n && ((n.oturum !== undefined && parca[0] === 'oturum' && n.oturum !== parca[1])
        || (beklenen === 'izin' && (n.izin !== parca[1] || n.karar !== g.karar))
        || (beklenen === 'durdur' && n.hedef !== parca[1]))) return hata('hata.niyet_uyusmuyor', 400);
      t.imzali = imzali;
    }
  }
  // Limit uyarısındaki "Sonnet'e geç": cihazın son 6 saatte açık oturumlarına masaüstünde /model gönderilir.
  if (p === '/model-gecis') {
    const g = await govde();
    const cihaz = cihazAdi(g.cihaz), model = MODELLER.includes(g.model) ? g.model : 'sonnet';
    if (!cihaz) return hata('hata.cihaz_gerekli');
    if (t.imzali) { await komutEkle(env, t, { cihaz, tur: 'model', metin: model }); return json({ ok: true, n: 1 }); }
    const { results } = await env.DB.prepare("SELECT id, cwd FROM oturumlar WHERE cihaz = ? AND durum != 'kapandi' AND guncel > ? ORDER BY guncel DESC LIMIT 4")
      .bind(cihaz, Date.now() - 6 * 3600 * 1000).all();
    for (const o of results) await komutEkle(env, t, { cihaz, tur: 'surdur', yer: 'masaustu', cwd: o.cwd, oturum: o.id, metin: `/model ${model}` });
    return json({ ok: true, n: results.length });
  }
  // Hesaplar arası görev: telefondan bir hesaptan diğerine (VS Code panelinde onaya düşer).
  if (p === '/gorev') {
    const g = await govde();
    const kimden = cihazAdi(g.kimden), kime = cihazAdi(g.kime);
    const baslik = String(g.baslik || '').trim().slice(0, 200), metin = String(g.metin || '').trim().slice(0, 50000);
    if (!kimden || !kime || kimden === kime || !baslik || !metin) return hata('hata.gorev_eksik');
    // Kütüphane eki yalnız telefonun sahibinin görebildiği kayıtlardan (kendi ve paylaşılan).
    const kutup = kutuphaneListesi(g.kutuphane);
    if ((await kutuphaneGorunmeyenler(env, kutup)).length) return kutuphaneEkReddi();
    const id = yeniId(), simdi = Date.now(), yer = await gorevYeri(env, kime, g);
    await env.DB.prepare('INSERT INTO gorevler (id, kimden, kime, baslik, metin, proje, durum, olusma, guncel, kutuphane, model, efor, gerekenler, hesap, makine, sabit, neden, kullanici, kaynak) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, kimden, kime, baslik, metin, String(g.proje || '').slice(0, 200) || null, 'bekliyor', simdi, simdi, kutup, modelAl(g), eforAl(g), gerekenlerListesi(g.gerekenler),
        yer.hesap, yer.makine, yer.sabit, yer.neden, kullaniciAl(t), ['havuz', 'rutin'].includes(g.kaynak) ? g.kaynak : 'devir').run();
    await bildirimYaz(env, {
      id: `gorev-onay:${id}`,
      kullanici: kullaniciAl(t),
      cihaz: kime,
      tur: 'onay',
      durum: 'bekliyor',
      gorevId: id,
      baslik: { k: 'push.izin.baslik_gorev', d: { kimden, kime } },
      govde: `${baslik}\n${kisalt(metin, 240)}`,
      zaman: simdi,
    });
    await kaydet(env, telefonKim(t), 'gorev', { id, kimden, kime, baslik });
    return json({ id });
  }
  // Ayarlar → Hesaplar / Makineler: görünen adlar (yuva adı ve yönlendirme değişmez).
  if (parca[0] === 'hesap' && parca[2] === 'ad' && parca.length === 3) {
    const g = await govde(), h = await hesapAdlandir(env, parca[1], g.ad);
    if (h) return hata(h);
    await kaydet(env, telefonKim(t), 'hesap_ad', { id: parca[1], ad: g.ad });
    return json({ ok: true });
  }
  if (p === '/makine/ad') {
    const g = await govde(), h = await makineAdlandir(env, g.eski, g.ad);
    if (h) return hata(h);
    await kaydet(env, telefonKim(t), 'makine_ad', { eski: g.eski, ad: g.ad });
    return json({ ok: true });
  }
  if (p === '/otomatik') {
    const acik = !!(await govde()).acik;
    await ayarYaz(env, 'otomatik', acik);
    await kaydet(env, telefonKim(t), `otomatik_${acik ? 1 : 0}`, null);
    return json({ ok: true });
  }
  if (p === '/uzakta') {
    const g = await govde();
    const kip = ['oto', '1', '0'].includes(g.kip) ? g.kip : g.acik ? '1' : '0';
    await env.DB.prepare("INSERT INTO ayarlar (anahtar, deger) VALUES ('uzakta', ?) ON CONFLICT(anahtar) DO UPDATE SET deger = excluded.deger").bind(kip).run();
    await kaydet(env, telefonKim(t), `uzakta_${kip}`, null);
    return json({ ok: true });
  }
  if (p === '/komut') return yeniOturum(env, t, await govde());
  if (p === '/erisim') return erisimKomutu(env, t, await govde(), ctx, komutEkle);
  if (p === '/eklenti') return eklentiIslem(env, t, await govde());
  // Mac ekran görüntüsü: Mac servisi alıp /goruntu/<komut> ile yükler; telefon GET /t/goruntu/<komut> ile bekler.
  if (p === '/ekran') {
    const cihaz = cihazAdi((await govde()).cihaz);
    if (!cihaz) return hata('hata.cihaz_gerekli');
    return komutEkle(env, t, { cihaz, tur: 'ekran' });
  }
  if (p === '/ek') return ekYukle(env, t, istek, url);
  if (parca[0] === 'izin' && parca.length === 2) return izinKarar(env, t, parca[1], await govde());
  if (parca[0] === 'komut' && parca[2] === 'durdur') {
    const k = await env.DB.prepare('SELECT cihaz FROM komutlar WHERE id = ?').bind(parca[1]).first();
    return k ? komutEkle(env, t, { cihaz: k.cihaz, tur: 'durdur', hedef: parca[1] }) : hata('hata.komut_yok', 404);
  }
  if (parca[0] === 'oturum' && oturumId(parca[1])) {
    if (parca[2] === 'mesaj') return mesajYaz(env, t, parca[1], await govde());
    if (parca[2] === 'surdur') return surdur(env, t, parca[1], await govde());
    const [o, oh] = await oturumErisimi(env, t, parca[1]);
    if (oh) return oh;
    if (parca[2] === 'gecmis') {
      // Yazışması sunucuda olmayan geçmiş oturum: Mac servisi transcript'ten yükler.
      return komutEkle(env, t, { cihaz: o.cihaz, tur: 'gecmis', cwd: o.cwd, oturum: parca[1] });
    }
    // Telefondan ad değiştirme: açık oturumda masaüstüne /rename, kapalıda Mac'te kayda yazılır.
    if (parca[2] === 'ad') {
      const ad = String((await govde()).ad || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!ad) return hata('hata.ad_bos', 400);
      await adYaz(env, parca[1], o.cihaz, ad, 'ozel');
      // İmzalıysa Mac oturumun açık olup olmadığına kendisi bakar (tek "ad" komutu).
      return o.durum === 'kapandi' || t.imzali
        ? komutEkle(env, t, { cihaz: o.cihaz, tur: 'ad', oturum: parca[1], metin: ad })
        : komutEkle(env, t, { cihaz: o.cihaz, tur: 'surdur', yer: 'masaustu', cwd: o.cwd, oturum: parca[1], metin: `/rename ${ad}` });
    }
    if (parca[2] === 'birak') { await env.DB.prepare('UPDATE oturumlar SET birak = 1 WHERE id = ?').bind(parca[1]).run(); return json({ ok: true }); }
  }
  return hata('hata.bulunamadi', 404);
}
