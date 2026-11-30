// Kullanıcı oturumları ve donmuş adlar (kullanıcı kararı 25 Eki: "alt görevlerin hiçbiri oturum olarak açılmasın, sadece benim
// açtıklarım açılacak ve onlar hiç değişmeyecek, kendi kendine aktarılmayacak ve adı değişmeyecek").
// Kayıt: <köprü dizini>/kullanici-oturumlari.json
//   { surum: 1, baslangic?: <ms>, oturumlar: { <id>: { zaman, kaynak } }, adlar: { <id>: { ad, tur: 'model' | 'elle', zaman } } }
// - oturumlar: kullanıcının Bridg3'te (masaüstü sohbeti, üst katman, istasyon) ya da telefondan açtığı oturumlar. Sohbet listesi
//   yalnız bunları (ve aşağıdaki geçiş kuralıyla eski kullanıcı oturumlarını) gösterir; işçi, görev, devir, alt ajan, betik
//   (claude -p) ve yardımcı model çağrıları listeye girmez. Kayıtlar silinmez; görevler kendi ekranında görünmeye devam eder.
// - baslangic: kayda ilk kullanıcı oturumunun yazıldığı an. Ondan önce başlamış oturumlar "eski"dir: iş işareti (görev istemi,
//   devir notu, işçi kaynağı, worktree, alt ajan, geçici klasörde betik) yoksa gösterilir (emin olunamayan eski oturum gizlenmez).
//   Alan ilk ekle()'de yazılır; kayıt hiç yoksa her oturum eski sayılır.
// - adlar: oturumun ilk belirlenen adı (ilk model başlığı ya da kullanıcının verdiği ad). Bir kez yazılır, sonra kendiliğinden
//   değişmez (yeni model başlığı, sunucu başlığı, devir zinciri ya da arşiv notu ezemez). Yalnız elle yeniden adlandırma değiştirir.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const DOSYA = 'kullanici-oturumlari.json';
const SURUM = 1;
const KIMLIK = /^[\w.:-]{1,128}$/;
const AZAMI_OTURUM = 20000, AZAMI_AD = 20000;

// Sunucudaki oturum kaynağı (uzak-oturum.js ile aynı küme): görev/işçi/devir/havuz/rutin oturumları kullanıcının değildir.
const ISCI_KAYNAKLARI = new Set(['gorev', 'isci', 'devir', 'havuz', 'rutin']);
// Telefondan açılan oturum (servis kancası KOPRU_KOMUT ile 'telefon' yazar); Bridg3 masaüstü ve elle açılan uçbirim oturumları.
const KULLANICI_KAYNAKLARI = new Set(['telefon', 'ana']);
// Görev şablonu, devir isteği ve işçi istemlerinin ilk satırları (arayüz oturum-listesi-duzen.js ve sunucu gorev-mantik.js ile aynı).
const OTOMATIK_BAS = /^\s*(\[Cihaz K\u00f6pr\u00fcs\u00fc\]|Bu oturum i\u00e7in k\u0131sa bir dev|DEV\u0130R:)/i;
const ISCI_METNI = /Bu bir git worktree'si|\u00c7ALI\u015eMA KLAS\u00d6R\u00dc|Bridg3 \/ Cihaz K\u00f6pr\u00fcs\u00fc g\u00f6revi/i;
const GECICI = /^(\/private)?\/(tmp|var\/folders)\//;

const yol = s => String(s || '').replace(/\\/g, '/');
const sdkMi = giris => /^sdk/i.test(String(giris || ''));
// Elle açılan etkileşimli Claude (uçbirim, VS Code, Claude masaüstü): kullanıcı kendisi başlattı.
const elleGirisMi = giris => !!giris && !sdkMi(giris);

