// Donanım paylaşımı: cihazın yetenekleri (servis bildirir, yerel/yetenek.js) ve görevin "gerekenler"i.
// Sunucu eşleme yapmaz, yalnız biçimi denetleyip saklar; işçiyi gönderen seçer (mcp/istemci.js isciSec).
// Bağımlılıksızdır (node denemelerinden içe alınır); uç işleyicisi makine.js'te (POST /cihaz/yetenek).

// Görevin gerekenleri: en çok 10 ad, JSON metin ya da null. Gönderen aynı biçimi imzalar
// (mcp/ekip.js gorevAlanlari): kurallar istemcinin temizlediği listeyi değiştirmemeli.
export const gerekenlerListesi = l => {
  const g = (Array.isArray(l) ? l : []).filter(x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(x));
  const tekil = [...new Set(g)].slice(0, 10);
  return tekil.length ? JSON.stringify(tekil) : null;
};

const metin = (s, n) => (typeof s === 'string' && !/[\u0000-\u001f]/.test(s) ? s.slice(0, n) : null);
const sayi = n => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);
const liste = (l, n) => (Array.isArray(l) ? [...new Set(l.map(x => metin(x, 80)).filter(Boolean))].slice(0, n) : []);

// Yalnız bilinen alanlar, kısaltılmış olarak saklanır.
export function yetenekTemizle(y) {
  if (!y || typeof y !== 'object' || Array.isArray(y)) return null;
  const uygulamalar = {};
  for (const [k, v] of Object.entries(y.uygulamalar && typeof y.uygulamalar === 'object' ? y.uygulamalar : {}).slice(0, 20)) {
    if (/^[a-z0-9][a-z0-9-]{0,31}$/.test(k) && v) uygulamalar[k] = metin(v, 20) || true;
  }
  return {
    v: 1, zaman: sayi(y.zaman), platform: metin(y.platform, 16),
    cpu: y.cpu && typeof y.cpu === 'object' ? { model: metin(y.cpu.model, 100), cekirdek: sayi(y.cpu.cekirdek) } : null,
    ram: sayi(y.ram), gpu: liste(y.gpu, 8),
    disk: y.disk && typeof y.disk === 'object' ? { bos: sayi(y.disk.bos), toplam: sayi(y.disk.toplam) } : null,
    uygulamalar, araclar: liste(y.araclar, 20), whisper: liste(y.whisper, 8),
  };
}

// Cihaz listesindeki saklı metin → nesne (bozuksa null).
export const yetenekOku = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
