// Cihaz Köprüsü sunucusu: iki VS Code arasında görev ve dosya postası, ayrıca telefondan
// Claude oturumlarını izleme ve denetleme. D1 kayıtları, R2 dosya içeriklerini tutar.
// Makineler ortak ANAHTAR'la, telefon eşleştirmeyle alınan kendi anahtarıyla girer (telefon.js).
// Telefon arayüzü public/ klasöründen statik olarak sunulur.

import { gunlukOzet } from './ozet.js';
import { json, hata, yeniId, esitMi, cihazAdi, govdeOku, sha256, kaydet, kullaniciAl, sahipZorunlu, kisalt, GUVENLIK_BASLIKLARI, VARSAYILAN_KULLANICI } from './ortak.js';
import { takiliEkle, GOREV_TAKILI_MS } from './takili.js';
import { makineYonlendir } from './makine.js';
import { telefonYonlendir } from './telefon.js';
import { bildirimYaz, bildirimDurumGuncelle, bildirimMakine } from './bildirim.js';
import { ekleriTemizle } from './ekler.js';
import { herkeseBildir } from './push.js';
import { kullaniciEsitlemeMakine } from './kullanici-esitleme.js';
import { devamMakine } from './devam.js';
import { oturumSahipYaz } from './makine.js';
import { davetOlustur, davetKullan } from './davet.js';
import { kutuphaneListesi, kutuphaneGorunmeyenler, kutuphaneEkReddi } from './kutuphane.js';
import { gerekenlerListesi } from './yetenek.js';
import { yerelOzetYaz } from './gorev-yerel.js';
import { Yayin, yayinla, protokolAnahtari, baglan, olay as olayYap, olayEki } from './yayin.js';
import { telefonKimligi } from './telefon.js';
import { rutinleriTetikle, rutinGorevDurumu } from './rutin.js';
import { terminalTemizle } from './terminal.js';
import { dosyaIsTemizle } from './dosyalar.js';
import { secimOrtami, hesapAlanlari, gorevYeri, nedenAc, hesapAdlandir, makineAdlandir } from './hesap.js';

export { Yayin };

const AZAMI_BOYUT = 100 * 1024 * 1024;
const DOSYA_OMRU = 7 * 24 * 3600 * 1000;
const OLAY_OMRU = 7 * 24 * 3600 * 1000;
const GOREV_DURUMLARI = ['bekliyor', 'basladi', 'bitti', 'reddedildi', 'iptal'];

async function gorevGetir(env, id) {
  return env.DB.prepare('SELECT * FROM gorevler WHERE id = ?').bind(id).first();
}

async function nabiz(env, govde) {
  const ad = cihazAdi(govde.cihaz);
  if (!ad) return hata('cihaz adı geçersiz');
  await env.DB.prepare(
    'INSERT INTO cihazlar (ad, platform, son) VALUES (?, ?, ?) ON CONFLICT(ad) DO UPDATE SET platform = excluded.platform, son = excluded.son'
  ).bind(ad, String(govde.platform || '').slice(0, 32), Date.now()).run();
  return json({ ok: true });
}

// Cihazların hesap kullanımı (eklenti verisinden): görevi en boş hesaba vermek için (MCP sec, mcp/isci-sec.js).
async function kullanimlar(env) {
  const { results } = await env.DB.prepare('SELECT cihaz, veri, guncel FROM eklenti').all();
  const kullanim = {};
  for (const r of results) { try { const k = JSON.parse(r.veri || '{}').kullanim; if (k) kullanim[r.cihaz] = { ...k, guncel: r.guncel }; } catch {} }
  return json({ simdi: Date.now(), kullanim });
}

async function durum(env, url) {
  const cihaz = cihazAdi(url.searchParams.get('cihaz'));
  if (!cihaz) return hata('cihaz adı geçersiz');
  const once = Number(url.searchParams.get('since')) || 0;
  const simdi = Date.now();
  const [gorevler, dosyalar, ayarlar, abonelik] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM gorevler WHERE guncel > ? ORDER BY guncel DESC LIMIT 200').bind(once),
    env.DB.prepare('SELECT * FROM dosyalar WHERE guncel > ? ORDER BY guncel DESC LIMIT 500').bind(once),
    env.DB.prepare("SELECT anahtar, deger FROM ayarlar WHERE anahtar IN ('otomatik', 'acil')"),
    abonelikSorgusu(env, simdi),
  ]);
  const ayarMap = Object.fromEntries(ayarlar.results.map(r => [r.anahtar, r.deger]));
  // Hesap odaklı alanlar yalnız eklenir (eski istemci görmez): hesaplar (hesap başına tek kota), yuvalar
  // (yuva → hesap), isler (yuva başına çalışan iş); secim=1 ise klasorler (yuva başına bilinen klasör adları, dosya puanı).
  const o = await secimOrtami(env, { klasorler: url.searchParams.get('secim') === '1', taban: true, simdi, ayar: { acil: ayarMap.acil === '1' } });
  // En yeniler alınır, eskiden yeniye sıralanıp verilir.
  return json({ simdi, otomatik: ayarMap.otomatik !== '0', cihazlar: o.cihazlar, gorevler: gorevler.results.reverse().map(g => takiliEkle(nedenAc(g), simdi)), dosyalar: dosyalar.results.reverse(),
    ...hesapAlanlari(o), ...(o.klasorler ? { klasorler: o.klasorler } : {}),
    abonelikIsleri: abonelikIsleri(abonelik.results),
  });
}

