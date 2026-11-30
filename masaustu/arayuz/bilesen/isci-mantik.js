// İşçiler panelinin saf mantığı (DOM yok; test/isciler.test.js). Ham veriyi (köprü özeti, kota ölçümleri, vites kararları)
// hesap kartlarına çevirir; çizim isciler.js'te. Veri: kopru.isciler() (ana/isciler.js): { simdi, cihazlar, gorevler, kota, vites, gmModel }.
// Kota kayıtları yerel/kota-oku.js biçimindedir: { hesap, pencere, kapsam?, yuzde, sifirlanma, okunma, tahmini } ya da { hesap, pencere?, hata }.
// Uydurma değer yok: ölçümü olmayan pencere "okunamadı" kalır. Çalışan = HESAP (Mac ve Windows yuvaları aynı hesap kartında birleşir).

import { tekHesapAyarla, havuzIscileriAyarla, gizliIsciAyarla, gizliIsciListesi, HAVUZ_ISCILER, HAVUZ_KADEMELER, HAVUZ_DEPOLAR, dalOner, dalGecerliMi, izinliKademeler, kademeSec, depoCoz, havuzFormDogrula, kisaRapor, projeBilgisi, tokenBilgisi } from './havuz-mantik.js';
export { gizliIsciAyarla, gizliIsciListesi, HAVUZ_ISCILER, HAVUZ_KADEMELER, HAVUZ_DEPOLAR, dalOner, dalGecerliMi, izinliKademeler, kademeSec, depoCoz, havuzFormDogrula, kisaRapor, projeBilgisi, tokenBilgisi };

export const EN_COK_OTURUM = 3;
export const OPENCODE_EN_COK_OTURUM = 2;
export const HEDEF_YUZDE = 92; // vites hedefi: haftalık kotanın bu kadarı kullanılsın (yerel/vites.js vites_hedef varsayılanı)
export const HAVUZ_ESIK_DK = 30; // en eski bekleyen 30 dk'yı geçtiyse sarı vurgu
export const KREDI_UYARI_ESIK = 2; // kalan kredi $2 altına inerse kart uyarı rengi alır
// Mac-OR (OpenRouter işçisi) zincirinin ilk modeli (yerel/opencode-arka.js VARSAYILAN_MODELLER_OR[0]).
export const VARSAYILAN_OC_MODEL = 'openrouter/thinkingmachines/inkling-small:free';
export const VARSAYILAN_OC1_MODEL = 'opencode/deepseek-v4.1-flash-free'; // Mac-OC: yalnız Zen ücretsizleri (VARSAYILAN_MODELLER[0])
export const VARSAYILAN_OC2_MODEL = 'opencode/deepseek-v4.1-flash-free'; // yerel/opencode-arka.js VARSAYILAN_MODELLER_OC2[0]
export const OC_YUVA_MODELLERI = {
  A: 'opencode/deepseek-v4.1-flash-free',
  B: 'openrouter/thinkingmachines/inkling-small:free',
};
export const OC_TEK_UCRETLI_MODEL = 'openrouter/deepseek/deepseek-v4.1-flash';
const GUN_MS = 86400000;
const UZUN_MS = { gun: GUN_MS, hafta: 7 * GUN_MS, ay: 30 * GUN_MS };

