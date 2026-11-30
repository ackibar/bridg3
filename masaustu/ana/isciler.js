// İşçiler panelinin ana süreç verisi (arayüz: arayuz/ekranlar/isciler.js, saf mantık: arayuz/bilesen/isci-mantik.js).
// Yeni ağ yolu açmaz: görev ve cihaz verisi mevcut veri.ozet(), kota yerel/kota-oku.js oku() (yalnız okur).
// Kota önbelleği: Claude ve Codex okuması 60 sn, Gemini en sık 5 dk'da bir (Gemini CLI kotası okunamaz, kayıt "okunamadı" döner); panel her açılışta çağırsa da
// okuyucu bu aralıklardan sık çalışmaz. Vites kararı (yerel/vites.js) başka dalda yazılıyor: modül yoksa ya da hata verirse
// vites boş döner ve arayüzde rozet çizilmez. Deneme sürücüsünde BRIDG3_SAHTE_ISCILER (JSON dosyası) gerçek veri yerine geçer.

const fs = require('fs');
const path = require('path');
const { t } = require('./dil');
const gizliIsci = require('../../yerel/gizli-isci');
const {
  hesapBul,
  kotaBirlestir,
  dalOner,
  dalGecerliMi,
  izinliKademeler,
  kademeSec,
  depoCoz,
  havuzFormDogrula,
  kisaRapor,
  projeBilgisi,
  tokenBilgisi,
} = require('../arayuz/bilesen/isci-mantik.js');
const havuz = require('../../yerel/havuz');
const havuzKolay = require('../../yerel/havuz-kolay');
const dagitici = require('../../yerel/dagitici');
const { havuzOzet } = require('../../yerel/havuz-ozet');
const apiIsci = require('../../yerel/api-isci');
const apiHarcama = require('../../yerel/api-harcama');
const gaIsci = require('../../yerel/ga-isci');
const gaHarcama = require('../../yerel/ga-harcama');
const KIMLIK = require('../../ortak/kimlik.cjs');
const YEREL_MODEL = KIMLIK.bizimYerelModel();

const KOTA_MS = 60 * 1000;
const GEMINI_KOTA_MS = 5 * 60 * 1000;
const KIPLER = new Set(['otomatik', 'sakin', 'tam']);

