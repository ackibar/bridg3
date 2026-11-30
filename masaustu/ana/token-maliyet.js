// Claude dökümlerinden son yedi günün token dökümü. Tutar değil, token sayısı gösterilir.
// Hafiflik: dosya başına {boyut, mtime, gün kovası} önbelleği (~/.cihaz-koprusu/token-ozet.json) tutulur;
// değişmeyen döküm yeniden okunmaz, "usage" içermeyen satırlar JSON.parse edilmeden atlanır ve panelin iki
// çağrısı (tahmin + maliyet) kısa süre aynı sonucu paylaşır.
const fs = require('fs');
const path = require('path');
const os = require('os');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

const GUN = 86400000;
const SURUM = 1;
const TAZE_MS = 5000;

let sonTarama = null; // { anahtar, zaman, sonuc }
const onbellekHafiza = new Map(); // önbellek dosyası → { surum, dosyalar }

function varsayilanOnbellek() { return path.join(KIMLIK.veriKoku(), 'token-ozet.json'); }

function onbellekOku(yol) {
  if (onbellekHafiza.has(yol)) return onbellekHafiza.get(yol);
  let v = { surum: SURUM, dosyalar: {} };
  try {
    const o = JSON.parse(fs.readFileSync(yol, 'utf8'));
    if (o?.surum === SURUM && o.dosyalar && typeof o.dosyalar === 'object') v = { surum: SURUM, dosyalar: o.dosyalar };
  } catch {}
  onbellekHafiza.set(yol, v);
  return v;
}

function onbellekYaz(yol, v) {
  onbellekHafiza.set(yol, v);
  try {
    fs.mkdirSync(path.dirname(yol), { recursive: true });
    const gecici = `${yol}.${process.pid}.tmp`;
    fs.writeFileSync(gecici, JSON.stringify(v));
    fs.renameSync(gecici, yol);
  } catch {}
}

// Tek dökümün gün kovaları: { 'YYYY-AA-GG': { girdi, cikti, onbellek, isci, token, agirlik } }.
// Pencere süzgeci okurken uygulanır; böylece aynı dosya önbelleği yedi günlük pencere kaydıkça geçerli kalır.
function dosyaOzetle(yol, boyut, mtime) {
  let metin;
  try { metin = fs.readFileSync(yol, 'utf8'); } catch { return null; }
  const gunler = {}, gorulen = new Set();
  for (const satir of metin.split('\n')) {
    if (!satir.includes('"usage"')) continue; // JSON.parse pahalı: kullanım satırı olmayanı baştan at
    let o; try { o = JSON.parse(satir); } catch { continue; }
    if (o.type !== 'assistant' || !o.message?.usage) continue;
    const cagri = `${o.message.id || ''}|${o.requestId || ''}`;
    if (gorulen.has(cagri)) continue;
    gorulen.add(cagri);
    const t = Date.parse(o.timestamp);
    if (!Number.isFinite(t)) continue;
    const u = o.message.usage, cc = u.cache_creation || {};
    const w1 = Number(cc.ephemeral_1h_input_tokens || 0), w5 = Number(cc.ephemeral_5m_input_tokens || 0);
    const girdi = Number(u.input_tokens || 0), cikti = Number(u.output_tokens || 0);
    const okuma = Number(u.cache_read_input_tokens || 0), yazma = Number(u.cache_creation_input_tokens || 0);
    const gun = new Date(t).toISOString().slice(0, 10);
    const g = gunler[gun] || (gunler[gun] = { girdi: 0, cikti: 0, onbellek: 0, isci: 0, token: 0, agirlik: 0 });
    g.girdi += girdi; g.cikti += cikti; g.onbellek += okuma + yazma;
    g.token += girdi + cikti + okuma + yazma;
    g.agirlik += girdi + w1 * 2 + w5 * 1.25 + okuma * 0.1 + cikti * 5;
    if (o.isSidechain || o.parent_tool_use_id) g.isci += girdi + cikti + okuma + yazma;
  }
  return { boyut, mtime, gunler };
}

