// Görev için işçi seçimi ve donanım gerekenleri: saf işlevler, bağımlılıksız. Eklenti, servis ve
// sunucu (sunucu/src/rutin.js zamanlanmış rutin görevinde "otomatik" işçiyi seçer) ortak kullanır.

// --- Donanım paylaşımı: görevin "gerekenler"i ve cihazın yetenekleri (yerel/yetenek.js ölçer) ---
// Gereken adları ve görünen adları. Görev bunları liste olarak taşır; işçi yeteneğinden aynı
// etiketler çıkarılır (yetenekEtiketleri). Sunucu yalnız biçimi denetler (sunucu/src/yetenek.js).
const GEREKENLER = { premiere: 'Premiere', ame: 'AME', 'after-effects': 'After Effects', resolve: 'DaVinci Resolve', ffmpeg: 'ffmpeg', whisper: 'whisper', gpu: 'GPU', python3: 'python3', node: 'node', mac: 'macOS', windows: 'Windows' };
const GEREKEN_ESANLAM = { 'premiere-pro': 'premiere', 'media-encoder': 'ame', 'adobe-media-encoder': 'ame', ae: 'after-effects', aftereffects: 'after-effects', davinci: 'resolve', 'davinci-resolve': 'resolve', python: 'python3', macos: 'mac', darwin: 'mac', win32: 'windows' };
// Güçlü GPU: ayrık NVIDIA/AMD, Intel Arc ve Apple Silicon. Tümleşik Intel UHD/Iris ve "AMD Radeon Graphics" sayılmaz.
const GUCLU_GPU = /nvidia|geforce|quadro|rtx|tesla|radeon (rx|pro|vii|\d)|apple m\d|\barc [ab]\d/i;

const gerekenAdi = g => GEREKENLER[g] || g;

// --- Kullanıcının ek gerekenleri (roller.json "gerekenler": { ad: görünen ad }; ortak/roller.cjs belgeler) ---
// Taban liste yukarıdadır ve değişmez; dosya yalnız yeni ad ekler (taban adı ya da eşanlamı ezilemez). Bu dosya saf kalır
// (Worker da içe alır, fs yok): dosyayı Node tarafı okur ve gerekenlerAyarla ile verir (mcp/mcp.js, ortak/roller.cjs etkin).
// Dosya yoksa hiç çağrılmaz, GEREKENLER tabanla birebir aynı kalır.
const TABAN_GEREKENLER = Object.freeze({ ...GEREKENLER });
const EK_GEREKEN_ADI = /^[a-z0-9][a-z0-9-]{0,31}$/; // sunucu/src/yetenek.js gerekenlerListesi ile aynı biçim
const AZAMI_EK_GEREKEN = 20;
// Ek katalog geçerli mi: nesne, en çok 20 ad, biçim uygun, taban/eşanlam değil, görünen ad 1-40 harf. Hata listesi döner.
function ekGerekenHatalari(ek) {
  if (ek == null) return [];
  if (!ek || typeof ek !== 'object' || Array.isArray(ek)) return ['gerekenler nesne olmalı'];
  const h = [];
  const girdiler = Object.entries(ek);
  if (girdiler.length > AZAMI_EK_GEREKEN) h.push(`gerekenler en çok ${AZAMI_EK_GEREKEN} ad içerebilir`);
  for (const [ad, gorunen] of girdiler) {
    if (!EK_GEREKEN_ADI.test(ad)) h.push(`gerekenler.${ad} adı geçersiz`);
    else if (TABAN_GEREKENLER[ad] || GEREKEN_ESANLAM[ad]) h.push(`gerekenler.${ad} taban adı, değiştirilemez`);
    if (typeof gorunen !== 'string' || !gorunen.trim() || gorunen.length > 40) h.push(`gerekenler.${ad} görünen adı 1-40 harf olmalı`);
  }
  return h;
}
// roller.json içeriğinden (nesne ya da JSON metni) ek katalog; dosya bozuksa ya da katalog geçersizse boş (taban sürer).
function rollerGerekenleri(ham) {
  let o = ham;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { return {}; } }
  if (!o || typeof o !== 'object' || o.surum !== 1 || !Array.isArray(o.roller) || o.gerekenler == null) return {};
  if (ekGerekenHatalari(o.gerekenler).length) return {};
  return Object.fromEntries(Object.entries(o.gerekenler).map(([ad, g]) => [ad, g.trim()]));
}
// Ek adları GEREKENLER'e yazar (aynı nesne: içe alanlar da görür). Önceki ekler silinir; geçersiz katalog yok sayılır.
function gerekenlerAyarla(ek) {
  for (const ad of Object.keys(GEREKENLER)) if (!TABAN_GEREKENLER[ad]) delete GEREKENLER[ad];
  if (ek && !ekGerekenHatalari(ek).length) for (const [ad, g] of Object.entries(ek)) GEREKENLER[ad] = String(g).trim();
  return GEREKENLER;
}

