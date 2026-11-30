// Güvenli kip ve "son sağlam sürümle aç": bekçi (bekci.js) arayüzü iki yeniden yüklemede toparlayamazsa pencere
// arayuz/guvenli.html'e geçer (modülsüz statik sayfa). Sayfanın üç kanalı: bilgi (hata özeti, günlük yolu, sağlam sürüm var mı),
// yenile (güncel kaynakla yeniden dene) ve saglam-ac (bridg3:// protokol kökleri son sağlam kopyaya çevrilir; başlıkta
// "güvenli sürüm"). Kanallar yalnız güvenli sayfadan kabul edilir ve kilit durumundan bağımsızdır: sayfa sır göstermez, yalnız
// sayfayı yeniden yükler. Köklerin kaynağı tek nesnedir (kokler: ana.js uygulamaDosyasi okur).

const SAYFA = 'bridg3://uygulama/guvenli.html';
const GIRIS = 'bridg3://uygulama/index.html';

function guvenliKipKur({ ipcMain, pencere, bekci, kokler, ilkKokler = { ...kokler }, saglam, yaz = () => {}, gunlukYolu = '', baslikYenile = () => {} }) {
  let neden = '', saglamCommit = null;
  const canli = () => { const p = pencere(); return p && !p.isDestroyed() ? p : null; };
  const guvenliGonderen = e => String(e?.sender?.getURL?.() || '').startsWith(SAYFA);

  function ac(n) {
    neden = String(n || '');
    const p = canli();
    if (!p) return;
    yaz('guvenli-sayfa', neden);
    p.loadURL(SAYFA).catch(h => yaz('guvenli-sayfa-hata', h?.message));
  }
  function bilgi() {
    const s = saglam();
    return { neden, gunluk: gunlukYolu, saglamVar: !!s, saglamSurum: s?.commit || null, saglamKipi: saglamCommit };
  }
  // Güncel kaynakla yeniden dene (güvenli sürümdeysen kaynağa döner).
  function yenile() {
    const p = canli();
    if (!p) return false;
    Object.assign(kokler, ilkKokler); saglamCommit = null;
    bekci()?.sifirla(); baslikYenile();
    yaz('guvenli-yenile', 'kaynak');
    p.loadURL(GIRIS).catch(h => yaz('guvenli-yenile-hata', h?.message));
    return true;
  }
  function saglamAc(commit) {
    const p = canli(), s = saglam(commit ? String(commit) : undefined);
    if (!p) return false;
    if (!s) throw new Error('saglam-yok');
    kokler.arayuz = s.arayuz; kokler.ortak = s.ortak; saglamCommit = s.commit;
    bekci()?.sifirla(); baslikYenile();
    yaz('saglam-surum-acildi', s.commit);
    p.loadURL(GIRIS).catch(h => yaz('saglam-surum-hata', h?.message));
    return true;
  }
  const kanal = (ad, fn) => ipcMain.handle(ad, (e, ...a) => { if (!guvenliGonderen(e)) throw new Error('izin yok'); return fn(...a); });
  kanal('guvenli-bilgi', bilgi);
  kanal('guvenli-yenile', yenile);
  kanal('guvenli-saglam-ac', saglamAc);
  return { ac, yenile, saglamAc, bilgi, saglamKipi: () => saglamCommit };
}

module.exports = { guvenliKipKur, SAYFA, GIRIS };
