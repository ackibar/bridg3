// Mac-API (Claude API) anahtarı ve ayarı: ana süreçte kalır. Anahtar safeStorage ile şifrelenip userData/api-anahtar.bin'e yazılır;
// arayüze yalnız maskeli hali (sk-ant-…son4) gider. Çalışırken servise yerel bir soketten (0600, yerel/api-isci.js) verilir.
// Anahtar log, hata ve IPC cevaplarına girmez: hata iletileri anahtarGizle'den geçer. Gerçek API çağrısı yapılmaz.

const fs = require('fs');
const path = require('path');
const apiIsci = require('../../yerel/api-isci');
const apiHarcama = require('../../yerel/api-harcama');

const DOSYA = 'api-anahtar.bin';
const SINIR_ENCOK_USD = 100000;

// o: { safeStorage ({ isEncryptionAvailable, encryptString, decryptString }), dizin (userData), anaDizin (köprü ayar dizini),
//      ayarOku: () => köprü ayarı, ayarGuncelle: (dizin, fn) => atomik yazım (ana/isciler.js), harcamaDizin, soketYolu }
function kur({ safeStorage, dizin, anaDizin, ayarOku, ayarGuncelle, harcamaDizin, saat = Date.now, soketYolu }) {
  const yol = () => path.join(dizin, DOSYA);
  const soketHedefYol = () => soketYolu || apiIsci.SOKET();

  let aktifSunucu = null;
  let zamanlayici = null;
  let baslatildi = false;

  function oku() {
    let b64;
    try { b64 = fs.readFileSync(yol(), 'utf8'); } catch { return null; }
    try { return safeStorage.decryptString(Buffer.from(b64, 'base64')) || null; } catch { return null; }
  }

  function ozet() {
    const ayar = ayarOku() || {};
    return apiHarcama.ozet(ayar, saat(), harcamaDizin);
  }

  // Kendini onarma: soket dosyası kaybolursa (ör. silindi veya duman testinden sonra) yeniden kurar.
  // Hafiflik kuralı: yoklama ucuz (fs.existsSync), duman ortamında çalışmaz.
  function onar() {
    if (!baslatildi || process.env.BRIDG3_DUMAN) return null;
    const sy = soketHedefYol();
    if (!fs.existsSync(sy)) {
      try { aktifSunucu?.close(); } catch {}
      aktifSunucu = sarmalaSunucu(apiIsci.anahtarSunucu(() => oku(), sy));
    }
    return aktifSunucu;
  }

  // Arayüze giden tek durum: anahtar yok, yalnız maske. Soket kayıpsa kendini onarır.
  function durum() {
    try { onar(); } catch {}
    const ayar = ayarOku() || {};
    const anahtar = oku();
    return { var: !!anahtar, maske: apiIsci.maskele(anahtar), acik: apiIsci.acikMi(ayar), sinir: apiHarcama.sinirUsd(ayar), sifrelemeVar: !!safeStorage.isEncryptionAvailable(), harcama: ozet() };
  }

  function kaydet(anahtar) {
    const a = String(anahtar ?? '').trim();
    if (!a.startsWith('sk-ant-') || !apiIsci.ANAHTAR_BICIM.test(a)) throw new Error('invalid api key format');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('encryption unavailable');
    fs.mkdirSync(dizin, { recursive: true });
    fs.writeFileSync(yol(), safeStorage.encryptString(a).toString('base64'), { mode: 0o600 });
    return durum();
  }

  // Anahtarı siler ve işçiyi de kapatır (anahtarsız açık kalmasın).
  function sil() {
    try { fs.unlinkSync(yol()); } catch (e) { if (e.code !== 'ENOENT') throw new Error('api key could not be removed'); }
    ayarGuncelle(anaDizin, ayar => { ayar.api_isci_acik = false; });
    return durum();
  }

  // { acik?: boolean, sinir?: number (USD) }: yalnız verilen alan değişir. Anahtar yokken açılamaz.
  function ayarla({ acik, sinir } = {}) {
    if (acik !== undefined && typeof acik !== 'boolean') throw new Error('invalid switch');
    if (sinir !== undefined && !(Number.isFinite(sinir) && sinir > 0 && sinir <= SINIR_ENCOK_USD)) throw new Error('invalid limit');
    if (acik === true && !oku()) throw new Error('api key missing');
    ayarGuncelle(anaDizin, ayar => {
      if (acik !== undefined) ayar.api_isci_acik = acik;
      if (sinir !== undefined) ayar.api_aylik_sinir_usd = sinir;
    });
    return durum();
  }

  function sarmalaSunucu(s) {
    if (!s) return null;
    const eskiClose = s.close.bind(s);
    s.close = function(cb) {
      baslatildi = false;
      if (zamanlayici) { clearInterval(zamanlayici); zamanlayici = null; }
      return eskiClose(cb);
    };
    return s;
  }

  function zamanlayiciBaslat() {
    if (zamanlayici || process.env.BRIDG3_DUMAN) return;
    zamanlayici = setInterval(() => {
      try { onar(); } catch {}
    }, 60000);
    zamanlayici.unref?.();
  }

  function sunucuDurdur() {
    baslatildi = false;
    if (zamanlayici) { clearInterval(zamanlayici); zamanlayici = null; }
    try { aktifSunucu?.close(); } catch {}
    aktifSunucu = null;
  }

  // Servise anahtar veren soket: Bridg3 açıkken çalışır, kapanınca soket silinir (servis anahtarsız iş almaz).
  // Duman ortamında yol belirtilmemişse gerçek sokete dokunulmaz.
  function sunucuBaslat(yolu) {
    if (yolu) soketYolu = yolu;
    if (process.env.BRIDG3_DUMAN && !yolu) return null;
    baslatildi = true;
    const sy = soketHedefYol();
    try { aktifSunucu?.close(); } catch {}
    aktifSunucu = sarmalaSunucu(apiIsci.anahtarSunucu(() => oku(), sy));
    zamanlayiciBaslat();
    return aktifSunucu;
  }

  return { durum, kaydet, sil, ayarla, sunucuBaslat, sunucuDurdur, onar, oku, soketYolu: soketHedefYol, sunucuAl: () => aktifSunucu };
}

module.exports = { kur, DOSYA };