// Kural E1 (kendi kipi): abonelik hesabı başına, tüm bilgisayarlarda aynı anda çalışan iş. Görevi başlatan işçi hesabını
// (abonelik: 'anthropic:claude', 'openai:codex', 'google:gemini') ve sınırı (1 ya da 2) "basladi" isteğinde verir; sunucu
// hesabı görev satırına yazar. Sayıma yalnız nabzı süren işler girer: 15 dakikadır nabız göndermeyen (bilgisayarı kapanmış,
// çevrimdışı ya da takılı) iş sayılmaz (takili.js GOREV_TAKILI_MS). API işçileri ve bizim kipi hesap vermez, sınır yoktur.
const ABONELIK_KIMLIGI = /^[a-z][a-z0-9-]{0,31}:[a-z][a-z0-9-]{0,31}$/;
const abonelikSorgusu = (env, simdi) => env.DB.prepare(
  "SELECT abonelik, kime, COUNT(*) AS n FROM gorevler WHERE abonelik IS NOT NULL AND durum = 'basladi' AND guncel > ? GROUP BY abonelik, kime"
).bind(simdi - GOREV_TAKILI_MS);
// { hesap: { yuva: çalışan iş } }
function abonelikIsleri(satirlar = []) {
  const o = {};
  for (const r of satirlar) (o[r.abonelik] ||= {})[r.kime] = r.n;
  return o;
}

const GOREV_MODELLERI = ['opus', 'sonnet', 'haiku', 'fable'];
// Claude dışı sağlayıcıların model kimlikleri (ortak/modeller.json: gemini-4-argon, gpt-6-luna, opencode/…:free).
// İşçi kendi listesine göre yeniden denetler; burada yalnız biçim.
const gorevModeli = m => (GOREV_MODELLERI.includes(m) || (typeof m === 'string' && /^[a-z][\w.-]{0,60}(\/[\w.:-]{1,60}){0,2}$/i.test(m)) ? m : null);
const GOREV_EFORLARI = ['low', 'medium', 'high', 'xhigh', 'max'];

async function gorevOlustur(env, govde) {
  const kimden = cihazAdi(govde.kimden), kime = cihazAdi(govde.kime);
  if (!kimden || !kime) return hata('kimden/kime geçersiz');
  const baslik = String(govde.baslik || '').trim().slice(0, 200);
  const metin = String(govde.metin || '').trim().slice(0, 50000);
  if (!baslik || !metin) return hata('başlık ve metin gerekli');
  const id = yeniId(), simdi = Date.now();
  // ekip_imza: gönderen makinenin ekip anahtarıyla attığı imza (sunucu doğrulamaz; alıcı doğrulayıp
  // kendi makinelerinden geldiğini anlarsa onaysız başlatabilir, bkz. mcp/ekip.js).
  // hesap, makine, sabit, neden: gönderenin seçimi (hesap ve sabit ekip imzasına girer; makine ve neden gösterim). Yoksa yuvadan.
  // kullanici: eski kayıtlardaki sahip alanı; tek kullanıcıda herkes aynı kişidir, verilmezse varsayılan.
  const yer = await gorevYeri(env, kime, govde);
  const kullanici = VARSAYILAN_KULLANICI;
  // Kütüphane eki yalnız var olan kayıtlardan; işçi imzadan yine denetler.
  const kutup = kutuphaneListesi(govde.kutuphane);
  if ((await kutuphaneGorunmeyenler(env, kutup, sahipZorunlu(kullanici))).length) return kutuphaneEkReddi();
  const ekipImza = /^[0-9a-f]{64}$/.test(govde.ekip_imza || '') ? govde.ekip_imza : null;
  await env.DB.prepare(
    'INSERT INTO gorevler (id, kimden, kime, baslik, metin, proje, durum, olusma, guncel, kutuphane, ekip_imza, model, efor, gerekenler, hesap, makine, sabit, neden, kullanici, kaynak) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kimden, kime, baslik, metin, String(govde.proje || '').slice(0, 200) || null, 'bekliyor', simdi, simdi,
    kutup, ekipImza,
    gorevModeli(govde.model), GOREV_EFORLARI.includes(govde.efor) ? govde.efor : null, gerekenlerListesi(govde.gerekenler),
    yer.hesap, yer.makine, yer.sabit, yer.neden, sahipZorunlu(kullanici), ['havuz', 'rutin', 'devir'].includes(govde.kaynak) ? govde.kaynak : 'devir').run();
  if (!ekipImza) {
    await bildirimYaz(env, {
      id: `gorev-onay:${id}`,
      kullanici: sahipZorunlu(kullanici),
      cihaz: kime,
      tur: 'onay',
      durum: 'bekliyor',
      gorevId: id,
      baslik: { k: 'push.izin.baslik_gorev', d: { kimden, kime } },
      govde: `${baslik}\n${kisalt(metin, 240)}`,
      zaman: simdi,
    });
  }
  return json({ id });
}