// Beklenen hesaplar ve yuvaları (sıra: ekrandaki sıra). Mac + Win yönetici hesaptır (Hesap 1), ayrı gösterilir.
// Sabit adlar yalnız sunucu adı yokken varsayılan görünen ad olarak kullanılır; eşleşmede kullanılmaz.
const HESAPLAR = [
  { id: 'Mac', tur: 'claude', ad: 'Claude Max', yonetici: true, yuvalar: ['Mac', 'Win'] },
  { id: 'Mac-2', tur: 'claude', ad: 'Claude Teams', yonetici: false, yuvalar: ['Mac-2', 'Win-2'] },
  { id: 'Mac-CX', tur: 'codex', ad: 'Codex', yonetici: false, yuvalar: ['Mac-CX'] },
  { id: 'Mac-GM', tur: 'gemini', ad: 'Gemini', yonetici: false, yuvalar: ['Mac-GM', 'Win-GM'] },
  { id: 'Mac-OC', tur: 'opencode', ad: 'OpenCode', yonetici: false, yuvalar: ['Mac-OC', 'Win-OC'] }, // tek "OpenCode" kartı; Win-OC yalnız görünümde ikinci yuva, hesabı/kotası ayrı kalır
  { id: 'Mac-OC2', tur: 'opencode', ad: 'OpenCode 2', yonetici: false, yuvalar: ['Mac-OC2'], bosGizli: true }, // çevrimdışı ve boşken çizilmez (kart tek OpenCode)
  { id: 'Mac-OR', tur: 'opencode', ad: 'OpenRouter', yonetici: false, yuvalar: ['Mac-OR'] }, // Birinci hesabın OpenRouter ücretsizleri: ayrı kuyruk ve günlük sayaç
  { id: 'Mac-Yerel', tur: 'opencode', ad: 'Yerel model', yonetici: false, yuvalar: ['Mac-Yerel'] }, // bizimde ad girdi.yerelModelAdi'ndan (ana/isciler.js)
];
// Kendi kurulumu (girdi.kendi): hesap adları genel; Max/Teams bizim abonelik adlarımız. Kartlar yalnız gerçekten görülen
// (cihaz kaydı ya da sunucu hesabı olan) işçiler için çizilir; bizim sabit kart listemiz (Teams, yerel model) çıkmaz.
const KENDI_ADLARI = { Mac: 'Claude' };
const YUVALAR = [
  { id: 'Mac', tur: 'claude', yonetici: true, hesapId: 'Mac' },
  { id: 'Mac-2', tur: 'claude', hesapId: 'Mac-2' },
  { id: 'Mac-CX', tur: 'codex', hesapId: 'Mac-CX' },
  { id: 'Mac-GM', tur: 'gemini', hesapId: 'Mac-GM' },
  { id: 'Mac-OC', tur: 'opencode', hesapId: 'Mac-OC' },
  { id: 'Mac-OC2', tur: 'opencode', hesapId: 'Mac-OC2' },
  { id: 'Mac-OR', tur: 'opencode', hesapId: 'Mac-OR' },
  { id: 'Mac-Yerel', tur: 'opencode', hesapId: 'Mac-Yerel' },
  { id: 'Win', tur: 'claude', yonetici: true, hesapId: 'Mac' },
  { id: 'Win-2', tur: 'claude', hesapId: 'Mac-2' },
  { id: 'Win-GM', tur: 'gemini', hesapId: 'Mac-GM' },
  { id: 'Win-OC', tur: 'opencode', hesapId: 'Mac-OC' },
];
// Madde 3 + Kural A: kendi kipinde kart listesi girdi.isciListesi'nden ([{ ad, saglayici, yonetici }], ana/isciler.js
// roller bağlantıları ve kurulu yuvalardan türetir); ad sabit değildir. İkinci hesap (…-2, …-OC2) kendi kipinde hiç çizilmez.
const SAGLAYICI_KART = {
  claude: ['claude', 'Claude'], codex: ['codex', 'Codex'], gemini: ['gemini', 'Gemini'], opencode: ['opencode', 'OpenCode'],
  openrouter: ['opencode', 'OpenRouter'], yerel: ['opencode', 'Yerel model'], 'claude-api': ['claude', 'Claude API'], 'gemini-api': ['gemini', 'Gemini API'],
};
const ikinciHesapAdi = ad => /-(2|OC2)$/i.test(String(ad || ''));
function kendiTablosu(liste) {
  if (!Array.isArray(liste)) return null;
  const tablo = liste.filter(x => x && typeof x.ad === 'string' && x.ad && SAGLAYICI_KART[x.saglayici] && !ikinciHesapAdi(x.ad))
    .map(x => ({ id: x.ad, tur: SAGLAYICI_KART[x.saglayici][0], ad: SAGLAYICI_KART[x.saglayici][1], yonetici: x.yonetici === true, yuvalar: [x.ad], saglayici: x.saglayici }));
  return tablo.some(h => h.yonetici) ? tablo : null;
}
const turdenYuva = ad => (/-gm$/i.test(ad) ? 'gemini' : /-cx$/i.test(ad) ? 'codex' : /-(oc\d*|or|yerel)$/i.test(ad) ? 'opencode' : 'claude');

// --- Model adları ---
const CLAUDE_ADLARI = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' };
const buyuk = s => s.charAt(0).toUpperCase() + s.slice(1);

// Ardışık tek haneli sayı parçalarını noktayla birleştirir: ['opus','5','5','medium'] → ['opus','5.5','medium'].
function sayilariBirlestir(parcalar) {
  const sonuc = [];
  for (const p of parcalar) {
    if (/^\d+$/.test(p) && /^\d+$/.test(sonuc[sonuc.length - 1] || '') && sonuc[sonuc.length - 1].length === 1) sonuc[sonuc.length - 1] += `.${p}`;
    else sonuc.push(p);
  }
  return sonuc;
}

// Gemini model adı → okunur ad: "gemini-4-argon" → "Argon"; "gemini-3.8-flash" → "Flash" (eski efor ekli adlar da okunur).
export function geminiModelAdi(ad) {
  const s = String(ad || '').trim().toLowerCase();
  if (!s) return '';
  const gemini = s.startsWith('gemini-');
  const parcalar = sayilariBirlestir(s.replace(/^(gemini|claude)-/, '').split('-').filter(Boolean));
  if (gemini && /^\d+(\.\d+)?$/.test(parcalar[0] || '') && parcalar.length > 1) parcalar.shift();
  return parcalar.map(p => (/^\d/.test(p) ? p : buyuk(p))).join(' ');
}

const ETIKET_UCRETSIZ = '\u00fccretsiz';
const ETIKET_UCRETLI = '\u00fccretli';

export function opencodeModelBilgisi(model) {
  const s = String(model || '').trim();
  if (!s) return null;
  const kucuk = s.toLowerCase();
  const ucretli = kucuk === OC_TEK_UCRETLI_MODEL
    || kucuk.includes(`\u00b7 ${ETIKET_UCRETLI}`)
    || kucuk.includes('· paid')
    || (kucuk.startsWith('openrouter/') && !kucuk.endsWith(':free') && !kucuk.endsWith('-free'));
  let ad = s;
  if (kucuk.includes('deepseek') && kucuk.includes('flash')) ad = 'DeepSeek Flash';
  else if (kucuk.includes('deepseek')) ad = 'DeepSeek';
  else if (kucuk.includes('inkling')) ad = 'Inkling';
  else if (kucuk.includes('nemotron')) ad = 'Nemotron';
  else if (kucuk.includes('minimax')) ad = 'MiniMax';
  else if (kucuk.includes('glm') && kucuk.includes('flash')) ad = 'GLM Flash';
  else if (kucuk.includes('big-pickle')) ad = 'Big Pickle';
  else if (s.includes('/')) {
    const son = s.split('/').pop().replace(/(:free|-free)$/i, '');
    ad = son.split(/[-_]+/).filter(Boolean).map(p => (/^\d/.test(p) ? p : buyuk(p))).join(' ');
  } else {
    ad = s.replace(/\s*(\([^)]*\)|\u00b7\s*\S+)\s*$/, '').trim() || s;
  }
  const etiket = ucretli ? `${ad} \u00b7 ${ETIKET_UCRETLI}` : `${ad} (${ETIKET_UCRETSIZ})`;
  return { ad, ucretli, etiket };
}

