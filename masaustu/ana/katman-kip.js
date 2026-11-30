// Üst katman (katman.js) saf kuralları: kip geçişi ve boyutlar, ekran başına kalıcı konum, ekran dışı düzeltme, kısayol seçimi.
// Electron'a bağlı değil: ekran bilgisi (alan = workArea) ve dosya yolu dışarıdan verilir.

const fs = require('fs');
const path = require('path');
const katmanHap = require('./katman-hap');

const PANEL = { genislik: 430, yukseklik: 820 };
const HAP = { genislik: 64, yukseklik: 64 }; // pencere; içindeki cam damla ≈44 px, kalan pay büyüme ve ışıma için
const EN_AZ = { genislik: 320, yukseklik: 420 }; // panelin küçültülebileceği en küçük boy
const KENAR = 20; // varsayılan panelin ekran kenarından payı
const HAP_UST = 12;

// Kip: 'gizli' | 'hap' | 'panel'. Olaylar: 'kisayol' (gizli/hap → panel, panel → hap), 'ac' (→ panel), 'tikla' (hap → panel),
// 'esc' (panel → hap), 'kapat' (→ gizli; tepsi / menüden kapatma).
function sonrakiKip(kip, olay) {
  switch (olay) {
    case 'kisayol': return kip === 'panel' ? 'hap' : 'panel';
    case 'ac': return 'panel';
    case 'tikla': return kip === 'hap' ? 'panel' : kip;
    case 'esc': return kip === 'panel' ? 'hap' : kip;
    case 'kapat': return 'gizli';
    default: return kip;
  }
}

const sinirla = (v, en, cok) => Math.min(Math.max(v, en), Math.max(en, cok));

// Dikdörtgeni alanın içine alır: boy alana sığar, tamamı görünür olur.
function iceriAl(b, alan) {
  const genislik = Math.round(sinirla(b.width, Math.min(EN_AZ.genislik, alan.width), alan.width));
  const yukseklik = Math.round(sinirla(b.height, Math.min(EN_AZ.yukseklik, alan.height), alan.height));
  return {
    x: Math.round(sinirla(b.x, alan.x, alan.x + alan.width - genislik)),
    y: Math.round(sinirla(b.y, alan.y, alan.y + alan.height - yukseklik)),
    width: genislik, height: yukseklik,
  };
}

// Varsayılan panel: ekranın sağı, üstten biraz aşağıda; ekran alçaksa boy kısalır.
function varsayilanPanel(alan) {
  const width = Math.min(PANEL.genislik, alan.width);
  const height = Math.min(PANEL.yukseklik, Math.max(EN_AZ.yukseklik, alan.height - 2 * KENAR));
  return iceriAl({ x: alan.x + alan.width - width - KENAR, y: alan.y + Math.round((alan.height - height) / 3), width, height }, alan);
}

// Hap: ekranın üst ortası.
function hapSinirlari(alan) {
  return { x: Math.round(alan.x + (alan.width - HAP.genislik) / 2), y: alan.y + HAP_UST, width: HAP.genislik, height: HAP.yukseklik };
}

// Panelin konumu ekran başına (ekran kimliği) dosyada tutulur: { "<ekran>": { x, y, width, height } }.
class KonumDeposu {
  constructor(yol) { this.yol = yol; }
  oku() { try { const o = JSON.parse(fs.readFileSync(this.yol, 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
  al(ekran) {
    const b = this.oku()[String(ekran)];
    return b && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(b[k])) && b.width > 0 && b.height > 0 ? b : null;
  }
  yaz(ekran, b) {
    if (!b || !['x', 'y', 'width', 'height'].every(k => Number.isFinite(b[k]))) return;
    const hepsi = this.oku();
    hepsi[String(ekran)] = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height), ...(typeof b.kenar === 'string' ? { kenar: b.kenar } : {}) };
    fs.mkdirSync(path.dirname(this.yol), { recursive: true });
    fs.writeFileSync(this.yol, JSON.stringify(hepsi));
  }
}

// Hapın yeri: o ekranın kayıtlı konumu (içeri alınır, yapışık kenarı korunur), yoksa üst orta.
function hapYeri(depo, ekran) {
  return katmanHap.kayitliHap(depo.al(katmanHap.anahtar(ekran.id)), ekran.workArea, HAP) || { ...hapSinirlari(ekran.workArea), kenar: null };
}

// Panelin açılacağı yer: o ekranın kayıtlı konumu (ekran dışına taşmışsa içeri alınır), yoksa varsayılan.
function panelSinirlari(depo, ekran) {
  const kayitli = depo.al(ekran.id);
  return kayitli ? iceriAl(kayitli, ekran.workArea) : varsayilanPanel(ekran.workArea);
}

// --- Kısayol ---
const VARSAYILAN_KISAYOL = { darwin: 'Alt+Space', win32: 'Ctrl+Alt+Space' };
const varsayilanKisayol = platform => VARSAYILAN_KISAYOL[platform] || 'Ctrl+Alt+Space';
const DEGISTIRICILER = new Set(['Command', 'Cmd', 'Control', 'Ctrl', 'CommandOrControl', 'CmdOrCtrl', 'Alt', 'Option', 'Shift', 'Super', 'Meta']);
const TUSLAR = /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Tab|Enter|Return|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|Plus|Escape|Esc)$/i;

// En az bir değiştirici + tek tuş. Windows'ta Alt+Space (sistem menüsü) ve değiştiricisiz / yalnız Shift'li kısayol reddedilir.
function kisayolGecerliMi(k, platform) {
  if (typeof k !== 'string' || !k.trim()) return false;
  const parca = k.split('+').map(p => p.trim());
  const tus = parca.pop();
  if (!tus || !TUSLAR.test(tus) || !parca.length || !parca.every(p => DEGISTIRICILER.has(p))) return false;
  if (parca.every(p => p === 'Shift')) return false;
  if (platform === 'win32' && parca.length === 1 && /^(Alt|Option)$/.test(parca[0]) && /^space$/i.test(tus)) return false;
  return true;
}

// Ayardaki kısayol geçerliyse o, yoksa platformun varsayılanı. gecersiz: ayarda bir şey vardı ama kullanılmadı.
function kisayolSec({ platform, ayar }) {
  const varsayilan = varsayilanKisayol(platform);
  if (ayar === undefined || ayar === null || ayar === '') return { kisayol: varsayilan, varsayilan, gecersiz: false };
  return kisayolGecerliMi(ayar, platform) ? { kisayol: String(ayar).trim(), varsayilan, gecersiz: false } : { kisayol: varsayilan, varsayilan, gecersiz: true };
}

module.exports = { PANEL, HAP, EN_AZ, hapYeri, sonrakiKip, iceriAl, varsayilanPanel, hapSinirlari, KonumDeposu, panelSinirlari, varsayilanKisayol, kisayolGecerliMi, kisayolSec };