// Gönderilecek liste: dizi, JSON metni ya da virgüllü metin. Eşanlamlılar düzelir, tekrar atılır;
// bilinmeyen ad hata verir (hiçbir işçi karşılayamayacağı için sessizce yutulmaz).
function gerekenlerTemizle(l) {
  if (l == null || l === '') return [];
  if (typeof l === 'string') { try { l = JSON.parse(l); } catch { l = l.split(','); } }
  if (!Array.isArray(l)) throw new Error('gerekenler bir liste olmalı');
  const sonuc = [];
  for (const ham of l) {
    const s = String(ham || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
    if (!s) continue;
    const g = GEREKEN_ESANLAM[s] || s;
    if (!GEREKENLER[g]) throw new Error(`Bilinmeyen gereken: "${ham}" (geçerli: ${Object.keys(GEREKENLER).join(', ')})`);
    if (!sonuc.includes(g)) sonuc.push(g);
  }
  return sonuc.slice(0, 10);
}

// Sunucudan gelen görevdeki liste (JSON metni); bozuksa boş.
function gerekenlerOku(g) {
  try { const l = JSON.parse(g?.gerekenler || '[]'); return Array.isArray(l) ? l.map(String) : []; } catch { return []; }
}

const yetenekNesnesi = y => { if (typeof y === 'string') { try { y = JSON.parse(y); } catch { return null; } } return y && typeof y === 'object' ? y : null; };

function yetenekEtiketleri(yetenek) {
  const y = yetenekNesnesi(yetenek);
  if (!y) return [];
  const e = new Set(Object.keys(y.uygulamalar || {}).filter(k => GEREKENLER[k] && y.uygulamalar[k]));
  for (const a of y.araclar || []) if (GEREKENLER[a]) e.add(a);
  if ((y.whisper || []).length) e.add('whisper');
  if ((y.gpu || []).some(g => GUCLU_GPU.test(g))) e.add('gpu');
  if (y.platform === 'darwin') e.add('mac');
  if (y.platform === 'win32') e.add('windows');
  return Object.keys(GEREKENLER).filter(k => e.has(k));
}

const eksikGerekenler = (yetenek, gerekenler) => { const e = yetenekEtiketleri(yetenek); return gerekenler.filter(g => !e.includes(g)); };

// Kısa özet: "Premiere, AME, ffmpeg, whisper · M1 Max · 32 GB · 1,2 TB boş" (Apple dışında güçlü GPU da eklenir).
const ondalik = x => x.toFixed(1).replace('.', ',').replace(/,0$/, '');
const cpuKisa = m => String(m || '').replace(/\((R|TM)\)/gi, '').replace(/@.*$/, '').replace(/\b(\d+th Gen|Intel|AMD|Apple|Core|CPU|Processor|with Radeon.*|\d+-Core)\b/gi, '').replace(/\s+/g, ' ').trim();
const gpuKisa = g => String(g || '').replace(/\((R|TM)\)/gi, '').replace(/\b(NVIDIA|GeForce|AMD|Laptop GPU|Intel)\b/gi, '').replace(/\s+/g, ' ').trim();
function yetenekOzeti(yetenek) {
  const y = yetenekNesnesi(yetenek);
  if (!y) return '';
  const e = yetenekEtiketleri(y);
  const parcalar = [['premiere', 'ame', 'after-effects', 'resolve', 'ffmpeg', 'whisper'].filter(k => e.includes(k)).map(gerekenAdi).join(', ')];
  parcalar.push(cpuKisa(y.cpu?.model));
  if (y.platform !== 'darwin') parcalar.push(...(y.gpu || []).filter(g => GUCLU_GPU.test(g)).slice(0, 1).map(gpuKisa));
  if (y.ram > 0) parcalar.push(`${Math.round(y.ram / 2 ** 30)} GB`);
  const bos = y.disk?.bos;
  if (bos > 0) parcalar.push(`${bos >= 1e12 ? `${ondalik(bos / 1e12)} TB` : `${Math.round(bos / 1e9)} GB`} boş`);
  return parcalar.filter(Boolean).join(' · ');
}

// İşçide çalışacak Claude modeli ve efor (claude --model / --effort); sunucu ve servis aynı listeyi kullanır.
const MODELLER = ['opus', 'sonnet', 'haiku', 'fable'];
const EFORLAR = ['low', 'medium', 'high', 'xhigh', 'max'];
const CEVRIMICI_MS = 5 * 60 * 1000;
const DOLU_ESIK = 90;
// Bu kadar eski ölçüm "bilinmiyor" sayılır: Opus/yüksek eforla 5 saatlik pencere dakikalar içinde dolabilir.
const OLCUM_ESKI_MS = 30 * 60 * 1000;
// Makinenin başında bu kadar saniyedir kimse yoksa boşta sayılır (yerel/servis.js BOSTA_ESIK_SN ile aynı).
const BOSTA_ESIK_SN = 120;
// Saat kayması payı: ölçüm zamanı bundan çok ilerideyse güvenilmez.
const GELECEK_PAYI_MS = 5 * 60 * 1000;
// Bir pencerenin güncel yüzdesi; ölçüm eski, zamansız, gelecekte ya da sıfırlanma geçmişse (yeni pencere ölçülmedi)
// null ("bilinmiyor"): düşük yüzde gibi davranılmaz. Zaman önce pencerenin kendisinden, yoksa ölçümün zamanından.
function pencereYuzde(w, simdi, zaman) {
  const z = Number(w?.zaman || zaman);
  if (!w || w.yuzde == null || !Number.isFinite(Number(w.yuzde)) ||!(z > 0)) return null;
  if (simdi - z > OLCUM_ESKI_MS || z - simdi > GELECEK_PAYI_MS || (w.sifirlanma && w.sifirlanma <= simdi)) return null;
  return Number(w.yuzde);
}
// Hesap sınıra takılmışsa sıfırlanma anı, değilse null.
const doluSifirlanma = (u, simdi) => (u?.dolu?.sifirlanma > simdi ? u.dolu.sifirlanma : null);
// Doluluk yüzdesi (5 saatlik ve haftalığın büyüğü); dolu hesap 100; 5 saatlik pencere bilinmiyorsa null.
function doluluk(u, simdi) {
  if (!u) return null;
  if (doluSifirlanma(u, simdi)) return 100;
  const bes = pencereYuzde(u.bes, simdi, u.zaman), yedi = pencereYuzde(u.yedi, simdi, u.zaman);
  if (bes == null) return yedi != null && yedi >= DOLU_ESIK ? yedi : null;
  return Math.max(bes, yedi ?? 0);
}
// Aynı hesabın birden çok yuvadan gelen ölçümleri tek değer olur: her pencerenin en yeni ölçümü ve en geç dolu sıfırlanması
// (bir yuvanın oturumu sınıra takıldıysa hesabın bütün yuvaları dolu). Zamanı olmayan pencere birleşime girmez: yoksa
// başka yuvanın taze zamanını devralıp eski bir düşük değeri taze gösterirdi.
function birlesikKullanim(ayni, u = ayni[0]) {
  const zamanli = (x, alan) => (x[alan] ? { ...x[alan], zaman: x[alan].zaman || x.zaman || null } : null);
  const enYeni = alan => ayni.map(x => zamanli(x, alan)).filter(w => w && w.zaman).sort((a, b) => b.zaman - a.zaman)[0] || null;
  const dolu = ayni.map(x => x.dolu).filter(d => d && d.sifirlanma).sort((a, b) => b.sifirlanma - a.sifirlanma)[0] || null;
  const bes = enYeni('bes'), yedi = enYeni('yedi');
  return { ...u, bes, yedi, zaman: Math.max(bes?.zaman || 0, yedi?.zaman || 0) || null, dolu };
}
// Bir cihazın (yuvanın) kullanımı, aynı hesabı kullanan bütün yuvalarla birleşik.
function hesapKullanimi(k, ad) {
  const u = k[ad];
  if (!u?.hesap) return u;
  return birlesikKullanim(Object.values(k).filter(x => x && x.hesap === u.hesap), u);
}
const saatTR = an => new Date(an).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
// Belirli bir cihaza görev verilecekse: hesabı sınırdaysa açık hata metni, değilse null.
function doluHatasi(ad, kullanim) {
  const simdi = kullanim?.simdi || Date.now();
  const s = doluSifirlanma(hesapKullanimi(kullanim?.kullanim || {}, ad), simdi);
  return s ? `${ad} hesabı oturum sınırında; ${saatTR(s)} (İstanbul) sonrasına kadar dolu. Başka işçi seç ya da "otomatik" kullan.` : null;
}

// --- Hesap odaklı model (belgeler/cok-kullanici-tasarim.md §1, §5) ---
// Arayüzde çalışan hesaptır ("Hesap 1", "Ek hesap", "Gemini", "Codex"); makine yalnız "nerede" bilgisidir. Bugünkü cihaz
// satırı (Mac, Mac-2, Mac-GM …) bir hesabın bir makinedeki yuvasıdır; seçimin sonucu yine bir yuva adıdır (kime).

// Geçiş tahmini (goc-026-hesap.sql ile aynı): Mac-2 → Mac, Win-GM → Win, ötekiler kendi adı.
const makineTahmini = ad => (/^mac/i.test(ad) ? 'Mac' : /^win/i.test(ad) ? 'Win' : String(ad || ''));
const yuvaMakinesi = c => c.makine || makineTahmini(c.ad);
// Yuvanın hesabı: sunucunun yazdığı (cihazlar.hesap), yoksa eklentinin bildirdiği kullanım verisi; Gemini CLI yuvası
// (-GM) Gemini, Codex yuvası (-CX) Codex.
const yuvaHesabi = (c, k = {}) => {
  const ad = typeof c === 'string' ? c : c?.ad;
  return c?.hesap || k[ad]?.hesap || (/-gm$/i.test(ad) ? 'gemini' : /-cx$/i.test(ad) ? 'codex' : /-(oc\d*|or|yerel)$/i.test(ad) ? 'opencode' : null);
};
const cevrimici = (c, simdi) => simdi - c.son < CEVRIMICI_MS;
// Claude dışı sabit hesaplar (ayrı kotalı yedek işçiler; kimlik = tür): görünen ad ve sıra (sunucu sema.sql ile aynı).
const YEDEK_HESAPLAR = { gemini: { ad: 'Gemini', sira: 9 }, codex: { ad: 'Codex', sira: 10 }, opencode: { ad: 'OpenCode', sira: 11 } };
const ayniAd = (a, b) => String(a || '').toLocaleLowerCase('tr') === String(b || '').toLocaleLowerCase('tr');
const essiz = l => [...new Set(l)];
// Gizli işçiler (ayar.gizli_isciler; yerel/gizli-isci.js ile aynı varsayılan): otomatik seçimde asla seçilmez, açıkça adı verilirse gider.
// isci-sec.js tek başına kopyalanır (mcp-kopya), bu yüzden varsayılan burada da durur.
const GIZLI_VARSAYILAN = ['Mac-CX', 'Mac-OC2'];
const GIZLI_HESAP = { 'Mac-CX': 'codex' };
const gizliListe = o => Array.isArray(o?.gizli) ? o.gizli.map(x => String(x || '').trim()).filter(Boolean) : GIZLI_VARSAYILAN;
const gizliHesap = (h, gizli) => gizli.some(g => GIZLI_HESAP[g] === h.id || ayniAd(g, h.ad)) || (h.yuvalar.length > 0 && h.yuvalar.every(y => gizli.includes(y)));

// Hesaplar: sunucudaki liste (hesaplar tablosu) ile yuvalardan görülenler. Sunucunun bilmediği Claude hesabı
// (eski sunucu, yeni görülen hesap) göçteki kuralla sıralanıp sıradaki "Hesap N" adını alır: Mac'teki hesap 1 olur.
// Hesabı bilinmeyen yuva (kullanım bildirmeyen eski servis) kendi adıyla "bilinmiyor" türünde ayrı durur.
// Döner: [{ id, ad, tur: 'claude' | 'gemini' | 'codex' | 'bilinmiyor', sira, yuvalar: [ad] }], sıraya göre.
function hesapListesi(o = {}) {
  const k = o.kullanim || {};
  const liste = new Map((o.hesaplar || []).map(h => [h.id, { id: h.id, ad: h.ad, tur: h.tur || (YEDEK_HESAPLAR[h.id] ? h.id : 'claude'), sira: h.sira ?? 0, yuvalar: [] }]));
  const gorulen = new Map();
  for (const c of o.cihazlar || []) {
    const id = yuvaHesabi(c, k);
    if (!id) continue;
    if (!gorulen.has(id)) gorulen.set(id, []);
    gorulen.get(id).push(c);
  }
  const oncelik = c => (c.ad === 'Mac' ? 0 : yuvaMakinesi(c) === 'Mac' ? 1 : !c.ad.includes('-') ? 2 : 3);
  const anahtar = l => [Math.min(...l.map(oncelik)), l.map(c => c.ad).sort()[0]];
  const yeni = [...gorulen.keys()].filter(id => !liste.has(id)).sort((a, b) => {
    const x = anahtar(gorulen.get(a)), y = anahtar(gorulen.get(b));
    return x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0);
  });
  for (const id of yeni) {
    if (YEDEK_HESAPLAR[id]) { liste.set(id, { id, tur: id, ...YEDEK_HESAPLAR[id], yuvalar: [] }); continue; }
    const claude = [...liste.values()].filter(h => h.tur === 'claude');
    let n = claude.length + 1;
    while ([...liste.values()].some(h => ayniAd(h.ad, `Hesap ${n}`))) n++;
    liste.set(id, { id, ad: `Hesap ${n}`, tur: 'claude', sira: Math.max(0, ...claude.map(h => h.sira)) + 1, yuvalar: [] });
  }
  for (const [id, l] of gorulen) liste.get(id).yuvalar = l.map(c => c.ad).sort();
  for (const c of o.cihazlar || []) {
    if (!yuvaHesabi(c, k)) liste.set(`yuva:${c.ad}`, { id: `yuva:${c.ad}`, ad: c.ad, tur: 'bilinmiyor', sira: 99, yuvalar: [c.ad] });
  }
  return [...liste.values()].sort((a, b) => a.sira - b.sira || a.ad.localeCompare(b.ad, 'tr'));
}