export function opencodeModelAdi(model) {
  return opencodeModelBilgisi(model)?.etiket || '';
}

// Görevin modelinden okunur ad. tur: yuvanın türü. Model bilinmiyorsa boş döner (etiket çizilmez).
export function modelOkunur(model, tur = 'claude', gmModel = null) {
  const ham = String(model || '').trim();
  const m = ham.toLowerCase();
  if (CLAUDE_ADLARI[m]) return CLAUDE_ADLARI[m];
  if (tur === 'opencode') return opencodeModelAdi(ham || gmModel);
  if (tur === 'gemini') return geminiModelAdi(m || gmModel);
  if (!m) return '';
  if (/^gpt/.test(m)) return m.replace(/^gpt-?/, 'GPT ').split('-').map((p, i) => (i === 0 ? p : /^\d/.test(p) ? p : buyuk(p))).join(' ').replace(/\s+/g, ' ');
  return geminiModelAdi(m.replace(/^claude-/, ''));
}

// --- Saat ve sıfırlanma ---
const BASAMAK_EK = ['da', 'de', 'de', 'te', 'te', 'te', 'da', 'de', 'de', 'da'];
const ONLAR_EK = { 10: 'da', 20: 'de', 30: 'da', 40: 'ta', 50: 'de' };
export function saatEki(saat, dakika) {
  const n = dakika > 0 ? dakika : saat;
  if (n % 10 === 0 && n > 0) return ONLAR_EK[n] || 'da';
  return BASAMAK_EK[n % 10];
}

// Kalan süre oranı → "geçen süre oranı" (0..1); sıfırlanma ya da pencere uzunluğu bilinmiyorsa null.
export function gecenOran(pencere, sifirlanma, simdi) {
  const uzunluk = UZUN_MS[pencere];
  if (!uzunluk || !Number.isFinite(sifirlanma)) return null;
  return Math.max(0, Math.min(1, (uzunluk - Math.max(0, sifirlanma - simdi)) / uzunluk));
}

// --- Kota çubukları ---
const ESKI_MS = 30 * 60000; // 30 dk'dan eski sunucu ölçümü tahmini sayılır
const OKUNAMADI = pencere => ({ durum: 'okunamadi', pencere });
const uzunMu = p => p === 'gun' || p === 'hafta' || p === 'ay';
const ayniAd = (a, b) => Boolean(a && b) && String(a).toLocaleLowerCase('tr') === String(b).toLocaleLowerCase('tr');
export const yuvaMakinesi = (ad, c) => c?.makine || (/^win/i.test(ad) ? 'Win' : 'Mac');
const isMakinesi = (yuva, m) => (m ? String(m) : /^win/i.test(String(yuva || '')) ? 'Win' : /^mac/i.test(String(yuva || '')) ? 'Mac' : null);

function hesapDizisi(hesaplar) {
  if (Array.isArray(hesaplar)) return hesaplar;
  if (Array.isArray(hesaplar?.liste)) return hesaplar.liste;
  return [];
}

const sunucuYuvalari = h => (Array.isArray(h?.yuvalar) && h.yuvalar.length ? h.yuvalar : Array.isArray(h?.cihazlar) ? h.cihazlar : []);

function tumYuvalar(cihazlar = [], liste = []) {
  const bilinen = new Set(YUVALAR.map(y => y.id));
  const ekstra = new Set();
  for (const c of cihazlar) if (/^(mac|win)/i.test(c?.ad) && !bilinen.has(c.ad)) ekstra.add(c.ad);
  for (const h of liste) for (const ad of sunucuYuvalari(h)) if (/^(mac|win)/i.test(ad) && !bilinen.has(ad)) ekstra.add(ad);
  return [...YUVALAR, ...[...ekstra].sort().map(ad => ({ id: ad, tur: turdenYuva(ad), ad: null, yonetici: false }))];
}

// HESAPLAR/YUVALAR ile sunucudan gelen hesapları eşleştirir: önce yuva kesişimi, yedek olarak cihazın bildirdiği hesap kimliği/adı.
export function hesapBul(hedef, cihazlar = [], liste = []) {
  const yuvalar = Array.isArray(hedef) ? hedef : Array.isArray(hedef?.yuvalar) ? hedef.yuvalar : hedef?.id ? [hedef.id] : [];
  for (const u of yuvalar) {
    const dogrudan = liste.find(h => sunucuYuvalari(h).includes(u));
    if (dogrudan) return dogrudan;
  }
  for (const u of yuvalar) {
    const c = cihazlar.find(x => x?.ad === u);
    const ozelAd = c?.hesap && c.hesap !== u ? c.hesap : null;
    if (ozelAd) {
      const ozel = liste.find(h => h && (h.id === ozelAd || ayniAd(h.ad, ozelAd)));
      if (ozel) return ozel;
    }
  }
  for (const u of yuvalar) {
    const idEslesme = liste.find(h => h && !sunucuYuvalari(h).length && h.id === u);
    if (idEslesme) return idEslesme;
  }
  return null;
}

function yuvaHesabiBul(y, c, liste) {
  const dogrudan = hesapBul(y, c ? [c] : [], liste);
  if (dogrudan) return dogrudan;
  if (y?.hesapId && y.hesapId !== y.id && c && !(c.hesap && c.hesap !== y.id)) {
    return liste.find(h => sunucuYuvalari(h).includes(y.hesapId)) || null;
  }
  return null;
}

