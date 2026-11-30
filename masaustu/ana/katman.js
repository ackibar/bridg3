// Üst katman: her uygulamanın ve ekranın üstünde duran yarı saydam Bridg3 penceresi (Claude / ChatGPT masaüstündeki hızlı pencere gibi).
// Ayrı BrowserWindow: saydam, çerçevesiz, her zaman üstte; Mac'te tüm masaüstlerinde ve tam ekran uygulamaların üstünde (vibrancy 'hud'),
// Windows'ta destekleniyorsa acrylic. İki kip: PANEL (≈430×820, ekranın sağı, başlıktan sürüklenir, konum/boyut ekran başına kalıcı) ve
// HAP (küçük yuvarlak, ekran üst ortası; tıklayınca PANEL). Genel kısayol Mac ⌥Boşluk, Windows Ctrl+Alt+Boşluk (ayardan değişir).
// Kip, boyut, konum ve kısayol kuralları katman-kip.js'te; içerik (bağlam, ekler, eylemler, sohbet) katman-sohbet.js'te.
// Bridg3 ana penceresi kapalıyken de çalışır (ayrı pencere, tepsi/menüden aç/kapa). Arayüz: arayuz/katman/ (katman-onyukle.js).

const path = require('path');
const kip_ = require('./katman-kip');
const hap_ = require('./katman-hap');
const katmanSohbet = require('./katman-sohbet');

const KAYIT_GECIKME_MS = 300;
const PROGRAMATIK_MS = 400; // kodun kendi setBounds'unun doğurduğu moved / resized olayları konum olarak kaydedilmez