// Yalnız seçilen alanı atomik olarak günceller; köprü ayarındaki anahtarlar ve diğer hesap ayarları korunur.
function atomikAyarGuncelle(dizin, guncelle) {
  if (!dizin) throw new Error('invalid bridge dir');
  const dosya = path.join(dizin, 'ayar.json');
  fs.mkdirSync(dizin, { recursive: true });
  let ayar = {};
  try { ayar = JSON.parse(fs.readFileSync(dosya, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw new Error('bridge settings unreadable'); }
  if (!ayar || typeof ayar !== 'object' || Array.isArray(ayar)) throw new Error('bridge settings invalid');
  guncelle(ayar);
  const gecici = path.join(dizin, `.ayar-${process.pid}-${require('crypto').randomBytes(6).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(gecici, JSON.stringify(ayar, null, 2), { mode: 0o600, flag: 'wx' });
    fs.renameSync(gecici, dosya);
  } finally { try { fs.unlinkSync(gecici); } catch {} }
}

function kipAyarla({ dizin, kip, hesap }) {
  if (!dizin || !KIPLER.has(kip) && kip !== 'genel') throw new Error('invalid vites mode');
  if (hesap != null && (typeof hesap !== 'string' || !hesap.trim())) throw new Error('invalid account');
  if (typeof hesap === 'string') hesap = hesap.trim();
  atomikAyarGuncelle(dizin, ayar => {
    if (hesap == null) ayar.vites_kip = kip;
    else {
      const hesaplar = ayar.vites_hesaplar && typeof ayar.vites_hesaplar === 'object' && !Array.isArray(ayar.vites_hesaplar) ? { ...ayar.vites_hesaplar } : {};
      const onceki = hesaplar[hesap] && typeof hesaplar[hesap] === 'object' ? { ...hesaplar[hesap] } : {};
      if (kip === 'genel') delete onceki.kip;
      else onceki.kip = kip;
      if (Object.keys(onceki).length) hesaplar[hesap] = onceki;
      else delete hesaplar[hesap];
      ayar.vites_hesaplar = hesaplar;
    }
  });
  return { yazildi: true };
}

// İşçi kartlarının yuvaları rol ayarından (ortak/roller.cjs gorunumYuvalari; roller.json yoksa gömülü "bizim düzen").
// Gömülü değer eskisiyle birebir aynı (test: yerel/roller.test.js):
//   'Mac-2': ['Mac-2', 'Win-2'], 'Mac-CX': ['Mac-CX'], 'Mac-GM': ['Mac-GM', 'Win-GM'],
//   'Mac-OC': ['Mac-OC', 'Win-OC'] (tek OpenCode kartı: Win-OC yalnız görünümde ikinci yuva; hesap, kimlik ve kota ayrı),
//   'Mac-OC2': ['Mac-OC2'] (eski ikinci kart; yalnız Mac yuvası, kart boşken çizilmez),
//   'Mac-OR': ['Mac-OR'] (OpenRouter ücretsizleri: Mac-OC'nin anahtarı, ayrı kuyruk ve sayaç), 'Mac-Yerel': ['Mac-Yerel'].
const HESAP_YUVALARI = require('../../ortak/roller.cjs').gorunumYuvalari();

function isciYuvalariCoz(secim = {}) {
  const ad = String(secim?.isci ?? secim?.ad ?? secim?.hesap ?? '').trim();
  if (HESAP_YUVALARI[ad]) return HESAP_YUVALARI[ad];
  if (dagitici.IS.includes(ad)) return [ad];
  if (Array.isArray(secim?.yuvalar) && secim.yuvalar.length) {
    for (const u of secim.yuvalar) if (HESAP_YUVALARI[u]) return HESAP_YUVALARI[u];
    return secim.yuvalar;
  }
  const hamHesaplar = secim?.hesaplar ?? secim?.ozet?.hesaplar;
  const liste = Array.isArray(hamHesaplar?.liste) ? hamHesaplar.liste : Array.isArray(hamHesaplar) ? hamHesaplar : [];
  if (ad && liste.length) {
    const kucuk = ad.toLocaleLowerCase('tr');
    const h = liste.find(x => x && (x.id === ad || String(x.ad || '').toLocaleLowerCase('tr') === kucuk));
    const yuvalar = h?.yuvalar || h?.cihazlar || [];
    for (const u of yuvalar) if (HESAP_YUVALARI[u]) return HESAP_YUVALARI[u];
    if (yuvalar.length) return yuvalar;
  }
  return [];
}

function isciHavuzAyarla(secim = {}) {
  const dizin = secim?.dizin || secim?.veri?.AYAR_DIZINI;
  const adayYuvalar = isciYuvalariCoz(secim);
  const havuzYuvalar = adayYuvalar.filter(u => dagitici.IS.includes(u));
  if (!havuzYuvalar.length) throw new Error('invalid pool worker');
  let kapat;
  if (typeof secim?.kapali === 'boolean') kapat = secim.kapali;
  else if (typeof secim?.acik === 'boolean') kapat = !secim.acik;
  else if (secim?.durum === 'kapat' || secim?.durum === 'kapali') kapat = true;
  else if (secim?.durum === 'ac' || secim?.durum === 'acik') kapat = false;
  else throw new Error('invalid pool state');
  let havuzKapaliIsciler = [];
  atomikAyarGuncelle(dizin, ayar => {
    const kapali = new Set(Array.isArray(ayar.havuz_kapali_isciler) ? ayar.havuz_kapali_isciler : []);
    // Kart kapatılınca (Mac-OC kartı) iki yuvası da kapanır; yuva bazlı kapatma yalnız o yuvayı etkiler (dagitici.yuvaBazliHesap).
    const kartYuvalari = dagitici.yuvaBazliHesap(secim?.isci ?? secim?.ad ?? secim?.hesap) ? adayYuvalar : havuzYuvalar;
    if (kapat) for (const u of kartYuvalari) kapali.add(u);
    else for (const u of adayYuvalar) kapali.delete(u);
    havuzKapaliIsciler = [...kapali];
    ayar.havuz_kapali_isciler = havuzKapaliIsciler;
  });
  return { yazildi: true, havuz_kapali_isciler: havuzKapaliIsciler };
}

// oku: kota-oku.oku. hesaplar: kota-oku varsayilanHesaplar() biçimi. Döner: async kayitlar({ simdi }) → kota-oku kayıtları.
function kotaOnbellegi({ oku, hesaplar, saat = Date.now, kotaMs = KOTA_MS, geminiMs = GEMINI_KOTA_MS }) {
  const ocVar = Array.isArray(hesaplar.opencode) ? hesaplar.opencode.length > 0 : Boolean(hesaplar.opencode);
  const kaynaklar = {
    claude: { ms: kotaMs, hesaplar: { claude: hesaplar.claude, codex: hesaplar.codex, ...(ocVar ? { opencode: hesaplar.opencode } : {}) }, kayit: [], an: 0, bekleyen: null },
    gemini: { ms: geminiMs, hesaplar: { gemini: hesaplar.gemini }, kayit: [], an: 0, bekleyen: null },
  };
  async function yenile(k) {
    const simdi = saat();
    if (k.bekleyen) return k.bekleyen;
    if (k.an && simdi - k.an < k.ms) return k.kayit;
    k.bekleyen = (async () => {
      try { k.kayit = await oku({ hesaplar: k.hesaplar, simdi }); }
      catch (e) { k.kayit = [{ hesap: '?', hata: e.message }]; }
      k.an = saat();
      k.bekleyen = null;
      return k.kayit;
    })();
    return k.bekleyen;
  }
  return async () => (await Promise.all(Object.values(kaynaklar).map(yenile))).flat();
}

// Vites kararları: yerel/vites.js karar(olcumler, ayar, simdi). Dosya yoksa ya da bozuksa boş.
function vitesKararlari(depo, kayitlar, ayar, simdi) {
  try {
    const yol = path.join(depo, 'yerel', 'vites.js');
    if (!fs.existsSync(yol)) return [];
    const k = require(yol).karar(kayitlar, ayar, simdi);
    return Array.isArray(k) ? k : [];
  } catch { return []; }
}

// İş havuzu özeti: ~/.cihaz-koprusu/havuz.json (yerel/havuz.js listele(kok) + yerel/havuz-ozet.js havuzOzet).
// Dosya yoksa ya da bozuksa null döner, hata atmaz.
const HAVUZ_LISTE_EN_COK = 30;
// Takılan (bekçinin yakaladığı) işin görünürlük kaydı: yalnız hâlâ etkin iş için; neden kısaltılır.
function takilmaBilgisi(x) {
  const t = x?.takilma;
  if (!t || !['takildi', 'tasindi', 'yoklandi', 'uyari'].includes(t.durum) || !['bekliyor', 'gonderildi'].includes(x.durum)) return null;
  return { durum: t.durum, neden: String(t.neden || '').replace(/\s+/g, ' ').slice(0, 120), ...(t.yeni ? { yeni: String(t.yeni) } : {}) };
}
function havuzIsListesi(kayitlar) {
  if (!Array.isArray(kayitlar)) return [];
  return kayitlar.slice().reverse().slice(0, HAVUZ_LISTE_EN_COK).map(x => {
    const pb = projeBilgisi(x?.proje);
    const token = tokenBilgisi(x?.token);
    const isci = x?.isci || x?.kime || null;
    const makine = x?.makine ? String(x.makine) : (/^win/i.test(String(isci || '')) ? 'Win' : /^mac/i.test(String(isci || '')) ? 'Mac' : null);
    return {
      id: String(x?.id ?? ''),
      baslik: String(x?.baslik ?? ''),
      kime: x?.kime || null,
      isci,
      makine,
      kademe: x?.kademe || 'normal',
      durum: String(x?.durum || 'bekliyor'),
      proje: x?.proje ? String(x.proje) : null,
      depo: x?.depo || pb.depo || null,
      dal: x?.dal || pb.dal || null,
      gorevId: x?.gorevId ? String(x.gorevId) : null,
      rapor: kisaRapor(x?.rapor || x?.sonuc || x?.sonHata || ''),
      ...(takilmaBilgisi(x) ? { takilma: takilmaBilgisi(x) } : {}),
      ...(token ? { token } : {}),
    };
  });
}

function kapaliIscileriOku(kok) {
  if (!kok) return [];
  try {
    const ham = JSON.parse(fs.readFileSync(path.join(kok, 'ayar.json'), 'utf8'));
    return Array.isArray(ham?.havuz_kapali_isciler) ? ham.havuz_kapali_isciler : [];
  } catch { return []; }
}

function havuzOzeti(kok, simdi, kapaliIsciler, krediler, gizli = []) {
  try {
    if (!kok || !fs.existsSync(havuz.dosya(kok))) return null;
    const ham = JSON.parse(fs.readFileSync(havuz.dosya(kok), 'utf8'));
    if (!Array.isArray(ham)) return null;
    const kapali = Array.isArray(kapaliIsciler) ? kapaliIsciler : kapaliIscileriOku(kok);
    const liste = havuz.listele(kok).filter(x => !gizliIsci.kayitGizliMi(x, gizli));
    return { ...havuzOzet(liste, simdi, kapali, { gizli, ...(krediler ? { krediler } : {}) }), isler: havuzIsListesi(liste) };
  } catch { return null; }
}

async function havuzEkle(girdi, baglam = {}) {
  const dizin = baglam.dizin || baglam.veri?.AYAR_DIZINI;
  const depoKok = baglam.depo || baglam.veri?.DEPO || path.resolve(__dirname, '..', '..');
  const ayar = baglam.ayar || baglam.veri?.ayarOku?.() || {};
  const kolay = baglam.kolay || havuzKolay;
  const ocKademeler = dagitici.opencodeKademeler(ayar);
  const dogrulama = havuzFormDogrula(girdi, { ocKademeler });
  if (!dogrulama.gecerli) {
    if (dogrulama.kod === 'oc_kademe_kisitli') {
      const adlar = (dogrulama.izinli || ['ucuz']).map(k => t(`masaustu.isciler.havuz.form.kademe_${k}`)).join(', ');
      throw new Error(t('masaustu.isciler.havuz.hata.oc_kademe_kisitli', { isci: dogrulama.isci || 'Mac-OC', izinli: adlar }));
    }
    throw new Error(t(`masaustu.isciler.havuz.hata.${dogrulama.kod}`));
  }
  const { baslik, metin, kime, kademe, depo, dal } = dogrulama.veri;
  if (kime && gizliIsci.gizliListe(ayar).includes(kime)) throw new Error(t('makine.havuz.isci_gizli', { ad: kime }));
  kolay.kademeDogrula(kademe, anahtar => t(anahtar));
  const depoTam = baglam.depoYolu ? baglam.depoYolu(depo) : kolay.depoYolu(depo);
  const mevcutFn = kolay.mevcutDalWorktree || havuzKolay.mevcutDalWorktree;
  const mevcut = typeof mevcutFn === 'function'
    ? Boolean(mevcutFn({
        depo: depoTam,
        dal,
        ...(baglam.runner ? { runner: baglam.runner } : {}),
        ...(baglam.home ? { home: baglam.home } : {}),
      }))
    : false;
  const proje = kolay.hazirlaDal({
    depo: depoTam,
    dal,
    ...(baglam.runner ? { runner: baglam.runner } : {}),
    ...(baglam.home ? { home: baglam.home } : {}),
    t: (anahtar, p) => t(anahtar, p),
  });
  const tamMetin = mevcut
    ? kolay.gorevMetni(metin, proje, dal, kolay.kuralMetni(depoTam), { mevcut: true })
    : kolay.gorevMetni(metin, proje, dal, kolay.kuralMetni(depoTam));
  const kayit = havuz.ekle(dizin, {
    baslik,
    metin: tamMetin,
    kademe,
    kime,
    proje,
    oncelik: girdi?.oncelik,
  });
  const guncel = havuz.listele(dizin).find(x => x.id === kayit.id) || kayit;
  // Dağıtımı servis (yerel/servis.js havuzTuru) yapar; Bridg3 yalnız kaydı ekler.
  return { kayit: guncel, dagitilan: [] };
}

async function havuzIptal(girdi, baglam = {}) {
  const dizin = baglam.dizin || baglam.veri?.AYAR_DIZINI;
  const id = String(typeof girdi === 'string' ? girdi : girdi?.id || '').trim();
  const neden = typeof girdi === 'object' && girdi?.neden ? String(girdi.neden) : '';
  const istemci = baglam.istemci !== undefined ? baglam.istemci : (baglam.veri?.kurulu?.() ? baglam.veri.baglanti?.() : null);
  const sonuc = await havuz.iptal(dizin, id, { neden, istemci });
  if (sonuc?.sunucuYok) throw new Error(t('masaustu.isciler.havuz.hata.sunucu_yok'));
  return sonuc;
}

async function havuzRapor(girdi, baglam = {}) {
  const dizin = baglam.dizin || baglam.veri?.AYAR_DIZINI;
  const id = String(typeof girdi === 'string' ? girdi : girdi?.id || '').trim();
  const kayit = havuz.listele(dizin).find(x => x.id === id || (id && x.id && x.id.startsWith(id)));
  if (!kayit) throw new Error(t('masaustu.isciler.havuz.hata.kayit_yok'));
  let rapor = kayit.rapor || kayit.sonuc || kayit.sonHata || '';
  const istemci = baglam.istemci !== undefined ? baglam.istemci : (baglam.veri?.kurulu?.() ? baglam.veri.baglanti?.() : null);
  if (!rapor && kayit.gorevId && istemci?.gorev) {
    const g = await istemci.gorev(kayit.gorevId).catch(() => null);
    rapor = g?.rapor || g?.sonuc || g?.hata || '';
    if (rapor) havuz.isaretle(dizin, kayit.id, kayit.durum, { rapor: String(rapor) });
  }
  const token = tokenBilgisi(kayit.token);
  return { id: kayit.id, baslik: kayit.baslik, durum: kayit.durum, rapor: kisaRapor(rapor), ...(token ? { token } : {}) };
}

function hesapListesi(hesaplar) {
  const liste = Array.isArray(hesaplar?.liste) ? hesaplar.liste : Array.isArray(hesaplar) ? hesaplar : [];
  return liste.map(h => ({ id: h.id, ad: h.ad, tur: h.tur, cihazlar: h.cihazlar || h.yuvalar, yuvalar: h.yuvalar || h.cihazlar, makineler: h.makineler, bes: h.bes, yedi: h.yedi, zaman: h.zaman }));
}

// Yönetici hesabı ve devir zamanı (yerel/yonetici.js; ~/Kopru-Gelen/devir/yonetici.json). Okunamazsa null.
function yoneticiKim(ayar) {
  try {
    const { gelenKlasoru } = require('../../mcp/istemci.js');
    const k = require('../../yerel/yonetici').kimOku(path.join(gelenKlasoru(ayar), 'devir'));
    return gizliIsci.gizliMi(k.hesap, ayar) ? null : { hesap: k.hesap, zaman: k.zaman };
  } catch { return null; }
}

// o: { veri (ana/veri.js), kullanici: () => etkin kullanıcı, kota (kotaOnbellegi çıktısı; testte sahte), kredi, saat }.
function olustur({ veri, kullanici = () => undefined, kota, kredi, saat = Date.now, havuzDizin, apiDizin, gaDizin, kendiDepo }) {
  return async function isciler() {
    const sahte = process.env.BRIDG3_DENEME && process.env.BRIDG3_SAHTE_ISCILER;
    if (sahte) return JSON.parse(fs.readFileSync(sahte, 'utf8'));
    if (!veri.kurulu()) return { kurulu: false };
    const [ozet, kayitlar, opencodeKrediler] = await Promise.all([
      veri.ozet({ kullanici: kullanici() }),
      kota().catch(() => []),
      typeof kredi === 'function' ? Promise.resolve(kredi()).catch(() => null) : Promise.resolve(null),
    ]);
    const ayar = veri.ayarOku() || {};
    const hesapKipleri = ayar.vites_hesaplar && typeof ayar.vites_hesaplar === 'object' && !Array.isArray(ayar.vites_hesaplar) ? ayar.vites_hesaplar : {};
    const gizli = gizliIsci.gizliListe(ayar); // gizli işçi hiçbir listede görünmez (yerel/gizli-isci.js)
    const vitesHesaplar = Object.fromEntries(Object.entries(gizliIsci.nesneSuz(hesapKipleri, gizli))
      .filter(([, v]) => v && typeof v === 'object' && KIPLER.has(v.kip)).map(([h, v]) => [h, v.kip]));
    const simdi = ozet.simdi || saat();
    const kendiKip = KIMLIK.kendiPaketi(kendiDepo);
    const birlesikKota = kotaBirlestir(kayitlar, ozet, simdi).filter(k => !gizli.includes(k?.hesap)).map(k => {
      if (k && !k.hata && (k.hesap === 'Mac-OC' || k.hesap === 'Mac-OC2' || (kendiKip && require('../../ortak/roller.cjs').saglayicisi(k.hesap) === 'opencode')) && opencodeKrediler && opencodeKrediler[k.hesap]) {
        return { ...k, kredi: opencodeKrediler[k.hesap] };
      }
      return k;
    });
    const ocModel = Array.isArray(ayar.opencode_modeller) && ayar.opencode_modeller[0] ? String(ayar.opencode_modeller[0]) : null;
    const havuzKok = havuzDizin !== undefined ? havuzDizin : (veri.AYAR_DIZINI || veri.havuzDizin || veri.DEPO);
    const kapaliIsciler = Array.isArray(ayar.havuz_kapali_isciler)
      ? ayar.havuz_kapali_isciler.filter(x => dagitici.IS.includes(x) && !gizli.includes(x))
      : kapaliIscileriOku(havuzKok).filter(x => dagitici.IS.includes(x) && !gizli.includes(x));
    const gizliYuva = ad => gizli.includes(ad) || gizli.some(g => (dagitici.HESAP_YUVALARI[g] || []).includes(ad));
    return {
      kurulu: true, simdi, kota: birlesikKota,
      gizliIsciler: gizli,
      cihazlar: ozet.cihazlar.filter(c => !gizliYuva(c.ad)).map(c => ({ ad: c.ad, cevrimici: c.cevrimici, son: c.son, hesap: c.hesap, makine: c.makine })),
      hesaplar: hesapListesi(ozet.hesaplar).filter(h => !gizliYuva(h.id) && !(h.yuvalar || []).some(gizliYuva)),
      gorevler: ozet.gorevler.filter(g => g.durum === 'basladi' && !gizliYuva(g.kime)).map(g => ({ id: g.id, kime: g.kime, baslik: g.baslik, durum: g.durum, model: g.model, olusma: g.olusma, takili: g.takili, ...(g.makine ? { makine: g.makine } : {}) })),
      vites: vitesKararlari(veri.DEPO, birlesikKota, ayar, simdi).filter(k => !gizli.includes(k?.hesap)),
      vitesKip: KIPLER.has(ayar.vites_kip) ? ayar.vites_kip : 'otomatik',
      vitesHesaplar,
      havuz: havuzOzeti(havuzKok, simdi, kapaliIsciler, opencodeKrediler, gizli),
      havuzKapaliIsciler: kapaliIsciler,
      // Yuva bazlı kapalılık (Win-OC): kart, Mac-OC kapalı diye Win-OC'yi kapalı göstermez.
      kapaliIsciler: (Array.isArray(ayar.havuz_kapali_isciler) ? ayar.havuz_kapali_isciler : []).filter(x => dagitici.IS.includes(x) || x === 'Win-OC'),
      ocKademeler: dagitici.opencodeKademeler(ayar),
      yoneticiKim: yoneticiKim(ayar),
      gmModel: typeof ayar.gm_model === 'string' ? ayar.gm_model : null,
      ...(Number(ayar.opencode_eszamanli) > 0 ? { opencodeEszamanli: Number(ayar.opencode_eszamanli) } : {}),
      ...(ocModel ? { opencodeModel: ocModel } : {}),
      ...(opencodeKrediler ? { opencodeKrediler } : {}),
      apiOzet: { acik: apiIsci.acikMi(ayar), ...apiHarcama.ozet(ayar, simdi, apiDizin) },
      gaOzet: { acik: gaIsci.acikMi(ayar), ...gaHarcama.ozet(ayar, simdi, gaDizin) },
      // Kendi paketi: kart listesi yalnız görülen işçiler, genel adlar (isci-mantik.js). Bizimde yerel model kart adı kimlik-bizim'den.
      // Madde 3: kendi kipinde kart listesi sabit adlardan değil, roller bağlantıları ve kurulu yuvalardan
      // (ortak/roller.cjs isciListesi; ad + sağlayıcı). Arayüz (isci-mantik.js) bunu kullanır.
      ...(kendiKip ? { kendi: true, isciListesi: require('../../ortak/roller.cjs').isciListesi({ kendi: true }).filter(x => !gizli.includes(x.ad)) } : {}),
      ...(YEREL_MODEL.kart ? { yerelModelAdi: YEREL_MODEL.kart } : {}),
    };
  };
}

// Üretim bağlantısı: gerçek kota ve OpenRouter kredi okuyucusu.
function kur({ veri, kullanici }) {
  const kotaOku = require(path.join(veri.DEPO, 'yerel', 'kota-oku.js'));
  let opencodeKredi = null;
  try { opencodeKredi = require(path.join(veri.DEPO, 'yerel', 'opencode-kredi.js')); } catch {}
  const hesaplar = kotaOku.varsayilanHesaplar();
  const ocVar = Array.isArray(hesaplar.opencode) ? hesaplar.opencode.length > 0 : Boolean(hesaplar.opencode);
  return olustur({
    veri,
    kullanici,
    kota: kotaOnbellegi({ oku: kotaOku.oku, hesaplar }),
    kredi: () => {
      if (!opencodeKredi || !ocVar || process.env.BRIDG3_DENEME || process.env.BRIDG3_DUMAN) return Promise.resolve(null);
      return opencodeKredi.hepsiniOku({ anaDizin: veri.AYAR_DIZINI }).catch(() => null);
    },
  });
}

module.exports = {
  hesapBul,
  kotaOnbellegi,
  kotaBirlestir,
  vitesKararlari,
  havuzOzeti,
  havuzEkle,
  havuzIptal,
  havuzRapor,
  dalOner,
  dalGecerliMi,
  izinliKademeler,
  kademeSec,
  depoCoz,
  havuzFormDogrula,
  kipAyarla,
  atomikAyarGuncelle,
  isciHavuzAyarla,
  havuzIsciAyarla: isciHavuzAyarla,
  olustur,
  kur,
  KOTA_MS,
  GEMINI_KOTA_MS,
};