function kartAdi(hesap, sunucuHesap, yuvaKayitlari) {
  const gecerli = ad => ad && typeof ad === 'string' && ad.trim() && !hesap.yuvalar.includes(ad.trim())
    && !((hesap.id === 'Mac-OC2' || hesap.id === 'Mac-OR') && ayniAd(ad.trim(), 'OpenCode'))
    && !(hesap.id === 'Mac-OC' && ayniAd(ad.trim(), 'OpenCode 2')); // Win-OC yuvası eski "OpenCode 2" adını getirse de kart "OpenCode" kalır
  if (gecerli(sunucuHesap?.ad)) return sunucuHesap.ad.trim();
  const cihazAd = yuvaKayitlari.map(d => d.c?.hesap).find(gecerli);
  if (cihazAd) return cihazAd.trim();
  return hesap.ad;
}

function sunucuKaydi(hesap, pencere, w, hZaman, simdi) {
  if (!w || w.yuzde == null || !Number.isFinite(Number(w.yuzde))) return null;
  const okunma = w.zaman ?? w.okunma ?? hZaman ?? null;
  return {
    hesap, kaynak: 'sunucu', pencere,
    yuzde: Math.max(0, Math.min(100, Math.round(Number(w.yuzde)))),
    sifirlanma: w.sifirlanma ?? null, okunma,
    tahmini: Boolean(w.tahmini) || (Number.isFinite(okunma) && simdi - okunma > ESKI_MS),
  };
}

// Yerel ölçümü olmayan ya da okunamayan yuva pencerelerini bağlı hesabın sunucudaki kullanımıyla tamamlar (kaynak: "sunucu").
export function kotaBirlestir(kota = [], ozet = {}, simdi = ozet?.simdi || Date.now()) {
  const yereller = Array.isArray(kota) ? kota : [];
  const cihazlar = Array.isArray(ozet?.cihazlar) ? ozet.cihazlar : [];
  const liste = Array.isArray(ozet) ? ozet : hesapDizisi(ozet?.hesaplar);
  const yuvalar = tumYuvalar(cihazlar, liste);
  const baglar = yuvalar.map(y => {
    const c = cihazlar.find(x => x.ad === y.id);
    const h = yuvaHesabiBul(y, c, liste);
    const yerelVar = yereller.some(x => x && x.hesap === y.id);
    const grup = HESAPLAR.find(g => g.id === y.hesapId);
    const gelenAd = (c?.hesap && c.hesap !== y.id && (!grup || !ayniAd(c.hesap, grup.ad)) ? c.hesap : null) || h?.ad || null;
    const anahtar = h?.id || gelenAd || (!/^win/i.test(y.id) || c || yerelVar ? y.hesapId : null);
    return { y, c, h, anahtar: anahtar ? String(anahtar).toLocaleLowerCase('tr') : null };
  });
  const eklenen = [];
  const doldurulan = new Set();
  for (const { y, h, anahtar } of baglar) {
    if (!h && !anahtar) continue;
    const k = yereller.filter(x => x && x.hesap === y.id && !x.hata && x.durum !== 'okunamadi' && Number.isFinite(Number(x.yuzde)));
    const kardesYuvalar = anahtar ? baglar.filter(b => b.anahtar === anahtar && b.y.id !== y.id).map(b => b.y.id) : [];
    const kardesOlcum = sinif => {
      const adaylar = yereller.filter(x => x && kardesYuvalar.includes(x.hesap) && !x.hata && x.durum !== 'okunamadi' && Number.isFinite(Number(x.yuzde)) && (sinif === '5s' ? x.pencere === '5s' : uzunMu(x.pencere)));
      return adaylar.length ? adaylar.reduce((a, b) => (Number(b.yuzde) > Number(a.yuzde) ? b : a)) : null;
    };
    if (!k.some(x => x.pencere === '5s' && !x.tahmini)) {
      const yedek = h?.bes || kardesOlcum('5s');
      const s = sunucuKaydi(y.id, '5s', yedek, h?.zaman, simdi);
      if (s && (!k.some(x => x.pencere === '5s') || !s.tahmini)) { eklenen.push(s); doldurulan.add(`${y.id}|5s`); doldurulan.add(`${y.id}|`); }
    }
    if (!k.some(x => uzunMu(x.pencere) && !x.tahmini)) {
      const yedek = h?.yedi || h?.hafta || kardesOlcum('uzun');
      const s = sunucuKaydi(y.id, yedek?.pencere || 'hafta', yedek, h?.zaman, simdi);
      if (s && (!k.some(x => uzunMu(x.pencere)) || !s.tahmini)) { eklenen.push(s); doldurulan.add(`${y.id}|uzun`); doldurulan.add(`${y.id}|`); }
    }
  }
  if (!eklenen.length) return yereller;
  const temiz = yereller.filter(x => {
    const hatali = Boolean(x?.hata || x?.durum === 'okunamadi');
    if (!hatali) return true;
    if (!x.pencere) return !doldurulan.has(`${x.hesap}|`);
    return !doldurulan.has(`${x.hesap}|${x.pencere === '5s' ? '5s' : 'uzun'}`);
  });
  return [...temiz, ...eklenen];
}

