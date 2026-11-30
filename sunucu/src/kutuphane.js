// Kütüphane: kategorili MD talimatları (rol, kural, proje bağlamı, şablon). Telefon ve makineler
// okur/yazar; görevler kayıt kimlikleriyle başvurur. Sunucu imzayı yalnız saklar: makine kayıtları
// ekip anahtarıyla (HMAC), telefon kayıtları güvenilen telefonun ECDSA imzasıyla imzalıdır ve
// içerik göreve eklenmeden önce işi yapan makinede doğrulanır (mcp/ekip.js).
// Tek ortak kütüphane: tüm kayıtlar tek listede görünür. Eski kayıtlardaki kullanici/paylasilan alanları saklanır
// (veri taşınmaz, silinmez) ama süzgeç değildir; yazımda mevcut kaydın sahibi korunur. Alanlar imzaya girmeye devam
// eder (ekip.js kayitAlanlari, telefon niyeti).

import { json, hata, yeniId, kisalt, cihazAdi, VARSAYILAN_KULLANICI } from './ortak.js';
import { katla, araMetni } from '../public/katla.js';
import { olayli } from './yayin.js';

const AZAMI_ICERIK = 50000;
const ARAMA_SINIRI = 50;
const ESITLENDI = 'kutuphane_esitlendi'; // ayarlar: Mac'teki dosya senkronunun son başarılı turu (ms)

// Ad, kategori ve içerikte arama. Türkçe harfler JS'te katlanır (public/katla.js): ara sütunu katlanmış
// "ad\nkategori\niçerik"tir (goc-023), aranan metin de aynı biçimde katlanıp LIKE ile aranır. Katlama uzunluğu
// koruduğundan ara'daki konum içerikteki konumdur. Ad eşleşmeleri önce gelir; içerikte bulunan yerden kısa
// bir parça (eslesme) döner. ara'sı henüz doldurulmamış eski kayıtlarda eski arama (yalnız ASCII katlamalı) sürer.
async function ara(env, ham) {
  const kac = s => `%${s.replace(/[!%_]/g, c => `!${c}`)}%`;
  const k = katla(ham), q = kac(k), eskiQ = kac(ham);
  const { results } = await env.DB.prepare(
    `SELECT id, kategori, ad, length(icerik) AS boyut, kaynak, guncel, kullanici, paylasilan,
       CASE WHEN ara IS NULL THEN
         CASE WHEN instr(lower(icerik), lower(?)) > 0 THEN substr(icerik, max(1, instr(lower(icerik), lower(?)) - 40), 140) END
       ELSE
         CASE WHEN instr(substr(ara, length(ad) + length(kategori) + 3), ?) > 0
           THEN substr(icerik, max(1, instr(substr(ara, length(ad) + length(kategori) + 3), ?) - 40), 140) END
       END AS eslesme
     FROM kutuphane
     WHERE (ara LIKE ? ESCAPE '!' OR (ara IS NULL AND (ad LIKE ? ESCAPE '!' OR kategori LIKE ? ESCAPE '!' OR icerik LIKE ? ESCAPE '!')))
     ORDER BY (CASE WHEN ara IS NULL THEN ad LIKE ? ESCAPE '!' ELSE instr(ara, ?) BETWEEN 1 AND length(ad) END) DESC, kategori, ad LIMIT ${ARAMA_SINIRI}`
  ).bind(ham, ham, k, k, q, eskiQ, eskiQ, eskiQ, eskiQ, k).all();
  return results;
}

// Göçten önce yazılmış kayıtların ara sütununu doldurur (yönetim ucu POST /kutuphane/ara-doldur; Mac'teki
// senkron her turda kalan 0 olana dek çağırır). Bir çağrıda en çok n kayıt: Worker CPU sınırına takılmasın.
const DOLDUR_PARCA = 50;
async function araDoldur(env, n = DOLDUR_PARCA) {
  const { results } = await env.DB.prepare('SELECT id, kategori, ad, icerik FROM kutuphane WHERE ara IS NULL LIMIT ?').bind(n).all();
  if (results.length) await env.DB.batch(results.map(k => env.DB.prepare('UPDATE kutuphane SET ara = ? WHERE id = ?').bind(araMetni(k), k.id)));
  const kalan = await env.DB.prepare('SELECT COUNT(*) AS n FROM kutuphane WHERE ara IS NULL').first();
  return { dolduruldu: results.length, kalan: kalan?.n || 0 };
}

