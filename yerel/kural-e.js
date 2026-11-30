'use strict';

// Kendi kipi güvenlik kuralları (PLAN.md kural E). Bizim kipinde hiçbiri devreye girmez (aktifMi false).
// E1: abonelikli CLI işçisi (claude, codex, gemini) aynı anda en çok 1 iş (ayar.abonelik_eszamanli ile en çok 2). Sınır
//     ABONELİK HESABI başınadır, tüm bilgisayarların toplamı: kendi kipinde şirket başına tek hesap olduğundan (kural D)
//     hesap kimliği şirket + işçi türüdür (hesapKimligi: 'anthropic:claude', 'openai:codex', 'google:gemini'). Sunucu
//     "basladi" isteğinde hesabı ve sınırı alır ve aynı hesabın tüm yuvalardaki çalışan işlerini sayar (sunucu/src/index.js
//     gorevGuncelle, /durum abonelikIsleri); kapi() aynı sayımı önceden görüp görevi onay sormadan bekletir.
// E2: kotası %80'i geçen abonelik işçisine yeni iş gitmez; kota bilinmiyorsa saatlik iş sınırı (ayar.saatlik_is_siniri, 20).
// E3: dağıtım sıfırlanmaya kalan süreye göre en boş kotalı uygun işçiye (puan); rutin abonelik işçisinde en sık 30 dk'da bir.
// E4: hız sınırı / 429 / "usage limit" gelen işçi sıfırlanma saatine (bilinmiyorsa 1 saat) kadar iş almaz.
// Elle sınır (madde 4): ayar.isci_sinirlari[ad] = { gunluk, haftalik } (iş sayısı) ya da { yuzde } (durma eşiği, en çok 80).
// Sayaç ve bekleme kayıtları veri kökünde (ortak/kimlik.cjs veriKoku) durur; testler kok verir.

const fs = require('fs');
const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');
const ROLLER = require('../ortak/roller.cjs');
const SIRKET = require('../ortak/sirket.cjs');

const ABONELIK = Object.freeze(['claude', 'codex', 'gemini']);
const KOTA_ESIGI = 80;
const SAATLIK_VARSAYILAN = 20;
const BEKLEME_VARSAYILAN_MS = 3600000;
const RUTIN_ENKISA_MS = 30 * 60000;
const SAAT_MS = 3600000, GUN_MS = 86400000, HAFTA_MS = 7 * GUN_MS;
const SAYAC_DOSYA = 'is-sayac.json', BEKLEME_DOSYA = 'oran-bekleme.json';
const OLCUM_GECERLI_MS = 15 * 60000;

const aktifMi = () => KIMLIK.kendiPaketi();
const kokAl = kok => kok || KIMLIK.veriKoku();
const abonelikMi = isci => ABONELIK.includes(ROLLER.saglayicisi(isci));
const yuvaAbonelikMi = yuvaAyar => ABONELIK.includes(ROLLER.yuvaSaglayicisi(yuvaAyar));

// E1 hesap kimliği (yuva ayarından): abonelikli CLI yuvası için 'şirket:işçi türü', değilse (API, OpenCode …) null.
function hesapKimligi(yuvaAyar) {
  const s = ROLLER.yuvaSaglayicisi(yuvaAyar);
  return ABONELIK.includes(s) ? `${SIRKET.sirketSaglayici(s)}:${s}` : null;
}
// "basladi" isteğine eklenen alanlar (mcp/istemci.js gorevGuncelle ek): yalnız kendi kipinde ve abonelik yuvasında.
// ana: ana yuva ayarı (abonelik_eszamanli orada durur). Döner: { abonelik, sinir } ya da null.
function baslatEki(yuvaAyar, ana = {}) {
  if (!aktifMi()) return null;
  const abonelik = hesapKimligi(yuvaAyar);
  return abonelik ? { abonelik, sinir: eszamanliSiniri({ ...(ana || {}), ...(yuvaAyar || {}) }) } : null;
}
// /durum abonelikIsleri ({ hesap: { yuva: n } }) içinden hesabın işleri: kendi (bu yuvada) ve diger (başka yuvalarda,
// başka bilgisayarlar dahil). Alan yoksa (eski sunucu, sunucuya gidilmeyen yerel tur) ikisi de 0.
function hesapIsleri(abonelikIsleri, hesap, cihaz) {
  const o = { kendi: 0, diger: 0 };
  const h = hesap && abonelikIsleri && typeof abonelikIsleri === 'object' ? abonelikIsleri[hesap] : null;
  if (!h || typeof h !== 'object') return o;
  for (const [yuva, n] of Object.entries(h)) { const k = Math.max(0, Number(n) || 0); if (yuva === cihaz) o.kendi += k; else o.diger += k; }
  return o;
}