// Bir pencere sınıfı (5s ya da uzun) için çubuk: yerel ölçüm varsa sunucu yedeğine tercih edilir; en kısıtlayıcı olan geçerli.
function cubuk(kayitlar, sinif, simdi, varsayilanUzun = 'hafta') {
  const uygun = kayitlar.filter(k => (sinif === '5s' ? k.pencere === '5s' : uzunMu(k.pencere)));
  const olculen = uygun.filter(k => !k.hata && k.durum !== 'okunamadi' && Number.isFinite(Number(k.yuzde)));
  if (!olculen.length) return OKUNAMADI(sinif === '5s' ? '5s' : uygun.find(k => k.pencere)?.pencere || varsayilanUzun);
  const yereller = olculen.filter(k => k.kaynak !== 'sunucu');
  const tazeYereller = yereller.filter(k => !k.tahmini);
  const taze = olculen.filter(k => !k.tahmini);
  const havuz = tazeYereller.length ? tazeYereller : taze.length ? taze : yereller.length ? yereller : olculen;
  const k = havuz.reduce((a, b) => (Number(b.yuzde) > Number(a.yuzde) ? b : a));
  const yuzde = Math.max(0, Math.min(100, Math.round(Number(k.yuzde))));
  const oran = sinif === '5s' ? null : gecenOran(k.pencere, k.sifirlanma, simdi);
  const tahmini = Boolean(k.tahmini) || (k.kaynak === 'sunucu' && Number.isFinite(k.okunma) && simdi - k.okunma > ESKI_MS);
  return {
    durum: 'olculdu', pencere: k.pencere, yuzde, sifirlanma: k.sifirlanma || null, tahmini,
    ...(k.kaynak ? { kaynak: k.kaynak } : {}),
    kapsam: k.kapsam && !/^(primary|secondary)$/.test(k.kapsam) ? String(k.kapsam) : null,
    olmasiGereken: oran == null ? null : Math.round(oran * HEDEF_YUZDE),
  };
}

// Hesabın (tek yuva ya da yuva dizisi) kota kayıtları → { bes, uzun }.
export function kotaCubuklari(kota, yuva, simdi) {
  const yuvalar = Array.isArray(yuva) ? yuva : [yuva];
  const k = (kota || []).filter(x => x && yuvalar.includes(x.hesap));
  if (yuvalar.includes('Mac-Yerel') && k.some(x => x.kaynak === 'yerel')) {
    return { bes: { durum: 'okunamadi', pencere: '5s' }, uzun: { durum: 'olculdu', yuzde: 0, pencere: 'yerel', tahmini: false } };
  }
  const varsayilanUzun = yuvalar.some(u => /-(oc\d*|or)$/i.test(String(u || ''))) ? 'gun' : 'hafta';
  return { bes: cubuk(k, '5s', simdi, varsayilanUzun), uzun: cubuk(k, 'uzun', simdi, varsayilanUzun) };
}

// --- Vites ---
const VITESLER = ['dur', 'dusuk', 'normal', 'yuksek'];
export function vitesHaritasi(kararlar) {
  const harita = new Map();
  for (const x of Array.isArray(kararlar) ? kararlar : []) {
    if (!x || !x.hesap || !VITESLER.includes(x.vites)) continue;
    const onceki = harita.get(x.hesap);
    if (!onceki || VITESLER.indexOf(x.vites) < VITESLER.indexOf(onceki.seviye)) harita.set(x.hesap, { seviye: x.vites, gerekce: x.gerekce ? String(x.gerekce) : '' });
  }
  return harita;
}

// --- Kartlar ---
function oturumlar(gorevler, acikYuvaHaritasi, tur, gmModel, simdi, enCok = EN_COK_OTURUM, ocBilgi = null) {
  const secilenler = (gorevler || []).filter(g => acikYuvaHaritasi.has(g.kime) && g.durum === 'basladi')
    .sort((a, b) => (a.olusma || 0) - (b.olusma || 0))
    .slice(0, enCok);
  const hamCalisanlar = ocBilgi?.calisanlar;
  const calisanListe = Array.isArray(hamCalisanlar)
    ? hamCalisanlar.filter(x => x && x.id).map(x => [x.id, x])
    : (hamCalisanlar && typeof hamCalisanlar === 'object'
      ? Object.entries(hamCalisanlar).filter(([, v]) => v && typeof v === 'object')
      : []);
  const calisanHarita = new Map(calisanListe);
  return secilenler.map((g, idx) => {
    let hamModel = g.model;
    if (tur === 'opencode' && !hamModel) {
      const canli = calisanHarita.get(g.id);
      const yuva = g.yuva || canli?.yuva || (idx === 1 ? 'B' : 'A');
      if (canli?.model) hamModel = canli.model;
      else if (yuva === 'B' || yuva === 'b' || yuva === 1) hamModel = OC_YUVA_MODELLERI.B;
      else if (secilenler.length > 1 || g.yuva === 'A' || g.yuva === 'a') hamModel = OC_YUVA_MODELLERI.A;
      else hamModel = gmModel || OC_YUVA_MODELLERI.A;
    }
    const ocModel = tur === 'opencode' ? opencodeModelBilgisi(hamModel || gmModel) : null;
    return {
      id: g.id, baslik: g.baslik || '', yuva: g.kime,
      makine: isMakinesi(g.kime, g.makine) || acikYuvaHaritasi.get(g.kime),
      sureMs: Number.isFinite(g.olusma) ? Math.max(0, simdi - g.olusma) : null,
      model: ocModel ? ocModel.etiket : modelOkunur(hamModel, tur, gmModel),
      ...(ocModel ? { ocModel } : {}),
      takili: !!g.takili,
    };
  });
}

// Durum önceliği: çevrimdışı > kota dolu > çalışıyor > boşta. Dolu: ölçülmüş (tahmini olmayan) bir pencere %100.
export function isciDurumu({ cevrimici, oturumSayisi, kota }) {
  if (!cevrimici) return 'cevrimdisi';
  const dolu = [kota?.bes, kota?.uzun].some(c => c?.durum === 'olculdu' && !c.tahmini && c.yuzde >= 100);
  if (dolu) return 'dolu';
  return oturumSayisi > 0 ? 'calisiyor' : 'bosta';
}