// b: { BrowserWindow, screen, globalShortcut, ipcMain, MAC, WIN, platform, t, ayarAl(), ayarYaz(yama), kilitli(), uyar(metin), degisti(kip),
//      konumYolu, ... katman-sohbet.js bağımlılıkları (hesaplar, sohbet, ekIzni, ac, gorevAc, clipboard, desktopCapturer, ekranIzni, calistir, tmpDizin, oturumYolu) }
function kur(b) {
  const { BrowserWindow, screen, globalShortcut, ipcMain, MAC, WIN, platform = process.platform, t } = b;
  const depo = new kip_.KonumDeposu(b.konumYolu);
  let win = null, hazir = false, kip = 'gizli', ekranKimligi = null, geciste = false, yayinZamani = null, kayitZamani = null, programatikBitis = 0, kisayol = null, hapKenar = null, surukle = null, panelKok = '50% 0%';

  let sonHapMesgul = null;
  const sohbet = katmanSohbet.kur({ ...b, platform, pencere: () => (win && !win.isDestroyed() ? win : null), yayinla: akis => yayinla(!akis) });

  function tamDurum() { return { ...sohbet.durum(), kip, platform, hapKenar, panelKok, kisayol: kisayol || kip_.kisayolSec({ platform, ayar: b.ayarAl().katmanKisayol }).kisayol }; }
  function yayinla(zorla = true) {
    if (yayinZamani || !win || win.isDestroyed() || !hazir) return;
    // Hap yalnız mesgul durumunu çizer; her token için görünmeyen sohbeti kopyalayıp yollama.
    // Kip/ayar değişimleri zorla yayınlanır; panele dönünce en güncel tam durum gider.
    if (!zorla && kip === 'hap' && sonHapMesgul === sohbet.dokum.mesgul) return;
    yayinZamani = setTimeout(() => {
      yayinZamani = null;
      if (win && !win.isDestroyed() && hazir) {
        const d = tamDurum();
        sonHapMesgul = kip === 'hap' ? d.mesgul : null;
        win.webContents.send('katman-durum', d);
      }
    }, 30);
  }

  function pencere() {
    if (win && !win.isDestroyed()) return win;
    hazir = false;
    win = new BrowserWindow({
      ...kip_.hapSinirlari({ x: 0, y: 0, width: 800, height: 600 }), show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: true,
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Bridg3', acceptFirstMouse: true,
      // Mac: etkinleştirmeyen panel (uygulama öne gelmez, önceki uygulamanın odağı korunur; tam ekran alanında da görünür) + 'hud' buzlu cam.
      ...(MAC ? { type: 'panel', vibrancy: 'hud', visualEffectState: 'active' } : {}),
      webPreferences: { preload: path.join(__dirname, 'katman-onyukle.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, backgroundThrottling: false },
    });
    win.setAlwaysOnTop(true, 'floating');
    // skipTransformProcessType: Mac'te Dock simgesi gidip gelmesin.
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    if (WIN) { try { win.setBackgroundMaterial?.('acrylic'); } catch {} } // destekleyen Windows 11 sürümlerinde; yoksa CSS buzlu cam
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.key === 'r' || input.key === 'R')) {
        const mod = MAC ? (input.meta && !input.control && !input.alt && !input.shift) : (input.control && !input.meta && !input.alt && !input.shift);
        if (mod) {
          event.preventDefault();
          b.anaPencereYenile?.();
        }
      }
    });
    win.webContents.once('did-finish-load', () => { hazir = true; yayinla(); });
    win.on('moved', konumKaydet);
    win.on('resized', konumKaydet);
    win.on('closed', () => { clearTimeout(yayinZamani); yayinZamani = null; sonHapMesgul = null; win = null; hazir = false; if (kip !== 'gizli') { kip = 'gizli'; b.degisti?.(kip); } });
    win.loadURL('bridg3://uygulama/katman/katman.html');
    return win;
  }

  function sinirYaz(w, s) { programatikBitis = Date.now() + PROGRAMATIK_MS; w.setBounds(s); }
  // Panel konumu / boyutu yalnız kullanıcı taşıdığında ya da boyutlandırdığında, o ekran için kaydedilir.
  function konumKaydet() {
    if (kip !== 'panel') return;
    clearTimeout(kayitZamani);
    kayitZamani = setTimeout(() => {
      if (kip !== 'panel' || !win || win.isDestroyed() || Date.now() < programatikBitis) return;
      const s = win.getBounds();
      depo.yaz(screen.getDisplayMatching(s).id, s);
    }, KAYIT_GECIKME_MS);
  }
  // Hapten açılırken hapın bulunduğu ekran, öbür durumlarda imlecin ekranı.
  const hedefEkran = hapten => (hapten && win && !win.isDestroyed() && win.isVisible() ? screen.getDisplayMatching(win.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));

  function panelGoster(hapten) {
    const w = pencere(), e = hedefEkran(hapten);
    surukle = null;
    ekranKimligi = e.id;
    w.webContents.setBackgroundThrottling?.(false);
    w.setResizable(true);
    w.setMinimumSize(Math.min(kip_.EN_AZ.genislik, e.workArea.width), Math.min(kip_.EN_AZ.yukseklik, e.workArea.height));
    w.setFocusable(true);
    w.setVibrancy?.('hud'); w.setHasShadow?.(true);
    if (WIN) { try { w.setBackgroundMaterial?.('acrylic'); } catch {} }
    // Hapten açılırken panel hapın bulunduğu yarıda açılır (boyu kayıtlı panel boyu); yoksa kayıtlı / varsayılan konum.
    const kayitli = kip_.panelSinirlari(depo, e);
    if (hapten) { const y = hap_.hapYari(w.getBounds(), e.workArea); panelKok = `${y.solda ? '0%' : '100%'} ${y.ustte ? '0%' : '100%'}`; } else panelKok = '50% 0%';
    sinirYaz(w, hapten ? hap_.panelHapYaninda(w.getBounds(), e.workArea, kayitli) : kayitli);
    w.setAlwaysOnTop(true, 'floating');
    w.show();
    w.webContents.focus();
    w.webContents.send('katman-odak');
  }
  // Hap odak çalmaz: önceki uygulamanın odağı geri verilir (blur + odaklanamaz).
  function hapGoster() {
    const w = pencere(), e = win.isVisible() && ekranKimligi !== null ? screen.getDisplayMatching(w.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    ekranKimligi = e.id;
    w.blur();
    w.webContents.setBackgroundThrottling?.(true);
    w.setFocusable(false);
    w.setResizable(false);
    w.setMinimumSize(1, 1);
    // Hap saydam damla: pencere vibrancy / acrylic / gölge taşımaz (yoksa damlanın çevresinde dikdörtgen çıkar); panelde geri gelir.
    w.setVibrancy?.(null); w.setHasShadow?.(false);
    if (WIN) { try { w.setBackgroundMaterial?.('none'); } catch {} }
    const yer = kip_.hapYeri(depo, e);
    hapKenar = yer.kenar;
    sinirYaz(w, { x: yer.x, y: yer.y, width: yer.width, height: yer.height });
    w.setAlwaysOnTop(true, 'floating');
    w.showInactive();
  }

  // --- Hap sürükleme: arayüz yalnız basış / hareket / bırakış bildirir, konumu imleçten ana süreç okur (-webkit-app-region tıklamayı yutardı).
  // Eşik aşılmadan bırakılırsa tıklamadır (panel açılır); aşılırsa hap taşınır, bırakılınca kenara yapışır ve ekran başına kaydedilir.
  const imlec = () => screen.getCursorScreenPoint();
  function hapBas() {
    if (kip !== 'hap' || !win || win.isDestroyed()) return;
    surukle = { bas: imlec(), sinir: win.getBounds(), tasindi: false };
  }
  function hapGit() {
    const s = surukle;
    if (!s || kip !== 'hap' || !win || win.isDestroyed()) return;
    const p = imlec();
    if (!s.tasindi && !hap_.suruklemeMi(s.bas, p)) return;
    if (!s.tasindi) { s.tasindi = true; hapKenar = null; yayinla(); } // taşınırken yapışık görünüm açılır
    const hedef = { ...s.sinir, x: s.sinir.x + p.x - s.bas.x, y: s.sinir.y + p.y - s.bas.y };
    sinirYaz(win, hap_.hapIceriAl(hedef, screen.getDisplayMatching(hedef).workArea));
  }
  async function hapBirak() {
    const s = surukle; surukle = null;
    if (!s || kip !== 'hap' || !win || win.isDestroyed()) return kip;
    if (!s.tasindi) return degistir('tikla');
    const e = screen.getDisplayMatching(win.getBounds());
    const y = hap_.kenaraYapis(win.getBounds(), e.workArea);
    hapKenar = y.kenar; ekranKimligi = e.id;
    sinirYaz(win, { x: y.x, y: y.y, width: y.width, height: y.height });
    depo.yaz(hap_.anahtar(e.id), y);
    yayinla();
    return kip;
  }

  // olay: 'kisayol' | 'ac' | 'tikla' | 'esc' | 'kapat' (katman-kip.js sonrakiKip). Kilitliyken yalnız kapatma çalışır.
  async function degistir(olay) {
    if (geciste || (b.kilitli?.() && olay !== 'kapat')) return kip;
    const yeni = kip_.sonrakiKip(kip, olay);
    if (yeni === kip && !(olay === 'ac' && kip === 'panel')) return kip;
    geciste = true;
    try {
      const onceki = kip;
      if (yeni === 'panel') {
        if (onceki !== 'panel') await sohbet.baglamYenile(); // öne gelmeden önce: sonra öndeki uygulama Bridg3'ün kendisi olurdu
        kip = 'panel';
        panelGoster(onceki === 'hap');
      } else if (yeni === 'hap') { kip = 'hap'; hapGoster(); }
      else { kip = 'gizli'; if (win && !win.isDestroyed()) { win.hide(); win.destroy(); win = null; hazir = false; } }
      b.degisti?.(kip);
      yayinla();
    } finally { geciste = false; }
    return kip;
  }

  // Genel kısayol: ayardaki geçerliyse o, değilse platform varsayılanı; alınamazsa kullanıcıya uyarı.
  function kisayolKur() {
    if (kisayol) { try { globalShortcut.unregister(kisayol); } catch {} kisayol = null; }
    const s = kip_.kisayolSec({ platform, ayar: b.ayarAl().katmanKisayol });
    if (s.gecersiz) b.uyar?.(t('masaustu.katman.kisayol_gecersiz', { kisayol: s.kisayol }));
    let ok = false;
    try { ok = globalShortcut.register(s.kisayol, () => { degistir('kisayol').catch(() => {}); }); } catch { ok = false; }
    if (ok) kisayol = s.kisayol; else b.uyar?.(t('masaustu.katman.kisayol_alinamadi', { kisayol: s.kisayol }));
    yayinla();
    return { kisayol: s.kisayol, kayitli: ok };
  }

  // --- IPC: yalnız katmanın kendi penceresinden, kilitli değilken ---
  const bizden = e => !!win && !win.isDestroyed() && e.sender === win.webContents && !b.kilitli?.();
  const kapi = (kanal, fn) => ipcMain.handle(kanal, async (e, ...a) => { if (!bizden(e)) throw new Error('izin yok'); return fn(...a); });
  kapi('katman-durum', () => tamDurum());
  kapi('katman-esc', () => degistir('esc'));
  kapi('katman-hap-tikla', () => degistir('tikla'));
  kapi('katman-hap-bas', () => hapBas());
  kapi('katman-hap-git', () => hapGit());
  kapi('katman-hap-birak', () => hapBirak());
  kapi('katman-gonder', m => sohbet.gonder(m));
  kapi('katman-bekleyen-eylem', e => sohbet.bekleyenEylem(String(e)));
  kapi('katman-pano', () => sohbet.pano());
  kapi('katman-ekran', () => sohbet.ekran());
  kapi('katman-ek-kaldir', id => sohbet.ekKaldir(String(id)));
  kapi('katman-baglam-ac', v => sohbet.baglamAc(v === true));
  kapi('katman-eylem', id => sohbet.eylem(String(id)));
  kapi('katman-hesap', no => sohbet.hesap(no));
  kapi('katman-yeni', () => sohbet.yeni());
  kapi('katman-izin', (id, karar) => sohbet.izin(String(id), karar));
  kapi('katman-durdur', () => sohbet.durdur());
  kapi('katman-tema', () => sohbet.tema());
  kapi('katman-bridg3te-ac', async () => { const r = sohbet.bridg3teAc(); await degistir('esc'); return r; });
  kapi('katman-ses-canli-durum', isit => b.sesCanliDurum?.(isit));
  kapi('katman-ses-canli', (wav, dil) => b.sesCanli?.(wav, dil));
  kapi('katman-ses-desifre', (ses, tur, dil) => b.sesDesifre?.(ses, tur, dil));

  screen.on?.('display-removed', () => { if (kip === 'panel') panelGoster(false); else if (kip === 'hap') hapGoster(); });
  screen.on?.('display-metrics-changed', () => { if (kip === 'hap') hapGoster(); });

  return {
    degistir, kisayolKur, kip: () => kip, sohbetOlayi: sohbet.sohbetOlayi, ayarDegisti: () => { kisayolKur(); yayinla(); }, yayinla,
    kapat: () => { clearTimeout(yayinZamani); clearTimeout(kayitZamani); yayinZamani = null; try { if (kisayol) globalShortcut.unregister(kisayol); } catch {} sohbet.kapat(); if (win && !win.isDestroyed()) win.destroy(); },
  };
}

module.exports = { kur };
