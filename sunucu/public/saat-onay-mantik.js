// Saatin muzik tuslariyla (MediaSession: Oynat = onayla, Ileri = reddet) onay secme, zaman asimi ve karar uygulama mantigi.
// DOM bagimliligi yoktur; hem sunucu/public/saat-onay.js hem de birim testleri (sunucu/saat-onay.test.mjs) kullanir.

export const SAAT_ONAY_SURE_MS = 120_000;

function izinCevaplari(veri) {
  if (!veri) return { uygun: true, cevaplar: null };
  let parsed = veri;
  if (typeof veri === 'string') {
    try { parsed = JSON.parse(veri); } catch { return { uygun: true, cevaplar: null }; }
  }
  const sorular = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : null;
  if (!sorular || !sorular.length) return { uygun: true, cevaplar: null };
  if (!sorular.every(s => s?.options?.[0]?.label)) {
    return { uygun: false, cevaplar: null };
  }
  const cevaplar = Object.fromEntries(sorular.map(s => [s.question, s.options[0].label]));
  return { uygun: true, cevaplar };
}

// Durum icindeki bekleyen arac izinlerini (tur: 'izin') toplar,
// zaman asimina (2 dk) ugramis olanlari eler ve olusma zamanina gore en eskiden yeniye siralar.
// Telefon eslestirme ('telefon') ve uzak ekran erisimi ('erisim') guvenlik nedeniyle saat/kulaklik tusuyla onaylanamaz.
export function bekleyenOnaylariTopla(durum, simdi = durum?.simdi ?? Date.now(), gorulme = null) {
  if (!durum || typeof durum !== 'object') return [];
  const ham = [];

  for (const i of durum.izinler || []) {
    if (!i?.id || (i.durum && i.durum !== 'bekliyor')) continue;
    const { uygun, cevaplar } = izinCevaplari(i.veri);
    if (!uygun) continue;
    ham.push({
      tur: 'izin',
      id: i.id,
      olusma: Number(i.olusma) || 0,
      ozet: String(i.ozet || '').trim(),
      ...(cevaplar ? { cevaplar } : {}),
      kayit: i,
    });
  }

  if (gorulme instanceof Map) {
    const canliAnahtarlar = new Set(ham.map(o => `${o.tur}:${o.id}`));
    for (const k of gorulme.keys()) {
      if (!canliAnahtarlar.has(k)) gorulme.delete(k);
    }
  }

  const aktif = [];
  for (const o of ham) {
    const anahtar = `${o.tur}:${o.id}`;
    let baslangic = o.olusma > 0 ? o.olusma : simdi;
    if (gorulme instanceof Map) {
      if (!gorulme.has(anahtar)) gorulme.set(anahtar, baslangic);
      baslangic = gorulme.get(anahtar);
    }
    const gecen = Math.max(0, simdi - baslangic);
    if (gecen >= SAAT_ONAY_SURE_MS) continue;
    aktif.push({
      ...o,
      kalanSureMs: SAAT_ONAY_SURE_MS - gecen,
    });
  }

  aktif.sort((a, b) => a.olusma - b.olusma);
  return aktif;
}

// En eski bekleyen ve suresi dolmamis onayi doner; yoksa null.
export function enEskiOnaySec(durum, simdi = durum?.simdi ?? Date.now(), gorulme = null) {
  return bekleyenOnaylariTopla(durum, simdi, gorulme)[0] || null;
}

// MediaSession acik mi olmali, hangi onay hedeflenmeli ve ne kadar sure sonra kapanmali hesaplar.
export function saatOnayOturumPlani(durum, { acik = true, simdi = durum?.simdi ?? Date.now(), gorulme = null } = {}) {
  if (!acik) return { aktif: false, onay: null, sureMs: 0 };
  const onay = enEskiOnaySec(durum, simdi, gorulme);
  if (!onay) return { aktif: false, onay: null, sureMs: 0 };
  return { aktif: true, onay, sureMs: onay.kalanSureMs };
}

// Secilen arac iznine arayuzdeki Onayla / Reddet ile birebir ayni sunucu cagrisini uygular.
// Acilan oturum tek bir onay id'sine baglidir: tus geldiginde o id hala en eski bekleyen degilse hicbir sey yapmaz (false doner).
export async function onayKarariUygula(onay, karar, { api, imzaliApi, ozetHex, bagliId, aktifId, beklenenId, durum, simdi } = {}) {
  if (!onay || onay.tur !== 'izin' || (karar !== 'onay' && karar !== 'red')) return false;
  const hedefId = bagliId ?? aktifId ?? beklenenId;
  if (hedefId !== undefined && (!hedefId || onay.id !== hedefId)) return false;
  if (durum !== undefined) {
    const enEski = enEskiOnaySec(durum, simdi);
    if (!enEski || enEski.id !== onay.id) return false;
  }

  const onayMi = karar === 'onay';
  const k = onayMi ? 'izin' : 'red';
  const ozet = await ozetHex(String(onay.ozet || '').trim());
  const ek = onayMi && onay.cevaplar ? { cevaplar: onay.cevaplar } : {};
  await imzaliApi(
    `/t/izin/${encodeURIComponent(onay.id)}`,
    { karar: k, ...ek },
    { tur: 'izin', izin: onay.id, karar: k, ozet, ...ek }
  );
  return true;
}