function krediBilgisi(ham, ucretliIstek = 0) {
  const ucretli = Math.max(0, Number(ham?.ucretliIstek ?? ucretliIstek) || 0);
  if (!ham || typeof ham !== 'object' || ham.durum === 'okunamadi' || ham.hata) {
    return { durum: 'okunamadi', ucretliIstek: ucretli, uyari: false };
  }
  const kalanHam = ham.kalan != null
    ? Number(ham.kalan)
    : (Number.isFinite(Number(ham.toplam)) && Number.isFinite(Number(ham.kullanilan))
        ? Number(ham.toplam) - Number(ham.kullanilan)
        : NaN);
  if (!Number.isFinite(kalanHam)) {
    return { durum: 'okunamadi', ucretliIstek: ucretli, uyari: false };
  }
  const kalan = Math.max(0, Math.round(kalanHam * 100) / 100);
  const bugunHam = Number(ham.bugunHarcanan ?? ham.bugun ?? 0);
  const bugunHarcanan = Number.isFinite(bugunHam) ? Math.max(0, Math.round(bugunHam * 100) / 100) : 0;
  const uyari = ham.uyari !== undefined ? Boolean(ham.uyari) : kalan < KREDI_UYARI_ESIK;
  return {
    durum: 'olculdu',
    kalan,
    bugunHarcanan,
    ucretliIstek: ucretli,
    uyari,
  };
}

function opencodeBilgisi(yuvaId, birlesikKota, oturumListesi, girdi = {}) {
  const k = (birlesikKota || []).find(x => x && x.hesap === yuvaId && !x.hata) || null;
  // girdi.opencodeModel / opencodeSayac ana ayardan gelir ve yalnız Mac-OC yuvasına aittir; Mac-OC2, Win-OC ve Mac-OR kendi kota kaydını kullanır.
  const orYuva = yuvaId === 'Mac-OR';
  const ilkYuva = yuvaId === 'Mac-OC';
  const model = (ilkYuva && girdi?.opencodeModel) || k?.sonModel || oturumListesi[0]?.model
    || (orYuva ? VARSAYILAN_OC_MODEL : ilkYuva ? VARSAYILAN_OC1_MODEL : VARSAYILAN_OC2_MODEL);
  const hamSag = (ilkYuva && girdi?.opencodeSayac) || k?.saglayicilar || null;
  const saglayicilar = hamSag && typeof hamSag === 'object'
    ? { ...hamSag }
    : { openrouter: Number(k?.istekSayisi) || 0 };
  if (!('openrouter' in saglayicilar)) saglayicilar.openrouter = Number(k?.istekSayisi) || 0;
  const gunlukSinir = Number(k?.gunlukSinir) || 1000;
  const gunlukIstek = Number.isFinite(Number(k?.toplamIstek))
    ? Number(k.toplamIstek)
    : Object.values(saglayicilar).reduce((n, v) => n + (Number(v) || 0), 0);
  const ucretliSayi = Number.isFinite(Number(k?.ucretliIstek))
    ? Number(k.ucretliIstek)
    : Number(girdi?.opencodeUcretli?.[yuvaId]) || 0;
  const hamKredi = girdi?.opencodeKrediler?.[yuvaId] || (ilkYuva && girdi?.opencodeKredi) || k?.kredi || null;
  const kredi = krediBilgisi(hamKredi, ucretliSayi);
  const calisanlar = (k?.calisanlar && typeof k.calisanlar === 'object')
    ? k.calisanlar
    : (girdi?.opencodeCalisanlar?.[yuvaId] && typeof girdi.opencodeCalisanlar[yuvaId] === 'object' ? girdi.opencodeCalisanlar[yuvaId] : []);
  return { model, gunlukIstek, gunlukSinir, saglayicilar, ucretliIstek: kredi.ucretliIstek, kredi, calisanlar };
}

// İş havuzu özeti (yerel/havuz-ozet.js çıktısı ya da null) → normalize edilmiş durum ve 30 dk vurgu bayrağı.
export function havuzDurumu(havuz) {
  if (!havuz || typeof havuz !== 'object' || Array.isArray(havuz)) return null;
  const d = havuz.durumlar || {};
  const durumlar = { bekliyor: Number(d.bekliyor) || 0, gonderildi: Number(d.gonderildi) || 0, bitti: Number(d.bitti) || 0, hata: Number(d.hata) || 0 };
  const eski = havuz.enEskiBekleyen && typeof havuz.enEskiBekleyen === 'object'
    ? { id: havuz.enEskiBekleyen.id ?? null, baslik: String(havuz.enEskiBekleyen.baslik ?? ''), bekleyenDakika: Number(havuz.enEskiBekleyen.bekleyenDakika) || 0 }
    : null;
  const vurgu = Boolean(eski && eski.bekleyenDakika > HAVUZ_ESIK_DK);
  const hamIsciler = havuz.isciler && typeof havuz.isciler === 'object' ? havuz.isciler : {};
  const isciler = {};
  for (const [k, s] of Object.entries(hamIsciler)) {
    const bugunToken = s?.bugunToken != null && Number.isFinite(Number(s.bugunToken)) ? Number(s.bugunToken) : undefined;
    isciler[k] = {
      bekliyor: Number(s?.bekliyor) || 0, gonderildi: Number(s?.gonderildi) || 0,
      bitti: Number(s?.bitti) || 0, hata: Number(s?.hata) || 0,
      ...(bugunToken !== undefined ? { bugunToken } : {}),
    };
  }
  const isler = Array.isArray(havuz.isler)
    ? havuz.isler.filter(x => x && typeof x === 'object').map(x => {
        const pb = projeBilgisi(x.proje);
        const token = tokenBilgisi(x.token);
        const isci = x.isci || x.kime || null;
        return {
          id: String(x.id ?? ''), baslik: String(x.baslik ?? ''), kime: x.kime || null, isci,
          makine: isMakinesi(isci, x.makine),
          kademe: HAVUZ_KADEMELER.includes(x.kademe) ? x.kademe : 'normal',
          durum: String(x.durum || 'bekliyor'), proje: x.proje ? String(x.proje) : null,
          depo: x.depo || pb.depo || null, dal: x.dal || pb.dal || null,
          gorevId: x.gorevId ? String(x.gorevId) : null,
          rapor: kisaRapor(x.rapor || x.sonuc || x.sonHata || ''),
          ...(token ? { token } : {}),
        };
      })
    : undefined;
  return {
    toplam: Number(havuz.toplam) || 0, durumlar, isciler, enEskiBekleyen: eski, vurgu, commitBekleyen: Number(havuz.commitBekleyen) || 0,
    ...(Array.isArray(havuz.kapaliIsciler) && havuz.kapaliIsciler.length ? { kapaliIsciler: havuz.kapaliIsciler.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()) } : {}),
    ...(isler ? { isler } : {}),
  };
}