async function gorevGuncelle(env, id, govde) {
  const g = await gorevGetir(env, id);
  if (!g) return hata('görev yok', 404);
  const yeni = String(govde.durum || '');
  if (!GOREV_DURUMLARI.includes(yeni)) return hata('durum geçersiz');
  const cihaz = cihazAdi(govde.cihaz);
  // Alıcı görevi yürütür; gönderen yalnız iptal edebilir.
  if (yeni === 'iptal' ? cihaz !== g.kimden : cihaz !== g.kime) return hata('bu cihaz bu durumu veremez', 403);
  const rapor = govde.rapor == null ? g.rapor : String(govde.rapor).slice(0, 50000);
  // 'basladi' yalnız bekleyen görevden alınır (masaüstü ile VS Code eklentisi aynı görevi iki kez başlatmasın); başlamış
  // görevde yalnız raporlu yeniden yazım (servisin yarıda kalan oturumu sürdürmesi) geçer.
  // Kural E1 (kendi kipi): abonelik verilmişse aynı hesabın tüm bilgisayarlardaki çalışan işleri sınırı geçemez; denetim ve
  // yazım tek UPDATE'tir (iki bilgisayar aynı anda başlatsa da biri kalır). Yarıda kalan görevin sürdürülmesi denetlenmez.
  if (yeni === 'basladi') {
    const abonelik = ABONELIK_KIMLIGI.test(String(govde.abonelik || '')) ? govde.abonelik : null;
    const sinir = Math.floor(Number(govde.sinir)) >= 2 ? 2 : 1;
    const simdi = Date.now();
    const r = await env.DB.prepare(`UPDATE gorevler SET durum = ?, rapor = ?, guncel = ?, abonelik = COALESCE(?, abonelik) WHERE id = ? AND (
        (durum = 'basladi' AND ? = 1)
        OR (durum = 'bekliyor' AND (? IS NULL OR (SELECT COUNT(*) FROM gorevler g2 WHERE g2.abonelik = ? AND g2.durum = 'basladi' AND g2.id != ? AND g2.guncel > ?) < ?)))`)
      .bind(yeni, rapor, simdi, abonelik, id, govde.rapor == null ? 0 : 1, abonelik, abonelik, id, simdi - GOREV_TAKILI_MS, sinir).run();
    if (!r.meta?.changes) {
      if (abonelik && (await gorevGetir(env, id))?.durum === 'bekliyor') return hata('hata.abonelik_dolu', 409, { n: sinir });
      return hata('hata.gorev_baslamis', 409);
    }
  } else {
    await env.DB.prepare('UPDATE gorevler SET durum = ?, rapor = ?, guncel = ? WHERE id = ?')
      .bind(yeni, rapor, Date.now(), id).run();
  }
  if (yeni === 'basladi' || yeni === 'iptal') {
    await bildirimDurumGuncelle(env, { id: `gorev-onay:${id}`, gorevId: id }, { durum: yeni, okundu: 1 });
  } else if (yeni === 'bitti' || yeni === 'reddedildi') {
    await bildirimDurumGuncelle(env, { id: `gorev-onay:${id}`, gorevId: id }, { durum: yeni, okundu: 1 });
    await bildirimYaz(env, {
      id: `gorev:${id}`,
      kullanici: kullaniciAl(g),
      cihaz: g.kime,
      tur: yeni === 'bitti' ? 'gorev' : 'hata',
      durum: yeni,
      gorevId: id,
      oturum: g.oturum || null,
      baslik: { k: `push.gorev.baslik_${yeni}`, d: { kime: g.kime } },
      govde: `${g.baslik}${rapor ? `\n${String(rapor).slice(0, 300)}` : ''}`,
    });
  }
  // Rutin görevinde rutinin son durumu yazılır ve bildirimi rutin ayarına göre o gönderir.
  if (await rutinGorevDurumu(env, g, yeni, rapor)) return json({ ok: true });
  if (['basladi', 'bitti', 'reddedildi'].includes(yeni)) {
    await herkeseBildir(env, { tur: 'gorev', cihaz: g.kime, kaynak: g.kaynak || (g.rutin ? 'rutin' : 'gorev'), isci: !!g.oturum, asama: yeni, etiket: `gorev-${id}`, baslik: { k: `push.gorev.baslik_${yeni}`, d: { kime: g.kime } }, govde: `${g.baslik}${rapor && yeni !== 'basladi' ? `\n${String(rapor).slice(0, 200)}` : ''}` });
  }
  return json({ ok: true });
}

