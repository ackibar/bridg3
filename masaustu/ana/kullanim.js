// Sol menüdeki kullanım panelinin verisi: hesap başına (Hesap 1, Ek hesap, Gemini; OpenCode'da API bakiyesi) 5 saatlik ve haftalık yüzde ve sıfırlanma
// anı. Kaynak köprünün cihazlar bilgisi: MCP "cihazlar" aracının istemci çağrıları (mcp/mcp.js secimOrtami: /durum
// secim=1 ve /kullanim), hesap birleştirmesi mcp/isci-sec.js hesapOzeti. 30 dakikadan eski, zamansız ya da sıfırlanması
// geçmiş ölçüm "bilinmiyor" (yuzde: null) döner. Sonuç 30 sn önbellekte; panel her açılışta sunucuyu yormaz.

const path = require('path');

const ONBELLEK_MS = 30 * 1000;
const DEPO = path.resolve(__dirname, '..', '..');

// Bir pencerenin (bes / yedi) gösterilecek hali. w: { yuzde, sifirlanma?, zaman? }; zaman: ölçümün zamanı.
function pencere(w, simdi, zaman, eskiMs) {
  const z = Number(w?.zaman || zaman);
  const gecerli = w && w.yuzde != null && Number.isFinite(Number(w.yuzde)) && z > 0 && simdi - z <= eskiMs && !(w.sifirlanma && w.sifirlanma <= simdi);
  return { yuzde: gecerli ? Math.max(0, Math.min(100, Math.round(Number(w.yuzde)))) : null, sifirlanma: gecerli && w.sifirlanma > simdi ? w.sifirlanma : null };
}

const hamPencere = (w, zaman) => (w && w.yuzde != null && Number.isFinite(Number(w.yuzde)) && Number(w.zaman || zaman) > 0
  ? { yuzde: Math.round(Number(w.yuzde)), sifirlanma: w.sifirlanma || null, zaman: Number(w.zaman || zaman) } : null);

// Hesap türünün havuz işçileri: yuvası görünmeyen (sunucu listesinden gelen) hesap da gizlenebilsin.
const TUR_ISCILERI = { codex: ['Mac-CX'], opencode: ['Mac-OC', 'Mac-OC2', 'Mac-Yerel'], gemini: ['Mac-GM'] };

// Saf: hesap gizli mi? Kimliği gizli, türünün tüm işçileri gizli ya da tüm yuvaları gizliyse (Mac-OC2 gizliyken OpenCode
// hesabı Mac-OC ile görünür kalır).
// Madde 3: kendi kipinde türün işçileri sabit adlardan değil, roller bağlantıları ve kurulu yuvalardan (sağlayıcıya göre).
const KENDI_SAGLAYICI = { codex: ['codex'], opencode: ['opencode', 'openrouter', 'yerel'], gemini: ['gemini'] };
function turIscileri(tur, { kendi = require('../../ortak/kimlik.cjs').kendiPaketi(), liste } = {}) {
  if (!kendi) return TUR_ISCILERI[tur] || [];
  const s = KENDI_SAGLAYICI[tur] || [];
  return (liste || require('../../ortak/roller.cjs').isciListesi({ kendi: true })).filter(x => !x.yonetici && s.includes(x.saglayici)).map(x => x.ad);
}
function gizliHesapMi(h, gizli = [], secenek = {}) {
  if (!gizli.length) return false;
  const gizliYuva = ad => gizli.includes(ad);
  const tur = turIscileri(h.tur, secenek);
  return gizliYuva(h.id) || (tur.length > 0 && tur.every(gizliYuva)) || (h.yuvalar?.length > 0 && h.yuvalar.every(gizliYuva));
}

// OpenCode hesabının OpenRouter kalan bakiyesi (yerel/opencode-kredi.js hepsiniOku): yuvalarından ilk okunabilen.
function apiBakiyesi(yuvalar, krediler) {
  for (const y of yuvalar || []) {
    const k = krediler?.[y];
    if (k?.durum === 'tamam' && Number.isFinite(k.kalan)) return { kalan: k.kalan, uyari: !!k.uyari };
  }
  return null;
}

