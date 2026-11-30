'use strict';
// Mac-API işçisi: Anthropic API anahtarıyla (token başına ücretli) çalışan ayrı `claude -p` yuvası, abonelik hesaplarından bağımsız.
// - KAPALI varsayılan: ayar.api_isci_acik === true değilse iş almaz; dağıtıcı onu yedek/zincir sonu yapmaz (dagitici.js).
// - Model: yalnız Haiku ve Sonnet; Opus (ve bilinmeyen kimlik) hiçbir yolda verilmez.
// - Anahtar diske düz yazılmaz: Bridg3 ana süreci safeStorage ile şifreli saklar (masaustu/ana/api-anahtar.js) ve çalışırken
//   yalnız bu kullanıcıya açık yerel bir soketten (0600) servise verir. Anahtar log, hata, rapor ve göreve girmez.

const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const ISCI = 'Mac-API';
const MODEL_HAIKU = 'claude-haiku-5-5';
const MODEL_SONNET = 'claude-sonnet-5-5';
const ESZAMANLI = 1; // ücretli işçi: aynı anda tek görev (maliyet sürprizi olmasın)
const CONFIG_DIZIN = () => path.join(os.homedir(), '.claude-api');
const SOKET = () => path.join(KIMLIK.veriKoku(), 'api-anahtar.sock'); // servis ve Bridg3 aynı sabit yolu kullanır (duman kopyası soket kurmaz, ana.js)
const ANAHTAR_BICIM = /^sk-ant-[\w-]{8,}$/;

const acikMi = ayar => ayar?.api_isci_acik === true;

// Görevin model alanı (haiku | sonnet | opus | tam kimlik) → izinli tam kimlik. Opus ve tanınmayan her şey Sonnet'e iner.
function modelSec(istenen) {
  const m = String(istenen || '').toLowerCase();
  if (/opus/.test(m)) return MODEL_SONNET;
  if (/haiku/.test(m)) return MODEL_HAIKU;
  return MODEL_SONNET;
}

// Planlayıcının vereceği kısa ad: ucuz → haiku, diğerleri → sonnet (güçlü kademe de Sonnet; Opus yok).
const kademeModeli = kademe => (kademe === 'ucuz' ? 'haiku' : 'sonnet');

// Hesap 1/2 ve abonelik girişi karışmasın: ayrı yapılandırma dizini, anahtar ortamda, OAuth/başka kimlik ve adres temizlenir.
function ortamKur(taban, anahtar, configDizin = CONFIG_DIZIN()) {
  const o = { ...taban, ANTHROPIC_API_KEY: anahtar, CLAUDE_CONFIG_DIR: configDizin };
  for (const k of ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_MODEL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX']) delete o[k];
  return o;
}

// Görünen hali: sk-ant-…son4. Anahtar yoksa ''.
function maskele(anahtar) {
  const a = String(anahtar || '');
  return ANAHTAR_BICIM.test(a) ? `sk-ant-…${a.slice(-4)}` : '';
}

// Metinden anahtarı (verilen ya da sk-ant- biçimli herhangi birini) siler: log, hata ve rapor için.
function anahtariGizle(metin, anahtar) {
  let s = String(metin ?? '');
  if (anahtar) s = s.split(anahtar).join('[gizli]');
  return s.replace(/sk-ant-[\w-]{8,}/g, '[gizli]');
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
// Çakışma ve kapanış güvenliği:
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

module.exports = { ISCI, MODEL_HAIKU, MODEL_SONNET, ESZAMANLI, ANAHTAR_BICIM, CONFIG_DIZIN, SOKET, acikMi, modelSec, kademeModeli, ortamKur, maskele, anahtariGizle, anahtarIste, anahtarSunucu };