// Kategori başına belge sayısı (parçalı kayıt "Ad (i/n)" bir belge sayılır) ve son eşitleme.
async function ozet(env) {
  const [k, e] = await env.DB.batch([
    env.DB.prepare(`SELECT kategori, SUM(CASE WHEN ad GLOB '* ([0-9]*/[0-9]*)' AND ad NOT GLOB '* (1/[0-9]*)' THEN 0 ELSE 1 END) AS sayi,
      COUNT(*) AS kayit, SUM(length(icerik)) AS boyut, MAX(guncel) AS guncel FROM kutuphane GROUP BY kategori ORDER BY kategori`),
    env.DB.prepare('SELECT deger FROM ayarlar WHERE anahtar = ?').bind(ESITLENDI),
  ]);
  const kategoriler = k.results;
  return {
    belge: kategoriler.reduce((t, x) => t + x.sayi, 0), kayit: kategoriler.reduce((t, x) => t + x.kayit, 0), kategoriler,
    esitlendi: Number(e.results[0]?.deger) || null, guncel: Math.max(0, ...kategoriler.map(x => x.guncel || 0)) || null,
  };
}

// Görevin başvurduğu kütüphane kayıtları: en çok 10 kimlik, JSON metin ya da null.
// Telefondan tek kayıt yazma/silme haber verir (kimliğiyle); makinenin yazmaları (senkron) haber vermez.
const tekYazma = (yanit, kim, id) => olayli(yanit, kim.startsWith('makine:') ? { yok: true } : { kaynak: 'kutuphane', id });

export const kutuphaneListesi = l => {
  const k = (Array.isArray(l) ? l : []).map(String).filter(x => /^[0-9a-f]{16}$/.test(x)).slice(0, 10);
  return k.length ? JSON.stringify([...new Set(k)]) : null;
};

// Görev ya da rutin ekinde bulunmayan kayıtlar. liste: kutuphaneListesi sonucu (JSON metin ya da null).
// Döner: kimlik listesi; boşsa ek geçerlidir. (kullanici parametresi eski çağrılar için yok sayılır.)
export async function kutuphaneGorunmeyenler(env, liste) {
  const k = liste ? JSON.parse(liste) : [];
  if (!k.length) return [];
  const { results } = await env.DB.prepare(`SELECT id FROM kutuphane WHERE id IN (${k.map(() => '?').join(', ')})`).bind(...k).all();
  const var_ = new Set(results.map(r => r.id));
  return k.filter(id => !var_.has(id));
}
export const kutuphaneEkReddi = () => hata('hata.kutuphane_gorunmez', 403);

// Makine isteğinin kütüphane kullanıcısı: tek kullanıcı. ?gorev= / ?komut= ile gelen istekte iş bu makineye
// gönderilmiş olmalı; değilse null (istek reddedilir).
export async function makineKutuphaneKullanicisi(env, url) {
  const cihaz = cihazAdi(url.searchParams.get('cihaz'));
  const gorev = url.searchParams.get('gorev'), komut = url.searchParams.get('komut');
  if (gorev || komut) {
    const r = gorev ? await env.DB.prepare('SELECT kime AS cihaz FROM gorevler WHERE id = ?').bind(gorev).first()
      : await env.DB.prepare('SELECT cihaz FROM komutlar WHERE id = ?').bind(komut).first();
    return r && cihaz && r.cihaz === cihaz ? VARSAYILAN_KULLANICI : null;
  }
  return VARSAYILAN_KULLANICI;
}