// Görevi yürüten servisin nabzı (yerel/servis.js gorevBagla, 5 dakikada bir): görev takılı sayılmaz,
// ilerleme ("Çalışıyor · 12 adım · son: …") görev "basladi" iken rapor alanında görünür. Bildirim gönderilmez.
async function gorevNabiz(env, id, govde) {
  const g = await gorevGetir(env, id);
  if (!g) return hata('görev yok', 404);
  if (cihazAdi(govde.cihaz) !== g.kime) return hata('yalnız alıcı', 403);
  const ilerleme = govde.ilerleme == null ? null : String(govde.ilerleme).slice(0, 500);
  // oturum: görevi yürüten Claude oturumu; oturum görevin sahibine bağlanır (izinleri ve olayları ona gider).
  const oturum = /^[\w-]{1,64}$/.test(String(govde.oturum || '')) ? govde.oturum : null;
  await env.DB.prepare("UPDATE gorevler SET guncel = ?, rapor = COALESCE(?, rapor), oturum = COALESCE(?, oturum) WHERE id = ? AND durum = 'basladi'")
    .bind(Date.now(), ilerleme, oturum, id).run();
  if (oturum) await env.DB.prepare('UPDATE oturumlar SET kaynak = ? WHERE id = ? AND kaynak IN (\'gorev\', \'isci\', \'devir\', \'havuz\', \'rutin\')')
    .bind(g.kaynak || (g.rutin ? 'rutin' : 'gorev'), oturum).run();
  if (oturum) await oturumSahipYaz(env, oturum, kullaniciAl(g));
  return json({ ok: true });
}

// İşçinin gerçek modeli (mcp/istemci.js gorevModeli): yalnız alıcı, yalnız başlamış görevde, model alanına yazılır.
async function gorevModelYaz(env, id, govde) {
  const g = await gorevGetir(env, id);
  if (!g) return hata('görev yok', 404);
  if (cihazAdi(govde.cihaz) !== g.kime) return hata('yalnız alıcı', 403);
  const model = gorevModeli(govde.model);
  if (!model) return hata('model geçersiz');
  await env.DB.prepare("UPDATE gorevler SET model = ? WHERE id = ? AND durum = 'basladi'").bind(model, id).run();
  return json({ ok: true });
}

// Dosyanın sahip alanı (eski kayıtlarla uyum): görev ekiyse görevin sahibi, yoksa varsayılan.
const dosyaSahibi = (gorevSatiri) => (gorevSatiri ? kullaniciAl(gorevSatiri) : VARSAYILAN_KULLANICI);

