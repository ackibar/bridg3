// Açılır bildirim (MSN köşe bildirimi gibi): ekranın sağ alt köşesinde, görev çubuğunun / Dock'un üstünde kendi küçük
// penceresi. Çerçevesiz, saydam, her pencerenin ve tam ekran uygulamanın (Premiere) üstünde; odak çalmaz (klavye
// kullanıcının yazdığı yerde kalır). Kartlar aşağıdan kayarak girer, en çok 3'ü görünür (fazlası "+N", tıklanınca
// bekleyenler açılır). Önemli kartlar kendiliğinden kapanmaz (×, tıklama, o yer Bridg3'te açılınca ya da cevaplanınca);
// yalnız ara mesaj 15 sn sonra kapanır (fare üstündeyken durur). İzin ve basit soru karttan cevaplanır (bagim.cevap).
// Ne zaman çıkacağı saf kuralda (acilir-kural.js acilirKarari); burada pencere, yığın ve zamanlayıcılar.
// Arayüz: arayuz/acilir/ (acilir-onyukle.js'in window.acilir'i). Ses: arayuz/acilir/bildirim.m4a (Ayarlar'dan kapanır).

const path = require('path');
const kural = require('./acilir-kural');
const { ekranYerlestir } = require('./acilir-konum');

const GEN = 368; // pencerenin genişliği: kart 332 + iki yanda 18 px gölge payı (arayuz/acilir/acilir.css .yigin)
const EN_AZ_KALAN = 3000; // fare ayrılınca kalan süre en az bu kadar
const BOS_KAPAT_MS = 30000; // yığın boşaldıktan sonra gizli pencerenin kapatılma süresi