// Hesap kimliği ya da adı ("ek hesap", "Gemini", "Codex") → hesap.
const hesapBul = (s, liste) => liste.find(h => h.id === s) || liste.find(h => ayniAd(h.ad, s)) || null;

// Hesabın birleşik kullanımı: bütün yuvalarının ölçümü tek değer (aynı hesaptaki yuvalar birlikte dolar).
function hesapDurumu(h, k, simdi) {
  const olcumler = Object.entries(k).filter(([ad, x]) => x && (h.yuvalar.includes(ad) || (x.hesap && x.hesap === h.id))).map(([, x]) => x);
  const u = olcumler.length ? birlesikKullanim(olcumler) : null;
  return { u, dolu: doluluk(u, simdi), sinir: doluSifirlanma(u, simdi) };
}

// Arayüz için hesap başına tek kota çubuğu: hesaplar, yuvaları, hangi makinelerde açık oldukları ve birleşik kullanım.
function hesapOzeti(o = {}) {
  const simdi = o.simdi || Date.now(), k = o.kullanim || {}, cihazlar = o.cihazlar || [];
  return hesapListesi(o).map(h => {
    const d = hesapDurumu(h, k, simdi);
    const yuvalar = cihazlar.filter(c => h.yuvalar.includes(c.ad));
    return {
      id: h.id, ad: h.ad, tur: h.tur, sira: h.sira, yuvalar: h.yuvalar,
      makineler: essiz(yuvalar.map(yuvaMakinesi)), acik: essiz(yuvalar.filter(c => cevrimici(c, simdi)).map(yuvaMakinesi)),
      bes: d.u?.bes || null, yedi: d.u?.yedi || null, dolu: d.u?.dolu || null, zaman: d.u?.zaman || null, doluluk: d.dolu, sinir: d.sinir,
    };
  });
}