function topla({ claudeDizinleri = require('../../ortak/roller.cjs').claudeDizinleri() /* Kural A */, simdi = Date.now(),
  onbellekDosyasi = varsayilanOnbellek(), tazeMs = TAZE_MS } = {}) {
  const anahtar = `${claudeDizinleri.join('|')}\u0000${onbellekDosyasi}`;
  if (tazeMs > 0 && sonTarama && sonTarama.anahtar === anahtar && simdi - sonTarama.zaman >= 0 && simdi - sonTarama.zaman <= tazeMs) return sonTarama.sonuc;

  const bas = simdi - 7 * GUN, oturumlar = new Map(), gunler = new Map();
  const ilkGun = new Date(bas).toISOString().slice(0, 10), sonGun = new Date(simdi).toISOString().slice(0, 10);
  const eski = onbellekOku(onbellekDosyasi), yeni = { surum: SURUM, dosyalar: {} };
  let degisti = false;
  for (const kok of claudeDizinleri) {
    let projeler = []; try { projeler = fs.readdirSync(path.join(kok, 'projects'), { withFileTypes: true }); } catch { continue; }
    for (const p of projeler) {
      if (!p.isDirectory()) continue;
      let dosyalar = []; try { dosyalar = fs.readdirSync(path.join(kok, 'projects', p.name)); } catch { continue; }
      for (const f of dosyalar) {
        if (!f.endsWith('.jsonl')) continue;
        const yol = path.join(kok, 'projects', p.name, f);
        let st; try { st = fs.statSync(yol); } catch { continue; }
        if (st.mtimeMs < bas) continue; // pencere dışı: hiç açılmaz
        const anahtarDosya = `${kok}\u0000${p.name}\u0000${f}`;
        const b = eski.dosyalar[anahtarDosya];
        let oz;
        if (b && b.boyut === st.size && b.mtime === st.mtimeMs) oz = b;
        else { oz = dosyaOzetle(yol, st.size, st.mtimeMs); if (!oz) continue; degisti = true; }
        yeni.dosyalar[anahtarDosya] = oz;
        const hesap = path.basename(kok) === '.claude-ikinci' ? 2 : 1;
        let satir = null;
        for (const [gun, g] of Object.entries(oz.gunler || {})) {
          if (gun < ilkGun || gun > sonGun) continue;
          if (!satir) satir = oturumlar.get(`${path.basename(kok)}:${f.slice(0, -6)}`) || { id: f.slice(0, 8), hesap, girdi: 0, cikti: 0, onbellek: 0, isci: 0 };
          satir.girdi += g.girdi; satir.cikti += g.cikti; satir.onbellek += g.onbellek; satir.isci += g.isci;
          const g2 = gunler.get(gun) || { gun, token: 0, agirlik: 0 };
          g2.token += g.token; g2.agirlik += g.agirlik; gunler.set(gun, g2);
        }
        if (satir) oturumlar.set(`${path.basename(kok)}:${f.slice(0, -6)}`, satir);
      }
    }
  }
  if (degisti || Object.keys(yeni.dosyalar).length !== Object.keys(eski.dosyalar).length) onbellekYaz(onbellekDosyasi, yeni);
  const sonuc = { simdi, oturumlar: [...oturumlar.values()].sort((a, b) => (b.girdi + b.cikti + b.onbellek) - (a.girdi + a.cikti + a.onbellek)), haftalik: [...gunler.values()].sort((a, b) => a.gun.localeCompare(b.gun)), agirlikliHaftalik: [...gunler.values()].reduce((n, g) => n + g.agirlik, 0) };
  sonTarama = { anahtar, zaman: simdi, sonuc };
  return sonuc;
}

module.exports = { topla, GUN };