function bos() { return { surum: SURUM, oturumlar: {}, adlar: {} }; }
function temizle(v) {
  const k = bos();
  if (!v || typeof v !== 'object') return k;
  if (Number.isFinite(v.baslangic) && v.baslangic > 0) k.baslangic = v.baslangic;
  for (const [id, o] of Object.entries(v.oturumlar && typeof v.oturumlar === 'object' ? v.oturumlar : {}).slice(-AZAMI_OTURUM)) {
    if (KIMLIK.test(id)) k.oturumlar[id] = { zaman: Number(o?.zaman) || 0, kaynak: String(o?.kaynak || 'masaustu').slice(0, 24) };
  }
  for (const [id, a] of Object.entries(v.adlar && typeof v.adlar === 'object' ? v.adlar : {}).slice(-AZAMI_AD)) {
    const ad = String(a?.ad ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (KIMLIK.test(id) && ad) k.adlar[id] = { ad, tur: a?.tur === 'elle' ? 'elle' : 'model', zaman: Number(a?.zaman) || 0 };
  }
  return k;
}

// İş işareti: oturum kullanıcının değil (görev, devir, işçi, alt ajan, betik). Döner: neden ya da null.
function isIsareti(o = {}) {
  if (o.yanZincir) return 'alt-ajan';
  if (o.isciMetni) return 'isci';
  if (ISCI_KAYNAKLARI.has(o.kaynak)) return 'kaynak';
  if (o.gorev) return 'gorev';
  if (o.devam) return 'devir';
  const cwd = yol(o.cwd);
  if (cwd.includes('/cihaz-koprusu-wt/')) return 'worktree';
  const metin = [o.ilkBaslik, o.varsayilan, o.ilkMesaj, o.son_mesaj, o.ozel ? '' : o.baslik].filter(Boolean);
  if (metin.some(m => OTOMATIK_BAS.test(m))) return 'otomatik';
  if (metin.some(m => ISCI_METNI.test(m))) return 'isci';
  if (sdkMi(o.giris || o.kaynak) && GECICI.test(cwd)) return 'betik';
  return null;
}

// Düzen kaydında kullanıcının elle dokunduğu oturum (sabitlenen, görünür yapılan, etiketlenen, gruba konan) kesin kullanıcınındır.
function duzendeMi(duzen, id) {
  if (!duzen || !id) return false;
  return (duzen.sabitler || []).includes(id) || (duzen.gorunur || []).includes(id)
    || !!duzen.etiketler?.[id] || !!duzen.oturumGrubu?.[id];
}

// "Kullanıcı açtı" ölçütü. o: liste satırı (yerel: oturumlar.js özeti; uzak: sunucu satırı). Sıra:
//   1. kayıtta (Bridg3'te ya da telefondan açıldı) ya da düzende (sabit, görünür, etiket, grup) → kullanıcı
//   2. iş işareti (isIsareti; devir notu hariç) → değil
//   3. elle açılan etkileşimli Claude (entrypoint cli / claude-vscode / claude-desktop) ya da sunucu kaynağı 'telefon' → kullanıcı
//   4. kayıt başlamadan önce başlamış eski oturum → kullanıcı (emin olunamayan eski oturum gösterilir)
//   5. kalan (kayıttan sonra başlamış, Bridg3'ün kaydetmediği sdk oturumu: betik, yardımcı çağrı, kendiliğinden görev) → değil
function kullaniciMi(o, { kayit = bos(), duzen = null } = {}) {
  const id = o?.id;
  if (!id) return false;
  if (kayit.oturumlar[id] || duzendeMi(duzen, id)) return true;
  // Devir notuyla başlayan oturum tek başına iş işareti sayılmaz: eski otomatik devirler kullanıcının sohbetinin devamıdır
  // (zincir kullanıcı oturumunu listeden düşürmez). Kayıt başladıktan sonraki kaydedilmemiş devam oturumu 5. adımda düşer.
  const is = isIsareti(o);
  if (is && is !== 'devir') return false;
  if (KULLANICI_KAYNAKLARI.has(o.kaynak) || elleGirisMi(o.giris) || elleGirisMi(o.uzak ? o.kaynak : null)) return true;
  const z = Number(o.ilkZaman) || Number(o.olusma) || 0;
  if (!kayit.baslangic || !z || z < kayit.baslangic) return true;
  return false;
}

// Donmuş ad. Satırın o anki başlığı ve türü: elle (custom-title / sunucuda 'ozel') her zaman geçerlidir ve kaydı günceller;
// kayıtta ad varsa o; yoksa model başlığı (dizin ya da sunucu 'ai') ilk ad olarak yazılır; o da yoksa geçici başlık
// (ilk mesaj) gösterilir, kayda yazılmaz. devralan: aynı sohbetin önceki bölümleri (elle Devret; oturum-arsiv-bagla.js) —
// yeni bölüm kendi kaydı yoksa sohbetin adını alır. Döner: { liste, degisti }.
function adDondur(liste, kayit, simdi = Date.now()) {
  let degisti = false;
  const sonuc = (liste || []).map(o => {
    if (!o?.id) return o;
    const kayitli = kayit.adlar[o.id];
    if (o.ozel && o.baslik) {
      if (kayitli?.ad !== o.baslik || kayitli?.tur !== 'elle') { kayit.adlar[o.id] = { ad: o.baslik, tur: 'elle', zaman: simdi }; degisti = true; }
      return o;
    }
    if (kayitli) return kayitli.ad === o.baslik ? o : { ...o, baslik: kayitli.ad };
    const devralinan = (o.bolumOnceki || []).map(b => kayit.adlar[b]).find(Boolean);
    if (devralinan) { kayit.adlar[o.id] = { ad: devralinan.ad, tur: devralinan.tur, zaman: simdi }; degisti = true; return { ...o, baslik: devralinan.ad }; }
    if (o.baslikTur === 'model' && o.baslik) { kayit.adlar[o.id] = { ad: o.baslik, tur: 'model', zaman: simdi }; degisti = true; }
    return o;
  });
  return { liste: sonuc, degisti };
}

function kur(dizin = require('../../ortak/kimlik.cjs').veriKoku(), { saat = Date.now } = {}) {
  const dosya = path.join(dizin, DOSYA);
  let bellek = null, bellekZaman = -1;
  function oku() {
    try {
      const st = fs.statSync(dosya);
      if (bellek && bellekZaman === st.mtimeMs) return bellek;
      bellek = temizle(JSON.parse(fs.readFileSync(dosya, 'utf8')));
      bellekZaman = st.mtimeMs;
      return bellek;
    } catch { return bos(); }
  }
  function yaz(v) {
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    const gecici = `${dosya}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(gecici, JSON.stringify(temizle(v)), { mode: 0o600 });
    fs.renameSync(gecici, dosya);
    bellek = null;
  }
  // Kullanıcının açtığı oturumu yazar (yinelenen çağrı kaydı değiştirmez). Döner: yeni yazıldıysa true.
  function ekle(id, kaynak = 'masaustu') {
    if (!KIMLIK.test(String(id || ''))) return false;
    const v = oku();
    if (v.oturumlar[id]) return false;
    const k = temizle(v);
    const an = saat();
    if (!k.baslangic) k.baslangic = an;
    k.oturumlar[id] = { zaman: an, kaynak };
    yaz(k);
    return true;
  }
  // Elle yeniden adlandırma: ad kayda 'elle' olarak yazılır. Boş ad (varsayılana dönüş) donmuş adı siler; sonraki ilk model
  // başlığı yeniden donar.
  function adElle(id, ad) {
    const temiz = String(ad ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!KIMLIK.test(String(id || ''))) return false;
    const k = temizle(oku());
    if (!temiz) { if (!k.adlar[id]) return false; delete k.adlar[id]; yaz(k); return true; }
    k.adlar[id] = { ad: temiz, tur: 'elle', zaman: saat() };
    yaz(k);
    return true;
  }
  // Listeyi süzer ve adları dondurur. duzen: oturum-duzen kaydı. Yeni donan ad varsa kayıt yazılır.
  function uygula(liste, { duzen = null } = {}) {
    const k = temizle(oku());
    const suzulmus = (liste || []).filter(o => kullaniciMi(o, { kayit: k, duzen }));
    const { liste: adli, degisti } = adDondur(suzulmus, k, saat());
    if (degisti) { try { yaz(k); } catch {} }
    return adli;
  }
  const kullanici = (o, duzen = null) => kullaniciMi(o, { kayit: oku(), duzen });
  return { dosya, oku, ekle, adElle, uygula, kullaniciMi: kullanici };
}

module.exports = { DOSYA, ISCI_KAYNAKLARI, kur, kullaniciMi, isIsareti, adDondur, duzendeMi, temizle };
