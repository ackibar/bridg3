// Mac-GA (Gemini API) anahtarı ve ayarı: ana süreçte kalır. Anahtar safeStorage ile şifrelenip userData/gemini-anahtar.bin'e yazılır;
// arayüze yalnız maskeli hali (AIza…son4) gider. Çalışırken servise yerel bir soketten (0600, yerel/ga-isci.js) verilir.
// Anahtar log, hata ve IPC cevaplarına girmez. Gerçek Gemini API çağrısı yapılmaz.

const fs = require('fs');
const path = require('path');
const gaIsci = require('../../yerel/ga-isci');
const gaHarcama = require('../../yerel/ga-harcama');

const DOSYA = 'gemini-anahtar.bin';
const SINIR_ENCOK_USD = 100000;

// o: { safeStorage ({ isEncryptionAvailable, encryptString, decryptString }), dizin (userData), anaDizin (köprü ayar dizini),
//      ayarOku: () => köprü ayarı, ayarGuncelle: (dizin, fn) => atomik yazım (ana/isciler.js), harcamaDizin, soketYolu }
function kur({ safeStorage, dizin, anaDizin, ayarOku, ayarGuncelle, harcamaDizin, saat = Date.now, soketYolu }) {
  const yol = () => path.join(dizin, DOSYA);
  const soketHedefYol = () => soketYolu || gaIsci.SOKET();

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
    return gaHarcama.ozet(ayar, saat(), harcamaDizin);
  }

  // Kendini onarma: soket dosyası kaybolursa (ör. silindi veya duman testinden sonra) yeniden kurar.
  // Duman ortamında çalışmaz (BRIDG3_DUMAN).
  function onar() {
    if (!baslatildi || process.env.BRIDG3_DUMAN) return null;
    const sy = soketHedefYol();
    if (!fs.existsSync(sy)) {
      try { aktifSunucu?.close(); } catch {}
      aktifSunucu = sarmalaSunucu(gaIsci.anahtarSunucu(() => oku(), sy));
    }
    return aktifSunucu;
  }

  // Arayüze giden tek durum: anahtar yok, yalnız maske. Soket kayıpsa kendini onarır.
  function durum() {
    try { onar(); } catch {}
    const ayar = ayarOku() || {};
    const anahtar = oku();
    return {
      var: !!anahtar,
      maske: gaIsci.maskele(anahtar),
      acik: gaIsci.acikMi(ayar),
      sinir: gaHarcama.sinirUsd(ayar),
      model: gaIsci.flashModel(ayar),
      modelGuclu: gaIsci.proModel(ayar),
      sifrelemeVar: !!safeStorage.isEncryptionAvailable(),
      harcama: ozet(),
    };
  }

  function kaydet(anahtar) {
    const a = String(anahtar ?? '').replace(/^\s*(?:export\s+)?GEMINI_API_KEY\s*=\s*/i, '').replace(/[\s\u200B-\u200D\u2060\uFEFF"'`]/g, '');
    if (!gaIsci.ANAHTAR_BICIM.test(a)) throw new Error(`invalid gemini api key format (${a.length} chars${/^(?:AIza|AQ\.)/.test(a) ? '' : ', must start with AIza or AQ.'})`);
    if (!safeStorage.isEncryptionAvailable()) throw new Error('encryption unavailable');
    fs.mkdirSync(dizin, { recursive: true });
    fs.writeFileSync(yol(), safeStorage.encryptString(a).toString('base64'), { mode: 0o600 });
    return durum();
  }

  // Anahtarı siler ve işçiyi de kapatır (anahtarsız açık kalmasın).
  function sil() {
    try { fs.unlinkSync(yol()); } catch (e) { if (e.code !== 'ENOENT') throw new Error('gemini api key could not be removed'); }
    ayarGuncelle(anaDizin, ayar => { ayar.ga_isci_acik = false; });
    return durum();
  }

  // { acik?: boolean, sinir?: number (USD), model?: string, modelGuclu?: string }: yalnız verilen alan değişir. Anahtar yokken açılamaz.
  function ayarla({ acik, sinir, model, modelGuclu } = {}) {
    if (acik !== undefined && typeof acik !== 'boolean') throw new Error('invalid switch');
    if (sinir !== undefined && !(Number.isFinite(sinir) && sinir > 0 && sinir <= SINIR_ENCOK_USD)) throw new Error('invalid limit');
    if (model !== undefined && model !== '' && !gaIsci.MODEL_BICIM.test(String(model).trim())) throw new Error('invalid model');
    if (modelGuclu !== undefined && modelGuclu !== '' && !gaIsci.MODEL_BICIM.test(String(modelGuclu).trim())) throw new Error('invalid model');
    if (acik === true && !oku()) throw new Error('gemini api key missing');
    ayarGuncelle(anaDizin, ayar => {
      if (acik !== undefined) ayar.ga_isci_acik = acik;
      if (sinir !== undefined) ayar.ga_aylik_sinir_usd = sinir;
      if (model !== undefined) {
        const m = String(model).trim();
        if (m) ayar.ga_model = m; else delete ayar.ga_model;
      }
      if (modelGuclu !== undefined) {
        const m = String(modelGuclu).trim();
        if (m) ayar.ga_model_guclu = m; else delete ayar.ga_model_guclu;
      }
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

  // Servise anahtar veren soket: Bridg3 açıkken çalışır, kapanınca soket silinir.
  // Duman ortamında yol belirtilmemişse gerçek sokete dokunulmaz.
  function sunucuBaslat(yolu) {
    if (yolu) soketYolu = yolu;
    if (process.env.BRIDG3_DUMAN && !yolu) return null;
    baslatildi = true;
    const sy = soketHedefYol();
    try { aktifSunucu?.close(); } catch {}
    aktifSunucu = sarmalaSunucu(gaIsci.anahtarSunucu(() => oku(), sy));
    zamanlayiciBaslat();
    return aktifSunucu;
  }

  return { durum, kaydet, sil, ayarla, sunucuBaslat, sunucuDurdur, onar, oku, soketYolu: soketHedefYol, sunucuAl: () => aktifSunucu };
}

module.exports = { kur, DOSYA };
