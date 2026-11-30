// Çapraz alt işçi kapısı (Madde 2). Başsız işçi (KOPRU_GOREV dolu oturum: Codex, Gemini, OpenCode, servis görevi) başka işçiye
// iş açarken uyulan sınırlar. Yönetici oturumu (KOPRU_GOREV boş) bu kapıya girmez.
//  - Ücretli işçiye (claude-api, gemini-api, havuzu ücretli bağlantı ya da -API/-GA yuvası) gönderilmez.
//  - Kendine gönderilmez (kendi kipi).
//  - Derinlik 1: alt görevin içinden yeni alt görev açılmaz. Ebeveyn eşlemesi veri kökünde alt-gorevler.json.
//  - Görev başına en çok 3 alt görev (kendi kipi).
//  - rutin_yaz, rutin_sil, kutuphane_yaz başsız işçide kapalı (kendi kipi).
// bizim kipinde yalnız ücretli ve derinlik kuralı uygulanır (mevcut akış bozulmaz).
// MCP köprü dizinine kopyalanır (mcp-kopya.js MCP_DOSYALARI); ../ortak'a bağlı değildir.
'use strict';
const fs = require('fs');
const path = require('path');
const kok = require('./kok');

const AZAMI_ALT = 3;
const ESKIME_MS = 7 * 24 * 3600 * 1000;
const BASSIZ_KAPALI = Object.freeze(['rutin_yaz', 'rutin_sil', 'kutuphane_yaz']);
const UCRETLI_SAGLAYICILAR = Object.freeze(['claude-api', 'gemini-api']);
const UCRETLI_EK = /-(API|GA)$/i;

const kayitYolu = (env = process.env) => path.join(kok.veriKoku(env), 'alt-gorevler.json');
const rollerYolu = (env = process.env) => (env.BRIDG3_ROLLER_DOSYA ? path.resolve(env.BRIDG3_ROLLER_DOSYA) : path.join(kok.veriKoku(env), 'roller.json'));
const jsonOku = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function kayitOku(env, simdi = Date.now()) {
  const o = jsonOku(kayitYolu(env));
  const temiz = {};
  if (o && typeof o === 'object') for (const [id, v] of Object.entries(o)) if (v && v.ebeveyn && simdi - (Number(v.zaman) || 0) < ESKIME_MS) temiz[id] = v;
  return temiz;
}

function kayitYaz(env, kayit) {
  const f = kayitYolu(env);
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    const g = `${f}.${process.pid}.yazim`;
    fs.writeFileSync(g, JSON.stringify(kayit), { mode: 0o600 });
    fs.renameSync(g, f);
  } catch {}
}

// Hedef ücretli mi: roller.json bağlantısı (havuz.ucretli ya da ücretli sağlayıcı; id, yuvalar ya da havuz.yuvalar eşleşmesi)
// ya da ad son eki -API / -GA.
function ucretliMi(ad, roller) {
  const a = String(ad || '');
  if (!a) return false;
  if (UCRETLI_EK.test(a)) return true;
  for (const b of (roller && Array.isArray(roller.baglantilar) ? roller.baglantilar : [])) {
    if (!b || b.aktif === false) continue;
    const eslesir = b.id === a || (b.yuvalar || []).includes(a) || (b.havuz?.yuvalar || []).includes(a);
    if (eslesir && (b.havuz?.ucretli === true || UCRETLI_SAGLAYICILAR.includes(b.saglayici))) return true;
  }
  return false;
}

// Araç çağrısı öncesi (gorev_gonder dışı araçlar): başsız işçide kapalı araç için hata metni, yoksa null.
function aracHatasi(arac, { env = process.env, kendi = kok.mcpAdi(env) !== 'cihaz-koprusu' } = {}) {
  if (!env.KOPRU_GOREV || !kendi) return null;
  return BASSIZ_KAPALI.includes(arac) ? `${arac} başsız işçide kapalı; bu işi yönetici oturumu yapar.` : null;
}

// gorev_gonder öncesi (hedef seçildikten sonra). Döner: hata metni ya da null.
function gonderHatasi({ hedef, kendiCihaz, env = process.env, kendi = kok.mcpAdi(env) !== 'cihaz-koprusu', roller, simdi = Date.now() } = {}) {
  const gorev = env.KOPRU_GOREV;
  if (!gorev) return null;
  const r = roller !== undefined ? roller : jsonOku(rollerYolu(env));
  if (ucretliMi(hedef, r)) return `${hedef} ücretli işçi; başsız görevden ücretli işçiye alt görev açılmaz.`;
  const kayit = kayitOku(env, simdi);
  if (kayit[gorev]) return 'Bu görev zaten bir alt görev; alt görevden yeni alt görev açılmaz.';
  if (!kendi) return null;
  if (kendiCihaz && hedef === kendiCihaz) return 'Görev kendine gönderilemez; işi bu oturumda yap.';
  const sayi = Object.values(kayit).filter(v => v.ebeveyn === gorev).length;
  if (sayi >= AZAMI_ALT) return `Bu görevden en çok ${AZAMI_ALT} alt görev açılır.`;
  return null;
}

// Gönderim başarılıysa eşlemeyi yazar (yalnız başsız görevde).
function kaydet(cocuk, { env = process.env, simdi = Date.now() } = {}) {
  const gorev = env.KOPRU_GOREV;
  if (!gorev || !cocuk) return;
  const kayit = kayitOku(env, simdi);
  kayit[String(cocuk)] = { ebeveyn: String(gorev), zaman: simdi };
  kayitYaz(env, kayit);
}

module.exports = { AZAMI_ALT, BASSIZ_KAPALI, kayitYolu, ucretliMi, aracHatasi, gonderHatasi, kaydet };