// girdi: { simdi, cihazlar, hesaplar, gorevler, kota, vites, havuz, gmModel, opencodeModel, opencodeSayac }. Döner: { ozet, havuz, yonetici, isciler }.
export function isciKartlari(girdi) {
  const { simdi = Date.now(), cihazlar = [], hesaplar = [], gorevler = [], kota = [], gmModel = null, vitesHesaplar = {} } = girdi || {};
  const liste = hesapDizisi(hesaplar);
  const birlesikKota = kotaBirlestir(kota, { cihazlar, hesaplar: liste }, simdi);
  const vites = vitesHaritasi(girdi?.vites);
  const havuz = havuzDurumu(girdi?.havuz);
  const kapaliSet = new Set([
    ...(Array.isArray(girdi?.havuzKapaliIsciler) ? girdi.havuzKapaliIsciler : []),
    ...(Array.isArray(girdi?.kapaliIsciler) ? girdi.kapaliIsciler : []),
    ...(Array.isArray(girdi?.havuz?.kapaliIsciler) ? girdi.havuz.kapaliIsciler : []),
  ].filter(Boolean));
  const gizli = Array.isArray(girdi?.gizliIsciler) ? girdi.gizliIsciler : gizliIsciListesi();
  gizliIsciAyarla(gizli);
  const kendi = girdi?.kendi === true;
  tekHesapAyarla(kendi);
  havuzIscileriAyarla(kendi && Array.isArray(girdi?.isciListesi) ? girdi.isciListesi : null);
  const yerelAd = typeof girdi?.yerelModelAdi === 'string' && girdi.yerelModelAdi.trim() ? girdi.yerelModelAdi.trim() : null;
  const goruldu = h => h.yuvalar.some(u => cihazlar.some(x => x?.ad === u) || liste.some(k => sunucuYuvalari(k).includes(u)));
  const tablo = (kendi && kendiTablosu(girdi?.isciListesi)) || HESAPLAR
    .filter(h => !kendi || !ikinciHesapAdi(h.id))
    .filter(h => !kendi || h.yonetici || goruldu(h))
    .map(h => (h.id === 'Mac-Yerel' && yerelAd ? { ...h, ad: yerelAd } : kendi && KENDI_ADLARI[h.id] ? { ...h, ad: KENDI_ADLARI[h.id] } : h));
  const kartlar = tablo.filter(h => !gizli.includes(h.id)
    && !(h.bosGizli && !h.yuvalar.some(u => cihazlar.find(x => x.ad === u)?.cevrimici))).map(hesap => {
    const yuvaKayitlari = hesap.yuvalar.map(u => {
      const c = cihazlar.find(x => x.ad === u);
      return { id: u, c, cevrimici: !!c?.cevrimici, makine: yuvaMakinesi(u, c), son: Number.isFinite(c?.son) ? c.son : null };
    });
    const acikYuvalar = yuvaKayitlari.filter(d => d.cevrimici);
    const cevrimici = acikYuvalar.length > 0;
    const acikMakineler = [...new Set(acikYuvalar.map(d => d.makine))];
    const makineMetni = acikMakineler.join(' · ');
    const gorulme = yuvaKayitlari.reduce((m, d) => (d.son != null && (m == null || d.son > m) ? d.son : m), null);
    const enCok = hesap.tur === 'opencode' ? Math.max(1, Number(girdi?.opencodeEszamanli) || OPENCODE_EN_COK_OTURUM) : EN_COK_OTURUM;
    // Kartta gösterilen sayaç/model, çevrimiçi ilk yuvanın kendi kaydıdır (Mac-OC yoksa Win-OC); kayıtlar birleştirilmez.
    const ocBilgi = hesap.tur === 'opencode' && hesap.id !== 'Mac-Yerel' && hesap.saglayici !== 'yerel' ? opencodeBilgisi(acikYuvalar[0]?.id || hesap.id, birlesikKota, [], girdi) : null;
    const acikHarita = new Map(acikYuvalar.map(d => [d.id, d.makine]));
    const oturumListesi = cevrimici ? oturumlar(gorevler, acikHarita, hesap.tur, hesap.tur === 'opencode' ? ocBilgi?.model : gmModel, simdi, enCok, ocBilgi) : [];
    const kotaC = kotaCubuklari(birlesikKota, hesap.yuvalar, simdi);
    const vitesAdaylar = (acikYuvalar.length ? acikYuvalar.map(d => d.id) : hesap.yuvalar).map(u => vites.get(u)).filter(Boolean);
    const vitesHavuz = vitesAdaylar.length ? vitesAdaylar : hesap.yuvalar.map(u => vites.get(u)).filter(Boolean);
    const vitesSecim = cevrimici
      ? vitesHavuz.reduce((a, b) => (!a || VITESLER.indexOf(b.seviye) < VITESLER.indexOf(a.seviye) ? b : a), null)
      : null;
    let isciHavuz = null, bugunToken = null;
    if (havuz && !hesap.yonetici) {
      let bekliyor = 0, gonderildi = 0, bitti = 0, hata = 0, tok = 0, tokVar = false;
      for (const u of hesap.yuvalar) {
        const s = havuz.isciler[u];
        if (!s) continue;
        bekliyor += Number(s.bekliyor) || 0; gonderildi += Number(s.gonderildi) || 0;
        bitti += Number(s.bitti) || 0; hata += Number(s.hata) || 0;
        if (s.bugunToken !== undefined && Number.isFinite(Number(s.bugunToken))) { tok += Number(s.bugunToken); tokVar = true; }
      }
      bugunToken = tokVar ? tok : null;
      isciHavuz = { bekliyor, gonderildi, bitti, hata, ...(tokVar ? { bugunToken: tok } : {}) };
    }
    const havuzYuvalar = hesap.yuvalar.filter(u => HAVUZ_ISCILER.includes(u));
    const havuzIscisi = !hesap.yonetici && havuzYuvalar.length > 0;
    const havuzKapali = havuzIscisi && (hesap.id === 'Mac-OC' ? hesap.yuvalar.every(u => kapaliSet.has(u)) : (kapaliSet.has(hesap.id) || havuzYuvalar.every(u => kapaliSet.has(u))));
    const kipAday = hesap.yuvalar.map(u => vitesHesaplar[u]).find(k => ['otomatik', 'sakin', 'tam'].includes(k));
    const sunucuHesap = hesapBul(hesap, cihazlar, liste);
    const gorunenAd = kartAdi(hesap, sunucuHesap, yuvaKayitlari);
    return {
      id: hesap.id, yuvalar: [...hesap.yuvalar], tur: hesap.tur, ad: gorunenAd, yonetici: hesap.yonetici,
      makine: makineMetni || 'Mac', acikMakineler, makineler: acikMakineler, makineMetni,
      durum: isciDurumu({ cevrimici, oturumSayisi: oturumListesi.length, kota: kotaC }), oturumlar: oturumListesi,
      enCok, kota: kotaC, vites: vitesSecim, gorulme,
      vitesKip: kipAday || 'genel',
      havuz: isciHavuz, bugunToken, havuzIscisi, havuzAcik: havuzIscisi ? !havuzKapali : false, havuzKapali,
      ...(ocBilgi ? { model: ocBilgi.model, gunlukIstek: ocBilgi.gunlukIstek, gunlukSinir: ocBilgi.gunlukSinir, saglayicilar: ocBilgi.saglayicilar, ucretliIstek: ocBilgi.ucretliIstek, kredi: ocBilgi.kredi } : {}),
    };
  });
  const isciler = kartlar.filter(k => !k.yonetici);
  return {
    ozet: {
      calisan: kartlar.reduce((n, k) => n + k.oturumlar.length, 0),
      bosta: isciler.filter(k => k.durum === 'bosta').length,
      cevrimdisi: isciler.filter(k => k.durum === 'cevrimdisi').length,
      toplam: isciler.length,
    },
    havuz,
    yonetici: kartlar.find(k => k.yonetici) || null,
    isciler,
  };
}