// kim: 'makine:<ad>' ya da '<kullanıcı>@telefon:<id>'. url: ?q= araması için. kullanici: yeni kaydın sahibi alanı
// (varsayılan 'yerel'); okumada süzgeç değildir.
export async function kutuphaneYonlendir(env, kim, y, parca, govde, url, kullanici = null) {
  if (parca[0] !== 'kutuphane') return null;
  kullanici ||= VARSAYILAN_KULLANICI;
  if (y === 'GET' && parca.length === 1) {
    const ham = (url?.searchParams.get('q') || '').trim().slice(0, 100);
    if (ham) return json(await ara(env, ham));
    const { results } = await env.DB.prepare(`SELECT id, kategori, ad, length(icerik) AS boyut, kaynak, guncel, kullanici, paylasilan FROM kutuphane ORDER BY kategori, ad`).all();
    return json(results);
  }
  if (y === 'GET' && parca.length === 2 && parca[1] === 'ozet') return json(await ozet(env));
  // Mac'teki senkron her başarılı turda bildirir (telefonun "… önce eşitlendi" satırı). degisiklik: turda yazılan
  // kayıt sayısı; varsa TEK bir canlı haber ({kaynak: 'kutuphane'}) gider (tek tek yazmalar yayınlanmaz, index.js).
  // kismi: tur hatayla bitti ama bir kısmı yazıldı (damga değişmez, haber gider). Eski makine alan göndermez: haber yok.
  if (y === 'POST' && parca.length === 2 && parca[1] === 'esitlendi') {
    if (!kim.startsWith('makine:')) return hata('yalnız makine', 403);
    const g = await govde().catch(() => ({}));
    if (!g?.kismi) await env.DB.prepare('INSERT INTO ayarlar (anahtar, deger) VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger = excluded.deger').bind(ESITLENDI, String(Date.now())).run();
    return olayli(json({ ok: true }), Number(g?.degisiklik) > 0 ? { kaynak: 'kutuphane' } : { yok: true });
  }
  if (y === 'POST' && parca.length === 2 && parca[1] === 'ara-doldur') {
    if (!kim.startsWith('makine:')) return hata('yalnız makine', 403);
    return json(await araDoldur(env));
  }
  if (y === 'GET' && parca.length === 2) {
    const k = await env.DB.prepare(`SELECT * FROM kutuphane WHERE id = ?`).bind(parca[1]).first();
    return k ? json({ ...k, imza: JSON.parse(k.imza) }) : hata('hata.kayit_yok', 404);
  }
  if (y === 'POST' && parca.length === 1) {
    const g = await govde();
    const kategori = kisalt(String(g.kategori || '').trim(), 40), ad = kisalt(String(g.ad || '').trim(), 80);
    const icerik = String(g.icerik || '');
    if (!kategori || !ad || !icerik.trim()) return hata('hata.kutuphane_eksik');
    if (icerik.length > AZAMI_ICERIK) return hata('hata.kutuphane_buyuk');
    if (!g.imza || typeof g.imza !== 'object') return hata('hata.kutuphane_imza');
    // Telefonun niyetindeki paylaşım gövdedekiyle aynı olmalı (işçi de doğrular; burada erken ret).
    if (g.imza.tur === 'telefon' && !!g.imza.niyet?.paylasilan !== !!g.paylasilan) return hata('hata.kutuphane_imza');
    const id = (g.id && /^[0-9a-f]{16}$/.test(g.id) ? g.id : null) || yeniId();
    // Paylaşım da imzalıdır: açıp kapatmak kaydı yeniden imzalayıp yazmaktır (aynı kimlik).
    const paylasilan = g.paylasilan ? 1 : 0;
    // Var olan kaydın sahip alanı korunur.
    const eski = await env.DB.prepare('SELECT kullanici FROM kutuphane WHERE id = ?').bind(id).first();
    const sahip = eski?.kullanici || kullanici;
    try {
      await env.DB.prepare(`INSERT INTO kutuphane (id, kategori, ad, icerik, imza, kaynak, guncel, ara, kullanici, paylasilan)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET kategori = excluded.kategori, ad = excluded.ad, icerik = excluded.icerik, imza = excluded.imza, kaynak = excluded.kaynak, guncel = excluded.guncel, ara = excluded.ara, paylasilan = excluded.paylasilan`)
        .bind(id, kategori, ad, icerik, JSON.stringify(g.imza), kim, Date.now(), araMetni({ kategori, ad, icerik }), sahip, paylasilan).run();
    } catch (e) {
      if (/UNIQUE/.test(e.message)) return hata('hata.kutuphane_ayni_ad', 409);
      throw e;
    }
    return tekYazma(json({ id }), kim, id);
  }
  if (y === 'POST' && parca.length === 3 && parca[2] === 'sil') {
    await env.DB.prepare('DELETE FROM kutuphane WHERE id = ?').bind(parca[1]).run();
    return tekYazma(json({ ok: true }), kim, parca[1]);
  }
  return null;
}
