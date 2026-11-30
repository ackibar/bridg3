'use strict';
// Mac-GA işçisi: Google Gemini API anahtarıyla (token başına ücretli) çalışan ayrı `/usr/local/bin/gemini` yuvası,
// Gemini CLI işçisinin (OAuth, ~/.gemini) hesabından tamamen bağımsız.
// - KAPALI varsayılan: ayar.ga_isci_acik === true değilse iş almaz; dağıtıcı onu yedek/zincir sonu yapmaz (dagitici.js).
// - Yalıtım: çocuk süreçte HOME ve GEMINI_CLI_HOME ~/.cihaz-koprusu-ga dizinine yönlendirilir; ~/.gemini'ye DOKUNULMAZ.
// - Model: varsayılan Flash (ucuz/normal), kademe "guclu" ise Pro; ayardan (ga_model, ga_model_guclu) değiştirilebilir.
// - Anahtar diske düz yazılmaz: Bridg3 ana süreci safeStorage ile şifreli saklar (masaustu/ana/ga-anahtar.js) ve çalışırken
//   yalnız bu kullanıcıya açık yerel bir soketten (0600) servise verir. Anahtar log, hata, rapor ve göreve girmez.

const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');

const ISCI = 'Mac-GA';
const VARSAYILAN_YOL = '/usr/local/bin/gemini';
const MODEL_FLASH = 'gemini-2.5-flash';
const MODEL_PRO = 'gemini-2.5-pro';
const ESZAMANLI = 1; // ücretli işçi: aynı anda tek görev (maliyet sürprizi olmasın)
const CONFIG_DIZIN = () => path.join(os.homedir(), '.cihaz-koprusu-ga');
const SOKET = () => path.join(KIMLIK.veriKoku(), 'ga-anahtar.sock'); // servis ve Bridg3 aynı sabit yolu kullanır (duman kopyası soket kurmaz, ana.js)
// İki biçim: eski AIza… ve AI Studio'nun yeni AQ.… anahtarları.
const ANAHTAR_BICIM = /^(?:AIza|AQ\.)[\w.-]{16,}$/;
const MODEL_BICIM = /^gemini-[\w.-]{1,60}$/i;

const acikMi = ayar => ayar?.ga_isci_acik === true;

const flashModel = ayar => (MODEL_BICIM.test(String(ayar?.ga_model || '').trim()) ? String(ayar.ga_model).trim() : MODEL_FLASH);
const proModel = ayar => (MODEL_BICIM.test(String(ayar?.ga_model_guclu || '').trim()) ? String(ayar.ga_model_guclu).trim() : MODEL_PRO);

// Görevin model alanı (ucuz | normal | guclu | flash | pro | tam gemini-* kimliği) → izinli tam model kimliği.
function modelSec(istenen, ayar = {}) {
  const m = String(istenen || '').trim();
  if (!m) return flashModel(ayar);
  if (MODEL_BICIM.test(m)) return m;
  const k = m.toLowerCase();
  if (k === 'guclu' || k === 'pro' || /pro/.test(k)) return proModel(ayar);
  return flashModel(ayar);
}

// Planlayıcının vereceği model adı: guclu → ga_model_guclu (Pro), ucuz/normal → ga_model (Flash).
const kademeModeli = (kademe, ayar = {}) => (kademe === 'guclu' ? proModel(ayar) : flashModel(ayar));

// Gemini CLI işçisinin (OAuth, ~/.gemini) girişiyle karışmasın: ayrı HOME / GEMINI_CLI_HOME / XDG dizinleri,
// kimlik yalnız GEMINI_API_KEY; Google Cloud / Vertex / ADC / başka anahtar değişkenleri temizlenir.
function ortamKur(taban, anahtar, configDizin = CONFIG_DIZIN()) {
  const o = {
    ...taban,
    HOME: configDizin,
    GEMINI_CLI_HOME: configDizin,
    XDG_CONFIG_HOME: path.join(configDizin, '.config'),
    XDG_CACHE_HOME: path.join(configDizin, '.cache'),
    GEMINI_API_KEY: anahtar,
    // Başsız çalışmada "güvenilmeyen klasör" reddi olmasın (gemini 0.58+).
    GEMINI_CLI_TRUST_WORKSPACE: 'true',
  };
  for (const k of [
    'GOOGLE_API_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_CLOUD_LOCATION',
    'GOOGLE_GENAI_USE_VERTEXAI',
    'GEMINI_MODEL',
    'CLOUDSDK_CONFIG',
    'GCLOUD_PROJECT',
  ]) delete o[k];
  return o;
}

// Görünen hali: AIza…son4. Anahtar yoksa ''.
function maskele(anahtar) {
  const a = String(anahtar || '');
  return ANAHTAR_BICIM.test(a) ? `${a.slice(0, 4)}…${a.slice(-4)}` : '';
}

