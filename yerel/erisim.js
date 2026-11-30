// Uzak erişim (Mac ev sahibi): RustDesk normalde kapalıdır. Telefondan parmak izi ve imzalı
// "erisim" niyetiyle açılır: süreli (1/4/12 sa) ya da "Ben kapatana kadar" (bitis null, süre denetimi
// kapatmaz). "Kapat"la ya da süre dolunca kapanır. Acil durdurma RustDesk'i kapatmaz (SSH gibi her zaman açık kurtarma
// kapısı); yalnız tam kilit kapatır.
//
// - SSH her zaman açıktır (yalnız Tailscale + anahtar) ve burada yönetilmez: aç, kapat, denetle ve acil
//   yolu authorized_keys'e dokunmaz. Bu yollar ssh-kilit.korumaAltinda() içinde çalışır; oradan
//   authorized_keys'e yalnız "tam kilit" yazabilir (bkz. yerel/ssh-kilit.js). Eski ssh_yonet kurulumundan
//   kalan saklı satırlar (<köprü dizini>/erisim-anahtarlari) birak() ile authorized_keys'e geri konur;
//   servis bunu açılışta kendiliğinden yapar.
// - RustDesk: açınca uygulama başlatılır, kapatınca kapatılır (yalnız köprünün açtıkları).
//   Süreç uygulamanın tam yoluyla seçilir. Kapanmayan
//   hizmet bekleyenKapat'a yazılır, denetim her dakika yeniden dener; ilk başarısızlıkta Mac'te uyarı.
// - Durum <köprü dizini>/erisim.json'da: { acik, bitis, hangileri, bekleyenKapat }. Servis açılışta ve dakikada bir denetler.
// - CLI ile servis aynı anda yazmasın diye <köprü dizini>/erisim.kilit (2 dakikadan eskisi bayat sayılır).
//
// Seçenekler (o): { dizin, anahtarDosyasi, uygulamalar, makineAnahtarlari, calistir, bildir, kuru, gunluk }.
// Denemede anahtarDosyasi geçici bir dosya, calistir sahte bir çalıştırıcı, bildir sahte bir uyarıcı verilir.
// Kuru kipte hiçbir dosya yazılmaz ve uygulamalara dokunulmaz; yapılacaklar günlüğe yazılır.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const sshKilit = require('./ssh-kilit');
const { KodluHata, nedenKodu, hataDegeri } = require('./dil');

const ISARET = '# kopru-erisim';
// Açılıp kapanan hizmetler. SSH hep açıktır; eski telefonun gönderdiği "ssh" sessizce atlanır.
const HIZMETLER = ['rustdesk'];
const SURE_DK = [15, 720]; // süreli açmada en kısa, en uzun; null = "Ben kapatana kadar"
const HIZMET_ADI = { ssh: 'SSH', rustdesk: 'RustDesk' };
const UYGULAMALAR = {
  rustdesk: { yol: '/Applications/RustDesk.app' },
};
const UYGULAMA_HIZMETLERI = Object.keys(UYGULAMALAR);
const KILIT_ESKI_MS = 2 * 60 * 1000;

const durumDosyasi = o => path.join(o.dizin, 'erisim.json');
const saklamaDosyasi = o => path.join(o.dizin, 'erisim-anahtarlari');
const kurulumDosyasi = o => path.join(o.dizin, 'erisim-kurulum.json'); // { yedek, ozet }: birak'ın bayt bayt geri koyması için
const kilitDosyasi = o => path.join(o.dizin, 'erisim.kilit');
const anahtarDosyasi = o => o.anahtarDosyasi || path.join(os.homedir(), '.ssh', 'authorized_keys');
const uyu = ms => new Promise(r => setTimeout(r, ms));
const kacis = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Köprü dizinindeki ayar.json'dan seçenekler: { erisim: { authorized_keys, rustdesk, makine_anahtarlari, kuru } }.
// ssh_yonet artık okunmaz: SSH köprüden kapatılamaz.
function secenekler(dizin, ayar, ek = {}) {
  const e = ayar?.erisim || {};
  return {
    dizin,
    anahtarDosyasi: e.authorized_keys || undefined,
    uygulamalar: {
      rustdesk: { ...UYGULAMALAR.rustdesk, ...(e.rustdesk ? { yol: e.rustdesk } : {}) },
    },
    makineAnahtarlari: e.makine_anahtarlari && typeof e.makine_anahtarlari === 'object' ? e.makine_anahtarlari : sshKilit.VARSAYILAN_MAKINE_ANAHTARLARI,
    kuru: !!e.kuru,
    ...ek,
  };
}