// Saf: hesapOzeti çıktısından panel satırları. Hesabı bilinmeyen yuvalar (tur 'bilinmiyor') ve gizli hesaplar
// (ayar.gizli_isciler, varsayılan Codex) girmez. OpenCode yüzdesiz bakiyeyle gösterilir, en altta.
// gunluk: { istek, sinir } OpenRouter ücretsiz günlük çağrı sayacı (yerel/kota-oku.js opencodeOku, varsayılan sınır 1000).
function hesapKullanimlari(hesaplar, simdi = Date.now(), eskiMs = 30 * 60 * 1000, { gizli = [], krediler = null, gunluk = null } = {}) {
  const gorunur = (hesaplar || []).filter(h => h.tur !== 'bilinmiyor' && !gizliHesapMi(h, gizli));
  return [...gorunur.filter(h => h.tur !== 'opencode'), ...gorunur.filter(h => h.tur === 'opencode')].map(h => ({
    id: h.id, ad: h.ad, tur: h.tur, acik: h.acik || [],
    bes: pencere(h.bes, simdi, h.zaman, eskiMs), yedi: pencere(h.yedi, simdi, h.zaman, eskiMs),
    dolu: h.dolu?.sifirlanma > simdi ? h.dolu.sifirlanma : null, zaman: h.zaman || null,
    // Süzülmemiş ölçüm (bayat da olsa, pencere başına zamanıyla): bağlam çipinin tüm hesaplar satırları (kota-tum.js).
    ham: { bes: hamPencere(h.bes, h.zaman), yedi: hamPencere(h.yedi, h.zaman) },
    ...(h.tur === 'opencode' ? { bakiye: apiBakiyesi(h.yuvalar, krediler), gunluk } : {}),
  }));
}

// Madde 4: kendi kipinde sunucuya ölçüm gelmeyen yuvalar (Codex, ikinci kurulum) bu makinedeki yerel okumayla
// (yerel/kota-oku.js oku: { hesap, pencere: '5s'|'hafta', yuzde, sifirlanma, okunma }) doldurulur. Sunucudaki ölçüm
// varsa ona dokunulmaz. Gemini CLI'ın okunabilir kotası yoktur (yuzde null): kayıt eklenmez, panel "bilinmiyor" der.
function yerelKullanimEkle(kullanim = {}, olcumler = []) {
  const k = { ...(kullanim || {}) };
  const PENCERE = { '5s': 'bes', hafta: 'yedi' };
  for (const o of olcumler || []) {
    if (!o?.hesap || o.hata || o.yuzde == null || !Number.isFinite(Number(o.yuzde)) || !PENCERE[o.pencere] || o.kapsam) continue;
    if (kullanim?.[o.hesap]) continue;
    const z = Number(o.okunma) || null;
    const e = k[o.hesap] || (k[o.hesap] = { hesap: o.hesap, zaman: z, yerel: true });
    e[PENCERE[o.pencere]] = { yuzde: Number(o.yuzde), sifirlanma: o.sifirlanma || null, zaman: z };
    if (z && (!e.zaman || z > e.zaman)) e.zaman = z;
  }
  return k;
}