// Metinden anahtarı (verilen ya da AIza… biçimli herhangi birini) siler: log, hata ve rapor için.
function anahtariGizle(metin, anahtar) {
  let s = String(metin ?? '');
  if (anahtar) s = s.split(anahtar).join('[gizli]');
  return s.replace(/(?:AIza|AQ\.)[\w.-]{16,}/g, '[gizli]');
}

// Ana süreçteki sokete bağlanıp anahtarı ister (yoksa ya da Bridg3 kapalıysa null). Düz metin yalnız bellekte kalır.
function anahtarIste(yol = SOKET(), zamanAsimiMs = 2000) {
  return new Promise(coz => {
    let ham = '', bitti = false;
    const bitir = v => { if (bitti) return; bitti = true; try { s.destroy(); } catch {} coz(v); };
    const s = net.createConnection(yol);
    s.setTimeout(zamanAsimiMs, () => bitir(null));
    s.on('data', d => { ham += d; if (ham.length > 512) bitir(null); });
    s.on('end', () => bitir(ANAHTAR_BICIM.test(ham.trim()) ? ham.trim() : null));
    s.on('error', () => bitir(null));
  });
}

// Ana süreç tarafı: anahtarAl() şifreyi çözüp düz metin döner (ya da null). Soket yalnız sahibine açıktır (0600).
// Çakışma ve kapanış güvenliği (api-isci.js ile birebir):
// 1) Başka canlı süreç dinliyorsa (net.connect başarılı) mevcut soketi SİLMEZ, kendini kurmaz.
// 2) Kapanışta yalnız kendi oluşturduğu soketi siler (ino/zaman karşılaştırması).
function anahtarSunucu(anahtarAl, yol = SOKET()) {
  fs.mkdirSync(path.dirname(yol), { recursive: true, mode: 0o700 });
  let olusturulanIno = null;
  let olusturulanZaman = null;
  let kapandi = false;

  const sunucu = net.createServer(c => {
    let a = null;
    try { a = anahtarAl(); } catch {}
    c.on('error', () => {});
    c.end(a || '');
  });
  sunucu.on('error', () => {});
  sunucu.soketYolu = yol;
  sunucu.ino = () => olusturulanIno;

  const soketKur = () => {
    if (kapandi) return;
    try { fs.unlinkSync(yol); } catch {}
    sunucu.listen(yol, () => {
      try {
        fs.chmodSync(yol, 0o600);
        const st = fs.statSync(yol);
        olusturulanIno = st.ino;
        olusturulanZaman = st.mtimeMs;
      } catch {}
    });
  };

  if (fs.existsSync(yol)) {
    const baglanti = net.connect(yol);
    let baglandi = false;
    baglanti.setTimeout(250, () => {
      baglanti.destroy();
      if (!baglandi && !kapandi) soketKur();
    });
    baglanti.on('connect', () => {
      baglandi = true;
      baglanti.destroy();
      sunucu.emit('cakisma');
    });
    baglanti.on('error', () => {
      if (!baglandi && !kapandi) soketKur();
    });
  } else {
    soketKur();
  }

  const eskiClose = sunucu.close.bind(sunucu);
  sunucu.close = function(cb) {
    kapandi = true;
    let koruYol = null;
    try {
      if (sunucu.listening) {
        if (olusturulanIno !== null && fs.existsSync(yol)) {
          const st = fs.statSync(yol);
          if (st.ino !== olusturulanIno) {
            koruYol = `${yol}.koru.${Date.now()}`;
            try { fs.linkSync(yol, koruYol); } catch {}
          }
        }
        return eskiClose(() => {
          if (koruYol && fs.existsSync(koruYol)) {
            try {
              if (!fs.existsSync(yol)) fs.renameSync(koruYol, yol);
              else fs.unlinkSync(koruYol);
            } catch {}
          }
          if (typeof cb === 'function') cb();
        });
      }
    } catch {}
    if (typeof cb === 'function') cb();
    return sunucu;
  };

  sunucu.on('close', () => {
    kapandi = true;
    try {
      if (olusturulanIno !== null && fs.existsSync(yol)) {
        const st = fs.statSync(yol);
        if (st.ino === olusturulanIno && (!olusturulanZaman || st.mtimeMs === olusturulanZaman)) {
          fs.unlinkSync(yol);
        }
      }
    } catch {}
  });

  return sunucu;
}

module.exports = {
  ISCI, VARSAYILAN_YOL, MODEL_FLASH, MODEL_PRO, ESZAMANLI, ANAHTAR_BICIM, MODEL_BICIM,
  CONFIG_DIZIN, SOKET, acikMi, flashModel, proModel, modelSec, kademeModeli,
  ortamKur, maskele, anahtariGizle, anahtarIste, anahtarSunucu,
};
