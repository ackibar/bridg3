// Claude Code oturum kayıtlarını (<claude dizini>/projects/<proje>/<oturum>.jsonl) izler:
// - Claude'un ara mesajlarını yazıldığı an "yazi" olayı olarak gönderir (hook'lar yalnız tur
//   sonunda metin verir; bu sayede telefon araçlar arasındaki açıklamaları canlı görür).
// - Oturumun modelini (assistant satırındaki message.model) bildirir: telefon başlığında "Mac · Opus".
// - Son 30 günün oturumlarını geçmiş listesine aktarır.
// - Telefonda açılan geçmiş oturumun yazışmasını çıkarır.
// Kayıt biçimi Claude Code'un iç biçimidir; tanınmayan satırlar sessizce atlanır.

const fs = require('fs');
const os = require('os');
const path = require('path');

const GECMIS_GUN = 30;
const kisalt = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s);
const MODEL_KIMLIGI = /^[\w.\-[\]]{1,64}$/; // sunucudaki oturumModeli ile aynı

const projelerDizini = ayar => path.join(ayar.claude_dizin || path.join(os.homedir(), '.claude'), 'projects');

function kayitDosyalari(kok) {
  const sonuc = [];
  let projeler = [];
  try { projeler = fs.readdirSync(kok, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { return sonuc; }
  for (const p of projeler) {
    let dosyalar = [];
    try { dosyalar = fs.readdirSync(path.join(kok, p.name)); } catch { continue; }
    for (const f of dosyalar) if (f.endsWith('.jsonl')) sonuc.push(path.join(kok, p.name, f));
  }
  return sonuc;
}

function metinBloklari(icerik) {
  if (typeof icerik === 'string') return icerik;
  if (!Array.isArray(icerik)) return '';
  return icerik.filter(c => c?.type === 'text' && c.text).map(c => c.text).join('\n').trim();
}

// Kullanıcının gerçekten yazdığı istem mi (araç sonucu, komut çıktısı, sistem eki değil)?
function kullaniciIstemi(o) {
  if (o.type !== 'user' || o.isMeta || o.isSidechain) return null;
  const c = o.message?.content;
  if (Array.isArray(c) && c.some(x => x?.type === 'tool_result')) return null;
  const m = metinBloklari(c);
  return m && !m.startsWith('<') ? m : null;
}

function aracOzeti(c) {
  const g = c.input || {};
  const ayrinti = g.command || g.file_path || g.pattern || g.url || g.description || g.query || '';
  return kisalt(`${c.name}: ${String(ayrinti).split('\n')[0]}`, 300);
}

// Bir satırdan telefona gidecek olaylar.
function satirOlaylari(o) {
  const zaman = Date.parse(o.timestamp) || Date.now();
  if (o.isSidechain) return [];
  if (o.type === 'assistant') {
    const c = o.message?.content;
    const olaylar = [];
    const m = metinBloklari(c);
    if (m) olaylar.push({ tur: 'yazi', metin: m, zaman });
    if (Array.isArray(c)) for (const x of c) if (x?.type === 'tool_use') olaylar.push({ tur: 'arac', metin: aracOzeti(x), zaman });
    return olaylar;
  }
  const istem = kullaniciIstemi(o);
  return istem ? [{ tur: 'istem', metin: istem, zaman }] : [];
}

// Satırdaki model kimliği ("claude-opus-5-5"); alt ajan ve yapay ("<synthetic>") satırlar sayılmaz.
function satirModeli(o) {
  if (o?.type !== 'assistant' || o.isSidechain) return null;
  const m = o.message?.model;
  return typeof m === 'string' && MODEL_KIMLIGI.test(m) ? m : null;
}

function oturumAdi(o) {
  if (o.type === 'custom-title' && o.customTitle) return { ad: kisalt(o.customTitle, 120), tur: 'ozel' };
  if (o.type === 'ai-title' && o.aiTitle) return { ad: kisalt(o.aiTitle, 120), tur: 'ai' };
  return null;
}

// Kayıttaki en son ad: önce /rename ile verilen, yoksa Claude'un verdiği.
function sonAd(liste) {
  const adlar = liste.map(oturumAdi).filter(Boolean);
  return adlar.filter(a => a.tur === 'ozel').pop() || adlar.filter(a => a.tur === 'ai').pop() || null;
}

function satirlar(metin) {
  const sonuc = [];
  for (const l of metin.split('\n')) {
    if (!l.trim()) continue;
    try { sonuc.push(JSON.parse(l)); } catch {}
  }
  return sonuc;
}

// Canlı izleme: yalnız eklenen satırlar okunur. gonder(olay) sunucuya POST /olay yapar.
function sinirla(harita, sinir = 1000) {
  while (harita.size > sinir) harita.delete(harita.keys().next().value);
}

function izle(ayar, gonder, gunluk) {
  const kok = projelerDizini(ayar);
  const konum = new Map();
  for (const f of kayitDosyalari(kok)) { try { konum.set(f, fs.statSync(f).size); sinirla(konum); } catch {} }
  const bekleyen = new Map();
  const modeller = new Map(); // oturum → son bildirilen model (her satırda yeniden gönderilmesin)

  function oku(dosya) {
    let st;
    try { st = fs.statSync(dosya); } catch { return; }
    let bas = konum.has(dosya) ? konum.get(dosya) : 0; // yeni dosya baştan okunur
    if (st.size < bas) bas = 0;
    if (st.size === bas) return;
    const fd = fs.openSync(dosya, 'r');
    const tampon = Buffer.alloc(st.size - bas);
    fs.readSync(fd, tampon, 0, tampon.length, bas);
    fs.closeSync(fd);
    const son = tampon.lastIndexOf(0x0a); // yarım kalan son satır bir sonraki okumaya kalır
    if (son < 0) return;
    konum.set(dosya, bas + son + 1);
    sinirla(konum);
    const oturum = path.basename(dosya, '.jsonl');
    for (const o of satirlar(tampon.subarray(0, son).toString('utf8'))) {
      // Oturum adı: Claude'un verdiği (ai-title) ya da /rename ile verilen (custom-title); VS Code'daki adla aynı.
      const ad = oturumAdi(o);
      if (ad) gonder({ oturum: o.sessionId || oturum, olay: 'ad', metin: ad.ad, adTur: ad.tur, zaman: Date.now() });
      const model = satirModeli(o), mid = o.sessionId || oturum;
      if (model && modeller.get(mid) !== model) { modeller.set(mid, model); sinirla(modeller); gonder({ oturum: mid, olay: 'model', metin: model, zaman: Date.now() }); }
      for (const olay of satirOlaylari(o)) {
        if (olay.tur !== 'yazi') continue; // istem ve araçlar hook'larla zaten geliyor
        gonder({ oturum: o.sessionId || oturum, olay: 'yazi', metin: olay.metin, cwd: o.cwd, zaman: olay.zaman });
      }
    }
  }

  try {
    fs.watch(kok, { recursive: true }, (_t, ad) => {
      if (!ad || !ad.endsWith('.jsonl') || ad.split(path.sep).length !== 2) return; // alt ajan kayıtları hariç
      const dosya = path.join(kok, ad);
      clearTimeout(bekleyen.get(dosya));
      bekleyen.set(dosya, setTimeout(() => { bekleyen.delete(dosya); try { oku(dosya); } catch (e) { gunluk('izleme', e.message); } }, 150));
    });
  } catch (e) {
    gunluk('kayıt izlenemiyor', kok, e.message);
  }
}

function basVeSon(dosya, boyut = 128 * 1024) {
  const st = fs.statSync(dosya);
  const fd = fs.openSync(dosya, 'r');
  const oku = (konum, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, konum); return b.toString('utf8'); };
  const bas = oku(0, Math.min(boyut, st.size));
  const son = st.size > boyut ? oku(st.size - boyut, boyut) : bas;
  fs.closeSync(fd);
  return { bas, son, st };
}

// Son GECMIS_GUN günün oturumları: başlık (ilk istem), klasör, son mesaj.
function gecmisOturumlar(ayar) {
  const sinir = Date.now() - GECMIS_GUN * 24 * 3600 * 1000;
  const sonuc = [];
  const dosyalar = kayitDosyalari(projelerDizini(ayar))
    .map(f => { try { return [f, fs.statSync(f).mtimeMs]; } catch { return null; } })
    .filter(x => x && x[1] > sinir).sort((a, b) => b[1] - a[1]).slice(0, 500);
  for (const [f] of dosyalar) {
    try {
      const { bas, son, st } = basVeSon(f);
      const ilkSatirlar = satirlar(bas.slice(0, bas.lastIndexOf('\n')));
      const sonSatirlar = satirlar(son.slice(son.indexOf('\n') + 1));
      const istem = ilkSatirlar.map(kullaniciIstemi).find(Boolean);
      const ad = sonAd([...ilkSatirlar, ...sonSatirlar]);
      const cwd = ilkSatirlar.find(o => o.cwd)?.cwd || sonSatirlar.find(o => o.cwd)?.cwd;
      if (!istem && !cwd) continue;
      const sonMesaj = sonSatirlar.filter(o => o.type === 'assistant' && !o.isSidechain).map(o => metinBloklari(o.message?.content)).filter(Boolean).pop();
      const model = [...ilkSatirlar, ...sonSatirlar].map(satirModeli).filter(Boolean).pop() || null;
      const ilkZaman = Date.parse(ilkSatirlar.find(o => o.timestamp)?.timestamp) || st.birthtimeMs;
      sonuc.push({
        id: path.basename(f, '.jsonl'), cwd, baslik: ad ? ad.ad : istem ? kisalt(istem.split('\n')[0], 80) : null, baslik_tur: ad?.tur || null,
        son_mesaj: sonMesaj ? kisalt(sonMesaj, 2000) : null, olusma: ilkZaman, guncel: st.mtimeMs, model,
      });
    } catch {}
  }
  return sonuc;
}

function oturumDosyasi(ayar, oturum) {
  const id = path.basename(String(oturum || ''));
  if (!id || id !== oturum || id === '.' || id === '..') return null;
  const kok = projelerDizini(ayar);
  try {
    for (const p of fs.readdirSync(kok)) {
      const f = path.join(kok, p, `${id}.jsonl`);
      if (fs.existsSync(f)) return f;
    }
  } catch {}
  return null;
}

// Tek oturumun yazışması (istemler, Claude'un metinleri, araç özetleri).
function oturumYazismasi(ayar, oturum) {
  const dosya = oturumDosyasi(ayar, oturum);
  if (!dosya) return null;
  return satirlar(fs.readFileSync(dosya, 'utf8')).flatMap(satirOlaylari).slice(-400);
}

// Kapalı oturumun adını değiştirir: /rename'in yaptığı gibi kayda custom-title satırı eklenir.
function adYaz(ayar, oturum, ad) {
  const f = oturumDosyasi(ayar, oturum);
  if (!f || !String(ad ?? '').trim()) return false; // boş ad boş custom-title yazmaz
  fs.appendFileSync(f, JSON.stringify({ type: 'custom-title', customTitle: ad, sessionId: oturum }) + '\n');
  return true;
}

module.exports = { izle, gecmisOturumlar, oturumYazismasi, adYaz, satirModeli };
