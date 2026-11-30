// İşçi ekle / kaldır (Ayarlar > İşçi ekle; `kopru isci-ekle <sağlayıcı>`, `kopru isci-kaldir <sağlayıcı>`).
// Yan etkisiz modül: dosya yolları ev'den (os.homedir) gelir; ağ (davet/katıl), servis kaydı ve tur ayarı çağırandan verilir,
// böylece testte geçici HOME ve sahte sunucuyla çalışır. kopru.js yalnız bağlar.
// Kural A: aynı sağlayıcıdan ikinci hesap yok (her satırın tek yuvası). Claude Code ana yuvadır ("Köprüyü kur").
// Kural B: OpenCode yapılandırmasında abonelik giriş eklentisi varsa OpenCode işçisi eklenmez; auth.json okunmaz.
// Kural C: giriş durumu yalnız dosya varlığıyla (masaustu/ana/model-algila.js); token okunmaz.
// Kural D (kendi kipi): şirket başına tek bağlantı (ortak/sirket.cjs).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');
const ROLLER = require('../ortak/roller.cjs');
const SIRKET = require('../ortak/sirket.cjs');

// Satırlar (arayüz sırası). ek: KIMLIK.kopruDizini eki; son: cihaz adı son eki; bayrak: ana ayardaki açma bayrağı (API işçileri).
const SATIRLAR = Object.freeze([
  { id: 'claude', saglayici: 'claude', ana: true, cli: 'claude' },
  { id: 'codex', saglayici: 'codex', ek: 'cx', son: 'CX', tur: 'codex', cli: 'codex' },
  { id: 'gemini', saglayici: 'gemini', ek: 'gm', son: 'GM', tur: 'gemini', cli: 'gemini' },
  { id: 'opencode', saglayici: 'opencode', ek: 'oc', son: 'OC', tur: 'opencode', cli: 'opencode' },
  { id: 'claude-api', saglayici: 'claude-api', ek: 'api', son: 'API', tur: 'api', ucretli: true, bayrak: 'api_isci_acik' },
  { id: 'gemini-api', saglayici: 'gemini-api', ek: 'ga', son: 'GA', tur: 'gemini-api', ucretli: true, bayrak: 'ga_isci_acik' },
]);
const satir = id => SATIRLAR.find(s => s.id === id) || null;

// Başsız işçide kapalı MCP araçları (Gemini excludeTools, OpenCode tools; asıl kapı mcp/alt-gorev.js).
const BASSIZ_KAPALI = Object.freeze(['rutin_yaz', 'rutin_sil', 'kutuphane_yaz']);

// Kural B: abonelik (OAuth) giriş eklentisi adları. Adında bunlardan biri geçen OpenCode eklentisi işçiyi engeller.
const ABONELIK_EKLENTI = /anthropic-auth|claude-auth|codex-auth|openai-auth|chatgpt/i;

const jsonOku = dosya => { try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return null; } };
const nesneMi = x => !!x && typeof x === 'object' && !Array.isArray(x);
const damga = (t = new Date()) => t.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

function yedekAl(dosya, simdi) {
  try {
    if (!fs.existsSync(dosya) || !fs.statSync(dosya).size) return undefined;
    const y = `${dosya}.yedek-${damga(simdi)}`;
    fs.copyFileSync(dosya, y);
    try { fs.chmodSync(y, 0o600); } catch {}
    return y;
  } catch { return undefined; }
}

