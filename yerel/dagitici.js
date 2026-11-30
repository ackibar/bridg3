'use strict';

const os = require('os');
const { AZAMI_ESZAMANLI: OPENCODE_AZAMI, ikinciHesapMi, openrouterHesabiMi } = require('./opencode-arka');
const { CEVRIMICI_MS } = require('../mcp/isci-sec');
const yol = require('./yol');
const { gizliListe } = require('./gizli-isci');
const apiHarcama = require('./api-harcama');
const apiIsci = require('./api-isci');
const gaHarcama = require('./ga-harcama');
const gaIsci = require('./ga-isci');

// Rol ayarı (ortak/roller.cjs; kullanıcı roller.json'u yoksa gömülü "bizim düzen"): havuz işçileri, yuvaları, ücretli
// işçiler, kademe → model ve ucuz işin ilk sorulduğu işçiler oradan okunur. Gömülü değerler eskisiyle birebir aynı:
// IS = ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel', 'Mac-API'] (test: yerel/roller.test.js).
const roller = require('../ortak/roller.cjs');
const IS = roller.havuzIscileri();
// Mac-API (Claude API, token başına ücretli) yalnız kullanıcının açıkça seçtiği işçidir (--kime Mac-API): kapalı varsayılan,
// otomatik yedek ya da zincir sonu olmaz (OpenRouter ücretli kuralıyla aynı: onaysız ücretli çağrı yok). roller.json bunu
// kaldıramaz (claude-api sağlayıcısı hep ücretli sayılır).
const UCRETLI_ISCILER = roller.ucretliIsciler();
// Gemini CLI işçisi (Mac-GM): başsız `gemini -p` ile çalışır; Claude takma adları (haiku/sonnet/opus) ona model olarak
// gitmez, model CLI'ın varsayılanı ya da yuvanın gm_model ayarıdır.
const GEMINI_CLI_ISCILER = ['Mac-GM'];
// OpenCode işçileri: Mac-OC (birinci OpenCode Zen ücretsizleri), Mac-OC2 (ikinci OpenCode Zen ve OpenRouter hesapları,
// ayrı XDG_DATA_HOME), Mac-OR (OpenRouter ücretsizleri; Mac-OC'nin OpenCode verisi, kendi kuyruğu ve sayacı).
const OPENCODE_ISCILER = ['Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel'];
// Madde 3: işçinin sağlayıcısı roller bağlantısından (ortak/roller.cjs saglayicisi). bizim kipinde gömülü düzen eski
// eşlemeyi verir (Mac-GM gemini, Mac-OC/OC2 opencode, Mac-OR openrouter, Mac-Yerel yerel, Mac-API claude-api, Mac-GA gemini-api);
// kendi kipinde ad sabit değildir, bağlantı ya da yuva eki (-CX, -GM, -OC, -API, -GA …) belirler.
const ROLLER = require('../ortak/roller.cjs');
const KIMLIK = require('../ortak/kimlik.cjs');
const saglayici = isci => ROLLER.saglayicisi(isci);
const opencodeIscisiMi = isci => OPENCODE_ISCILER.includes(isci) || ROLLER.opencodeAilesiMi(saglayici(isci));
const geminiCliMi = isci => GEMINI_CLI_ISCILER.includes(isci) || saglayici(isci) === 'gemini';
const yerelIsciMi = isci => isci === 'Mac-Yerel' || saglayici(isci) === 'yerel';
// Havuz işçisi bir hesaptır; hesabın birden çok makinede yuvası olabilir (ilk ad asıl yuva). Aynı hesabın yuvaları
// kotayı ve eşzamanlılık sınırını paylaşır: planla işçi adıyla sayar, yuvaSec gönderilecek yuvayı seçer.
// Gömülü: { 'Mac-GM': ['Mac-GM', 'Win-GM'], 'Mac-OC': ['Mac-OC', 'Win-OC'], 'Mac-OC2': ['Mac-OC2'],
// 'Mac-OR': OPENROUTER_YUVALARI, 'Mac-API': ['Mac-API'] } (roller.json'da bağlantının havuz.yuvalar alanı).
const HESAP_YUVALARI = roller.havuzYuvalari();
// Tek OpenCode kartı: Win-OC, Mac-OC havuz işçisinin ikinci yuvasıdır (yalnız görünüm ve dağıtım; hesap, kimlik, model
// zinciri ve sayaç yuva başına ayrı, bkz. opencode-arka IKINCI_HESAP_YUVALARI). Kapalılık bu hesapta yuva bazlıdır:
// havuz_kapali_isciler'de Mac-OC varken Win-OC yoksa Win-OC açık sayılır ve iş alır; hesap yalnız tüm yuvaları kapalıysa kapalıdır.
const YUVA_BAZLI_HESAPLAR = ['Mac-OC'];
const yuvaBazliHesap = ad => YUVA_BAZLI_HESAPLAR.includes(ad);
function hesapKapaliMi(isci, kapali) {
  if (!kapali.has(isci)) return false;
  return !yuvaBazliHesap(isci) || HESAP_YUVALARI[isci].every(u => kapali.has(u));
}
// Kayıttaki kime bir yuva adı olabilir (ör. Win-GM): planlama hesabın adıyla yapılır.
const yuvaninHesabi = ad => Object.keys(HESAP_YUVALARI).find(h => HESAP_YUVALARI[h].includes(ad)) || ad;
// Köprü yuvasının ayar.json'undan havuz işçi adı (servis.js ve kopru.js aynı kuralı kullanır).
function isciAdi(a) {
  if (!a) return null;
  // Kendi kipinde işçi adı yuvanın kendi adıdır (ayar.cihaz; havuz_isci verilmişse o); ikinci hesap yuvası yoktur.
  if (KIMLIK.kendiPaketi()) {
    if (!a.tur || ROLLER.yuvaSaglayicisi(a) === null) return null;
    return (typeof a.havuz_isci === 'string' && a.havuz_isci) || a.cihaz || null;
  }
  if (a.tur === 'gemini') return 'Mac-GM';
  if (a.tur === 'codex') return 'Mac-CX';
  if (a.tur === 'api') return 'Mac-API';
  if (a.tur === 'gemini-api') return 'Mac-GA';
  if (a.tur === 'opencode') return a.cihaz === 'Mac-Yerel' || a.havuz_isci === 'Mac-Yerel' ? 'Mac-Yerel' : a.cihaz === 'Win-OC' ? 'Mac-OC' : ikinciHesapMi(a) ? 'Mac-OC2' : openrouterHesabiMi(a) ? 'Mac-OR' : 'Mac-OC';
  return a.cihaz === 'Mac-2' ? 'Mac-2' : null;
}
// Yuvanın işletim sistemi: bildirdiği yetenek, yoksa makine adı (Win…).
function yuvaPlatformu(c) {
  let y = c?.yetenek;
  if (typeof y === 'string') { try { y = JSON.parse(y); } catch { y = null; } }
  return y?.platform || (/^win/i.test(String(c?.makine || c?.ad || '')) ? 'win32' : 'darwin');
}
// Kaydın çalışma klasörü hangi sistemde: C:\… Windows, /… macOS; ~ ile başlayan ya da yolsuz kayıt her yerde çalışır.
function kayitPlatformu(kayit) {
  const y = String(kayit?.proje || kayit?.cwd || '').trim();
  if (/^[a-zA-Z]:[\\/]/.test(y) || y.startsWith('\\\\')) return 'win32';
  return y.startsWith('/') ? 'darwin' : null;
}
// Plandaki işçi (hesap) için gönderilecek yuva. cihazlar: sunucunun durum listesi ({ ad, son, yetenek?, makine? }).
// Sıra: çevrimiçi ve klasörü o sistemde olan yuva (asıl yuva önce), sonra listede olan uygun yuva. Hiçbiri uygun
// değilse null (kayıt beklemede kalır); liste yoksa ya da hesabın tek yuvası varsa işçi adının kendisi.
function yuvaSec(isci, kayit = {}, cihazlar = null, simdi = Date.now(), kapaliYuvalar = []) {
  const tum = HESAP_YUVALARI[isci];
  if (!tum) return isci;
  // Kayıt hesabın başka bir yuvasına (ör. Win-GM) verildiyse yalnız o yuva; kime hesap adıysa tüm yuvalar.
  let adlar = kayit?.kime && kayit.kime !== isci && tum.includes(kayit.kime) ? [kayit.kime] : tum;
  // Yuva bazlı hesapta (Mac-OC) kapalı yuva atlanır: Mac-OC kapalıyken Win-OC iş alır.
  if (yuvaBazliHesap(isci)) {
    const k = new Set(kapaliYuvalar || []);
    adlar = adlar.filter(u => !k.has(u));
    if (!adlar.length) return null;
  }
  if (!Array.isArray(cihazlar) || !cihazlar.length) return adlar[0];
  const plat = kayitPlatformu(kayit);
  const adaylar = adlar.map(ad => cihazlar.find(c => c && c.ad === ad)).filter(Boolean)
    .filter(c => !plat || yuvaPlatformu(c) === plat);
  const cevrimici = adaylar.find(c => simdi - (Number(c.son) || 0) < CEVRIMICI_MS);
  if (cevrimici) return cevrimici.ad;
  if (adaylar.length) return adaylar[0].ad;
  return cihazlar.some(c => c && adlar.includes(c.ad)) ? null : adlar[0];
}
// Kota ölçümü bu makinede olmayan hesap (ör. yalnız Windows'taki Win-OC yuvasıyla kalan Mac-OC): başka çevrimiçi yuvası
// varsa normal vites eklenir (kademe ve eşzamanlı sınırı yine ayardan; günlük sayaç yuvanın kendi makinesinde), yoksa
// hesap iş almaz. Ölçümü olan hesaba dokunulmaz.
function uzakKararlar(kararlar = [], cihazlar = null, simdi = Date.now()) {
  const l = Array.isArray(kararlar) ? kararlar.slice() : [];
  if (!Array.isArray(cihazlar)) return l;
  for (const [isci, adlar] of Object.entries(HESAP_YUVALARI)) {
    const acik = ad => cihazlar.some(c => c && c.ad === ad && simdi - (Number(c.son) || 0) < CEVRIMICI_MS);
    // Asıl yuva çevrimiçiyse ölçüm onundur: karar yoksa okunamamıştır, uydurulmaz.
    if (l.some(x => x.hesap === isci) || acik(adlar[0]) || !adlar.slice(1).some(acik)) continue;
    l.push({ hesap: isci, vites: 'normal', eszamanli: 2, model: 'normal', gerekce: 'Uzak yuva; bu makinede kota ölçümü yok', uzak: true });
  }
  return l;
}
// Görev metnindeki çalışma klasörü yolunu çözer (POSIX ve Windows biçimleri).
function yolCoz(metin, ev = os.homedir()) {
  return yol.coz(yol.metindenYol(metin, { geciciDizinler: false }), ev);
}
function calismaAnahtarlari(kayit) {
  if (!kayit || typeof kayit !== 'object') return [];
  const anahtarlar = new Set();
  const adayYol = kayit.proje || kayit.cwd || yolCoz(kayit.baslik) || yolCoz(kayit.metin);
  if (adayYol) {
    const s = String(adayYol).trim();
    if (s) {
      const tam = yol.coz(s);
      anahtarlar.add(`yol:${yol.anahtar(tam)}`);
      const ust = yol.ustDizin(tam);
      if (/-wt$/i.test(ust)) anahtarlar.add(`dal:${yol.ad(tam)}`);
    }
  }
  if (kayit.dal && String(kayit.dal).trim()) {
    anahtarlar.add(`dal:${String(kayit.dal).trim()}`);
  }
  return [...anahtarlar];
}
const GEMINI_DISI = /claude|gpt/i;
const KADEME = { ucuz: 0, normal: 1, guclu: 2 };
const UCUZ_ONCE = roller.ucuzOnce();
const MODEL = roller.kademeModelleri(); // gömülü: ['haiku', 'sonnet', 'opus'] (roller.json kademe_modelleri.claude)
function secim(kayit, karar) {
  const kademe = Math.min(KADEME[kayit.kademe] ?? 1, KADEME[karar.model] ?? 1);
  return { kademe: ['ucuz', 'normal', 'guclu'][kademe], model: MODEL[kademe] };
}
function kararBul(kararlar, isci) {
  const l = kararlar.filter(x => x.hesap === isci);
  if (geminiCliMi(isci)) return l.find(x => x.kapsam === 'Gemini Models') || l.find(x => !GEMINI_DISI.test(x.kapsam || ''));
  return l[0];
}
function opencodeKademeler(ayar = {}, isciSinirlari = {}, karar = null, isci = 'Mac-OC') {
  const aday = ayar?.opencode_kademeler || isciSinirlari?.opencode_kademeler
    || isciSinirlari?.[isci]?.kademeler || karar?.kademeler;
  // Varsayılan: işçinin rolündeki izinli kademeler (gömülü düzende OpenCode ve yerel rolleri yalnız 'ucuz').
  return Array.isArray(aday) && aday.length ? aday : (roller.izinliKademeler(isci) || ['ucuz']);
}
function isciSiniri(isci, kayit, karar, isciSinirlari = {}, ayar = {}) {
  const vitesSiniri = Number(karar?.eszamanli) || 0;
  const sinirKaydi = isciSinirlari[isci];
  let servisSiniri = Number(typeof sinirKaydi === 'object' && sinirKaydi !== null
    ? sinirKaydi.eszamanli
    : sinirKaydi);
  if (opencodeIscisiMi(isci)) {
    const ayarSiniri = Number(ayar?.opencode_eszamanli ?? isciSinirlari?.opencode_eszamanli);
    if (Number.isFinite(ayarSiniri) && ayarSiniri > 0) {
      servisSiniri = Number.isFinite(servisSiniri) && servisSiniri > 0 ? Math.min(servisSiniri, ayarSiniri) : ayarSiniri;
    } else if (!(Number.isFinite(servisSiniri) && servisSiniri > 0)) {
      servisSiniri = OPENCODE_AZAMI;
    }
  }
  return Number.isFinite(servisSiniri) && servisSiniri > 0 ? Math.min(vitesSiniri, servisSiniri) : vitesSiniri;
}
// Mac-API kapısı: ayarda açık, hesap/gizli listesinde kapalı değil, aylık bütçe dolmamış, eşzamanlı sınır (varsayılan 1) boş.
// Vites kararı aranmaz: kota abonelik değil dolar bütçesidir.
function apiUygunMu(ayar, isciSinirlari, dolu, kapali, gizli, kayit, isci = 'Mac-API') {
  if (!apiIsci.acikMi(ayar) || kapali.has(isci) || gizli.has(isci) || (kayit.haric || []).includes(isci)) return false;
  const sinir = Number(isciSinirlari?.[isci]) > 0 ? Number(isciSinirlari[isci]) : apiIsci.ESZAMANLI;
  return dolu < sinir && !apiHarcama.butceDoldu(ayar, Date.now(), ayar?.api_harcama_dizin || undefined);
}
// Mac-GA (Gemini API) kapısı: Mac-API ile birebir aynı mantık (kapalı varsayılan, 40 $ aylık bütçe, eşzamanlı 1).
function gaUygunMu(ayar, isciSinirlari, dolu, kapali, gizli, kayit, isci = 'Mac-GA') {
  if (!gaIsci.acikMi(ayar) || kapali.has(isci) || gizli.has(isci) || (kayit.haric || []).includes(isci)) return false;
  const sinir = Number(isciSinirlari?.[isci]) > 0 ? Number(isciSinirlari[isci]) : gaIsci.ESZAMANLI;
  return dolu < sinir && !gaHarcama.butceDoldu(ayar, Date.now(), ayar?.ga_harcama_dizin || undefined);
}
function ucretliUygunMu(isci, ayar, isciSinirlari, dolu, kapali, gizli, kayit) {
  if (isci === 'Mac-GA' || saglayici(isci) === 'gemini-api') return gaUygunMu(ayar, isciSinirlari, dolu, kapali, gizli, kayit, isci);
  return apiUygunMu(ayar, isciSinirlari, dolu, kapali, gizli, kayit, isci);
}
function planla(havuz, vitesKararlari, calisanOturumlar = [], isciSinirlari = {}, ayar = {}) {
  const isler = (havuz || []).filter(x => x.durum === 'bekliyor' && (Number(x.deneme) || 0) < 5).slice().sort((a, b) => b.oncelik - a.oncelik || String(a.eklenme).localeCompare(String(b.eklenme)));
  const yerelModel = require('./yerel-model');
  let yerelOlcum = ayar.yerel_olcum;
  const kararlar = vitesKararlari || [], dolu = Object.fromEntries(IS.map(i => [i, 0]));
  const kapali = new Set(Array.isArray(ayar?.havuz_kapali_isciler) ? ayar.havuz_kapali_isciler : []);
  const gizli = new Set(gizliListe(ayar)); // gizli işçiye iş gitmez (yerel/gizli-isci.js)
  const doluWorktree = new Set();
  for (const x of havuz || []) {
    if (x && ['gonderiliyor', 'gonderildi', 'alindi', 'basladi', 'suruyor'].includes(x.durum)) {
      for (const a of calismaAnahtarlari(x)) doluWorktree.add(a);
      // Mac-Yerel tek iş alır: gönderilmiş ama henüz başlamamış iş de yeri doldurur. Sayılmazsa ikinci görev gider,
      // yuva onu kendiliğinden başlatmaz ve görev kullanıcı onayına takılır (9 Kas gecesi oldu).
      const xi = x.isci || x.kime;
      if (yerelIsciMi(xi) && dolu[xi] !== undefined) dolu[xi]++;
    }
  }
  for (const o of calisanOturumlar || []) {
    if (['alindi', 'basladi', 'suruyor'].includes(o.durum)) {
      if (dolu[o.isci] !== undefined) dolu[o.isci]++;
      for (const a of calismaAnahtarlari(o)) doluWorktree.add(a);
    }
  }
  const sonuc = [];
  for (const kayit of isler) {
    const wtAnahtarlar = calismaAnahtarlari(kayit);
    if (wtAnahtarlar.some(a => doluWorktree.has(a))) continue;
    // Mac-OR'un günlük ücretsiz OpenRouter kotası boşa gitmesin: ucuz iş önce ona sorulur; günlük sınıra yaklaşınca
    // vites onu durdurur ve iş sıradaki işçiye kalır.
    const otomatikIs = IS.filter(i => !UCRETLI_ISCILER.includes(i));
    // Gömülü UCUZ_ONCE = ['Mac-OR'] (roller.json dagitim.ucuz_once).
    const sira = kayit.kademe === 'ucuz' ? [...UCUZ_ONCE, ...otomatikIs.filter(i => !UCUZ_ONCE.includes(i))] : otomatikIs;
    // Ücretli işçi yalnız kime ile adıyla seçilirse sıraya girer.
    if (kayit.kime && UCRETLI_ISCILER.includes(yuvaninHesabi(kayit.kime))) sira.push(yuvaninHesabi(kayit.kime));
    const uygun = sira.filter(isci => {
      if (UCRETLI_ISCILER.includes(isci)) return ucretliUygunMu(isci, ayar, isciSinirlari, dolu[isci], kapali, gizli, kayit);
      if (hesapKapaliMi(isci, kapali) || gizli.has(isci) || (kayit.haric || []).includes(isci)) return false;
      if (kayit.kime && yuvaninHesabi(kayit.kime) !== isci) return false;
      const k = kararBul(kararlar, isci, kayit);
      if (yerelIsciMi(isci)) {
        // Yalnız açıkça bu işçiye verilen iş (--kime Mac-Yerel): yerel model yavaş ve sınırlı; işi yönetici seçer,
        // herkese açık iş ona kendiliğinden düşmez (Mac-API gibi). Ölçüm de yalnız bu durumda alınır.
        if (!kayit.kime || yuvaninHesabi(kayit.kime) !== isci) return false;
        if (dolu[isci] >= 1 || (kayit.haric || []).includes(isci)) return false;
        if (!opencodeKademeler(ayar, isciSinirlari, k, isci).includes(kayit.kademe || 'normal')) return false;
        if (hesapKapaliMi(isci, kapali) || gizli.has(isci)) return false;
        if (!yerelOlcum) yerelOlcum = yerelModel.olcumAl();
        if (!yerelModel.baslamaUygunMu(yerelOlcum, ayar, { now: ayar.yerel_now || new Date(), kademe: kayit.kademe || 'normal' }).uygun) return false;
        return true;
      }
      if (opencodeIscisiMi(isci)) {
        const izinli = opencodeKademeler(ayar, isciSinirlari, k, isci);
        if (!izinli.includes(kayit.kademe || 'normal')) return false;
      }
      const sinir = isciSiniri(isci, kayit, k, isciSinirlari, ayar);
      return !!k && k.vites !== 'dur' && dolu[isci] < sinir;
    });
    // Kural E3 (kendi kipi): sıfırlanmaya kalan süreye göre en boş kotalı uygun işçi önce (yerel/kural-e.js puan).
    if (KIMLIK.kendiPaketi() && uygun.length > 1) {
      const { puan } = require('./kural-e');
      const p = new Map(uygun.map(i => [i, puan(kararBul(kararlar, i, kayit))]));
      uygun.sort((a, b) => p.get(b) - p.get(a));
    }
    const isci = uygun[0]; if (!isci) continue;
    const karar = kararBul(kararlar, isci, kayit);
    const m = karar ? secim(kayit, karar) : null;
    const sg = saglayici(isci);
    const model = isci === 'Mac-API' || sg === 'claude-api' ? apiIsci.kademeModeli(kayit.kademe) : isci === 'Mac-GA' || sg === 'gemini-api' ? gaIsci.kademeModeli(kayit.kademe, ayar) : isci === 'Mac-CX' || sg === 'codex' || opencodeIscisiMi(isci) || geminiCliMi(isci) ? undefined : m.model;
    for (const a of wtAnahtarlar) doluWorktree.add(a);
    sonuc.push({ isci, kayit, model });
    dolu[isci]++;
  }
  return sonuc;
}
module.exports = { IS, GEMINI_CLI_ISCILER, OPENCODE_ISCILER, HESAP_YUVALARI, yuvaninHesabi, yuvaBazliHesap, hesapKapaliMi, opencodeIscisiMi, isciAdi, yuvaSec, uzakKararlar, kayitPlatformu, yuvaPlatformu, planla, secim, kararBul, opencodeKademeler, isciSiniri, calismaAnahtarlari };