async function dosyaYukle(env, istek, url) {
  const p = url.searchParams;
  const kimden = cihazAdi(p.get('kimden')), kime = cihazAdi(p.get('kime'));
  if (!kimden || !kime) return hata('kimden/kime geçersiz');
  const ad = String(p.get('ad') || '').replace(/\\/g, '/');
  if (!ad || ad.length > 500 || ad.startsWith('/') || ad.split('/').some(s => s === '..' || s === '')) return hata('dosya adı geçersiz');
  const boyut = Number(istek.headers.get('content-length'));
  if (!Number.isFinite(boyut)) return hata('content-length gerekli', 411);
  if (boyut > AZAMI_BOYUT) return hata('dosya 100 MB sınırını aşıyor', 413);
  const gorev = p.get('gorev') || null;
  const gs = gorev ? await gorevGetir(env, gorev) : null;
  if (gorev && !gs) return hata('görev yok', 404);
  const kullanici = dosyaSahibi(gs);
  const id = yeniId(), simdi = Date.now();
  await env.DOSYA.put(id, istek.body);
  await env.DB.prepare(
    'INSERT INTO dosyalar (id, kimden, kime, ad, grup, gorev, boyut, durum, olusma, guncel, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kimden, kime, ad, p.get('grup') || null, gorev, boyut, 'bekliyor', simdi, simdi, sahipZorunlu(kullanici)).run();
  return json({ id });
}

// Tailscale üzerinden doğrudan giden dosyanın kaydı (mcp/istemci.js dogrudanGonder): içerik R2'ye
// hiç gelmez, alıcı zaten almıştır; kayıt panelde ve telefonda görünsün diye "alindi" olarak düşülür.
async function dosyaDogrudan(env, govde) {
  const kimden = cihazAdi(govde.kimden), kime = cihazAdi(govde.kime);
  if (!kimden || !kime) return hata('kimden/kime geçersiz');
  const ad = String(govde.ad || '').replace(/\\/g, '/');
  if (!ad || ad.length > 500 || ad.startsWith('/') || ad.split('/').some(s => s === '..' || s === '')) return hata('dosya adı geçersiz');
  const boyut = Number(govde.boyut);
  if (!Number.isSafeInteger(boyut) || boyut < 0) return hata('boyut geçersiz');
  const gorev = govde.gorev ? String(govde.gorev) : null;
  const gs = gorev ? await gorevGetir(env, gorev) : null;
  if (gorev && !gs) return hata('görev yok', 404);
  const kullanici = dosyaSahibi(gs);
  const id = yeniId(), simdi = Date.now();
  await env.DB.prepare(
    'INSERT INTO dosyalar (id, kimden, kime, ad, grup, gorev, boyut, durum, olusma, guncel, kullanici) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kimden, kime, ad, govde.grup ? String(govde.grup).slice(0, 200) : null, gorev, boyut, 'alindi', simdi, simdi, sahipZorunlu(kullanici)).run();
  return json({ id });
}

// İndirme: kimliği doğrulanmış her makine (tek kullanıcı, ortak liste).
async function dosyaIndir(env, id) {
  if (!/^[0-9a-f]{16}$/.test(String(id || ''))) return hata('dosya yok ya da süresi doldu', 404);
  const d = await env.DB.prepare('SELECT kime FROM dosyalar WHERE id = ?').bind(id).first();
  if (!d) return hata('dosya yok ya da süresi doldu', 404);
  const nesne = await env.DOSYA.get(id);
  if (!nesne) return hata('dosya yok ya da süresi doldu', 404);
  return new Response(nesne.body, { headers: { ...GUVENLIK_BASLIKLARI, 'content-type': 'application/octet-stream', 'content-length': String(nesne.size) } });
}

async function dosyaAlindi(env, id, govde) {
  const d = await env.DB.prepare('SELECT * FROM dosyalar WHERE id = ?').bind(id).first();
  if (!d) return hata('dosya yok', 404);
  if (cihazAdi(govde.cihaz) !== d.kime) return hata('yalnız alıcı onaylar', 403);
  await env.DOSYA.delete(id);
  await env.DB.prepare("UPDATE dosyalar SET durum = 'alindi', guncel = ? WHERE id = ?").bind(Date.now(), id).run();
  return json({ ok: true });
}

async function temizle(env) {
  const gun = Date.now() - 24 * 3600 * 1000;
  for (const n of (await env.DOSYA.list({ prefix: 'goruntu/' })).objects) if (n.uploaded.getTime() < gun) await env.DOSYA.delete(n.key);
  const sinir = Date.now() - DOSYA_OMRU;
  const { results } = await env.DB.prepare("SELECT id FROM dosyalar WHERE durum = 'bekliyor' AND olusma < ?").bind(sinir).all();
  for (const { id } of results) await env.DOSYA.delete(id);
  await env.DB.prepare("UPDATE dosyalar SET durum = 'suresi_doldu', guncel = ? WHERE durum = 'bekliyor' AND olusma < ?")
    .bind(Date.now(), sinir).run();
  const eski = Date.now() - OLAY_OMRU;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM olaylar WHERE zaman < ?').bind(eski),
    env.DB.prepare("DELETE FROM izinler WHERE guncel < ?").bind(eski),
    env.DB.prepare("DELETE FROM mesajlar WHERE guncel < ?").bind(eski),
    env.DB.prepare("DELETE FROM komutlar WHERE guncel < ?").bind(eski),
    env.DB.prepare("DELETE FROM oturumlar WHERE guncel < ?").bind(Date.now() - 30 * 24 * 3600 * 1000),
    env.DB.prepare('DELETE FROM eslestirmeler WHERE bitis < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM meydanlar WHERE bitis < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM makine_davetleri WHERE bitis < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM erisim_istekleri WHERE olusma < ?').bind(eski),
    env.DB.prepare('DELETE FROM kayit WHERE zaman < ?').bind(Date.now() - 90 * 24 * 3600 * 1000),
    env.DB.prepare("UPDATE izinler SET durum = 'gecti' WHERE durum = 'bekliyor' AND olusma < ?").bind(Date.now() - 2 * 3600 * 1000),
  ]);
  // Tüketilen niyetler (göç 032; tablo yoksa atlanır): niyet 10 dakika geçerli, bir gün saklanır.
  try { await env.DB.prepare('DELETE FROM tuketilen_niyetler WHERE zaman < ?').bind(Date.now() - 24 * 3600 * 1000).run(); } catch {}
  try { await env.DB.prepare('DELETE FROM bildirimler WHERE guncel < ?').bind(Date.now() - 30 * 24 * 3600 * 1000).run(); } catch {}
  try { await env.DB.prepare('DELETE FROM devam_kayit WHERE (bitti = 1 AND zaman < ?) OR zaman < ?').bind(eski, Date.now() - 30 * 24 * 3600 * 1000).run(); } catch {}
  await ekleriTemizle(env);
}

// Makine kimliği. Her makinenin kendi anahtarı vardır (makineler tablosu, karması saklanır) ve
// cihaz adı istekten değil anahtardan gelir. Eski ortak anahtar (ANAHTAR, geçişte ANAHTAR_ESKI)
// yalnız "ortak_kapali" ayarı açılana kadar, kimliksiz (cihaz: null) olarak kabul edilir.
// Döner: { cihaz } | null.
async function makineKimligi(env, a) {
  if (!a || a.length < 16 || a.length > 200) return null;
  const m = await env.DB.prepare('SELECT cihaz, son FROM makineler WHERE ozet = ?').bind(await sha256(a)).first();
  if (m) {
    if (Date.now() - (m.son || 0) > 60000) await env.DB.prepare('UPDATE makineler SET son = ? WHERE cihaz = ?').bind(Date.now(), m.cihaz).run();
    return { cihaz: m.cihaz };
  }
  if (![env.ANAHTAR, env.ANAHTAR_ESKI].some(k => k && esitMi(a, k))) return null;
  const k = await env.DB.prepare("SELECT deger FROM ayarlar WHERE anahtar = 'ortak_kapali'").first();
  return k?.deger === '1' ? null : { cihaz: null };
}