// o: { istemci (mcp/istemci.js Istemci), isciSec (hesapOzeti, OLCUM_ESKI_MS), saat, gizli: () => [yuva], kredi: async () => {yuva: kredi},
//      gunluk: gizli => { istek, sinir } | null }.
// Döner: async ozet({ tazele }).
// yerel: async () => yerel ölçümler (kendi kipinde kota-oku.oku), yoksa null.
function kullanimKaynagi({ istemci, isciSec, saat = Date.now, onbellekMs = ONBELLEK_MS, gizli = () => [], kredi = async () => null, gunluk = () => null, yerel = async () => null } = {}) {
  let son = null, bekleyen = null;
  async function getir() {
    const k = istemci();
    const [d, u, krediler, yerelOlcum] = await Promise.all([k.durum(Date.now(), { secim: true }), k.kullanim().catch(() => ({ kullanim: {} })),
      Promise.resolve().then(kredi).catch(() => null), Promise.resolve().then(yerel).catch(() => null)]);
    const simdi = d.simdi || u.simdi || saat();
    const I = isciSec();
    const kullanim = Array.isArray(yerelOlcum) ? yerelKullanimEkle(u.kullanim || {}, yerelOlcum) : (u.kullanim || {});
    const hesaplar = I.hesapOzeti({ simdi, cihazlar: d.cihazlar || [], kullanim, hesaplar: d.hesaplar });
    const g = gizli();
    let gun = null;
    try { gun = gunluk(g); } catch {}
    return { simdi, hesaplar: hesapKullanimlari(hesaplar, simdi, I.OLCUM_ESKI_MS, { gizli: g, krediler, gunluk: gun }) };
  }
  return async function ozet({ tazele = false } = {}) {
    if (!tazele && son && saat() - son.alindi < onbellekMs) return son.veri;
    // Aynı anda gelen istekler tek çağrıda birleşir.
    bekleyen ||= getir().then(v => { son = { veri: v, alindi: saat() }; return v; }).finally(() => { bekleyen = null; });
    return bekleyen;
  };
}

// Bu makinedeki görünür OpenCode yuvalarının OpenRouter günlük çağrı toplamı ve sınırı; yuva yoksa null.
function opencodeGunluk(kotaOku, gizli = []) {
  if (!kotaOku) return null;
  const yuvalar = [].concat(kotaOku.varsayilanHesaplar().opencode || []).filter(o => !gizli.includes(o.hesap));
  const kayitlar = yuvalar.flatMap(o => kotaOku.opencodeOku(o)).filter(k => k && !k.hata);
  if (!kayitlar.length) return null;
  return { istek: kayitlar.reduce((n, k) => n + (Number(k.istekSayisi) || 0), 0), sinir: Math.max(...kayitlar.map(k => Number(k.gunlukSinir) || 1000)) };
}

// Uygulamanın kaynağı: veri.js ile aynı ayar ve köprü dizini; istemci ilk çağrıda kurulur. Gizli liste ve kredi okuma
// ana/isciler.js ile aynı (gizliIsci.gizliListe, opencode-kredi hepsiniOku; deneme ve duman kipinde ağ yok).
let _kaynak = null;
function ozet(o) {
  if (!_kaynak) {
    const ist = require(path.join(DEPO, 'mcp', 'istemci.js'));
    let k = null;
    const oku = mod => { try { return require(path.join(DEPO, 'yerel', mod)); } catch { return null; } };
    _kaynak = kullanimKaynagi({
      istemci: () => (k ||= new ist.Istemci(ist.ayarOku(), ist.AYAR_DIZINI)),
      isciSec: () => require(path.join(DEPO, 'mcp', 'isci-sec.js')),
      gizli: () => oku('gizli-isci.js')?.gizliListe(ist.ayarOku()) || [],
      kredi: () => (process.env.BRIDG3_DENEME || process.env.BRIDG3_DUMAN ? null : oku('opencode-kredi.js')?.hepsiniOku({ anaDizin: ist.AYAR_DIZINI })),
      gunluk: gizli => opencodeGunluk(oku('kota-oku.js'), gizli),
      // Kendi kipinde yerel kota okuması (yalnız dosya okur; model çağrısı yok). Deneme/duman kipinde yok.
      yerel: async () => (process.env.BRIDG3_DENEME || process.env.BRIDG3_DUMAN || !require('../../ortak/kimlik.cjs').kendiPaketi() ? null : oku('kota-oku.js')?.oku()),
    });
  }
  return _kaynak(o);
}

module.exports = { ozet, kullanimKaynagi, yerelKullanimEkle, hesapKullanimlari, apiBakiyesi, opencodeGunluk, ONBELLEK_MS, gizliHesapMi, turIscileri };
