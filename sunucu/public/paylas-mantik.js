// Paylaş menüsü ve kamera düğmesi için DOM'suz mantık (ekran: paylas.js; birim testi: sunucu/paylas-mantik.test.mjs).
// Telefondan Mac'e: hedef makine seçimi, 100 MB sınırı ve çoklu dosya sırası burada.

export const AZAMI_BOYUT = 100 * 1024 * 1024;
export const VARSAYILAN_MAKINE = 'Mac';

// Hedef makine: seçili olan hâlâ çevrimiçiyse o; yoksa varsayılan "Mac"; yoksa ilk çevrimiçi.
// makineler: [{ ad, cevrimici }]. Uygun makine yoksa null.
export function hedefSec(makineler, secili) {
  const uygun = (makineler || []).filter(m => m.cevrimici);
  const bul = ad => uygun.find(m => m.ad === ad)?.ad;
  return bul(secili) || bul(VARSAYILAN_MAKINE) || uygun[0]?.ad || null;
}

// Gelen dosyaları sınıra göre ayırır; sıra korunur. Boyutu bilinmeyen (null) dosya sınırı aşmış sayılmaz
// (içerik alınınca gönderme sırasında yine denetlenir). buyuk: kullanıcıya Drive yolu önerilecekler.
export function boyutAyir(dosyalar, sinir = AZAMI_BOYUT) {
  const gonderilecek = [], buyuk = [];
  for (const d of dosyalar || []) (Number.isFinite(d?.boyut) && d.boyut > sinir ? buyuk : gonderilecek).push(d);
  return { gonderilecek, buyuk };
}

// Not ayrı bir metin dosyası olarak gider (dosya_yaz niyeti not taşımaz); ad, ilk dosyanın adından türer.
export function notAdi(ilkAd) {
  const govde = String(ilkAd || '').replace(/\.[^./\\]{1,10}$/, '').trim() || 'not';
  return `${govde.slice(0, 120)} (not).txt`;
}

// Gönderim kuyruğu: dosyalar seçildikleri sırayla, not (varsa) en sonda. Her öğe { tur: 'dosya' | 'not', ... }.
export function kuyrukKur(dosyalar, not) {
  const kuyruk = (dosyalar || []).map(d => ({ tur: 'dosya', dosya: d }));
  const metin = String(not ?? '').trim();
  if (metin && kuyruk.length) kuyruk.push({ tur: 'not', metin, ad: notAdi(kuyruk[0].dosya.ad ?? kuyruk[0].dosya.name) });
  return kuyruk;
}

// Sıralı gönderim: biri başarısız olursa kalanlar durmaz; sonuç öğe başına. gonder(oge, sira) bir söz döndürür;
// ilerleme(sira, durum) 'basliyor' | 'tamam' | 'hata' bildirir. İptal (parmak izi vazgeçildi) kalanları da durdurur.
export async function sirayaGonder(kuyruk, gonder, ilerleme = () => {}, iptalMi = () => false) {
  const sonuclar = [];
  for (let i = 0; i < kuyruk.length; i++) {
    ilerleme(i, 'basliyor');
    try {
      sonuclar.push({ tamam: true, sonuc: await gonder(kuyruk[i], i) });
      ilerleme(i, 'tamam');
    } catch (e) {
      sonuclar.push({ tamam: false, hata: e });
      ilerleme(i, 'hata');
      if (iptalMi(e)) { for (let j = i + 1; j < kuyruk.length; j++) sonuclar.push({ tamam: false, atlandi: true }); break; }
    }
  }
  return sonuclar;
}
