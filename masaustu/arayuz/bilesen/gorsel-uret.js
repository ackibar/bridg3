// Sohbette Gemini ile görsel üretimi: düğme durumu, görev başlığı ("[GÖRSEL] <ilk 40 harf>") ve
// görev sonucundaki JSON ({"tur":"gorsel","dosyalar":[...]}) ayrıştırıcısı.
import GORSEL from '../../../ortak/gorsel.json' with { type: 'json' };

export const GORSEL_ONEK = GORSEL.GORSEL_ONEK;
export const AZAMI_BASLIK_HARF = 40;

// Metin boşsa (veya yalnız boşluksa) ya da görsel gönderimi sürüyorsa düğme pasiftir.
export function gorselDugmesiPasifMi(metin, gonderiliyor = false) {
  if (gonderiliyor) return true;
  return String(metin ?? '').trim().length === 0;
}

// İstemden "[GÖRSEL] <ilk 40 harf>" görev başlığı üretir.
export function gorselBasligi(istem) {
  const temiz = String(istem ?? '').trim().replace(/\s+/g, ' ').slice(0, AZAMI_BASLIK_HARF);
  return `${GORSEL_ONEK}${temiz}`;
}

export function gorselMi(gorev) {
  if (!gorev) return false;
  if (typeof gorev === 'object' && gorev.tur === 'gorsel') return true;
  const baslik = typeof gorev === 'string' ? gorev : String(gorev.baslik || '');
  return baslik.startsWith(GORSEL_ONEK);
}

// Görev sonucunu (JSON dizgesi, { sonuc, rapor, durum } görev nesnesi ya da ayrıştırılmış nesne) çözer.
// Geçerli sonuçta { tamam: true, dosyalar: [...], hata: null }, aksi durumda { tamam: false, dosyalar: [], hata }.
export function gorselSonucuCoz(girdi) {
  if (girdi == null || girdi === '') return { tamam: false, dosyalar: [], hata: 'bos' };
  let ham = girdi;
  if (typeof girdi === 'object' && !Array.isArray(girdi)) {
    if (girdi.durum === 'reddedildi' || girdi.durum === 'hata') {
      const m = String(girdi.sonuc ?? girdi.rapor ?? girdi.hata ?? '').trim();
      return { tamam: false, dosyalar: [], hata: m || 'hata' };
    }
    if ('sonuc' in girdi || 'rapor' in girdi) ham = girdi.sonuc ?? girdi.rapor;
  }
  let veri = ham;
  if (typeof ham === 'string') {
    const s = ham.trim();
    if (!s) return { tamam: false, dosyalar: [], hata: 'bos' };
    try { veri = JSON.parse(s); }
    catch { return { tamam: false, dosyalar: [], hata: s }; }
  }
  if (!veri || typeof veri !== 'object' || Array.isArray(veri) || veri.tur !== 'gorsel' || !Array.isArray(veri.dosyalar)) {
    return { tamam: false, dosyalar: [], hata: 'gecersiz' };
  }
  const dosyalar = veri.dosyalar
    .filter(d => typeof d === 'string' && d.trim().length > 0)
    .map(d => d.trim());
  if (!dosyalar.length) return { tamam: false, dosyalar: [], hata: 'bos_liste' };
  return { tamam: true, dosyalar, hata: null };
}

export function dosyaAdi(yol) {
  const s = String(yol || '');
  return s.split(/[\\/]/).filter(Boolean).pop() || s;
}
