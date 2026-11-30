// Ayarlar > Roller: roller.json'u okur, hazir duzenleri verir, dogrulayip yazar (ortak/roller.cjs semasi).
// Yol: BRIDG3_ROLLER_DOSYA ya da ~/.cihaz-koprusu/roller.json (roller.rollerYolu). Dosya yoksa gomulu duzen (bizim-duzen)
// yalniz okunur gosterilir; kaydet() dosyayi ancak kullanici "Kaydet" dediginde olusturur. Degisiklik yeniden baslatinca
// gecerli olur: bu modul servisi ya da uygulamayi yeniden baslatmaz.
// Temel yasaklar (silme, guvenlik paketleri) her role zorla eklenir, kullanici yalniz ek yasak ekler.

const fs = require('fs');
const path = require('path');
const roller = require('../../ortak/roller.cjs');

const SABLONLAR = Object.freeze(['tek-claude', 'claude-ucretsiz']);
const CLAUDE_MODELLERI = Object.freeze(['opus', 'sonnet', 'haiku', 'fable']);
const KILITLI_IZINLER = Object.freeze(['git_push', 'silme', 'disari_gonder']);

const kopya = o => JSON.parse(JSON.stringify(o));
const nesneMi = o => !!o && typeof o === 'object' && !Array.isArray(o);
// "_aciklama" gibi alt cizgili anahtarlar yalniz sablon notudur, kullanici dosyasina gecmez.
function notlariAt(o) {
  if (Array.isArray(o)) return o.map(notlariAt);
  if (!nesneMi(o)) return o;
  const y = {};
  for (const [k, v] of Object.entries(o)) if (!k.startsWith('_')) y[k] = notlariAt(v);
  return y;
}

function gerekenKatalogu(ayar) {
  let taban = {};
  try { const I = require('../../mcp/isci-sec.js'); taban = { ...(I.TABAN_GEREKENLER || I.GEREKENLER) }; } catch {}
  return { taban, ek: nesneMi(ayar && ayar.gerekenler) ? { ...ayar.gerekenler } : {} };
}

// Dogrulama hatalarini satira baglar: "roller[2].kademe..." -> { rol: id }, "baglantilar[1]..." -> { baglanti: id }.
function hataSatirlari(hatalar, taslak) {
  return (hatalar || []).map(metin => {
    const s = String(metin);
    let m = /^roller\[(\d+)\]/.exec(s);
    if (m) { const r = taslak && Array.isArray(taslak.roller) ? taslak.roller[+m[1]] : null; return { rol: r && r.id ? String(r.id) : null, metin: s }; }
    m = /^(?:baglantilar|doldurenler)\[(\d+)\]/.exec(s);
    if (m) {
      const l = taslak && (Array.isArray(taslak.baglantilar) ? taslak.baglantilar : taslak.doldurenler);
      const b = Array.isArray(l) ? l[+m[1]] : null;
      return { baglanti: b && b.id ? String(b.id) : null, rol: b && b.rol ? String(b.rol) : null, metin: s };
    }
    return { metin: s };
  });
}

// Kaydetmeden once taslagi guvenli hale getirir (dogrulamadan bagimsiz kurallar).
function hazirla(ham) {
  const t = notlariAt(kopya(ham || {}));
  if (Array.isArray(t.doldurenler) && !Array.isArray(t.baglantilar)) { t.baglantilar = t.doldurenler; }
  delete t.doldurenler;
  const tabanTum = new Set([...roller.SILME_YASAK, ...roller.GUVENLIK_YASAK]);
  for (const r of Array.isArray(t.roller) ? t.roller : []) {
    if (!nesneMi(r)) continue;
    const p = Array.isArray(r.yasak_paketleri) ? r.yasak_paketleri.filter(x => typeof x === 'string') : [];
    r.yasak_paketleri = [...new Set(['silme', 'guvenlik', ...p])];
    if (nesneMi(r.izinler)) for (const k of KILITLI_IZINLER) r.izinler[k] = false;
    if (r.yasaklar != null) {
      const l = Array.isArray(r.yasaklar) ? r.yasaklar : [];
      r.yasaklar = [...new Set(l.map(x => (typeof x === 'string' ? x.trim() : '')).filter(x => x && !tabanTum.has(x)))];
    }
  }
  for (const b of Array.isArray(t.baglantilar) ? t.baglantilar : []) {
    if (!nesneMi(b)) continue;
    // Mac-API (claude-api) ve Mac-GA (gemini-api) her zaman ucretli sayilir; havuzu varsa ucretli isaretlenir.
    if ((b.saglayici === 'claude-api' || b.saglayici === 'gemini-api') && nesneMi(b.havuz)) b.havuz.ucretli = true;
  }
  return t;
}