// Süre: null ("Ben kapatana kadar") ya da SURE_DK aralığında tam dakika. Döner: dakika | null | KodluHata.
function sureGecerli(sureDk) {
  if (sureDk === null || sureDk === undefined) return null;
  const dk = Number(sureDk);
  return Number.isInteger(dk) && dk >= SURE_DK[0] && dk <= SURE_DK[1] ? dk : new KodluHata('erisim_sure', { alt: SURE_DK[0], ust: SURE_DK[1] });
}
const acikMi = (d, simdi = Date.now()) => !!d.acik && (d.bitis === null || d.bitis > simdi);

// --- Dosyalar ---

function atomikYaz(dosya, icerik) {
  let hedef = dosya;
  try { hedef = fs.realpathSync(dosya); } catch {} // sembolik bağlantı korunur, gösterdiği dosya yazılır
  fs.mkdirSync(path.dirname(hedef), { recursive: true, mode: 0o700 });
  const gecici = `${hedef}.kopru-${process.pid}-${Date.now()}.tmp`;
  const fd = fs.openSync(gecici, 'w', 0o600);
  try { fs.writeSync(fd, icerik); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.chmodSync(gecici, 0o600);
  fs.renameSync(gecici, hedef);
}
const metinOku = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const jsonOku = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// Kuru kipte yazma ve silme yalnız günlüğe düşer.
function yaz(o, dosya, icerik) {
  if (o.kuru) return void o.gunluk?.('erişim (kuru): yazılmadı', dosya);
  atomikYaz(dosya, icerik);
}
function sil(o, dosya) {
  if (o.kuru) return void (fs.existsSync(dosya) && o.gunluk?.('erişim (kuru): silinmedi', dosya));
  fs.rmSync(dosya, { force: true });
}

const liste = (l, gecerli) => (Array.isArray(l) ? l : []).filter(h => gecerli.includes(h));
function durumOku(o) {
  const d = jsonOku(durumDosyasi(o)) || {};
  return {
    ...d, acik: !!d.acik, bitis: d.acik && d.bitis === null ? null : Number(d.bitis) || 0, hangileri: liste(d.hangileri, HIZMETLER),
    bekleyenKapat: liste(d.bekleyenKapat, UYGULAMA_HIZMETLERI), kapaniyor: liste(d.kapaniyor, UYGULAMA_HIZMETLERI),
  };
}
const durumYaz = (o, d) => yaz(o, durumDosyasi(o), JSON.stringify({ ...d, guncel: Date.now() }, null, 2));

// --- Eski ssh_yonet kurulumundan kalanlar (yalnız birak kullanır) ---
// O kurulumda köprünün satırları " # kopru-erisim" ile biter, başlarında expiry-time="…" olabilir ve
// kapalıyken özgün halleri <köprü dizini>/erisim-anahtarlari'nda saklıdır.

const satirlar = metin => (metin ? metin.split('\n') : []);
const yonetimliMi = s => s.trimEnd().endsWith(` ${ISARET}`);
const isaretiSil = s => s.trimEnd().slice(0, -(ISARET.length + 1)).trimEnd();
const anahtarSatiriMi = s => s.trim() && !s.trim().startsWith('#');
const SURE_ONEKI = /^expiry-time="\d{12}"(,|\s+)/;
// Yönetimli satırın özgün hali: işaret ve köprünün eklediği expiry-time çıkar.
const ozgunu = s => isaretiSil(s).trim().replace(SURE_ONEKI, '');
const saklananlar = o => satirlar(metinOku(saklamaDosyasi(o))).filter(anahtarSatiriMi).map(s => s.trim());
const metinYap = l => (l.length ? `${l.join('\n')}\n` : '');
const ozetle = metin => crypto.createHash('sha256').update(metin).digest('hex');

// --- Kilit: CLI ile servis aynı anda erisim.json / authorized_keys yazmasın ---

async function kilitAl(o) {
  if (o.kuru) return () => {};
  const f = kilitDosyasi(o);
  for (let i = 0; ; i++) {
    try { if (Date.now() - fs.statSync(f).mtimeMs > KILIT_ESKI_MS) fs.rmSync(f, { force: true }); } catch {}
    try { fs.writeFileSync(f, String(process.pid), { flag: 'wx', mode: 0o600 }); return () => fs.rmSync(f, { force: true }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
    if (i >= (o.kilitDeneme ?? 50)) throw new KodluHata('erisim_mesgul');
    await uyu(200);
  }
}

// --- Uygulamalar ---

// Varsayılan çalıştırıcı: hata fırlatmaz, çıkış kodunu döner. Kuru kipte (sahte çalıştırıcı verilse de) yalnız günlüğe yazar.
function calistirici(o) {
  if (o.kuru) return (komut, arg) => { o.gunluk?.('erişim (kuru):', komut, ...arg); return Promise.resolve(0); };
  if (o.calistir) return o.calistir;
  return (komut, arg) => new Promise(r => execFile(komut, arg, { timeout: 15000 }, e => r(e ? (typeof e.code === 'number' ? e.code : 1) : 0)));
}

async function uygulamaAc(o, hangi) {
  const u = o.uygulamalar?.[hangi] || UYGULAMALAR[hangi];
  if (!o.calistir && !o.kuru && !fs.existsSync(u.yol)) throw new KodluHata('uygulama_bulunamadi', { ad: HIZMET_ADI[hangi], yol: u.yol });
  if (await calistirici(o)('open', ['-g', '-a', u.yol])) throw new KodluHata('uygulama_acilamadi', { ad: HIZMET_ADI[hangi] });
}

// Süreç uygulamanın tam yoluyla seçilir (ad eşleşmesi başka süreçleri de yakalar).
// Yalnız bu kullanıcının süreçleri: root'un hizmetini (RustDesk LaunchDaemon) köprü kapatamaz, "kur" onu ayrıca uyarır.
const surecDeseni = yol => `^${kacis(yol.replace(/\/+$/, ''))}/`;
const surecSecimi = yol => ['-U', String(process.getuid()), '-f', surecDeseni(yol)];

// Önce düzgünce kapatılır; 3 sn sonra hâlâ çalışıyorsa süreç sonlandırılır. Kapanmazsa hata fırlatır.
async function uygulamaKapat(o, hangi) {
  const u = o.uygulamalar?.[hangi] || UYGULAMALAR[hangi];
  const secim = surecSecimi(u.yol), desen = secim.join(' ');
  if (o.kuru) return void o.gunluk?.('erişim (kuru):', `pgrep ${desen} → osascript quit ${path.basename(u.yol, '.app')} → pkill ${desen}`);
  const c = calistirici(o);
  const bekle = ms => (o.calistir ? null : uyu(ms));
  const calisiyor = async () => {
    const k = await c('pgrep', secim);
    if (k > 1) throw new Error(`${HIZMET_ADI[hangi]} süreci denetlenemedi (pgrep ${k})`);
    return k === 0;
  };
  if (!(await calisiyor())) return; // çalışmıyorsa osascript onu başlatmasın
  await c('osascript', ['-e', 'on run argv', '-e', 'tell application (item 1 of argv) to quit', '-e', 'end run', path.basename(u.yol, '.app')]);
  await bekle(3000);
  if (!(await calisiyor())) return;
  await c('pkill', secim);
  await bekle(1000);
  if (await calisiyor()) throw new Error(`${HIZMET_ADI[hangi]} kapatılamadı`);
}

// Kapatılamayanları döner. Önceden bekleyen değilse (ilk başarısızlık) Mac'te bir kez uyarılır.
async function uygulamalariKapat(o, l, onceBekleyen = []) {
  const kalan = [];
  for (const h of l) {
    try { await uygulamaKapat(o, h); } catch (e) {
      kalan.push(h);
      o.gunluk?.('erişim: kapatılamadı', h, e.message);
      if (!onceBekleyen.includes(h)) uyar(o, `${HIZMET_ADI[h]} kapatılamadı`, `${e.message}. Köprü her dakika yeniden deneyecek; gerekirse elle kapatın.`);
    }
  }
  return kalan;
}

function uyar(o, baslik, metin) {
  if (o.kuru) return void o.gunluk?.('erişim (kuru): uyarı', baslik, metin);
  (o.bildir || require('./denetim').macBildir)(baslik, metin);
}

// --- Durum değişimleri (aynı süreçte sırayla, süreçler arasında erisim.kilit ile) ---

let sira = Promise.resolve();
const sirala = is => { const s = sira.then(is, is); sira = s.catch(() => {}); return s; };
const islem = (o, is) => sirala(async () => {
  const birak = await kilitAl(o);
  try { return await is(); } finally { birak(); }
});

// Kapatma, denetim ve açma ssh-kilit'in korunan yolunda çalışır: authorized_keys'e yalnız tam kilit yazabilir.
const korunan = (yol, o, is) => sshKilit.korumaAltinda(yol, () => islem(o, is));

// Açar: hangileri öncekilere eklenir. sureDk null: "Ben kapatana kadar" (bitis null); değilse bitiş şimdiden
// itibaren sureDk. SSH zaten hep açıktır: istekteki "ssh" atlanır. Döner: yeni durum ve uyarılar.
function ac(o, { sureDk = null, hangileri, ek } = {}) {
  return korunan('ac', o, async () => {
    const dk = sureGecerli(sureDk);
    if (dk instanceof Error) throw dk;
    const istenen = [...new Set(hangileri || [])].filter(h => h !== 'ssh');
    if (!istenen.length || istenen.some(h => !HIZMETLER.includes(h))) throw new KodluHata('erisim_hizmet');
    const once = durumOku(o);
    const onceki = acikMi(once) ? once.hangileri : [];
    const yeni = HIZMETLER.filter(h => onceki.includes(h) || istenen.includes(h));
    const bekleyenKapat = [...new Set([...once.bekleyenKapat, ...once.kapaniyor])].filter(h => !yeni.includes(h));
    const d = { acik: true, bitis: dk === null ? null : Date.now() + dk * 60000, hangileri: yeni, bekleyenKapat, ...ek && { ek } };
    // Durum önce yazılır: süreç yarıda kalsa da süre dolunca kapatılır.
    durumYaz(o, d);
    // uyarilar Türkçe metin; uyariKodlari aynıları kodla (telefon kendi dilinde gösterir, acmaSonucu).
    const uyarilar = [], uyariKodlari = [];
    for (const h of UYGULAMA_HIZMETLERI) {
      if (istenen.includes(h) && !onceki.includes(h)) await uygulamaAc(o, h).catch(e => { uyarilar.push(e.message); uyariKodlari.push(hataDegeri(e)); });
    }
    o.gunluk?.('erişim açıldı', d.hangileri.join(','), d.bitis === null ? 'süresiz' : new Date(d.bitis).toISOString());
    return { ...d, uyarilar, uyariKodlari };
  });
}

// Acil durdurma RustDesk'i kapatmaz (SSH gibi her zaman açık kurtarma kapısı; kullanıcı kararı). Yalnız
// tam kilit (SSH de kapanır) ve normal kapat/süre dolumu RustDesk'i kapatır.
const KORUNAN_ACIL = ['rustdesk'];

async function kapatIc(o, neden) {
  const once = durumOku(o);
  // Yalnız köprünün açtığı (ya da önceden kapatılamamış) uygulamalar kapatılır; kullanıcının açtığına dokunulmaz.
  const kapanacak = UYGULAMA_HIZMETLERI.filter(h => !(neden === 'acil' && KORUNAN_ACIL.includes(h))).filter(h => (once.acik && once.hangileri.includes(h)) || once.bekleyenKapat.includes(h) || once.kapaniyor.includes(h));
  const kapali = { acik: false, bitis: 0, hangileri: [], neden, kapanis: Date.now() };
  // Durum önce yazılır: süreç yarıda kalsa da sonraki denetim kapanmamışları yeniden dener.
  durumYaz(o, { ...kapali, bekleyenKapat: once.bekleyenKapat, kapaniyor: kapanacak });
  const bekleyenKapat = await uygulamalariKapat(o, kapanacak, once.bekleyenKapat);
  durumYaz(o, { ...kapali, bekleyenKapat });
  if (once.acik) o.gunluk?.('erişim kapandı', neden);
  return { acik: false, bitis: 0, hangileri: [], bekleyenKapat, oncekiAcikti: once.acik };
}
const kapat = (o, neden = 'kapat') => korunan('kapat', o, () => kapatIc(o, neden));

// Servis açılışında ve dakikada bir: süresi dolduysa (süresizde bitis null: dolmaz) ya da acil durdurma
// varsa kapatır; kapatılamamış uygulamaları yeniden dener. authorized_keys'e dokunmaz.
function denetle(o, { acil = false, tam = false } = {}) {
  return korunan(acil ? 'acil' : 'kapat', o, async () => {
    const d = durumOku(o);
    const neden = acil ? (tam ? 'tam-kilit' : 'acil') : 'sure';
    if (d.acik && (acil || !acikMi(d))) return { ...(await kapatIc(o, neden)), degisti: true };
    const denenecek = [...new Set([...d.bekleyenKapat, ...d.kapaniyor])].filter(h => !(d.acik && d.hangileri.includes(h)))
      .filter(h => !(neden === 'acil' && KORUNAN_ACIL.includes(h)));
    if (!denenecek.length) return { ...d, degisti: false };
    const bekleyenKapat = await uygulamalariKapat(o, denenecek, d.bekleyenKapat);
    const kapanan = denenecek.filter(h => !bekleyenKapat.includes(h));
    if (kapanan.length) o.gunluk?.('erişim: sonradan kapatıldı', kapanan.join(','));
    const yeni = { ...d, bekleyenKapat, kapaniyor: [] };
    durumYaz(o, yeni);
    return { ...yeni, kapanan, degisti: false };
  });
}

// kopru erisim kur: artık yalnız RustDesk'i Giriş Öğeleri'nden çıkarır (uzak-erisim.js);
// authorized_keys'e dokunmaz. Eski kurulumdan saklı satır kaldıysa geri konur.
const kur = o => sshGeriVer(o);

// Eski ssh_yonet kurulumundan kalan saklı satırlar authorized_keys'e özgün halleriyle (expiry-time'sız) geri
// konur; köprünün işaretli kopyaları kalkar. Diğer satırlar kurulumdan beri değişmediyse kurulum yedeği aynen
// geri yazılır; değiştiyse eksik satırlar sona eklenir. Saklama yoksa hiçbir şey yapılmaz. Tam kilit devredeyse
// beklenir (geri açma yalnız "kopru kilit-ac"). Servis açılışta çağırır: SSH kendiliğinden geri gelir.
function sshGeriVer(o) {
  return islem(o, async () => {
    const dosya = anahtarDosyasi(o), metin = metinOku(dosya);
    const sakli = [...new Set([...saklananlar(o), ...satirlar(metin).filter(yonetimliMi).map(ozgunu)])];
    if (!sakli.length && !fs.existsSync(saklamaDosyasi(o))) return { geriKonan: 0, yedektenGeri: false };
    if (sshKilit.kilitliMi(o)) return { geriKonan: 0, yedektenGeri: false, kilitli: true };
    const kalan = satirlar(metin).filter(s => !yonetimliMi(s));
    while (kalan.length && kalan[kalan.length - 1] === '') kalan.pop();
    const kayit = jsonOku(kurulumDosyasi(o));
    const yedek = kayit?.yedek ? metinOku(kayit.yedek) : null;
    const yedekte = new Set(satirlar(yedek).map(s => s.trim()));
    const yedektenGeri = yedek !== null && kayit.ozet === ozetle(metinYap(kalan)) && !satirlar(yedek).some(yonetimliMi) && sakli.every(s => yedekte.has(s));
    const dosyada = new Set(kalan.map(s => s.trim()));
    const geri = yedektenGeri ? yedek : metinYap([...kalan, ...sakli.filter(s => !dosyada.has(s))]);
    if (geri !== metin && !(metin === null && !geri)) sshKilit.anahtarlariYaz(o, geri, 'birak');
    sil(o, saklamaDosyasi(o));
    sil(o, kurulumDosyasi(o));
    if (sakli.length) o.gunluk?.('erişim: eski SSH yönetiminden kalan satırlar geri kondu', sakli.length);
    return { geriKonan: sakli.length, yedektenGeri };
  });
}

// kopru erisim birak: açık erişim kapatılır ve eski kurulumdan kalan saklı satırlar geri konur.
async function birak(o) {
  const kapanis = await kapat(o, 'birak');
  return { ...(await sshGeriVer(o)), bekleyenKapat: kapanis.bekleyenKapat };
}

// İmzası doğrulanmış "erisim" niyetinden iş: { ac, sureDk, hangileri } ya da ret nedeni (niyettenIsKodlu: KodluHata,
// niyettenIs: Türkçe metin). sure_dk yok ya da null: "Ben kapatana kadar".
function niyettenIsKodlu(n) {
  if (typeof n.ac !== 'boolean') return new KodluHata('erisim_ac_kapat_yok');
  if (!n.ac) return { ac: false };
  const dk = sureGecerli(n.sure_dk);
  if (dk instanceof Error) return dk;
  const hangileri = Array.isArray(n.hangileri) ? [...new Set(n.hangileri)].filter(h => h !== 'ssh') : [];
  if (!hangileri.length || hangileri.some(h => !HIZMETLER.includes(h))) return new KodluHata('erisim_hizmet');
  return { ac: true, sureDk: dk, hangileri };
}
const niyettenIs = n => { const r = niyettenIsKodlu(n); return r instanceof Error ? r.message : r; };

// Telefona/sunucuya giden durum: süresi geçmiş açık durum kapalı görünür; süresizde bitis null.
function durum(o) {
  const d = durumOku(o);
  const ortak = { bekleyenKapat: [...new Set([...d.bekleyenKapat, ...d.kapaniyor])], sshKilitli: sshKilit.kilitliMi(o) };
  return acikMi(d) ? { acik: true, bitis: d.bitis, hangileri: d.hangileri, ...ortak } : { acik: false, bitis: 0, hangileri: [], ...ortak };
}
// POST /erisim/durum gövdesi (servis ve "kopru kapat" ortak). ssh_yonet hep false: SSH köprüden kapanmaz.
// ek: servisin eklediği makine bilgisi (makine_adlari, makine_cihazlari; bkz. servis.js).
function sunucuGovdesi(o, cihaz, ek = {}) {
  const d = durum(o);
  return { cihaz, acik: d.acik, bitis: d.bitis, hangileri: d.hangileri, ssh_yonet: false, ssh_kilitli: d.sshKilitli, bekleyen_kapat: d.bekleyenKapat, ...ek };
}
const saat = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
function ozet(d) {
  const ana = d.acik ? `${d.hangileri.map(h => HIZMET_ADI[h]).join(', ')} · ${d.bitis === null ? 'kapatılana kadar' : `${saat(d.bitis)} saatine kadar`}` : 'kapalı';
  return d.bekleyenKapat?.length ? `${ana} (kapatılamadı: ${d.bekleyenKapat.map(h => HIZMET_ADI[h]).join(', ')}; her dakika yeniden deneniyor)` : ana;
}
const sureAdi = dk => (dk === null ? 'kapatılana kadar' : dk % 60 ? `${dk} dk` : `${dk / 60} sa`);

// Aynı özet ve telefon komutlarının sonucu kodla ({ k: 'neden.*', d }; Türkçesi ozet ve eski sonuç metniyle birebir):
// telefon kendi dilinde gösterir (servis.js erisimKomutu, cihazAtKomutu).
const adlar = l => l.map(h => HIZMET_ADI[h]).join(', ');
function ozetKod(d) {
  const ana = !d.acik ? nedenKodu('erisim_ozet_kapali')
    : d.bitis === null ? nedenKodu('erisim_ozet_suresiz', { liste: adlar(d.hangileri) }) : nedenKodu('erisim_ozet_sureli', { liste: adlar(d.hangileri), saat: saat(d.bitis) });
  return d.bekleyenKapat?.length ? nedenKodu('erisim_ozet_bekleyen', { ana, liste: adlar(d.bekleyenKapat) }) : ana;
}
// Açma (ac'ın döndüğü durum ve uyarıları) ve kapatma (kapat'ın döndüğü).
function acmaSonucu(d) {
  const u = d.uyariKodlari || [];
  if (!u.length) return nedenKodu('erisim_acik', { ozet: ozetKod(d) });
  return nedenKodu('erisim_acik_uyari', { ozet: ozetKod(d), uyari: u.reduce((a, b) => nedenKodu('ard_arda', { a, b })) });
}
const kapatmaSonucu = d => (d.bekleyenKapat.length ? nedenKodu('erisim_kapatildi_bekleyen', { liste: adlar(d.bekleyenKapat) }) : nedenKodu('erisim_kapatildi'));
// Cihazı at: r ssh-kilit.cihazAt'ın, kapanis kapat'ın sonucu.
function cihazAtSonucu(r, kapanis) {
  const ssh = r.uyariKod || nedenKodu('cihaz_at_cikan', { n: r.cikan });
  return kapanis.bekleyenKapat.length ? nedenKodu('cihaz_atildi_bekleyen', { ssh, liste: adlar(kapanis.bekleyenKapat) }) : nedenKodu('cihaz_atildi', { ssh });
}

module.exports = {
  ISARET, HIZMETLER, HIZMET_ADI, SURE_DK, secenekler, ac, kapat, denetle, kur, birak, sshGeriVer, durum, sunucuGovdesi, ozet, sureAdi, niyettenIs,
  niyettenIsKodlu, ozetKod, acmaSonucu, kapatmaSonucu, cihazAtSonucu, saklananlar, surecDeseni,
};