// Kendi anahtarıyla gelen makine yalnız kendi oturumlarına, izinlerine, dosyalarına ve görevlerine dokunur.
async function sahiplikDenetle(env, kimlik, url, parca, g, y) {
  const ben = kimlik.cihaz;
  const oturum = url.searchParams.get('oturum') || g.oturum;
  if (oturum) {
    const o = await env.DB.prepare('SELECT cihaz FROM oturumlar WHERE id = ?').bind(String(oturum)).first();
    if (o && o.cihaz !== ben) return hata('başka cihazın oturumu', 403);
  }
  const tablo = { izin: 'izinler', goruntu: 'komutlar', komut: 'komutlar', terminal: 'terminal_isler' }[parca[0]];
  if (tablo && parca[1]) {
    const r = await env.DB.prepare(`SELECT cihaz FROM ${tablo} WHERE id = ?`).bind(parca[1]).first();
    if (r && r.cihaz !== ben) return hata('başka cihazın kaydı', 403);
  }
  if ((parca[0] === 'dosya' || parca[0] === 'gorev') && parca[1]) {
    const r = await env.DB.prepare(`SELECT kimden, kime FROM ${parca[0] === 'dosya' ? 'dosyalar' : 'gorevler'} WHERE id = ?`).bind(parca[1]).first();
    if (r && r.kime !== ben && r.kimden !== ben && !(y === 'GET' || y === 'HEAD')) return hata('başka cihazın kaydı', 403);
  }
  return null;
}

// Makine isteğini yazan (kendi anahtarlı makine): haberde "kim" olur, servis kendi yazdığının yankısını süzer.
const YAZAN = new WeakMap();

// Makinenin kütüphane yazmaları (Mac'teki dosya senkronu; ilk yüklemede ~1300 istek) ve eşitleme damgası tek tek
// yayınlanmaz: senkron turu bitince /kutuphane/esitlendi tek bir {kaynak:'kutuphane'} haberi verir (kutuphane.js).
// Terminal çıktısı ve dosya işinin makine tarafı (saniyede birkaç yazma) genel yayına girmez: işleyici yalnız işi
// başlatan telefona hedefli haber verir (terminal.js, dosyalar.js; olayli ile).
const sessizYol = yol => yol === '/kutuphane' || yol.startsWith('/kutuphane/') || yol.startsWith('/terminal/') || yol.startsWith('/dosya-is/');

