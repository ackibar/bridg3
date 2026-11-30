// İstasyonların (Yayın Merkezi, Tezgâh) ortak ana süreç altyapısı: gömülü görünümün (webview) güvenliği,
// Anahtar Zinciri'nden API anahtarı, anahtarlı çağrı ve ortak IPC (adres, şerit).
// Her istasyon modülü (istasyon-ym.js, istasyon-tezgah.js) şu alanları verir:
//   AD ('yayin' | 'tezgah'), ADRES (köken, sonda / yok), BOLUM ('persist:…'), DIL ('masaustu.ym'),
//   bizimMi(url), serit() → Promise<veri>, hataMetni(hata, t).

const { execFile } = require('child_process');

// Canlı adres; deneme örneği (BRIDG3_KANCASIZ=1) ortamdaki yerel adrese (wrangler dev) bakabilir: yalnız http://localhost:<port>.
function adresSec(canli, ortamAdi, ortam = process.env) {
  const yerel = ortam[ortamAdi] || '';
  return ortam.BRIDG3_KANCASIZ === '1' && /^http:\/\/localhost:\d+$/.test(yerel) ? yerel : canli;
}

// Adres yalnız istasyonun kendisi mi (alt alan, benzer ad ya da http değil).
const kokenDenetcisi = adres => url => { try { return new URL(url).origin === adres; } catch { return false; } };

// Anahtar Zinciri'nden API anahtarı (bellekte tutulur, yazdırılmaz). Ortamda verilmişse (deneme, test) o.
function anahtarOkuyucu({ ortam, servis, hesap }) {
  let onbellek = null;
  return () => {
    if (process.env[ortam]) return Promise.resolve(process.env[ortam]);
    if (onbellek) return Promise.resolve(onbellek);
    return new Promise((coz, red) => execFile('security', ['find-generic-password', '-s', servis, '-a', hesap, '-w'], { timeout: 8000 }, (h, cikti) => {
      if (h || !String(cikti).trim()) return red(Object.assign(new Error('anahtar yok'), { kod: 'anahtar' }));
      coz((onbellek = String(cikti).trim()));
    }));
  };
}

// Anahtarlı JSON çağrısı. Hata: kod 'anahtar' | 'sunucu' (durum: HTTP kodu); zaman aşımı TimeoutError.
function cagirici({ adres, anahtar, zaman = 12000 }) {
  return async (yol, { yontem = 'GET', govde, fetchFn = fetch } = {}) => {
    const h = { authorization: `Bearer ${await anahtar()}` };
    if (govde) h['content-type'] = 'application/json';
    const y = await fetchFn(adres + yol, { method: yontem, headers: h, body: govde ? JSON.stringify(govde) : undefined, signal: AbortSignal.timeout(zaman) });
    const v = await y.json().catch(() => ({}));
    if (!y.ok) throw Object.assign(new Error(v.hata || `HTTP ${y.status}`), { kod: 'sunucu', durum: y.status });
    return v;
  };
}

// Gömülü görünüm: yalnız istasyonların kendi adresleri, her biri kendi kalıcı oturumunda, Node'suz ve preload'suz açılır.
// Adres ile oturum eşleşmeli (Tezgâh adresi Yayın Merkezi'nin oturumunda açılamaz). Dışarı giden bağlantılar sistem
// tarayıcısında açılır. Tek dinleyici: istasyon başına ayrı dinleyici, öbürünün webview'ını engellerdi.
function webviewKoru(wc, { shell, session, istasyonlar, anaPencereYenile }) {
  for (const m of istasyonlar) {
    const oturum = session.fromPartition(m.BOLUM);
    oturum.setPermissionRequestHandler((_w, izin, cb) => cb(izin === 'clipboard-sanitized-write'));
    oturum.setPermissionCheckHandler((_w, izin) => izin === 'clipboard-sanitized-write');
  }
  const bul = (src, bolum) => istasyonlar.find(m => m.BOLUM === bolum && m.bizimMi(src)) || null;
  wc.on('will-attach-webview', (e, tercih, param) => {
    if (!bul(param.src, param.partition)) return e.preventDefault();
    delete tercih.preload;
    Object.assign(tercih, { nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true });
  });
  wc.on('did-attach-webview', (_e, misafir) => {
    // Misafir yalnız kendi istasyonunun kökeninde gezinir; istasyonu oturumundan bulunur (fromPartition aynı nesneyi verir).
    // Oturumu tanınmazsa tek istasyon varken o, yoksa hiçbir gezinmeye izin verilmez.
    const sahip = istasyonlar.find(m => misafir.session && misafir.session === session.fromPartition(m.BOLUM))
      || (istasyonlar.length === 1 ? istasyonlar[0] : null);
    const bizim = url => !!sahip && sahip.bizimMi(url);
    const disari = url => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
    misafir.setWindowOpenHandler(({ url }) => { disari(url); return { action: 'deny' }; });
    misafir.on('will-navigate', (e, url) => { if (!bizim(url)) { e.preventDefault(); disari(url); } });
    misafir.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.key === 'r' || input.key === 'R')) {
        const mod = process.platform === 'darwin'
          ? (input.meta && !input.control && !input.alt && !input.shift)
          : (input.control && !input.meta && !input.alt && !input.shift);
        if (mod) {
          event.preventDefault();
          anaPencereYenile?.();
        }
      }
    });
  });
}

// IPC: istasyonun adresi ve şerit verisi. Bilinmeyen istasyon adı hata verir; şerit hatası metin olarak döner.
function ipcBagla({ ipcMain, t, istasyonlar }) {
  const bul = ad => { const m = Object.hasOwn(istasyonlar, ad) ? istasyonlar[ad] : null; if (!m) throw new Error(t('masaustu.hata.bilinmeyen_baglanti')); return m; };
  ipcMain.handle('istasyon-adres', (_e, ad) => bul(ad).ADRES);
  ipcMain.handle('istasyon-serit', (_e, ad) => { const m = bul(ad); return m.serit().catch(h => ({ hata: m.hataMetni(h, t) })); });
}

module.exports = { adresSec, kokenDenetcisi, anahtarOkuyucu, cagirici, webviewKoru, ipcBagla };