// E1: 1 ya da 2; başka değer 1'e (2'den büyük 2'ye) iner.
function eszamanliSiniri(ayar = {}) {
  const n = Math.floor(Number(ayar?.abonelik_eszamanli));
  return n >= 2 ? 2 : 1;
}
function saatlikSinir(ayar = {}) {
  const n = Math.floor(Number(ayar?.saatlik_is_siniri));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 1000) : SAATLIK_VARSAYILAN;
}
// Elle sınır kaydı temizlenmiş biçimde: { gunluk?, haftalik?, yuzde? } ya da null.
function elleSinir(ayar, isci) {
  const k = ayar?.isci_sinirlari && typeof ayar.isci_sinirlari === 'object' ? ayar.isci_sinirlari[isci] : null;
  if (!k || typeof k !== 'object') return null;
  const s = {};
  for (const a of ['gunluk', 'haftalik']) { const n = Math.floor(Number(k[a])); if (n > 0) s[a] = Math.min(n, 100000); }
  const y = Number(k.yuzde); if (y > 0) s.yuzde = Math.min(KOTA_ESIGI, y);
  return Object.keys(s).length ? s : null;
}
const esik = (ayar, isci) => elleSinir(ayar, isci)?.yuzde ?? KOTA_ESIGI;

function jsonOku(dosya, varsayilan) {
  try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return varsayilan; }
}
function atomikYaz(dosya, veri) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  const gecici = `${dosya}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(veri), { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}

// İş sayacı: { isci: [başlama ms, ...] }, 7 günden eskiler atılır.
function sayacOku(kok) {
  const v = jsonOku(path.join(kokAl(kok), SAYAC_DOSYA), {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function sayacArtir(isci, kok, simdi = Date.now()) {
  if (!isci) return;
  const v = sayacOku(kok);
  for (const a of Object.keys(v)) if (Array.isArray(v[a])) v[a] = v[a].filter(t => simdi - t < HAFTA_MS);
  (v[isci] = v[isci] || []).push(simdi);
  try { atomikYaz(path.join(kokAl(kok), SAYAC_DOSYA), v); } catch {}
}
const sayi = (sayac, isci, ms, simdi = Date.now()) => (Array.isArray(sayac?.[isci]) ? sayac[isci] : []).filter(t => simdi - t < ms).length;

// E4 bekleme kaydı: { isci: { bitis, metin, zaman } }.
function beklemeKaydet(isci, sifirlanma, metin = '', kok, simdi = Date.now()) {
  if (!isci) return null;
  const bitis = Number(sifirlanma) > simdi ? Number(sifirlanma) : simdi + BEKLEME_VARSAYILAN_MS;
  const v = jsonOku(path.join(kokAl(kok), BEKLEME_DOSYA), {});
  for (const a of Object.keys(v)) if (!(v[a]?.bitis > simdi)) delete v[a];
  v[isci] = { bitis, metin: String(metin || '').slice(0, 300), zaman: simdi };
  try { atomikYaz(path.join(kokAl(kok), BEKLEME_DOSYA), v); } catch {}
  return v[isci];
}
function beklemeOku(kok, simdi = Date.now()) {
  const v = jsonOku(path.join(kokAl(kok), BEKLEME_DOSYA), {});
  const s = {};
  for (const [a, k] of Object.entries(v && typeof v === 'object' ? v : {})) if (k?.bitis > simdi) s[a] = k;
  return s;
}
// Hız sınırı metni: 429, rate limit, usage limit, kota doldu …
const SINIR_RE = /\b429\b|too many requests|rate[ _-]?limit|usage[ _-]?limit|quota exceeded|insufficient_quota|resource_exhausted|limit reached|hit your [\w ]*limit/i;
const sinirHatasiMi = metin => SINIR_RE.test(String(metin || ''));

// Elle sınırdan sahte ölçüm (kotası okunamayan işçi için): pencere gun/hafta, yuzde = iş sayısı / sınır.
function elleOlcumler(ayar, sayac, isciler = [], simdi = Date.now()) {
  const l = [];
  for (const isci of isciler) {
    const s = elleSinir(ayar, isci);
    if (!s) continue;
    const ekle = (pencere, sinir, ms) => {
      const zamanlar = (Array.isArray(sayac?.[isci]) ? sayac[isci] : []).filter(t => simdi - t < ms).sort((a, b) => a - b);
      l.push({ hesap: isci, pencere, yuzde: Math.round(zamanlar.length / sinir * 100), sifirlanma: zamanlar.length ? zamanlar[0] + ms : simdi + ms,
        okunma: simdi, tahmini: true, kaynak: 'elle' });
    };
    if (s.gunluk) ekle('gun', s.gunluk, GUN_MS);
    if (s.haftalik) ekle('hafta', s.haftalik, HAFTA_MS);
  }
  return l;
}
const gecerli = x => x && !x.hata && x.yuzde !== null && x.yuzde !== undefined && Number.isFinite(Number(x.yuzde));

// Vites kararları + kural E. isciler: değerlendirilecek abonelik işçileri (ölçümü hiç olmayan da karar alır).
// Her karara bos (0-100, bilinmiyorsa null) ve kalanMs eklenir; puan() bunlardan sıralar.
// abone: (ad) → abonelik işçisi mi (varsayılan abonelikMi; yuva türünden bilinen ana Claude yuvası için kapı verir).
function kararlar(olcumler = [], ayar = {}, { sayac, bekleme, simdi = Date.now(), isciler = [], vites = require('./vites'), abone = abonelikMi } = {}) {
  const gercek = (olcumler || []).filter(x => x && x.hesap);
  const okunan = new Set(gercek.filter(gecerli).map(x => x.hesap));
  const adaylar = [...new Set([...isciler, ...gercek.map(x => x.hesap)])];
  const elle = elleOlcumler(ayar, sayac, adaylar.filter(i => !okunan.has(i)), simdi);
  const tum = [...gercek, ...elle];
  const l = vites.karar(tum, ayar, simdi);
  for (const i of isciler) if (!l.some(k => k.hesap === i)) l.push({ hesap: i, vites: 'normal', eszamanli: 2, model: 'normal', gerekce: 'Kota bilinmiyor' });
  const bek = bekleme || {};
  const e1 = eszamanliSiniri(ayar), saatlik = saatlikSinir(ayar);
  for (const k of l) {
    const m = tum.filter(x => x.hesap === k.hesap && gecerli(x) && (!k.kapsam || (x.kapsam || '') === k.kapsam));
    const enDolu = m.sort((a, b) => Number(b.yuzde) - Number(a.yuzde))[0];
    k.bos = enDolu ? Math.max(0, 100 - Number(enDolu.yuzde)) : null;
    k.kalanMs = enDolu?.sifirlanma ? Math.max(0, enDolu.sifirlanma - simdi) : null;
    if (!abone(k.hesap)) continue;
    k.eszamanli = Math.min(Number(k.eszamanli) || 0, e1);
    const dur = gerekce => { k.vites = 'dur'; k.eszamanli = 0; k.gerekce = gerekce; };
    const gercekM = m.filter(x => x.kaynak !== 'elle');
    if (bek[k.hesap]) dur('Hız sınırı; sıfırlanmayı bekliyor');
    else if (gercekM.some(x => Number(x.yuzde) >= esik(ayar, k.hesap))) dur(`Kota %${esik(ayar, k.hesap)} sınırını geçti`);
    else if (m.some(x => x.kaynak === 'elle' && Number(x.yuzde) >= 100)) dur('Elle iş sınırı doldu');
    else if (!gercekM.length && sayi(sayac, k.hesap, SAAT_MS, simdi) >= saatlik) dur(`Kota bilinmiyor; saatlik ${saatlik} iş sınırı doldu`);
    if (!gercekM.length) k.kotaBilinmiyor = true;
  }
  return l;
}
// E3: sıfırlanmaya kalan saat başına boş kota. Bilinmeyen en sona.
function puan(k) {
  if (!k || k.bos === null || k.bos === undefined) return -1;
  const saat = k.kalanMs === null || k.kalanMs === undefined ? 24 * 7 : k.kalanMs / SAAT_MS;
  return k.bos / Math.max(1, saat);
}

// Son kota ölçümü (servis havuz turunda kota okuyunca saklar); ajan kapısı bunu kullanır.
let olcumOnbellek = { zaman: 0, olcumler: [] };
function olcumSakla(olcumler, simdi = Date.now()) { olcumOnbellek = { zaman: simdi, olcumler: Array.isArray(olcumler) ? olcumler : [] }; }
const sonOlcumler = (simdi = Date.now()) => (simdi - olcumOnbellek.zaman < OLCUM_GECERLI_MS ? olcumOnbellek.olcumler : []);

// Yuvanın görev başlatma kapısı (yerel/ajan.js). Döner: null (başlasın) ya da { neden, ms, ret? }.
// ms: görevin ertelenip yeniden bakılacağı süre; ret: görev reddedilir (kapalı rutin).
// calisan: yuvada çalışan görev sayısı (onay/başlatma sırasındakiler dahil).
// hesapCalisan: aynı abonelik hesabının BAŞKA yuvalarda (başka bilgisayarlar dahil) çalışan işleri (sunucu sayımı, hesapIsleri.diger).
// abonelik: yuva türünden bilinen (yuvaAbonelikMi) değer; verilmezse addan (abonelikMi).
function kapi({ g, isci, ayar = {}, ana = {}, calisan = 0, hesapCalisan = 0, olcumler, kok, simdi = Date.now(), abonelik }) {
  if (g?.rutin && ana?.rutinler_acik !== true) return { neden: 'Rutinler bu kipte kapalı (Ayarlar).', ret: true };
  const abone = typeof abonelik === 'boolean' ? abonelik : abonelikMi(isci);
  if (!isci || !abone) return null;
  const birlesik = { ...ana, ...ayar };
  const e1 = eszamanliSiniri(birlesik), diger = Math.max(0, Number(hesapCalisan) || 0);
  if (calisan + diger >= e1) return { neden: diger ? `Bu abonelik hesabında tüm bilgisayarlarda aynı anda en çok ${e1} iş` : `Aynı anda en çok ${e1} iş`, ms: 60000 };
  const sayac = sayacOku(kok);
  if (g?.rutin) {
    const son = Math.max(0, ...((sayac.rutin && sayac.rutin[isci]) || []));
    if (simdi - son < RUTIN_ENKISA_MS) return { neden: 'Rutin en sık 30 dakikada bir', ms: RUTIN_ENKISA_MS - (simdi - son) };
  }
  const bek = beklemeOku(kok, simdi);
  const k = kararlar(olcumler || sonOlcumler(simdi), birlesik, { sayac, bekleme: bek, simdi, isciler: [isci], abone: h => (h === isci ? abone : abonelikMi(h)) }).filter(x => x.hesap === isci);
  const durdu = k.find(x => x.vites === 'dur');
  if (!durdu) return null;
  const ms = bek[isci] ? bek[isci].bitis - simdi : 10 * 60000;
  return { neden: durdu.gerekce, ms: Math.max(60000, ms) };
}
// Servis ve kopru dağıtımı için tek giriş: bizim kipinde düz vites.karar (davranış aynı); kendi kipinde ölçüm saklanır,
// kurulu abonelik işçileri (roller.isciListesi) ölçümsüz olsa da karar alır ve kural E uygulanır.
function vitesKararlari(olcumler, ayar = {}, { kok, simdi = Date.now(), isciler } = {}) {
  if (!aktifMi()) return require('./vites').karar(olcumler, ayar, simdi);
  olcumSakla(olcumler, simdi);
  let adlar = isciler;
  if (!Array.isArray(adlar)) { try { adlar = ROLLER.isciListesi().map(x => x.ad); } catch { adlar = []; } }
  return kararlar(olcumler, ayar, { sayac: sayacOku(kok), bekleme: beklemeOku(kok, simdi), simdi, isciler: adlar.filter(abonelikMi) });
}
// Görev başladı: sayaç (ve rutinse rutin zamanı) yazılır.
function basladi(isci, g, kok, simdi = Date.now(), abonelik) {
  if (!isci || !(typeof abonelik === 'boolean' ? abonelik : abonelikMi(isci))) return;
  sayacArtir(isci, kok, simdi);
  if (g?.rutin) {
    const dosya = path.join(kokAl(kok), SAYAC_DOSYA);
    const v = jsonOku(dosya, {});
    v.rutin = v.rutin && typeof v.rutin === 'object' ? v.rutin : {};
    v.rutin[isci] = [simdi];
    try { atomikYaz(dosya, v); } catch {}
  }
}

module.exports = {
  ABONELIK, KOTA_ESIGI, SAATLIK_VARSAYILAN, BEKLEME_VARSAYILAN_MS, RUTIN_ENKISA_MS,
  aktifMi, abonelikMi, yuvaAbonelikMi, hesapKimligi, baslatEki, hesapIsleri, eszamanliSiniri, saatlikSinir, elleSinir,
  sayacOku, sayacArtir, sayi, beklemeKaydet, beklemeOku, sinirHatasiMi, elleOlcumler, kararlar, puan,
  olcumSakla, sonOlcumler, vitesKararlari, kapi, basladi,
};