async function yonlendir(istek, env, ctx) {
  const url = new URL(istek.url);
  if (url.pathname === '/saglik') return json({ ok: true });
  if (url.pathname === '/canli') {
    if (istek.headers.get('upgrade') !== 'websocket') return hata('websocket bekleniyor', 426);
    const anahtar = protokolAnahtari(istek);
    // Makine bağlantısı kendi adıyla etiketlenir: "Cihazı at" yalnız o makinenin bağlantılarını keser.
    const m = await makineKimligi(env, anahtar);
    if (m) return baglan(env, istek, m.cihaz ? `makine:${m.cihaz}` : 'makine');
    const t = anahtar && await telefonKimligi(env, anahtar);
    return t ? baglan(env, istek, `telefon:${t.id}`) : hata('hata.yetkisiz', 401);
  }
  // Yeni bilgisayar davet koduyla katılır (anahtarı henüz yok; kapı anahtarı yine gerekir).
  if (url.pathname === '/makine/katil' && istek.method === 'POST') return davetKullan(env, await govdeOku(istek), ctx, istek);
  if (url.pathname.startsWith('/t/')) { let g; return telefonYonlendir(istek, env, ctx, url, () => (g ??= govdeOku(istek))); }
  const yetki = istek.headers.get('authorization') || '';
  const kimlik = yetki.startsWith('Bearer ') ? await makineKimligi(env, yetki.slice(7)) : null;
  if (!kimlik) return hata('yetkisiz', 401);
  if (kimlik.cihaz) YAZAN.set(istek, kimlik.cihaz);

  const parca = url.pathname.split('/').filter(Boolean);
  const y = istek.method;
  let g;
  const hamGovde = () => (g ??= govdeOku(istek));
  // Kendi anahtarı olan makinede cihaz/kimden her zaman anahtarın cihazıdır (istekteki yok sayılır).
  const govde = kimlik.cihaz ? async () => ({ ...(await hamGovde()), cihaz: kimlik.cihaz, kimden: kimlik.cihaz }) : hamGovde;
  if (kimlik.cihaz) {
    url.searchParams.set('cihaz', kimlik.cihaz);
    if (url.searchParams.has('kimden')) url.searchParams.set('kimden', kimlik.cihaz);
    // Gövde sahiplik denetiminden kaçırılamasın: ham (JPEG) gövdeli tek uç dışında POST yalnız JSON.
    const jsonGovde = (istek.headers.get('content-type') || '').startsWith('application/json');
    if (y === 'POST' && !jsonGovde && parca[0] !== 'goruntu') return hata('gövde JSON olmalı', 415);
    const h = await sahiplikDenetle(env, kimlik, url, parca, y === 'POST' && jsonGovde ? await hamGovde() : {}, y);
    if (h) return h;
  }

  // Ortak anahtardan makine başına anahtara geçiş (kopru anahtar-ayir): yalnız ortak anahtarla.
  if (y === 'POST' && url.pathname === '/makine/anahtar') {
    if (kimlik.cihaz) return hata('bu makinenin zaten kendi anahtarı var', 409);
    const cihaz = cihazAdi((await govde()).cihaz);
    if (!cihaz) return hata('cihaz adı geçersiz');
    const yeni = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
    await env.DB.prepare('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?) ON CONFLICT(cihaz) DO UPDATE SET ozet = excluded.ozet, olusma = excluded.olusma')
      .bind(cihaz, await sha256(yeni), Date.now()).run();
    await kaydet(env, cihaz, 'makine_anahtari', null);
    ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: `makine-${cihaz}`, baslik: { k: 'push.makine_anahtari.baslik' }, govde: { k: 'push.makine_anahtari.govde', d: { cihaz } } }));
    return json({ anahtar: yeni });
  }
  // Ortak anahtarı kapatma: yalnız kendi anahtarı olan makine (kopru ortak-kapat).
  if (y === 'POST' && url.pathname === '/makine/ortak-kapat') {
    if (!kimlik.cihaz) return hata('önce bu makineye kendi anahtarını verin', 409);
    const eksik = await env.DB.prepare('SELECT ad FROM cihazlar WHERE son > ? AND ad NOT IN (SELECT cihaz FROM makineler)').bind(Date.now() - 24 * 3600 * 1000).all();
    if (eksik.results.length && !(await govde()).zorla) return hata(`kendi anahtarı olmayan cihaz var: ${eksik.results.map(r => r.ad).join(', ')}`, 409);
    await env.DB.prepare("INSERT INTO ayarlar (anahtar, deger) VALUES ('ortak_kapali', '1') ON CONFLICT(anahtar) DO UPDATE SET deger = '1'").run();
    await kaydet(env, kimlik.cihaz, 'ortak_anahtar_kapat', null);
    return json({ ok: true });
  }

  if (y === 'POST' && url.pathname === '/makine/davet') return davetOlustur(env, kimlik, await hamGovde());
  if (y === 'POST' && url.pathname === '/nabiz') return nabiz(env, await govde());
  if (y === 'GET' && url.pathname === '/durum') return durum(env, url);
  if (y === 'GET' && url.pathname === '/kullanim') return kullanimlar(env);
  if (y === 'POST' && url.pathname === '/gorev') return gorevOlustur(env, await govde());
  // Mac içi görevlerin telefon özeti (görev yerelde durur; bkz. gorev-yerel.js).
  if (y === 'POST' && url.pathname === '/gorev-yerel') return yerelOzetYaz(env, await govde());
  // Hesap ve makine adları (masaüstü Ayarlar); telefondaki /t/hesap/:id/ad ve /t/makine/ad ile aynı.
  if (y === 'POST' && parca[0] === 'hesap' && parca[2] === 'ad' && parca.length === 3) {
    const g = await govde(), h = await hesapAdlandir(env, parca[1], g.ad);
    if (h) return hata(h);
    await kaydet(env, `makine:${kimlik.cihaz || '?'}`, 'hesap_ad', { id: parca[1], ad: g.ad });
    return json({ ok: true });
  }
  if (y === 'POST' && url.pathname === '/makine/ad') {
    const g = await govde(), h = await makineAdlandir(env, g.eski, g.ad);
    if (h) return hata(h);
    await kaydet(env, `makine:${kimlik.cihaz || '?'}`, 'makine_ad', { eski: g.eski, ad: g.ad });
    return json({ ok: true });
  }
  if (parca[0] === 'gorev' && parca.length === 2) {
    if (y === 'GET') {
      const g = await gorevGetir(env, parca[1]);
      if (!g) return hata('görev yok', 404);
      return json(takiliEkle(nedenAc(g)));
    }
    if (y === 'POST') return gorevGuncelle(env, parca[1], await govde());
  }
  if (y === 'POST' && parca[0] === 'gorev' && parca[2] === 'nabiz' && parca.length === 3) return gorevNabiz(env, parca[1], await govde());
  if (y === 'POST' && parca[0] === 'gorev' && parca[2] === 'model' && parca.length === 3) return gorevModelYaz(env, parca[1], await govde());
  if (y === 'PUT' && url.pathname === '/dosya') return dosyaYukle(env, istek, url);
  if (y === 'POST' && url.pathname === '/dosya/dogrudan') return dosyaDogrudan(env, await govde());
  if (parca[0] === 'dosya' && parca.length === 2 && (y === 'GET' || y === 'HEAD')) {
    const yanit = await dosyaIndir(env, parca[1]);
    return y === 'HEAD' ? new Response(null, yanit) : yanit;
  }
  if (y === 'POST' && parca[0] === 'dosya' && parca[2] === 'alindi') return dosyaAlindi(env, parca[1], await govde());
  const esit = await kullaniciEsitlemeMakine(env, y, parca, url, govde);
  if (esit) return esit;
  const dv = await devamMakine(env, y, parca, url, govde);
  if (dv) return dv;
  const bm = await bildirimMakine(env, ctx, y, parca, url, govde, kimlik);
  if (bm) return bm;
  const yanit = await makineYonlendir(istek, env, ctx, url, govde);
  if (yanit) return yanit;
  return hata('bulunamadı', 404);
}

