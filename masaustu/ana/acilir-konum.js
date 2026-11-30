// Açılır pencereyi imlecin bulunduğu ekranın sağ altına yerleştirir.
const KENAR = 4;

function alan(display, width, height) {
  const a = display.workArea;
  const w = Math.min(width, Math.max(1, a.width - KENAR));
  const h = Math.min(height, Math.max(1, a.height - KENAR * 2));
  return { x: Math.round(a.x + a.width - w - KENAR), y: Math.round(a.y + a.height - h - KENAR), width: w, height: h };
}

function ekranYerlestir(screen, width, height, birincil = false) {
  let display;
  if (!birincil) try {
    const p = screen.getCursorScreenPoint();
    display = screen.getDisplayNearestPoint(p);
  } catch {}
  if (!display?.workArea) display = screen.getPrimaryDisplay();
  return alan(display, width, height);
}

module.exports = { alan, ekranYerlestir };
