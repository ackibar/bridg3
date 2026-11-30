// İstasyon özetleri (Yayın Merkezi, Tezgâh): telefonun çekmecesindeki satırlar ve istasyon ekranının katlanır özet kartı.
// Telefonda anahtar tutulmaz. Özeti Bridg3 masaüstü okur (ana süreç, istasyonun Anahtar Zinciri'ndeki anahtarıyla;
// masaustu/ana/istasyon-ozet.js) ve makine anahtarıyla buraya yollar:
//   POST /istasyon   { cihaz, istasyonlar: [{ ad, ozet | null, hata | null, zaman }] }
//   GET  /t/istasyonlar → { istasyonlar: [{ ad, cihaz, ozet, zaman, hata, guncel }], adresler: { yayin, tezgah } }
// Mac kapalıyken telefon son bilinen değeri ve saatini gösterir (cihazın çevrimiçi olup olmadığı /t/durum'dan).
// Özetin sahibi yuvanın yerel kullanıcısıdır; telefon yalnız kendi kullanıcısının istasyonlarını görür.
// Yalnız beklenen alanlar ve sayılar saklanır: Mac'ten gelen başka alan telefona sızmaz.
// Bildirim (bildirim-kural.js, tür 'istasyon'): kargolanacak sipariş sayısı artınca sahibine; "Yalnız önemli"de sesli.
// Onay bekleyen gönderiyi Yayın Merkezi kendisi köprüye bildirir (makine.js uyari, tür 'yayin'): burada ikinci kez gitmez.

import { json, hata, cihazAdi, VARSAYILAN_KULLANICI } from './ortak.js';
import { ISTASYONLAR, HATALAR, ozetTemizle, bildirimFarki } from './istasyon-ozet.js';
import { herkeseBildir } from './push.js';
import { olayli } from './yayin.js';

export { ISTASYONLAR, ozetTemizle, bildirimFarki };

const satirAc = r => {
  let ozet = null;
  try { ozet = r.ozet ? JSON.parse(r.ozet) : null; } catch {}
  return { ad: r.ad, cihaz: r.cihaz, ozet, zaman: r.zaman || null, hata: r.hata || null, guncel: r.guncel };
};

// Eski veride aynı istasyon iki kullanıcı satırında olabilir: en yeni satır kalır.
export async function istasyonOku(env) {
  const { results } = await env.DB.prepare('SELECT * FROM istasyon_ozet ORDER BY ad, guncel DESC').all();
  return results.filter((r, i) => !i || results[i - 1].ad !== r.ad).map(satirAc).sort((a, b) => ISTASYONLAR.indexOf(a.ad) - ISTASYONLAR.indexOf(b.ad));
}

// Makine: POST /istasyon. Değişen bir şey yoksa canlı haber gitmez (Mac her 5 dakikada yollar).
async function ozetYaz(env, ctx, govde) {
  const cihaz = cihazAdi(govde.cihaz);
  const kullanici = VARSAYILAN_KULLANICI;
  if (!cihaz) return hata('geçersiz');
  const liste = (Array.isArray(govde.istasyonlar) ? govde.istasyonlar : []).filter(i => ISTASYONLAR.includes(i?.ad)).slice(0, ISTASYONLAR.length);
  const simdi = Date.now();
  let degisti = false;
  for (const i of liste) {
    const eski = await env.DB.prepare('SELECT * FROM istasyon_ozet WHERE kullanici = ? AND ad = ?').bind(kullanici, i.ad).first();
    const ozet = ozetTemizle(i.ad, i.ozet);
    const hataKod = ozet ? null : HATALAR.includes(i.hata) ? i.hata : 'sunucu';
    // Özet okunamadıysa son bilinen özet ve zamanı kalır; yalnız hata ve rapor saati değişir.
    const ozetMetni = ozet ? JSON.stringify(ozet) : eski?.ozet ?? null;
    const zaman = ozet ? Math.min(simdi, Number(i.zaman) || simdi) : eski?.zaman ?? null;
    let onceki = {};
    try { onceki = JSON.parse(eski?.bildirilen || '{}') || {}; } catch {}
    const fark = bildirimFarki(i.ad, ozet, onceki);
    await env.DB.prepare(`INSERT INTO istasyon_ozet (kullanici, ad, cihaz, klasor, oturum, ozet, zaman, hata, guncel, bildirilen) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
      ON CONFLICT (kullanici, ad) DO UPDATE SET cihaz = excluded.cihaz, klasor = NULL, oturum = NULL, ozet = excluded.ozet,
        zaman = excluded.zaman, hata = excluded.hata, guncel = excluded.guncel, bildirilen = excluded.bildirilen`)
      .bind(kullanici, i.ad, cihaz, ozetMetni, zaman, hataKod, simdi, JSON.stringify(fark.bildirilen)).run();
    degisti ||= !eski || eski.ozet !== ozetMetni || eski.hata !== hataKod || eski.cihaz !== cihaz;
    for (const b of fark.bildir) {
      ctx.waitUntil(herkeseBildir(env, {
        tur: 'istasyon', etiket: `istasyon-${i.ad}-${b.k}`, git: `#istasyon/${i.ad}`,
        baslik: { k: `push.istasyon.baslik_${i.ad}` }, govde: { k: `push.istasyon.${b.k}`, d: { n: b.n } },
      }));
    }
  }
  return olayli(json({ ok: true }), { kaynak: 'istasyon', yok: !degisti });
}

export async function istasyonMakine(env, ctx, y, p, govde) {
  if (y === 'POST' && p === '/istasyon') return ozetYaz(env, ctx, await govde());
  return null;
}

// Bizim sunucunun istasyon siteleri: telefona yanıtla gider (telefon paketinde sabit adres yok; kendi kurulumunda boş, istasyon-adres.js).
import { ISTASYON_ADRESLERI } from './istasyon-adres.js';
export { ISTASYON_ADRESLERI };

export async function istasyonTelefon(env, y, p) {
  if (y === 'GET' && p === '/istasyonlar') return json({ istasyonlar: await istasyonOku(env), adresler: ISTASYON_ADRESLERI });
  return null;
}