const NOKTA_RENGI = { calisiyor: 'yesil', bosta: 'gri', cevrimdisi: 'soluk', dolu: 'kirmizi' };

export function baslikKisalt(metin, sinir = 36) {
  const tek = String(metin || '').replace(/\s+/g, ' ').trim();
  if (!tek) return '';
  return tek.length <= sinir ? tek : `${tek.slice(0, Math.max(1, sinir - 1)).trimEnd()}…`;
}

// Sol OTURUMLAR panelindeki sade İŞÇİLER satırları: her işçi hesabı tek satır (Ek hesap, Codex, Gemini, OpenCode); görevde makine etiketi.
export function isciSatirlari(girdi) {
  const kartlar = Array.isArray(girdi) ? girdi : Array.isArray(girdi?.isciler) ? girdi.isciler : isciKartlari(girdi).isciler;
  return kartlar
    .filter(k => !k.yonetici && !/^win/i.test(k.id))
    .map(k => {
      const oturumListesi = k.oturumlar || [];
      const ilk = oturumListesi[0] || null;
      const fazla = Math.max(0, oturumListesi.length - 1);
      const oturumMakine = ilk?.makine || null;
      return {
        id: k.id, ad: k.ad, yuvalar: k.yuvalar || [k.id],
        makine: oturumMakine || k.makine || null, oturumMakine,
        acikMakineler: k.acikMakineler || [], makineMetni: k.makineMetni || '',
        tur: k.tur, durum: k.durum, nokta: NOKTA_RENGI[k.durum] || 'gri',
        calisiyor: oturumListesi.length > 0,
        baslik: ilk ? baslikKisalt(ilk.baslik) : '', tamBaslik: ilk?.baslik || '',
        fazla, ek: fazla > 0 ? `+${fazla}` : '',
        model: ilk ? (ilk.model || oturumListesi.find(o => o.model)?.model || '') : '',
        oturumSayisi: oturumListesi.length, takili: oturumListesi.some(o => o.takili),
      };
    });
}

const YONETICI_ADI = { Mac: 'hesap1', Win: 'hesap1', 'Mac-2': 'ekhesap', 'Win-2': 'ekhesap', 'Mac-GM': 'gemini', 'Win-GM': 'gemini', 'Mac-CX': 'codex' };

// yonetici.json ({ hesap, zaman }) → "Yönetici: Ek hesap · 20.10.2026 14:32"; hiç devir yoksa ''.
export function yoneticiMetni(k, t) {
  if (!k?.hesap || !k.zaman) return '';
  const d = new Date(k.zaman);
  if (Number.isNaN(d.getTime())) return '';
  const zaman = d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  const hesap = YONETICI_ADI[k.hesap] ? t(`masaustu.devir.hesap.${YONETICI_ADI[k.hesap]}`) : k.hesap;
  return t('masaustu.isciler.yonetici_satir', { hesap, zaman });
}