function denetle(t) {
  const ek = [];
  for (const [i, b] of (Array.isArray(t.baglantilar) ? t.baglantilar : []).entries()) {
    if (nesneMi(b) && (b.saglayici === 'claude-api' || b.saglayici === 'gemini-api') && b.model === 'ucretsiz-zincir') ek.push(`baglantilar[${i}].model ${b.saglayici} icin ucretsiz-zincir olamaz`);
  }
  const d = roller.dogrula(t);
  const hatalar = [...(d.gecerli ? [] : d.hatalar), ...ek];
  return { gecerli: hatalar.length === 0, hatalar, deger: d.deger };
}

const zamanDamgasi = (saat = Date.now) => new Date(saat()).toISOString().replace(/[:.]/g, '-');

function kur({ yol: yolVer, saat = Date.now } = {}) {
  const yol = () => (yolVer ? path.resolve(typeof yolVer === 'function' ? yolVer() : yolVer) : roller.rollerYolu());
  const yukle = () => roller.yukle({ yol: yol() });

  function durum() {
    const y = yol();
    const dosyaVar = fs.existsSync(y);
    const s = yukle();
    let ham = null;
    if (s.kaynak === 'kullanici') { try { ham = notlariAt(JSON.parse(fs.readFileSync(y, 'utf8'))); } catch {} }
    const ayar = ham || notlariAt(kopya(s.ayar));
    let calisan = null;
    try { calisan = roller.etkin(); } catch {}
    const yenidenGerekli = !!calisan && (calisan.kaynak !== s.kaynak || JSON.stringify(calisan.ayar) !== JSON.stringify(s.ayar));
    const gk = gerekenKatalogu(ayar);
    return {
      yol: y, dosyaVar, kaynak: s.kaynak, saltOkunur: s.kaynak !== 'kullanici',
      hatalar: hataSatirlari(s.hatalar, ham), ayar,
      sablonlar: SABLONLAR.slice(),
      taban: { silme: roller.SILME_YASAK.slice(), guvenlik: roller.GUVENLIK_YASAK.slice() },
      gerekenler: { ...gk.taban, ...gk.ek }, tabanGerekenler: Object.keys(gk.taban),
      saglayicilar: roller.SAGLAYICILAR.slice(), kademeler: roller.KADEMELER.slice(), eforlar: roller.EFORLAR.slice(),
      ucretliSaglayicilar: roller.UCRETLI_SAGLAYICILAR.slice(), claudeModelleri: CLAUDE_MODELLERI.slice(),
      kademeModelleri: kopya((s.ayar.kademe_modelleri || {}).claude || roller.gomulu().kademe_modelleri.claude),
      yenidenGerekli,
    };
  }

  // Hazir duzen: yalniz iki sablon; yazmaz, duzenlenecek taslak doner.
  function sablon(ad) {
    if (!SABLONLAR.includes(ad)) throw new Error('unknown template');
    const t = notlariAt(roller.sablonOku(ad));
    if (!t.kademe_modelleri) t.kademe_modelleri = kopya(roller.gomulu().kademe_modelleri);
    return t;
  }

  function yedekle(y) {
    if (!fs.existsSync(y)) return null;
    const hedef = `${y}.yedek-${zamanDamgasi(saat)}`;
    fs.copyFileSync(y, hedef);
    try { fs.chmodSync(hedef, 0o600); } catch {}
    return hedef;
  }

  // Once dogrular; hata varsa hicbir sey yazmaz ve hatalari satirlariyla doner.
  function kaydet(taslak) {
    const t = hazirla(taslak);
    const d = denetle(t);
    if (!d.gecerli) return { tamam: false, hatalar: hataSatirlari(d.hatalar, t) };
    const y = yol();
    fs.mkdirSync(path.dirname(y), { recursive: true, mode: 0o700 });
    const yedek = yedekle(y);
    const gecici = `${y}.yaziliyor-${process.pid}`;
    fs.writeFileSync(gecici, JSON.stringify(t, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(gecici, y);
    return { tamam: true, yol: y, yedek, yenidenGerekli: true };
  }

  // Kendi duzenini kaldirir: dosya yedege tasinir, yeniden baslatinca gomulu duzen doner.
  function kaldir() {
    const y = yol();
    if (!fs.existsSync(y)) return { tamam: true, yedek: null };
    const hedef = `${y}.yedek-${zamanDamgasi(saat)}`;
    fs.renameSync(y, hedef);
    return { tamam: true, yedek: hedef, yenidenGerekli: true };
  }

  return { durum, sablon, kaydet, kaldir };
}

module.exports = { kur, hazirla, denetle, hataSatirlari, notlariAt, SABLONLAR, CLAUDE_MODELLERI };
