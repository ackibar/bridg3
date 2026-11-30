// Pencereyi öne getirme yardımcısı (Mac ve Windows).
// macOS'ta uygulama etkin değilken yalnız BrowserWindow.focus() pencereyi öbür uygulamaların önüne getirmez;
// app.show() + app.focus({ steal: true }) ile uygulama etkinleştirilip ardından pencere.focus() çağrılır.
// Windows'ta arka plandaki süreçte focus() görev çubuğunda yanıp sönmekle kalmasın diye odakta değilken
// setAlwaysOnTop(true) → focus() → setAlwaysOnTop(false) kalıbı uygulanır.
// Pencerenin kayıtlı konumu artık bağlı olmayan bir ekranda (görünür alan dışında) kaldıysa ana ekrana taşınır.

const EN_AZ_GORUNUR = 100; // pencerenin ekranda görünür sayılması için en az kesişim (px)

// Pencere dikdörtgeni (b) ekranın çalışma alanıyla (alan) yeterince kesişiyor mu.
function gorunurMu(b, alan) {
  if (!b || !alan || !(b.width > 0) || !(b.height > 0) || !(alan.width > 0) || !(alan.height > 0)) return false;
  const sol = Math.max(b.x, alan.x);
  const sag = Math.min(b.x + b.width, alan.x + alan.width);
  const ust = Math.max(b.y, alan.y);
  const alt = Math.min(b.y + b.height, alan.y + alan.height);
  const enAzX = Math.min(EN_AZ_GORUNUR, b.width);
  const enAzY = Math.min(EN_AZ_GORUNUR, b.height);
  return sag - sol >= enAzX && alt - ust >= enAzY;
}

// Pencere görünür ekranların dışındaysa ana ekranın çalışma alanına ortalar. Taşındıysa true döner.
function ekranaSigdir(pencere, screen) {
  if (!pencere || typeof pencere.getBounds !== 'function' || !screen || typeof screen.getDisplayMatching !== 'function') return false;
  const b = pencere.getBounds();
  if (!b || typeof b.x !== 'number' || typeof b.y !== 'number') return false;
  const eslesen = screen.getDisplayMatching(b);
  const alan = eslesen?.workArea || eslesen?.bounds;
  const bagli = typeof screen.getAllDisplays !== 'function' || eslesen?.id === undefined
    || screen.getAllDisplays().some(d => d.id === eslesen.id);
  if (bagli && gorunurMu(b, alan)) return false;
  const ana = screen.getPrimaryDisplay?.()?.workArea || screen.getPrimaryDisplay?.()?.bounds || alan;
  if (!ana || !(ana.width > 0) || !(ana.height > 0)) {
    pencere.center?.();
    return true;
  }
  const width = Math.min(b.width || 1280, ana.width);
  const height = Math.min(b.height || 820, ana.height);
  const x = Math.round(ana.x + (ana.width - width) / 2);
  const y = Math.round(ana.y + (ana.height - height) / 2);
  pencere.setBounds?.({ x, y, width, height });
  return true;
}

// Pencereyi görünür kılar, ekran dışındaysa ana ekrana taşır ve işletim sisteminde en öne getirir.
function oneGetir(pencere, { app, screen, platform = process.platform } = {}) {
  if (!pencere || pencere.isDestroyed?.()) return null;
  if (pencere.isMinimized?.()) pencere.restore?.();
  ekranaSigdir(pencere, screen);
  if (typeof pencere.isVisible === 'function' ? !pencere.isVisible() : true) pencere.show?.();
  if (platform === 'darwin') {
    app?.show?.();
    app?.focus?.({ steal: true });
    pencere.focus?.();
  } else if (platform === 'win32') {
    const ustten = !pencere.isFocused?.() && !pencere.isAlwaysOnTop?.() && typeof pencere.setAlwaysOnTop === 'function';
    if (ustten) pencere.setAlwaysOnTop(true);
    pencere.focus?.();
    if (ustten) pencere.setAlwaysOnTop(false);
  } else {
    pencere.focus?.();
  }
  return pencere;
}

// İlk açılışta 'ready-to-show' gelince (--gizli verilmediyse) pencereyi öne getirir.
function ilkGosterimBagla(pencere, { app, screen, platform = process.platform, argv = process.argv, gizli = argv.includes('--gizli') } = {}) {
  if (!pencere || typeof pencere.once !== 'function') return;
  pencere.once('ready-to-show', () => {
    if (!gizli) oneGetir(pencere, { app, screen, platform });
  });
}

module.exports = { oneGetir, ekranaSigdir, gorunurMu, ilkGosterimBagla };