function jsonYaz(dosya, veri) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  const gecici = `${dosya}.${process.pid}.yazim`;
  fs.writeFileSync(gecici, JSON.stringify(veri, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}

const anaDizin = ev => KIMLIK.veriKoku(ev);
// Kullanıcının roller.json'u (yoksa ya da geçersizse null): gömülü şablonun örnek bağlantıları gerçek bağlantı sayılmaz.
function rollerAyar({ ev = os.homedir(), env = process.env } = {}) {
  const y = ROLLER.yukle({ yol: ROLLER.rollerYolu({ env, ev }) });
  return y.kaynak === 'kullanici' ? y.ayar : null;
}
const yuvaDizini = (s, ev) => KIMLIK.kopruDizini(s.ek, ev);
const kapaliListe = ana => (Array.isArray(ana?.havuz_kapali_isciler) ? ana.havuz_kapali_isciler.map(String) : []);

// Bağlı sayılanlar (sıralı: önce Claude Code ana yuvası, sonra CLI yuvaları, sonra API'ler, en son roller.json'daki öteki
// bağlantılar). Döner: [{ id, satir?, saglayici, adres?, kaynak: 'ana'|'yuva'|'api'|'roller' }].
function bagliListesi({ ev = os.homedir(), env = process.env, oku = jsonOku, roller } = {}) {
  const ana = oku(path.join(anaDizin(ev), 'ayar.json')) || {};
  const rAyar = roller !== undefined ? roller : rollerAyar({ ev, env });
  // Yalnız havuzu olan bağlantı ayrı işçidir; rol eşlemeleri (tek-claude d1/d2/d3 gibi) ana hesabın kendisidir, sayılmaz.
  const baglantilar = (rAyar?.baglantilar || []).filter(b => b && b.aktif !== false && nesneMi(b.havuz));
  const kapali = kapaliListe(ana);
  const liste = [];
  if (ana.anahtar && ana.cihaz && ana.claude_yol) liste.push({ id: ana.cihaz, satir: 'claude', saglayici: 'claude', kaynak: 'ana' });
  for (const s of SATIRLAR) {
    if (s.ana) continue;
    const y = oku(path.join(yuvaDizini(s, ev), 'ayar.json'));
    const ad = y && y.anahtar && y.cihaz ? y.cihaz : null;
    if (s.ucretli) {
      const rolde = baglantilar.some(b => b.saglayici === s.saglayici);
      if (ana[s.bayrak] === true || (ad && rolde)) liste.push({ id: ad || s.saglayici, satir: s.id, saglayici: s.saglayici, kaynak: 'api' });
      continue;
    }
    if (ad && !kapali.includes(ad)) liste.push({ id: ad, satir: s.id, saglayici: s.saglayici, kaynak: 'yuva' });
  }
  for (const b of baglantilar) {
    if (liste.some(x => x.id === b.id) || (b.yuvalar || []).some(y => liste.some(x => x.id === y))) continue;
    if (SATIRLAR.some(s => s.ucretli && s.saglayici === b.saglayici)) continue; // API yukarıda bayrakla sayıldı
    if (!SIRKET.baglantiSirketi(b)) continue; // şirketsiz bağlantı (OpenRouter, yerel...) Kural D'ye girmez
    liste.push({ id: b.id, saglayici: b.saglayici, adres: b.adres || b.base_url, kaynak: 'roller' });
  }
  return liste;
}

// OpenCode genel yapılandırması (~/.config/opencode/opencode.jsonc, yoksa opencode.json). Yeni dosya opencode.json olur.
function opencodeAyarYolu(ev = os.homedir(), varMi = f => fs.existsSync(f)) {
  const d = path.join(ev, '.config', 'opencode');
  const jsonc = path.join(d, 'opencode.jsonc');
  return varMi(jsonc) ? jsonc : path.join(d, 'opencode.json');
}

// Kural B: plugin listesindeki abonelik giriş eklentileri (ad listesi). Dosya yok ya da okunamazsa boş. auth.json'a bakılmaz.
function abonelikEklentileri({ ev = os.homedir() } = {}) {
  const d = path.join(ev, '.config', 'opencode');
  const bulunan = [];
  for (const f of ['opencode.json', 'opencode.jsonc']) {
    let metin;
    try { metin = fs.readFileSync(path.join(d, f), 'utf8'); } catch { continue; }
    let o;
    try { o = JSON.parse(require('./chrome-mcp-ayar').jsoncYorumTemizle(metin)); } catch { continue; }
    const l = Array.isArray(o?.plugin) ? o.plugin : Array.isArray(o?.plugins) ? o.plugins : [];
    for (const p of l) {
      const ad = typeof p === 'string' ? p : Array.isArray(p) ? String(p[0] || '') : String(p?.name || '');
      if (ABONELIK_EKLENTI.test(ad) && !bulunan.includes(ad)) bulunan.push(ad);
    }
  }
  return bulunan;
}

// Bridg3 MCP tanımı (işçinin kendi aracında). betik: köprü dizinine kopyalanan mcp/mcp.js.
function mcpOrtam(dizin, ev) {
  return { KOPRU_DIZIN: dizin, ...KIMLIK.mcpOrtami(ev) };
}

// Gemini CLI: ~/.gemini/settings.json "mcpServers" anahtarına birleştirir. Dosyanın kalanı korunur, önce yedek alınır;
// bozuk JSON'a yazılmaz. trust: araç onayı sorulmaz; excludeTools: başsız işçide rutin ve kütüphane yazımı kapalı.
function geminiMcpKaydet({ ev = os.homedir(), dizin, node = process.execPath, ad = KIMLIK.mcpAdi(), simdi = new Date() }) {
  const dosya = path.join(ev, '.gemini', 'settings.json');
  let eski = '';
  try { eski = fs.readFileSync(dosya, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  let o = {};
  if (eski.trim()) {
    try { o = JSON.parse(eski); } catch { return { durum: 'bozuk', dosya }; }
    if (!nesneMi(o)) return { durum: 'bozuk', dosya };
  }
  if (nesneMi(o.mcpServers) && o.mcpServers[ad]) return { durum: 'var', dosya };
  const tanim = { command: node, args: [path.join(dizin, 'mcp', 'mcp.js')], env: mcpOrtam(dizin, ev), trust: true, excludeTools: [...BASSIZ_KAPALI] };
  const yedek = eski.trim() ? yedekAl(dosya, simdi) : undefined;
  o.mcpServers = { ...(nesneMi(o.mcpServers) ? o.mcpServers : {}), [ad]: tanim };
  jsonYaz(dosya, o);
  return { durum: 'eklendi', dosya, yedek };
}

// OpenCode: genel yapılandırmanın "mcp" anahtarına birleştirir (JSONC yorumları korunur, önce yedek). Bozuk dosyaya yazılmaz.
function opencodeMcpKaydet({ ev = os.homedir(), dizin, node = process.execPath, ad = KIMLIK.mcpAdi(), simdi = new Date() }) {
  const dosya = opencodeAyarYolu(ev);
  const cm = require('./chrome-mcp-ayar');
  let eski = '';
  try { eski = fs.readFileSync(dosya, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (eski.trim()) { try { JSON.parse(cm.jsoncYorumTemizle(eski)); } catch { return { durum: 'bozuk', dosya }; } }
  const tanim = { type: 'local', command: [node, path.join(dizin, 'mcp', 'mcp.js')], enabled: true, environment: mcpOrtam(dizin, ev) };
  let sonuc;
  try { sonuc = cm.jsoncMcpEkle(eski, tanim, ad); } catch { return { durum: 'bozuk', dosya }; }
  if (sonuc.var) return { durum: 'var', dosya };
  const yedek = eski.trim() ? yedekAl(dosya, simdi) : undefined;
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  fs.writeFileSync(dosya, sonuc.metin, { mode: 0o600 });
  return { durum: 'eklendi', dosya, yedek };
}

// roller.json'a işçi bağlantısı ekler (ya da aynı id'liyi yeniler). Dosya yoksa geçerli düzen (gömülü) temel alınır.
// Doğrulanmayan sonuç yazılmaz. Döner: { durum: 'eklendi'|'hata', yol, hatalar? }.
function rollerBaglantiEkle({ ev = os.homedir(), env = process.env, ad, saglayici, ucretli = false, simdi } = {}) {
  const yol = ROLLER.rollerYolu({ env, ev });
  const y = ROLLER.yukle({ yol });
  const ayar = JSON.parse(JSON.stringify(y.ayar));
  const roller = Array.isArray(ayar.roller) ? ayar.roller : [];
  const rol = roller.some(r => r.id === 'genel') ? 'genel' : (roller.find(r => r.tur === 'isci') || roller[0] || {}).id;
  const b = { id: ad, rol, saglayici, yuvalar: [ad], ...(ucretli ? { havuz: { ucretli: true } } : {}) };
  ayar.baglantilar = [...(ayar.baglantilar || []).filter(x => x.id !== ad), b];
  const d = ROLLER.dogrula(ayar);
  if (!d.gecerli) return { durum: 'hata', yol, hatalar: d.hatalar };
  if (y.kaynak === 'kullanici') yedekAl(yol, simdi);
  jsonYaz(yol, ayar);
  return { durum: 'eklendi', yol };
}

function rollerBaglantiSil({ ev = os.homedir(), env = process.env, ad, simdi } = {}) {
  const yol = ROLLER.rollerYolu({ env, ev });
  const y = ROLLER.yukle({ yol });
  if (y.kaynak !== 'kullanici') return { durum: 'yok', yol };
  const ayar = JSON.parse(JSON.stringify(y.ayar));
  const once = (ayar.baglantilar || []).length;
  ayar.baglantilar = (ayar.baglantilar || []).filter(x => x.id !== ad);
  if (ayar.baglantilar.length === once) return { durum: 'yok', yol };
  yedekAl(yol, simdi);
  jsonYaz(yol, ayar);
  return { durum: 'silindi', yol };
}

class IsciHatasi extends Error {
  constructor(kod, mesaj, ek = {}) { super(mesaj); this.kod = kod; Object.assign(this, ek); }
}

// Ekleme öncesi denetim (arayüz pasif satırı ve kopru isci-ekle aynı kuralı kullanır). Döner: null ya da { kod, ... }.
// kod: 'bilinmeyen' | 'ana' | 'sirket' (Kural D, yalnız kendi kipinde) | 'eklenti' (Kural B).
function engel(saglayici, { ev = os.homedir(), env = process.env, oku = jsonOku, roller, kendi = KIMLIK.kendiPaketi(), eklentiler } = {}) {
  const s = satir(saglayici);
  if (!s) return { kod: 'bilinmeyen' };
  if (s.ana) return { kod: 'ana' };
  if (kendi) {
    const bagli = bagliListesi({ ev, env, oku, roller }).filter(b => b.satir !== s.id && b.saglayici !== s.saglayici); // aynı sağlayıcı aynı bağlantıdır (Kural A)
    const c = SIRKET.cakisan({ saglayici: s.saglayici }, bagli);
    if (c) return { kod: 'sirket', sirket: c.sirket, sirketAd: c.ad, mevcut: c.mevcut };
  }
  if (s.id === 'opencode') {
    const l = eklentiler || abonelikEklentileri({ ev });
    if (l.length) return { kod: 'eklenti', eklentiler: l };
  }
  return null;
}

function engelMetni(e) {
  if (!e) return '';
  if (e.kod === 'sirket') return `${e.sirketAd} zaten bağlı; değiştirmek için önce onu kaldır.`;
  if (e.kod === 'eklenti') return `OpenCode yapılandırmasında abonelik giriş eklentisi var (${e.eklentiler.join(', ')}). OpenCode işçisi yalnız ücretsiz, yerel ya da API anahtarlı modellerle çalışır; eklentiyi kaldırıp yeniden deneyin.`;
  if (e.kod === 'ana') return 'Claude Code ana yuvadır; Ayarlar > Kurulum > Köprüyü kur ile bağlanır.';
  return 'bilinmeyen sağlayıcı (codex, gemini, opencode, claude-api, gemini-api)';
}

// Tur ayarı: yuva ayar.json'una aracın yolu ve dizinleri (kopru kur ile aynı alanlar). Gerçek modüller tembel yüklenir.
function varsayilanTurAyari(s, ayar) {
  if (s.tur === 'codex') ayar.codex_yol = require('./codex-ayar').codexBul({}) || ayar.codex_yol;
  else if (s.tur === 'gemini') ayar.gm_yol = require('./gm-baslat').geminiYolu({}) || ayar.gm_yol;
  else if (s.tur === 'opencode') ayar.opencode_yol = require('./opencode-arka').komutYolu(ayar);
  else if (s.tur === 'api') { ayar.claude_dizin = require('./api-isci').CONFIG_DIZIN(); fs.mkdirSync(ayar.claude_dizin, { recursive: true, mode: 0o700 }); }
  else if (s.tur === 'gemini-api') { const ga = require('./ga-isci'); ayar.ga_dizin = ga.CONFIG_DIZIN(); if (!ayar.ga_yol) ayar.ga_yol = ga.VARSAYILAN_YOL; fs.mkdirSync(ayar.ga_dizin, { recursive: true, mode: 0o700 }); }
  return ayar;
}

// MCP kaydı (Madde 2): işçinin aracına Bridg3 MCP'si eklenir. Codex: config.toml (codex-ayar.js), Gemini: settings.json,
// OpenCode: opencode.json(c), Claude API: ayrı CLAUDE_CONFIG_DIR'e claude mcp add-json (api-mcp.js). Gemini API'de MCP yok.
async function varsayilanMcpKaydet(s, { dizin, ev, ayar }) {
  require('../mcp/mcp-kopya').mcpTazele(dizin, path.join(__dirname, '..', 'mcp'));
  if (s.tur === 'codex') return require('./codex-ayar').mcpKaydet(dizin);
  if (s.tur === 'gemini') return geminiMcpKaydet({ ev, dizin });
  if (s.tur === 'opencode') return opencodeMcpKaydet({ ev, dizin });
  if (s.tur === 'api') {
    const m = await require('./api-mcp').mcpKaydet({ kopruDizini: dizin, claudeDizin: ayar.claude_dizin, claude: ayar.claude_yol || 'claude' });
    return { durum: m.kod === 0 ? 'eklendi' : 'hata', dosya: m.dosya };
  }
  return { durum: 'yok' };
}

// `kopru isci-ekle <sağlayıcı>`. d: { ev, env, kendi, cagir(ayar, yontem, yol, govde), katil(ayar, kod) → { anahtarlar },
// servisKur(dizinler), ayarliDizinler() → [dizin], turAyari?, mcpKaydet?, log?, simdi? }.
async function ekle(saglayici, d = {}) {
  const ev = d.ev || os.homedir();
  const env = d.env || process.env;
  const log = d.log || (() => {});
  const kendi = typeof d.kendi === 'boolean' ? d.kendi : KIMLIK.kendiPaketi();
  const e = engel(saglayici, { ev, env, kendi, roller: d.roller });
  if (e) throw new IsciHatasi(e.kod, engelMetni(e), e);
  const s = satir(saglayici);
  const ana = jsonOku(path.join(anaDizin(ev), 'ayar.json'));
  if (!ana?.anahtar || !ana.cihaz || !ana.sunucu) throw new IsciHatasi('kurulmamis', 'Bu bilgisayar köprüye katılmamış; önce köprüyü kurun.');
  const ad = `${ana.cihaz}-${s.son}`;
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(ad)) throw new IsciHatasi('ad', `Cihaz adı işçi adına uygun değil: ${ad}`);
  const dizin = yuvaDizini(s, ev);
  const dosya = path.join(dizin, 'ayar.json');
  const eski = jsonOku(dosya) || {};
  let ayar;
  if (eski.anahtar && eski.cihaz === ad) {
    ayar = { ...eski };
    log(`${ad}: yuva zaten katılmış`);
  } else {
    // Davet ve katılma içte: kod ve anahtar ekrana yazılmaz.
    const { kod } = await d.cagir(ana, 'POST', '/makine/davet', { cihazlar: [ad] });
    if (!kod) throw new IsciHatasi('davet', 'Davet alınamadı.');
    const veri = await d.katil(ana, kod);
    const anahtar = veri?.anahtarlar?.[ad];
    if (!anahtar) throw new IsciHatasi('katil', 'Katılma anahtarı alınamadı.');
    ayar = { ...eski, sunucu: ana.sunucu, anahtar, cihaz: ad, cf_erisim: ana.cf_erisim || null, gelen: KIMLIK.gelenKlasoru(ev), ...(ana.ekip ? { ekip: ana.ekip } : {}) };
  }
  ayar.tur = s.tur;
  if (s.tur === 'api' && ana.claude_yol && !ayar.claude_yol) ayar.claude_yol = ana.claude_yol;
  (d.turAyari || varsayilanTurAyari)(s, ayar, { ev, dizin });
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  jsonYaz(dosya, ayar);
  log(`${ad} → ${dizin}`);
  let mcp;
  try { mcp = await (d.mcpKaydet || varsayilanMcpKaydet)(s, { dizin, ev, ayar }); } catch (err) { mcp = { durum: 'hata', hata: err.message }; }
  log(`MCP: ${mcp?.durum || 'yok'}${mcp?.dosya ? ` (${mcp.dosya})` : ''}`);
  const r = rollerBaglantiEkle({ ev, env, ad, saglayici: s.saglayici, ucretli: !!s.ucretli, simdi: d.simdi });
  log(`roller: ${r.durum}${r.hatalar ? ` (${r.hatalar.join('; ')})` : ''}`);
  // Kapatılmış listede kalmışsa çıkar (yeniden eklenen işçi havuza döner).
  const anaYol = path.join(anaDizin(ev), 'ayar.json');
  const anaGuncel = jsonOku(anaYol);
  if (anaGuncel && kapaliListe(anaGuncel).includes(ad)) {
    anaGuncel.havuz_kapali_isciler = kapaliListe(anaGuncel).filter(x => x !== ad);
    jsonYaz(anaYol, anaGuncel);
  }
  const dizinler = d.ayarliDizinler ? d.ayarliDizinler() : [];
  if (!dizinler.includes(dizin)) dizinler.push(dizin);
  if (d.servisKur) d.servisKur(dizinler);
  return { ad, dizin, saglayici: s.saglayici, mcp: mcp?.durum || 'yok', roller: r.durum };
}

// `kopru isci-kaldir <sağlayıcı>`: yuva ayarı kenara alınır (ayar.json.kaldirildi-<tarih>), roller bağlantısı silinir, API'de
// açma bayrağı kapanır, servis kalan yuvalarla yeniden kaydedilir. Aracın kendi ayarındaki MCP kaydına dokunulmaz.
async function kaldir(saglayici, d = {}) {
  const ev = d.ev || os.homedir();
  const env = d.env || process.env;
  const log = d.log || (() => {});
  const s = satir(saglayici);
  if (!s) throw new IsciHatasi('bilinmeyen', engelMetni({ kod: 'bilinmeyen' }));
  if (s.ana) throw new IsciHatasi('ana', engelMetni({ kod: 'ana' }));
  const dizin = yuvaDizini(s, ev);
  const dosya = path.join(dizin, 'ayar.json');
  const eski = jsonOku(dosya);
  const ad = eski?.cihaz || null;
  if (eski) { fs.renameSync(dosya, `${dosya}.kaldirildi-${damga(d.simdi)}`); log(`${ad || s.id}: yuva kaldırıldı`); }
  if (ad) log(`roller: ${rollerBaglantiSil({ ev, env, ad, simdi: d.simdi }).durum}`);
  if (s.bayrak) {
    const anaYol = path.join(anaDizin(ev), 'ayar.json');
    const ana = jsonOku(anaYol);
    if (ana && ana[s.bayrak] === true) { ana[s.bayrak] = false; jsonYaz(anaYol, ana); }
  }
  const dizinler = (d.ayarliDizinler ? d.ayarliDizinler() : []).filter(x => x !== dizin);
  if (d.servisKur && eski) d.servisKur(dizinler);
  return { ad, dizin, saglayici: s.saglayici, durum: eski ? 'kaldirildi' : 'yok' };
}

// Kural D açılış denetimi (yalnız kendi kipinde): aynı şirketten iki bağlantı varsa ilki etkin kalır, sonrakiler kapatılır.
// API: açma bayrağı false; roller bağlantısı: aktif:false; CLI yuvası: ana ayardaki havuz_kapali_isciler'e eklenir.
// Döner: [{ id, saglayici, sirket, sirketAd, ilk }] (boşsa değişiklik yok; kapatılan bir dahaki açılışta çakışmadığı için
// bildirim bir kez çıkar).
function cakismaCoz({ ev = os.homedir(), env = process.env, kendi = KIMLIK.kendiPaketi(), simdi } = {}) {
  if (!kendi) return [];
  const yol = ROLLER.rollerYolu({ env, ev });
  const y = ROLLER.yukle({ yol });
  const { kapatilacak } = SIRKET.cakismalar(bagliListesi({ ev, env, roller: y.kaynak === 'kullanici' ? y.ayar : null }));
  if (!kapatilacak.length) return [];
  const anaYol = path.join(anaDizin(ev), 'ayar.json');
  const ana = jsonOku(anaYol) || {};
  let anaDegisti = false;
  let rAyar = null;
  for (const k of kapatilacak) {
    const s = k.satir ? satir(k.satir) : null;
    if (s?.bayrak && ana[s.bayrak] === true) { ana[s.bayrak] = false; anaDegisti = true; }
    if (k.kaynak === 'yuva') { ana.havuz_kapali_isciler = [...new Set([...kapaliListe(ana), k.id])]; anaDegisti = true; }
    if (y.kaynak === 'kullanici') {
      rAyar = rAyar || JSON.parse(JSON.stringify(y.ayar));
      for (const b of rAyar.baglantilar || []) {
        if (!nesneMi(b.havuz)) continue;
        if (b.id === k.id || (s && b.saglayici === s.saglayici) || (b.yuvalar || []).includes(k.id)) b.aktif = false;
      }
    }
  }
  if (anaDegisti) jsonYaz(anaYol, ana);
  if (rAyar && ROLLER.dogrula(rAyar).gecerli) { yedekAl(yol, simdi); jsonYaz(yol, rAyar); }
  return kapatilacak.map(k => ({ id: k.id, saglayici: k.saglayici, sirket: k.sirket, sirketAd: SIRKET.SIRKET_ADLARI[k.sirket], ilk: k.ilk }));
}

// Arayüz satırları. algilanan: model-algila.js algila() çıktısı ([{ id, bulundu, giris }]). Yol ve anahtar dönmez.
// Döner: [{ id, saglayici, ana, ucretli, bulundu, giris, bagli, ad, engel: null | { kod, sirketAd?, eklentiler? } }].
function durum({ ev = os.homedir(), env = process.env, oku = jsonOku, roller, kendi = KIMLIK.kendiPaketi(), algilanan = [], eklentiler } = {}) {
  const rAyar = roller !== undefined ? roller : rollerAyar({ ev, env });
  const bagli = bagliListesi({ ev, oku, roller: rAyar });
  const ekl = eklentiler || abonelikEklentileri({ ev });
  return SATIRLAR.map(s => {
    const a = algilanan.find(x => x.id === (s.cli || '')) || null;
    const b = bagli.find(x => x.satir === s.id) || null;
    const yuva = s.ek ? oku(path.join(yuvaDizini(s, ev), 'ayar.json')) : null;
    const e = b ? null : engel(s.id, { ev, oku, roller: rAyar, kendi, eklentiler: ekl });
    return {
      id: s.id, saglayici: s.saglayici, ana: !!s.ana, ucretli: !!s.ucretli,
      bulundu: s.cli ? !!a?.bulundu : null, giris: s.cli ? (a ? a.giris : null) : null,
      bagli: !!b, kurulu: !!(s.ana ? b : yuva?.anahtar), ad: b?.id || yuva?.cihaz || null,
      engel: e && e.kod !== 'ana' ? { kod: e.kod, ...(e.sirketAd ? { sirketAd: e.sirketAd } : {}), ...(e.eklentiler ? { eklentiler: e.eklentiler } : {}) } : null,
    };
  });
}

module.exports = { SATIRLAR, BASSIZ_KAPALI, ABONELIK_EKLENTI, IsciHatasi, satir, rollerAyar, bagliListesi, opencodeAyarYolu, abonelikEklentileri,
  geminiMcpKaydet, opencodeMcpKaydet, rollerBaglantiEkle, rollerBaglantiSil, engel, engelMetni, ekle, kaldir, cakismaCoz, durum };