// "Mac'te", "PC1'de", "Win'de": bulunma eki (son ünlü ve son ünsüze göre; Mac "mek" okunur).
function bulunma(ad) {
  const s = String(ad || '');
  if (/mac$/i.test(s)) return `${s}'te`;
  const unlu = (s.toLocaleLowerCase('tr').match(/[aıoueiöü](?=[^aıoueiöü]*$)/) || ['e'])[0];
  const sert = /[çfhkpsşt]$/i.test(s);
  return `${s}'${sert ? 't' : 'd'}${'aıou'.includes(unlu) ? 'a' : 'e'}`;
}

const tabanAdi = y => String(y || '').split(/[\\/]+/).filter(Boolean).pop() || '';

// İş için yuva seçer (§5). Seçim işi gönderen tarafta yapılır (telefon /t/sec, masaüstü, MCP, rutin); sonuç bir yuva adıdır.
//   istek: { hesap: 'otomatik' | hesap kimliği ya da adı, makine?, sabit?, gerekenler?: [], cwd?, proje?,
//            dosyalar?: [yuva] (işin dosyaları hangi yuvalara gelmiş), klasorZorunlu? (yeni oturum: klasör o makinede olmalı),
//            yalnizClaude? (Gemini ve Codex oturum açamaz) }
//   o: { simdi, cihazlar: [{ ad, son, bosta?, yetenek?, makine?, hesap? }], kullanim: { yuva: ölçüm }, hesaplar?: [...],
//        isler?: { yuva: çalışan iş sayısı }, klasorler?: { yuva: [yol] }, gonderen?: yuva, acil? }
// Kurallar (kullanıcı kararı): otomatikte en boş Claude hesabı; Gemini ve Codex yalnız Claude hesapları doluyken (ya da
// uygun Claude yuvası yokken; sıra Gemini, Codex). Belirli hesap seçilebilir; sınırdaysa açık hata. Makine sabitlenebilir; sabit değilse
// yetenek, dosyanın yeri ve boşluk belirler. Gönderen yuva kendisine iş vermez (aynı hesabın başka yuvası olur).
// Döner: { kime, ad (= kime), hesap, hesapAd, makine, sabit, neden, nedenler } ya da { hata, kod? } (kod 'yok': hiç uygun işçi yok).
// neden Türkçe metindir (eski alan); nedenler aynı gerekçenin kodu: [{ k: 'secim.neden.*', d }] (d değeri yine kodlu
// olabilir; telefon ve masaüstü ortak/dil kodluCevir ile kendi dilinde gösterir). İki biçim sözlükte birebir aynı (dil.test.mjs).
// hata da öyle: Türkçe metin (MCP aracı Claude'a bunu döner) ve kodu hataKod ({ k: 'secim.hata.*', d }).
const red = (hata, k, d, ek) => ({ ...ek, hata, hataKod: d ? { k: `secim.hata.${k}`, d } : { k: `secim.hata.${k}` } });
const adKodlari = l => l.map(h => ({ k: 'secim.hata.hesap_adi', d: { ad: h.ad } }));
// Gizli işçi hiçbir seçimde hedef olmaz (otomatik ya da hesap adıyla): kime tam yuva adı olarak gizli işçi verilirse açık hata.
// Döner: hata nesnesi ya da null (yuva gizli değil).
const gizliYuvaHata = (ad, o = {}) => {
  const s = String(ad || '').trim();
  return s && gizliListe(o).includes(s) ? red(`${s} gizli bir işçi; göreve kime olarak verilemez. ayar.gizli_isciler listesinden çıkarın.`, 'gizli', { ad: s }) : null;
};
function sec(istek = {}, o = {}) {
  const simdi = o.simdi || Date.now(), k = o.kullanim || {};
  const gerekenler = istek.gerekenler || [];
  if (o.acil) return red('Acil durdurma açık; yeni iş verilemez.', 'acil');
  const hesaplar = hesapListesi(o);
  const tumu = (o.cihazlar || []).map(c => ({ ...c, makine: yuvaMakinesi(c), hesap: yuvaHesabi(c, k) || `yuva:${c.ad}` }));
  let yuvalar = tumu.filter(c => cevrimici(c, simdi) && c.ad !== o.gonderen);
  const otomatik = !istek.hesap || istek.hesap === 'otomatik';
  const durumlar = new Map(hesaplar.map(h => [h.id, hesapDurumu(h, k, simdi)]));
  const ozet = l => l.map(h => { const d = durumlar.get(h.id); return `${h.ad} ${d.sinir ? `sınırda (${saatTR(d.sinir)}'e kadar)` : `%${d.dolu}`}`; }).join(', ');
  const ozetKod = l => l.map(h => { const d = durumlar.get(h.id); return d.sinir ? { k: 'secim.neden.hesap_sinirda', d: { ad: h.ad, saat: saatTR(d.sinir) } } : { k: 'secim.neden.hesap_yuzde', d: { ad: h.ad, dolu: d.dolu } }; });

  // 1. Hesap: otomatikte doluluğa göre sıra; belirli hesap tek başına.
  let sira, doluClaude = [], doluYedek = [], secilen = null;
  if (otomatik) {
    const claude = hesaplar.filter(h => h.tur === 'claude');
    const bos = claude.filter(h => { const d = durumlar.get(h.id); return !d.sinir && d.dolu != null && d.dolu < DOLU_ESIK; })
      .sort((a, b) => durumlar.get(a.id).dolu - durumlar.get(b.id).dolu || a.sira - b.sira);
    const bilinmeyen = claude.filter(h => { const d = durumlar.get(h.id); return !d.sinir && d.dolu == null; });
    doluClaude = claude.filter(h => !bos.includes(h) && !bilinmeyen.includes(h));
    // Yedek (Gemini, Codex): ölçümü varsa ve dolu ya da sınırdaysa seçilmez; ölçülemiyorsa eskisi gibi seçilebilir.
    const yedekDolu = h => { const d = durumlar.get(h.id); return !!d.sinir || (d.dolu != null && d.dolu >= DOLU_ESIK); };
    const gizli = gizliListe(o);
    const yedekler = istek.yalnizClaude ? [] : hesaplar.filter(h => h.tur !== 'claude' && !gizliHesap(h, gizli));
    const yedek = yedekler.filter(h => !yedekDolu(h));
    doluYedek = yedekler.filter(yedekDolu);
    sira = [...bos, ...bilinmeyen, ...yedek];
  } else {
    secilen = hesapBul(istek.hesap, hesaplar);
    if (!secilen) {
      const bilinen = hesaplar.filter(h => h.tur !== 'bilinmiyor');
      return red(`"${istek.hesap}" adlı hesap yok. Hesaplar: ${bilinen.map(h => h.ad).join(', ') || '—'}.`, 'hesap_yok', { hesap: String(istek.hesap).slice(0, 60), liste: bilinen.length ? adKodlari(bilinen) : '—' });
    }
    const s = durumlar.get(secilen.id).sinir;
    if (s) return red(`${secilen.ad} oturum sınırında; ${saatTR(s)} (İstanbul) sonrasına kadar dolu. Başka hesap seç ya da "otomatik" kullan.`, 'sinirda', { ad: secilen.ad, saat: saatTR(s) });
    sira = [secilen];
  }
  const rutbe = new Map(sira.map((h, i) => [h.id, i]));
  // Gizli yuva (ör. Mac-OC2) açık hesap seçiminde de seçilmez: hesabın başka (gizli olmayan) yuvası varsa o gider.
  const gizliYuvalar = gizliListe(o);
  yuvalar = yuvalar.filter(c => rutbe.has(c.hesap) && !gizliYuvalar.includes(c.ad));
  if (!yuvalar.length) {
    if (secilen) return red(`${secilen.ad} şu an ${o.gonderen ? 'başka' : 'hiçbir'} makinede açık değil.`, o.gonderen ? 'acik_degil_baska' : 'acik_degil_hic', { ad: secilen.ad });
    // kod 'dolu': işçi var ama hepsi dolu (eski arayüz isciSec bunu null değil açık hata olarak verir).
    const geminiDolu = doluYedek.length ? `${doluYedek.map(h => h.ad).join(', ')} de dolu (${ozet(doluYedek)})` : '';
    const yedek = doluYedek.length ? { k: 'secim.hata.yedek_dolu', d: { adlar: adKodlari(doluYedek), ozet: ozetKod(doluYedek) } } : { k: 'secim.hata.yedek_yok' };
    const kod = geminiDolu ? 'dolu' : 'yok';
    if (doluClaude.length) return red(`Claude hesapları dolu (${ozet(doluClaude)}); ${geminiDolu || 'çevrimiçi yedek işçi yok'}.`, 'claude_dolu', { ozet: ozetKod(doluClaude), yedek }, { kod });
    return geminiDolu ? red(`Çevrimiçi Claude işçisi yok; ${geminiDolu}.`, 'claude_yok_yedek', { yedek }, { kod }) : red('Çevrimiçi işçi yok.', 'isci_yok', null, { kod });
  }

  // 2. Sabitleme: kullanıcı makineyi seçtiyse yetenek ve dosya puanı yok sayılır.
  const sabit = !!(istek.sabit && istek.makine);
  if (sabit) {
    const orada = yuvalar.filter(c => ayniAd(c.makine, istek.makine));
    // yer dile göre: Türkçede bulunma ekli ad ("Mac'te"), İngilizcede adın kendisi (ortak/dil kodluCevir).
    const yer = { yer: { tr: bulunma(istek.makine), en: String(istek.makine).slice(0, 60) } };
    if (!orada.length) return secilen ? red(`${secilen.ad} şu an ${bulunma(istek.makine)} açık değil.`, 'makinede_acik_degil', { ad: secilen.ad, ...yer })
      : red(`${bulunma(istek.makine)} çevrimiçi hesap yok.`, 'makinede_hesap_yok', yer);
    yuvalar = orada;
  }

  // 3. Yetenek: gerekenleri karşılamayan makine elenir.
  const adlar = gerekenler.map(gerekenAdi).join(' + ');
  if (!sabit && gerekenler.length) {
    const uygun = yuvalar.filter(c => !eksikGerekenler(c.yetenek, gerekenler).length);
    if (!uygun.length) {
      const bildirmeyen = yuvalar.filter(c => !yetenekNesnesi(c.yetenek)).map(c => c.ad);
      const hata = `${adlar} olan çevrimiçi ${secilen ? `${secilen.ad} makinesi` : 'makine'} yok${bildirmeyen.length ? ` (yetenek bildirmeyen: ${bildirmeyen.join(', ')})` : ''}`;
      const [ic, d] = secilen ? ['yetenek_hesap', { adlar, ad: secilen.ad }] : ['yetenek', { adlar }], ek = { kod: otomatik ? 'yok' : undefined };
      return bildirmeyen.length ? red(hata, 'yetenek_bildirmeyen', { metin: { k: `secim.hata.${ic}`, d }, liste: bildirmeyen.join(', ') }, ek) : red(hata, ic, d, ek);
    }
    yuvalar = uygun;
  }

  // Yeni oturum klasörü yalnız onu bilen makinede açılır.
  const klasorler = o.klasorler || {};
  const makineKlasorleri = m => tumu.filter(c => c.makine === m).flatMap(c => klasorler[c.ad] || []);
  const hedefTaban = tabanAdi(istek.cwd || istek.proje).toLocaleLowerCase('tr');
  const dosyaMakineleri = new Set((istek.dosyalar || []).map(ad => tumu.find(c => c.ad === ad)?.makine).filter(Boolean));
  const dosyaBurada = m => dosyaMakineleri.has(m) || (!!hedefTaban && makineKlasorleri(m).some(y => y === istek.cwd || tabanAdi(y).toLocaleLowerCase('tr') === hedefTaban));
  if (istek.klasorZorunlu && istek.cwd && !sabit) {
    const orada = yuvalar.filter(c => makineKlasorleri(c.makine).includes(istek.cwd));
    if (!orada.length) {
      return red(`Bu klasör ${secilen ? `${secilen.ad} hesabının` : 'çevrimiçi hesapların'} açık olduğu makinelerde bilinmiyor.`,
        secilen ? 'klasor_hesap' : 'klasor_cevrimici', secilen ? { ad: secilen.ad } : null);
    }
    yuvalar = orada;
  }

  // 4. Puan (küçük iyi): hesap sırası > dosyanın yeri > makinedeki iş sayısı > başında biri var mı > kendi makinen.
  const isler = o.isler || {};
  const makineIsi = m => tumu.filter(c => c.makine === m).reduce((t, c) => t + (Number(isler[c.ad]) || 0), 0);
  const aktif = c => c.bosta != null && Number(c.bosta) < BOSTA_ESIK_SN;
  const gonderenMakine = tumu.find(c => c.ad === o.gonderen)?.makine;
  const puanli = yuvalar.map(c => {
    const p = { c, dosya: !sabit && dosyaBurada(c.makine), is: makineIsi(c.makine), aktif: aktif(c) };
    p.puan = rutbe.get(c.hesap) * 1000 - (p.dosya ? 500 : 0) + p.is * 50 + (p.aktif ? 100 : 0) + (gonderenMakine && c.makine !== gonderenMakine ? 1 : 0);
    return p;
  }).sort((a, b) => a.puan - b.puan || a.c.ad.localeCompare(b.c.ad));
  const kazanan = puanli[0], y = kazanan.c;
  const h = hesaplar.find(x => x.id === y.hesap), d = durumlar.get(h.id);

  // Gerekçe: "en boş (%32 dolu) · dosya burada"; her parça kodlu da (nedenler).
  const neden = [], nedenler = [];
  const ekle = (metin, k, d) => { neden.push(metin); nedenler.push(d ? { k: `secim.neden.${k}`, d } : { k: `secim.neden.${k}` }); };
  if (!otomatik) ekle(`seçilen hesap${d.dolu != null ? ` (%${d.dolu} dolu)` : ''}`, d.dolu != null ? 'secilen_dolu' : 'secilen', d.dolu != null ? { dolu: d.dolu } : null);
  else if (h.tur === 'claude') {
    if (d.dolu == null) ekle('kullanımı bilinmiyor, sınırda değil', 'bilinmiyor');
    else ekle(`${rutbe.get(h.id) === 0 ? 'en boş' : 'en boş uygun hesap'} (%${d.dolu} dolu)`, rutbe.get(h.id) === 0 ? 'en_bos' : 'en_bos_uygun', { dolu: d.dolu });
  } else if (doluClaude.length) ekle(`Claude hesapları dolu (${ozet(doluClaude)})`, 'claude_dolu', { ozet: ozetKod(doluClaude) });
  else ekle('uygun Claude hesabı yok', 'claude_yok');
  if (sabit) ekle('makine sabit', 'sabit');
  else {
    const rakip = puanli.find(p => p !== kazanan && p.c.hesap === y.hesap && p.c.makine !== y.makine);
    if (kazanan.dosya) ekle('dosya burada', 'dosya');
    else if (rakip && kazanan.is < rakip.is) ekle('daha az iş', 'az_is');
    else if (rakip && !kazanan.aktif && rakip.aktif) ekle('makine boşta', 'bosta');
  }
  if (gerekenler.length) ekle(`${gerekenler.map(gerekenAdi).join(', ')} var`, 'gerekenler', { liste: gerekenler.map(gerekenAdi).join(', ') });
  return { kime: y.ad, ad: y.ad, hesap: h.id, hesapAd: h.ad, makine: y.makine, sabit, neden: neden.join(' · '), nedenler };
}

// MCP ve masaüstünün "kime"si: "otomatik", hesap adı ("Claude Max", "Gemini", "Codex") ya da eski yuva adı ("Mac-2").
// Yuva adı önce bakılır: kime: "<yuva>" eskisi gibi o yuvaya gider (makine sabitlenmiş sayılır).
// "Hesap N" gerçek adı yoksa sıradaki N. Claude hesabıdır (eski örnek adlar). Bilinmeyen ad tur 'bilinmiyor' döner:
// hiçbir işçiye gitmez, bilinmeyenHata ile hata verilir (eskiden sunucuya gidip sonsuza dek "bekliyor" kalıyordu).
const SIRA_ADI = /^hesap (\d+)$/i;
const sirayaGoreHesap = (s, liste) => {
  const m = SIRA_ADI.exec(s);
  return m ? liste.filter(h => h.tur === 'claude').sort((a, b) => a.sira - b.sira)[Number(m[1]) - 1] || null : null;
};
function kimeCoz(kime, o = {}) {
  const s = String(kime || '').trim();
  if (!s || s.toLocaleLowerCase('tr') === 'otomatik') return { tur: 'otomatik' };
  if ((o.cihazlar || []).some(c => c.ad === s)) return { tur: 'yuva', ad: s };
  const liste = hesapListesi(o).filter(x => x.tur !== 'bilinmiyor');
  const h = hesapBul(s, liste) || sirayaGoreHesap(s, liste);
  return h ? { tur: 'hesap', hesap: h } : { tur: 'bilinmiyor', ad: s };
}

// kimeCoz 'bilinmiyor' dediğinde: görev gönderilmez, bilinen hesapları sayan hata (secim.hata.hesap_yok metni).
function bilinmeyenHata(ad, o = {}) {
  const bilinen = hesapListesi(o).filter(h => h.tur !== 'bilinmiyor');
  return red(`"${ad}" adlı hesap yok. Hesaplar: ${bilinen.map(h => h.ad).join(', ') || '—'}.`, 'hesap_yok', { hesap: String(ad).slice(0, 60), liste: bilinen.length ? adKodlari(bilinen) : '—' });
}

// Eski arayüz: gönderen cihazdan "otomatik" işçi (MCP, kopru görev şablonu, sunucu rutini). Yeni algoritmanın
// (sec) otomatik hesabıdır; eski kural "bu cihazla aynı hesap seçilmez" kalktı: hesap başına tek kota sayılır.
// Döner: { ad, neden, nedenler }, karşılayan yoksa { hata }, hiç işçi yoksa null.
function isciSec(cihaz, durum, kullanim, gerekenler = []) {
  const s = sec({ hesap: 'otomatik', gerekenler }, {
    simdi: kullanim?.simdi, kullanim: kullanim?.kullanim, gonderen: cihaz,
    cihazlar: durum?.cihazlar, hesaplar: durum?.hesaplar, isler: durum?.isler, klasorler: durum?.klasorler,
  });
  if (s.hata) return s.kod === 'yok' && !gerekenler.length ? null : { hata: s.hata };
  return { ad: s.kime, neden: s.neden, nedenler: s.nedenler };
}

module.exports = { GIZLI_VARSAYILAN, YEDEK_HESAPLAR, MODELLER, EFORLAR, CEVRIMICI_MS, DOLU_ESIK, OLCUM_ESKI_MS, BOSTA_ESIK_SN, isciSec, doluluk, hesapKullanimi, doluHatasi,
  sec, kimeCoz, bilinmeyenHata, gizliYuvaHata, hesapListesi, hesapOzeti, hesapBul, yuvaHesabi, yuvaMakinesi, makineTahmini, bulunma,
  GEREKENLER, TABAN_GEREKENLER, ekGerekenHatalari, rollerGerekenleri, gerekenlerAyarla, gerekenAdi, gerekenlerTemizle, gerekenlerOku, yetenekNesnesi, yetenekEtiketleri, eksikGerekenler, yetenekOzeti };