// bagim: { BrowserWindow, screen, ipcMain, app, MAC, ayar() → { duzey, ses }, durum() → { pencereOdakta, gorunur },
//          ac(hedef) (Bridg3'ü öne getirip hedefi açar), metin() → { fazla(n), kapat, daralt, izinVer, reddet, bridg3te,
//          sonuc(ad) } (etkin dilde), cevap(kart, cevap) → Promise<'izin' | 'red' | 'cevap' | null> (null: eskimiş / geçersiz),
//          kapandi?(kart) (kullanıcı kartı × ile ya da tıklayarak kapattı; cevaplanmış kartta çağrılmaz) }
function kur(bagim) {
  const { BrowserWindow, screen, ipcMain, app, MAC } = bagim;
  const yigin = new kural.Yigin();
  const zaman = new Map(); // kimlik → { t: timeout, bitis }
  let win = null, hazir = false, fareUstunde = false, sonBoy = 0, bekleyenSes = false, bosKapatZamani = null;

  function pencere() {
    if (win && !win.isDestroyed()) return win;
    hazir = false;
    win = new BrowserWindow({
      width: GEN, height: 10, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, closable: true,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, title: 'Bridg3',
      // Mac: odaksız pencereye ilk tık yutulmasın (düğmeler tek tıkla çalışsın).
      acceptFirstMouse: true,
      // Mac: NSPanel (etkinleştirmeyen panel) tam ekran uygulamanın alanında da görünebilir. Windows: Alt+Tab'da görünmez.
      ...(MAC ? { type: 'panel' } : { type: 'toolbar' }),
      webPreferences: { preload: path.join(__dirname, 'acilir-onyukle.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
        spellcheck: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    // skipTransformProcessType: Mac'te Dock simgesi gidip gelmesin (tam ekran üstü için süreç türü değiştirilmez; panel yeter).
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.once('did-finish-load', () => { hazir = true; gonder(); });
    win.on('closed', () => { win = null; hazir = false; });
    win.loadURL('bridg3://uygulama/acilir/acilir.html');
    return win;
  }

  // İmlecin bulunduğu ekranın sağ altı; çalışma alanı görev çubuğu / Dock boşluğunu içermez.
  let ekranKimligi = null;
  function yerlestir(boy, birincil = false) {
    if (!win || win.isDestroyed()) return;
    if (!birincil) {
      try { ekranKimligi = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())?.id ?? ekranKimligi; } catch {}
    }
    const a = ekranYerlestir(screen, GEN, Math.max(10, Math.round(boy)), birincil);
    win.setBounds(a);
  }

  function gonder() {
    if (!yigin.ogeler.length) {
      if (win && !win.isDestroyed()) {
        win.hide();
        win.webContents.setBackgroundThrottling?.(true);
        sonBoy = 0;
        clearTimeout(bosKapatZamani);
        bosKapatZamani = setTimeout(() => { if (!yigin.ogeler.length && win && !win.isDestroyed()) { win.destroy(); win = null; hazir = false; } }, BOS_KAPAT_MS);
        bosKapatZamani.unref?.();
      }
      bekleyenSes = false;
      if (win && hazir) win.webContents.send('acilir-durum', durumVerisi([]));
      return;
    }
    clearTimeout(bosKapatZamani); bosKapatZamani = null;
    const w = pencere();
    w.webContents.setBackgroundThrottling?.(false);
    if (!hazir) return; // yüklenince gönderilir
    const m = bagim.metin();
    const hap = yigin.fazla ? m.fazla(yigin.fazla) : yigin.genis ? m.daralt : '';
    w.webContents.send('acilir-durum', { ...durumVerisi(yigin.gorunur), fazla: yigin.fazla, fazlaMetni: hap, kapatMetni: m.kapat, ses: bekleyenSes,
      dugme: { izinVer: m.izinVer, baslat: m.baslat, reddet: m.reddet, bridg3te: m.bridg3te } });
    bekleyenSes = false;
  }

  function durumVerisi(ogeler) {
    const m = bagim.metin();
    return { ogeler, sessiz: !!bagim.sessiz?.(), sessizMetni: bagim.sessiz?.() ? m.sessiziKapat : m.birSaatSessiz };
  }

  function goster() {
    if (!win || win.isDestroyed() || !yigin.ogeler.length) return;
    if (!win.isVisible()) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.showInactive(); // odak çalmaz
    }
  }

  function zamanla(b, ms = b.sure) {
    durdur(b.kimlik);
    if (!ms) return;
    if (fareUstunde) { zaman.set(b.kimlik, { t: null, kalan: ms }); return; }
    zaman.set(b.kimlik, { t: setTimeout(() => kaldir(b.kimlik), ms), bitis: Date.now() + ms });
  }
  function durdur(kimlik) { const z = zaman.get(kimlik); if (z?.t) clearTimeout(z.t); zaman.delete(kimlik); }

  // b: { kimlik, tur, kaynak: { simge, ad, hesap? }, baslik, ozet, hedef, anahtar?, istasyon? }. Kural geçmezse çıkmaz.
  // Döner: true (gösterildi / güncellendi).
  // zorla: kural sorulmaz (Ayarlar'daki "Dene").
  function olay(b, { zorla = false } = {}) {
    if (!b) return false;
    const a = bagim.ayar();
    const k = zorla ? { kalici: false, sure: kural.SURE_MS } : kural.acilirKarari(b, { duzey: a.duzey, ...bagim.durum() });
    try {
      const { bildirimKaydet } = require('../../yerel/bildirim-kayit');
      bildirimKaydet({
        tur: b.tur,
        kaynak: 'masaustu:acilir',
        karar: k ? 'gonderildi' : 'engellendi',
        neden: k ? (zorla ? 'zorla' : 'kural_uygun') : 'kural_red',
        baslik: b.baslik,
      });
    } catch {}
    if (!k) return false;
    if (bagim.sessiz?.()) { bagim.sessizdeBildirim?.(b); return true; }
    const oge = { kimlik: String(b.kimlik), tur: b.tur, kaynak: b.kaynak || {}, baslik: String(b.baslik || ''), ozet: String(b.ozet || ''),
      hedef: b.hedef || null, anahtar: b.anahtar || null, istasyon: b.istasyon || null, kalici: k.kalici, sure: k.sure, zaman: Date.now(),
      eylem: b.eylem || null, izinId: b.izinId || null, sonuc: null };
    yigin.ekle(oge);
    if (a.ses !== false) bekleyenSes = true; // yeni kart da güncellenen de duyurulur (ara mesajdan "İş bitti"ye geçiş gibi)
    else bekleyenSes = false;
    zamanla(oge);
    pencere();
    if (sonBoy) yerlestir(sonBoy);
    gonder();
    if (sonBoy) goster(); // ilk kartta boy gelince gösterilir (boşken görünüp kaymasın)
    return true;
  }

  // Kullanıcı kartı × ile ya da tıklayarak kapattı (cevap, süre dolması ve kod kaynaklı kaldırmalar sayılmaz). Cevaplanmış kart sayılmaz.
  function kullaniciKapatti(b) {
    if (!b || b.sonuc) return;
    try { bagim.kapandi?.(b); } catch {}
  }

  function kaldir(kimlik) {
    durdur(kimlik);
    if (yigin.kaldir(String(kimlik))) gonder();
  }
  // Koşula uyanları kaldır (ör. cevaplanan izin, kullanıcının artık baktığı sohbet).
  function kaldirSuz(fn) {
    const l = yigin.kaldirSuz(fn);
    l.forEach(durdur);
    if (l.length) gonder();
    return l;
  }
  // Arayüzün görünür yerleri değişti: kullanıcının artık baktığı yerin kartları kapanır.
  function gorunurDegisti() {
    const d = bagim.durum();
    kaldirSuz(x => kural.bakiyorMu(x, d));
  }

  const bizden = e => win && !win.isDestroyed() && e.sender === win.webContents;
  ipcMain.on('acilir-boy', (e, h) => {
    if (!bizden(e)) return;
    sonBoy = h;
    if (!yigin.ogeler.length || h < 4) { win.hide(); return; }
    yerlestir(h);
    goster();
  });
  ipcMain.on('acilir-tikla', (e, kimlik) => {
    if (!bizden(e)) return;
    const b = yigin.bul(kimlik);
    if (!b) return;
    if (MAC) app.focus({ steal: true }); // panel etkinleştirmez: Bridg3 öne gelsin
    bagim.ac(b.hedef || { bolum: 'sohbet' });
    kaldir(kimlik);
    kullaniciKapatti(b);
  });
  // Karttan cevap (İzin ver / Reddet / şık). Cevap doğrulaması ve gönderimi bagim.cevap'ta (yalnız açık izin kimliği);
  // kart sonucu ("İzin verildi", "Reddedildi", "Geçerli değil") gösterip kapanır.
  ipcMain.on('acilir-cevap', async (e, kimlik, cevap) => {
    if (!bizden(e)) return;
    const b = yigin.bul(String(kimlik));
    if (!b?.eylem || b.sonuc) return;
    // bagim.cevap'a kartın cevap öncesi hali gider: 'bekliyor' işareti yalnız buradaki çift tık / erken kaldırma koruması;
    // doğrulama (acilir-kural.js cevapDogrula) sonuçlu kartı reddeder, işaretli kartı verirsek her cevap "Geçerli değil" olur.
    const kart = { ...b, sonuc: null };
    b.sonuc = 'bekliyor'; // çift tık iki cevap göndermesin; sohbetin izinCevaplandi'si bu kartı hemen kaldırmasın
    let r = null;
    try { r = await bagim.cevap(kart, cevap && typeof cevap === 'object' ? { karar: cevap.karar, secenek: cevap.secenek } : null); } catch { r = null; }
    if (!yigin.bul(b.kimlik)) return;
    b.sonuc = r || 'gecersiz';
    b.baslik = bagim.metin().sonuc(b.sonuc);
    b.eylem = null;
    gonder();
    setTimeout(() => kaldir(b.kimlik), kural.CEVAP_KAPANIS_MS);
  });
  // "+N": bekleyenler açılır; açıkken hap "Daralt".
  ipcMain.on('acilir-fazla', e => { if (bizden(e)) { yigin.genis = !yigin.genis; gonder(); } });
  ipcMain.on('acilir-kapat', (e, kimlik) => {
    if (!bizden(e)) return;
    const b = yigin.bul(String(kimlik));
    kaldir(kimlik);
    if (b) kullaniciKapatti(b);
  });
  ipcMain.on('acilir-fare', (e, ustunde) => {
    if (!bizden(e)) return;
    fareUstunde = !!ustunde;
    for (const b of yigin.ogeler) {
      if (!b.sure || b.sonuc) continue;
      const z = zaman.get(b.kimlik);
      if (fareUstunde) { if (z?.t) { clearTimeout(z.t); zaman.set(b.kimlik, { t: null, kalan: Math.max(0, z.bitis - Date.now()) }); } }
      else zamanla(b, Math.max(EN_AZ_KALAN, z?.kalan ?? b.sure));
    }
  });
  ipcMain.on('acilir-sessiz', e => { if (bizden(e)) bagim.sessiziDegistir?.(); });

  screen.on?.('display-removed', (_e, display) => {
    if (sonBoy && display?.id === ekranKimligi) { ekranKimligi = screen.getPrimaryDisplay()?.id ?? null; yerlestir(sonBoy, true); }
  });

  function sessizeGec() {
    for (const k of [...zaman.keys()]) durdur(k);
    yigin.ogeler.splice(0);
    yigin.genis = false;
    sonBoy = 0;
    if (win && !win.isDestroyed()) win.hide();
    gonder();
  }
  return { olay, kaldir, kaldirSuz, gorunurDegisti, yenile: gonder, sessizeGec, yigin,
    kapat: () => { clearTimeout(bosKapatZamani); for (const k of [...zaman.keys()]) durdur(k); if (win && !win.isDestroyed()) win.destroy(); } };
}

module.exports = { kur, GEN };