// Kapı: Cloudflare'de kapı anahtarı (KAPI_ID + KAPI_GIZLI) taşımayan her istek 404 alır; telefon
// arayüzü dahil dışarıdan hiçbir şey görünmez. Anahtar ayar.cf_erisim'de durur (mcp/istemci.js erisimBasliklari).
const esit = (a, b) => {
  const x = new TextEncoder().encode(a || ''), y = new TextEncoder().encode(b || '');
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
};
// Tarayıcı WebSocket'e başlık ekleyemez: Bridg3 uygulaması kapı anahtarını alt protokol listesinde
// "kapi.<id>.<gizli>" olarak taşır (bkz. yayin.js protokolAnahtari, public/ayarlar.js canliBaglan).
const protokolKapisi = istek => (istek.headers.get('sec-websocket-protocol') || '').split(',')
  .map(s => s.trim()).find(s => s.startsWith('kapi.'))?.split('.') || [];
const kapidanGecer = (istek, env) => {
  if (!env.KAPI_ID) return true;
  const [, id, gizli] = istek.headers.get('x-kopru-kapi-id') ? [, istek.headers.get('x-kopru-kapi-id'), istek.headers.get('x-kopru-kapi')] : protokolKapisi(istek);
  return esit(id, env.KAPI_ID) && esit(gizli, env.KAPI_GIZLI);
};

// Bridg3 Android uygulaması (Capacitor) sayfayı https://localhost kökeninden açar; API'yi çapraz
// köken çağırır. Yalnız bu köken izinlidir. Ön kontrol (OPTIONS) başlık taşımadığı için kapıdan önce cevaplanır.
const UYGULAMA_KOKENI = 'https://localhost';
const corsEkle = yanit => {
  if (yanit.status === 101) return yanit;
  const y = new Response(yanit.body, yanit);
  y.headers.set('access-control-allow-origin', UYGULAMA_KOKENI);
  y.headers.append('vary', 'origin');
  return y;
};

const islem = {
  async fetch(istek, env, ctx) {
    const uygulama = istek.headers.get('origin') === UYGULAMA_KOKENI;
    if (uygulama && istek.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        'access-control-allow-origin': UYGULAMA_KOKENI,
        'access-control-allow-methods': 'GET, POST, PUT, DELETE',
        'access-control-allow-headers': 'authorization, content-type, x-onay, x-kopru-kapi-id, x-kopru-kapi',
        'access-control-max-age': '86400', vary: 'origin',
      } });
    }
    const yanit = await islem.ic(istek, env, ctx);
    return uygulama ? corsEkle(yanit) : yanit;
  },
  async ic(istek, env, ctx) {
    try {
      if (!kapidanGecer(istek, env)) return new Response('Not found', { status: 404 });
      if (istek.method === 'GET' && env.ASSETS) {
        const dosya = await env.ASSETS.fetch(istek);
        if (dosya.status !== 404) return dosya;
      }
      const yanit = await yonlendir(istek, env, ctx);
      // Her başarılı yazmadan sonra canlı bağlı herkese haber: telefonlar yeniler, Mac servisi
      // (telefondan gelen yazmalarda) komutları hemen alır. İşleyici ayrıntı iliştirdiyse (olayli: kaynak, id,
      // cihaz, hedef) o kullanılır; hedef verilmişse yalnız o bağlantılara gider, yok: true ise hiç gitmez.
      const yol = new URL(istek.url).pathname, ek = olayEki(yanit);
      if (yanit.status < 300 && (ek ? !ek.yok : istek.method !== 'GET' && !sessizYol(yol))) {
        ctx.waitUntil(yayinla(env, olayYap(yol, { kim: YAZAN.get(istek), ...ek }), ek?.hedef));
      }
      return yanit;
    } catch (e) {
      console.error('sunucu hatası', e.stack || e.message);
      return hata('hata.sunucu', 500);
    }
  },
  async scheduled(olay, env, ctx) {
    // */5: zamanı gelen rutinler (rutin.js) ve terminal artıkları (terminal.js); 0 17: günlük özet; 17 3: temizlik.
    ctx.waitUntil(olay.cron === '*/5 * * * *' ? Promise.all([rutinleriTetikle(env), terminalTemizle(env), dosyaIsTemizle(env)]) : olay.cron === '0 17 * * *' ? gunlukOzet(env) : temizle(env));
  },
};

export default islem;
