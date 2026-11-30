// Telefondan dosyalar: bu makinenin izinli klasörlerinde göz atma, ad ile arama, dosya alma ve gönderme.
//   telefon → sunucu (/t/dosya-is, yalnız taşır) → servis yoklaması (/cihaz → dosyaIsler) → burada doğrulanır
// Güvenlik: işi sunucu değil bu makine doğrular (yerel/imza.js): güvenilen telefon, en çok 2 dakikalık zaman
// damgası, tek kullanımlık nonce. Niyetteki hedef cihaz, kök, yol (ve yazmada ad, boyut, SHA-256 özeti) imzalıdır.
// Kök: yeni oturumdaki klasör kuralı (servis.js klasorUygunDegil): ev dizini altında, gizli olmayan, gerçek bir
// klasör, ayar.izinli_klasorler doluysa onun içinde (denetim.klasorIzinli); ev dizininin kendisi kök olamaz.
// Gelen dosyalar klasörü (ayar.gelen, varsayılan ~/Kopru-Gelen) de köktür. Kökün dışına çıkılamaz: "..",
// mutlak yol ve kök dışını gösteren sembolik bağlantılar reddedilir (gerçek yol köke göre denetlenir).
// Yasak dosyalar listede görünür (kilitli) ama alınamaz, içine girilemez, üzerine yazılamaz: .ssh, .cihaz-koprusu*,
// .claude*, *.key, *.pem, ayar.json, .env* (büyük-küçük harf fark etmez; yolun her parçasında ve gerçek yolda).
// Yazma: yalnız ~/Kopru-Gelen'e ya da (niyette ayrı onayla) göz atılan klasöre; gizli klasöre ve gizli adla
// yazılmaz, var olan dosyanın üzerine yazılmaz ("ad (2).uzantı"). İçerik imzalı özetle denetlenir.
// Ön izleme: dosya_al niyetinde onizleme: true ise büyük medya küçültülmüş haliyle gider (yerel/onizleme.js; telefonun
// medya kartı). Sonuçta sonuc.onizleme = { ad, tur, asil (asıl boyut), kapak? } yazar.
// Sınır: yalnız dosya_al ve dosya_yaz telefonun saatlik sınırına sayılır (denetim.sinirDenetle); liste sayılmaz.
// Kullanıcı (çok kullanıcı §3): niyetin kullanıcısı güven kaydındandır (imza.js; v2'de niyetteki alan kayda uymazsa ret).
// Dosyalar yalnız makinenin yerel kullanıcısına ya da yöneticiye açıktır (yerel/yerel-kullanici.js); sunucunun ön
// süzgecine güvenilmez, karar burada verilir.
// Alma ve yazma <köprü dizini>/dosya.log'a (kullanıcıyla) yazılır ve Mac'te kimin yaptığıyla bildirilir; listeleme yalnız günlüğe.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const imza = require('./imza');
const onizleme = require('./onizleme');
const denetim = require('./denetim');
const yerelKullanici = require('./yerel-kullanici');
const { mt, trMetin, KodluHata, hataDegeri } = require('./dil');

const TURLER = ['dosya_liste', 'dosya_al', 'dosya_yaz'];
const NIYET_YASI = 2 * 60 * 1000;
const AZAMI_BOYUT = 100 * 1024 * 1024;
const AZAMI_LISTE = 2000;
const AZAMI_SONUC = 200;
const AZAMI_TARAMA = 200000;
const ARAMA_SURE = 5000;
const AZAMI_ESZAMANLI = 4;
const AKTARIM_SURE = 10 * 60 * 1000;
const GUNLUK_SINIRI = 5 * 1024 * 1024;
const YAZ_ONAYI = 'klasore-yaz';
const ID = /^[0-9a-f]{16,32}$/;
// Aramada içine girilmeyen kalabalık klasörler (listede yine görünür, göz atılabilir).
const ARAMADA_ATLANAN = new Set(['node_modules', '.git']);

// Ret nedeni kodla (sözlükte neden.<kod>, değişkenleri d): telefon kendi dilinde gösterir (sonuc.nedenKod, nedenD).
// Türkçe metin (message, sunucuya neden) eski telefonlar ve kayıt için kalır.
class DosyaHatasi extends Error {
  constructor(kod, d, ek = {}) { super(trMetin(`neden.${kod}`, d)); Object.assign(this, { nedenKod: kod, nedenD: d }, ek); }
}
const neden = (kod, d) => ({ metin: trMetin(`neden.${kod}`, d), kod, d });

// Windows ad süzgeci eklentiyle ortak (mcp/dosya-adi.js).
const { adNorm, windowsKorunanAdMi, kisaAdMi } = require('../mcp/dosya-adi');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');
const yasakMi = ad => {
  const s = String(ad);
  if (s.includes(':') || kisaAdMi(s)) return true;
  const a = adNorm(s);
  // .bridg3*: aynı Mac'teki kendi kurulumu paketinin köprü klasörleri (ortak/kimlik.cjs KENDI_DURUM), onlar da kilitli.
  return a === '.ssh' || a.startsWith('.cihaz-koprusu') || a.startsWith('.bridg3') || a.startsWith('.claude') || a.endsWith('.key') || a.endsWith('.pem')
    || a === 'ayar.json' || a.startsWith('.env');
};
const altindaMi = (ust, yol) => yol === ust || yol.startsWith(ust.endsWith(path.sep) ? ust : ust + path.sep);
const evDizini = () => fs.realpathSync(os.homedir());
const gelenKlasoru = ayar => path.resolve(String(ayar?.gelen || KIMLIK.gelenKlasoru()).replace(/^~(?=$|[\\/])/, os.homedir()));
const gercekYol = y => { try { return fs.realpathSync(y); } catch { return null; } };
// Telefon arayüzünün gelen kökü sabit yazılır (sunucu/public/dosyalar.js GELEN). Kendi kurulumu paketinde gelen klasörü
// başka adda (ortak/kimlik.cjs): bu takma ad o klasöre çözülür. Bizim kurulumda eşleme yok (davranış aynı).
const GELEN_TAKMA = '~/Kopru-Gelen';

// Telefonun verdiği kök klasör; geçmezse hata. Döner: gerçek yol.
function kokCoz(ayar, kok) {
  const ham = String(kok || '').trim();
  if (ham === GELEN_TAKMA && KIMLIK.kendiPaketi()) { const g = gercekYol(gelenKlasoru(ayar)); if (g) return g; }
  const yol = ham.replace(/^~(?=$|[\\/])/, os.homedir());
  if (!ham || !path.isAbsolute(yol)) throw new DosyaHatasi('dosya_kok_tam');
  const gercek = gercekYol(yol);
  if (!gercek) throw new DosyaHatasi('dosya_klasor_yok', { yol: ham });
  if (!fs.statSync(gercek).isDirectory()) throw new DosyaHatasi('dosya_klasor_degil_ad', { yol: ham });
  const gelen = gercekYol(gelenKlasoru(ayar));
  if (gelen && gercek === gelen) return gercek;
  const ev = evDizini();
  if (gercek === ev || !altindaMi(ev, gercek)) throw new DosyaHatasi('dosya_kok_ev');
  if (path.relative(ev, gercek).split(path.sep).some(p => p.startsWith('.'))) throw new DosyaHatasi('dosya_kok_gizli');
  if (!denetim.klasorIzinli(ayar, gercek)) throw new DosyaHatasi('dosya_klasor_izinsiz');
  return gercek;
}

// Köke göre yol ("" kökün kendisi, "/" ayraçlı). Döner: { tam, gercek, rel }. Kök dışı ve yasak reddedilir.
function icYolCoz(kokG, yol) {
  const s = String(yol ?? '');
  if (s.length > 2000 || s.includes('\0') || /^([\\/]|[A-Za-z]:)/.test(s)) throw new DosyaHatasi('dosya_yol_goreli');
  const parcalar = s.split(/[\\/]/).filter(Boolean);
  if (parcalar.some(p => p === '..' || p === '.')) throw new DosyaHatasi('dosya_kok_disi');
  if (parcalar.some(yasakMi)) throw new DosyaHatasi('dosya_kilitli', undefined, { kilitli: true });
  const tam = path.join(kokG, ...parcalar);
  const gercek = gercekYol(tam);
  if (!gercek) throw new DosyaHatasi('dosya_yok', { yol: parcalar.join('/') || '/' });
  if (!altindaMi(kokG, gercek)) throw new DosyaHatasi('dosya_kok_disi_baglanti');
  if (path.relative(kokG, gercek).split(path.sep).some(yasakMi)) throw new DosyaHatasi('dosya_kilitli', undefined, { kilitli: true });
  return { tam, gercek, rel: parcalar.join('/') };
}

// Önizleme türü (telefon da uzantıdan belirler; bu yalnız ipucu).
const UZANTI = {
  gorsel: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg', 'heic'],
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv'],
  ses: ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'flac'],
  pdf: ['pdf'],
  metin: ['txt', 'md', 'markdown', 'json', 'jsonl', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'html', 'htm', 'xml', 'yml', 'yaml', 'toml', 'ini', 'csv', 'tsv',
    'log', 'sh', 'zsh', 'bash', 'ps1', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'sql', 'srt', 'vtt', 'gitignore'],
};
const turBul = ad => {
  const u = path.extname(ad).slice(1).toLowerCase() || (ad.startsWith('.') ? ad.slice(1).toLowerCase() : '');
  return Object.keys(UZANTI).find(t => UZANTI[t].includes(u)) || 'diger';
};

// Bir girdinin listedeki görünüşü. Sembolik bağlantı kök içini gösteriyorsa hedefi gibi; dışarıyı gösteriyorsa kilitli.
function ogeBilgisi(kokG, dizin, ad) {
  const tam = path.join(dizin, ad);
  let st;
  try { st = fs.lstatSync(tam); } catch { return null; }
  const o = { ad, tip: st.isDirectory() ? 'klasor' : 'dosya', boyut: st.isFile() ? st.size : null, degisme: Math.round(st.mtimeMs), gizli: ad.startsWith('.') };
  if (st.isSymbolicLink()) {
    o.baglanti = true;
    const hedef = gercekYol(tam);
    if (!hedef || !altindaMi(kokG, hedef)) { o.tip = 'dosya'; o.disari = true; o.kilitli = true; return o; }
    try {
      const h = fs.statSync(hedef);
      Object.assign(o, { tip: h.isDirectory() ? 'klasor' : 'dosya', boyut: h.isFile() ? h.size : null, degisme: Math.round(h.mtimeMs) });
    } catch {}
    if (path.relative(kokG, hedef).split(path.sep).some(yasakMi)) o.kilitli = true;
  }
  if (yasakMi(ad)) o.kilitli = true;
  if (o.tip === 'dosya') o.tur = turBul(ad);
  return o;
}

const sirala = (a, b) => (a.tip === 'klasor' ? 0 : 1) - (b.tip === 'klasor' ? 0 : 1) || a.ad.localeCompare(b.ad, 'tr', { numeric: true, sensitivity: 'base' });

function listele(ayar, n) {
  const kokG = kokCoz(ayar, n.kok);
  const { gercek, rel } = icYolCoz(kokG, n.yol);
  if (!fs.statSync(gercek).isDirectory()) throw new DosyaHatasi('dosya_klasor_degil');
  const ogeler = fs.readdirSync(gercek).map(ad => ogeBilgisi(kokG, gercek, ad)).filter(Boolean).sort(sirala);
  return { kok: kokG, yol: rel, ogeler: ogeler.slice(0, AZAMI_LISTE), toplam: ogeler.length, kesildi: ogeler.length > AZAMI_LISTE };
}

// Türkçe büyük-küçük harf ve aksan katlaması (public/katla.js ile aynı amaç): "Kapanış" ~ "kapanis".
const katla = s => String(s).toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

// Ad ile arama: başlangıç klasöründen genişlik öncelikli; sembolik bağlantılara ve yasak klasörlere girilmez.
// En çok 200 sonuç; tarama sınırı ya da süre dolarsa "eksik".
function ara(ayar, n, { azami = AZAMI_SONUC, tarama = AZAMI_TARAMA, sure = ARAMA_SURE } = {}) {
  const kokG = kokCoz(ayar, n.kok);
  const { gercek, rel } = icYolCoz(kokG, n.yol);
  if (!fs.statSync(gercek).isDirectory()) throw new DosyaHatasi('dosya_klasor_degil');
  const aranan = katla(n.ara.trim());
  const son = Date.now() + sure;
  const sonuclar = [];
  const kuyruk = [[gercek, rel]];
  let sayilan = 0, eksik = false;
  while (kuyruk.length) {
    const [dizin, drel] = kuyruk.shift();
    let girdiler;
    try { girdiler = fs.readdirSync(dizin, { withFileTypes: true }); } catch { continue; }
    girdiler.sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
    for (const g of girdiler) {
      if (++sayilan > tarama || Date.now() > son) { eksik = true; break; }
      const yol = drel ? `${drel}/${g.name}` : g.name;
      if (katla(g.name).includes(aranan)) {
        if (sonuclar.length >= azami) { eksik = true; break; }
        const o = ogeBilgisi(kokG, dizin, g.name);
        if (o) sonuclar.push({ ...o, yol });
      }
      if (g.isDirectory() && !g.isSymbolicLink() && !yasakMi(g.name) && !ARAMADA_ATLANAN.has(g.name)) kuyruk.push([path.join(dizin, g.name), yol]);
    }
    if (eksik) break;
  }
  return { kok: kokG, yol: rel, ara: n.ara, sonuclar, eksik };
}

const korunanYazmaAdiMi = windowsKorunanAdMi;

// Göz atılan klasöre (ya da gelene) yazılacak gerçek yolu bulur; ad ve klasör denetlenir. Döner: { dizin, rel }.
function yazmaYeri(ayar, n) {
  const ad = String(n.ad || '');
  if (!ad || ad.length > 255 || /[\\/]/.test(ad) || ad === '.' || ad === '..') throw new DosyaHatasi('dosya_ad');
  if (ad.startsWith('.')) throw new DosyaHatasi('dosya_gizli_ad');
  if (yasakMi(ad) || korunanYazmaAdiMi(ad)) throw new DosyaHatasi('dosya_korunan_ad', undefined, { kilitli: true });
  if (n.hedef === 'gelen') {
    const gelen = gelenKlasoru(ayar);
    fs.mkdirSync(gelen, { recursive: true, mode: 0o700 });
    return { dizin: fs.realpathSync(gelen), rel: '', gelen: true };
  }
  if (n.hedef !== 'klasor') throw new DosyaHatasi('dosya_hedef');
  if (n.onay !== YAZ_ONAYI) throw new DosyaHatasi('dosya_klasor_onay');
  const kokG = kokCoz(ayar, n.kok);
  const { gercek, rel } = icYolCoz(kokG, n.yol);
  if (!fs.statSync(gercek).isDirectory()) throw new DosyaHatasi('dosya_hedef_klasor_degil');
  // .git/hooks gibi gizli klasörlere yazmak kod çalıştırmaya varabilir: hiçbir gizli parçaya yazılmaz.
  if (path.relative(kokG, gercek).split(path.sep).some(p => p.startsWith('.'))) throw new DosyaHatasi('dosya_gizli_klasor');
  return { dizin: gercek, rel, kok: kokG };
}

// Var olan dosyanın üzerine yazılmaz: "ad.uzanti", "ad (2).uzanti", … Özel oluşturma (wx) yarışmayı da önler.
function benzersizYaz(dizin, ad, veri) {
  const uz = path.extname(ad), govde = ad.slice(0, ad.length - uz.length);
  for (let i = 1; i < 1000; i++) {
    const aday = i === 1 ? ad : `${govde} (${i})${uz}`;
    try { fs.writeFileSync(path.join(dizin, aday), veri, { flag: 'wx', mode: 0o600 }); return aday; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new DosyaHatasi('dosya_cok_ayni_ad');
}

function niyetDogrula(dizin, ayar, is) {
  const n = imza.dogrula(dizin, is?.niyet, is?.imza, { turler: TURLER, yas: NIYET_YASI, ileri: NIYET_YASI });
  if (is.id && is.id !== n.id) throw new KodluHata('niyet_baska_is');
  if (n.cihaz !== ayar.cihaz) throw new KodluHata('niyet_cihaz');
  if (n.tur === 'dosya_liste' && n.ara !== undefined && (typeof n.ara !== 'string' || !n.ara.trim() || n.ara.length > 100)) throw new KodluHata('arama_gecersiz');
  if (n.tur === 'dosya_yaz') {
    if (!Number.isSafeInteger(n.boyut) || n.boyut < 0 || n.boyut > AZAMI_BOYUT) throw new KodluHata('boyut_gecersiz');
    if (!/^[0-9a-f]{64}$/.test(String(n.ozet))) throw new KodluHata('ozet_gecersiz');
  }
  return n;
}

function gunlukYaz(dizin, kayit) {
  const f = path.join(dizin, 'dosya.log');
  try {
    if (fs.existsSync(f) && fs.statSync(f).size > GUNLUK_SINIRI) fs.renameSync(f, `${f}.1`);
    fs.appendFileSync(f, JSON.stringify({ zaman: new Date().toISOString(), ...kayit }) + '\n', { mode: 0o600 });
  } catch {}
}

// Sunucuya ham istek (dosya içeriği): servis.js cagir JSON içindir; bu ham gövde taşır.
function hamIstemci(ayar) {
  const { erisimBasliklari } = require('../mcp/istemci');
  return async (yontem, yol, govde) => {
    const y = await fetch(ayar.sunucu.replace(/\/+$/, '') + yol, {
      method: yontem,
      headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar), ...(govde ? { 'content-type': 'application/octet-stream' } : {}) },
      body: govde, signal: AbortSignal.timeout(AKTARIM_SURE),
    });
    if (!y.ok) { const v = await y.json().catch(() => ({})); throw new Error(v.hata || `HTTP ${y.status}`); }
    return y;
  };
}

// Servis başına bir tane. secenek: { gunluk, acilMi(dizin), bildir(baslik, metin), sinirDenetle, yerel(dizin), onizleme(gercek, boyut) }
// yerel(dizin): makinenin yerel kullanıcısı { kullanici, ad }; servis makinenin ilk köprü dizininden okur.
class Dosyalar {
  constructor(secenek = {}) {
    this.s = { gunluk: () => {}, acilMi: () => false, bildir: denetim.macBildir, sinirDenetle: denetim.sinirDenetle, yerel: yerelKullanici.oku, onizleme: onizleme.hazirla, ...secenek };
    this.calisan = new Set();
  }

  // Yoklama yanıtı (/cihaz): { dosyaIsler: [{ id, niyet, imza }] }. gonder(yol, govde): sunucuya JSON POST (cihaz eklenir);
  // ham(yontem, yol, govde?): ham içerikli istek (yoksa ayardan kurulur). İşler arka planda yürür; döner: başlatılan sayısı.
  async tur(dizin, ayar, r, { acil = false, gonder, ham = null }) {
    let n = 0;
    for (const is of r?.dosyaIsler || []) {
      const p = this.isle(dizin, ayar, is, { acil, gonder, ham: ham || hamIstemci(ayar) }).catch(e => this.s.gunluk('dosya işi', is?.id, e.message));
      this.calisan.add(p); p.finally(() => this.calisan.delete(p));
      n++;
    }
    return n;
  }

  async isle(dizin, ayar, is, { acil, gonder, ham }) {
    if (!ID.test(String(is?.id || ''))) { this.s.gunluk('dosya: geçersiz iş kimliği reddedildi'); return; }
    const bitir = (durum, ek) => gonder(`/dosya-is/${is.id}/sonuc`, { durum, ...ek }).catch(e => this.s.gunluk('dosya sonucu bildirilemedi', is.id, e.message));
    // r: Türkçe metin ya da neden(kod, d) / DosyaHatasi; kodlu neden sonuc.nedenKod ve nedenD ile de gider.
    const reddet = (r, ek = {}, kayit = {}) => {
      const metin = typeof r === 'string' ? r : r.metin ?? r.message;
      const kod = typeof r === 'string' ? null : r.kod ?? r.nedenKod;
      if (kayit.tur !== 'dosya_liste' || kayit.yetkisiz) gunlukYaz(dizin, { olay: 'red', id: is.id, neden: metin, ...kayit });
      this.s.gunluk('dosya reddedildi', is.id, metin);
      const sonuc = { ...ek, ...(kod ? { nedenKod: kod, ...(r.d ?? r.nedenD ? { nedenD: r.d ?? r.nedenD } : {}) } : {}) };
      return bitir('hata', { neden: metin, ...(Object.keys(sonuc).length ? { sonuc } : {}) });
    };
    if (acil || this.s.acilMi(dizin)) return reddet(neden('acil'));
    if (this.calisan.size >= AZAMI_ESZAMANLI) return reddet(neden('dosya_cok_is'));
    let n;
    try { n = niyetDogrula(dizin, ayar, is); } catch (e) {
      this.s.bildir(mt(ayar, 'makine.bildirim.gecersiz_dosya'), e.message);
      return reddet(neden('imza_dogrulanamadi', { hata: hataDegeri(e) }));
    }
    const kim = { id: n.id, telefon: n.telefon, kullanici: n.kullanici, tur: n.tur, kok: n.kok, yol: n.yol, ...(n.tur === 'dosya_yaz' ? { hedef: n.hedef, ad: n.ad, boyut: n.boyut } : {}) };
    // Başka kullanıcının telefonu: listelenmez, alınmaz, yazılmaz; yalnız yerel kullanıcı ya da yönetici.
    const yerel = this.s.yerel(dizin);
    const kimAd = yerelKullanici.gorunenAd(n.kullanici, yerel);
    if (!yerelKullanici.yetkili(n.kullanici, yerel)) {
      this.s.bildir(mt(ayar, 'makine.bildirim.dosya_reddetti', { ad: kimAd, cihaz: ayar.cihaz }), mt(ayar, 'neden.dosya_reddi', { ad: yerel.ad }));
      return reddet(neden('dosya_reddi', { ad: yerel.ad }), {}, { ...kim, yetkisiz: true });
    }
    try {
      if (n.tur === 'dosya_liste') {
        const sonuc = n.ara !== undefined ? ara(ayar, n) : listele(ayar, n);
        this.s.gunluk('dosya liste', n.id, n.ara !== undefined ? `ara:${n.ara}` : '', n.yol || '/');
        return bitir('bitti', { sonuc });
      }
      // Alma ve yazma telefonun saatlik sınırına sayılır (yalnız geçerli istekler; reddedilen sayılmaz).
      if (n.tur === 'dosya_al') {
        const kokG = kokCoz(ayar, n.kok);
        const { gercek, rel } = icYolCoz(kokG, n.yol);
        const st = fs.statSync(gercek);
        if (!st.isFile()) throw new DosyaHatasi('dosya_degil');
        const ad = path.basename(rel);
        // Medya kartı (onizleme: true): büyük görsel, video ve ses küçültülmüş ön izlemeyle gider (yerel/onizleme.js);
        // asıl dosya değişmez. Ön izleme yapılamazsa asıl dosya, 100 MB sınırıyla. Sınır sayacı çevirmeden önce.
        const gerek = n.onizleme === true && onizleme.gerekirMi(gercek, st.size);
        if (!gerek && st.size > AZAMI_BOYUT) return reddet(neden('dosya_buyuk'), { buyuk: true, ad, boyut: st.size }, kim);
        const sinir = this.s.sinirDenetle(dizin, ayar, `Dosya al: ${rel}`, n.telefon);
        if (sinir) return reddet(sinir, {}, kim);
        const oniz = gerek ? await this.s.onizleme(gercek, st.size) : null;
        try {
          if ((oniz ? fs.statSync(oniz.yol).size : st.size) > AZAMI_BOYUT) return reddet(neden('dosya_buyuk'), { buyuk: true, ad, boyut: st.size }, kim);
          const veri = fs.readFileSync(oniz ? oniz.yol : gercek);
          await ham('PUT', `/dosya-is/${n.id}/icerik?cihaz=${encodeURIComponent(ayar.cihaz)}`, veri);
          gunlukYaz(dizin, { olay: 'al', ...kim, boyut: veri.length, ...(oniz ? { onizleme: true } : {}) });
          this.s.bildir(mt(ayar, 'makine.bildirim.dosya_aldi', { ad: kimAd, cihaz: ayar.cihaz }), rel);
          const ek = oniz ? { onizleme: { ad: oniz.ad, tur: oniz.tur, asil: st.size, ...(oniz.kapak ? { kapak: true } : {}) } } : {};
          return bitir('bitti', { sonuc: { ad, yol: rel, boyut: veri.length, degisme: Math.round(st.mtimeMs), tur: turBul(ad), ...ek } });
        } finally { oniz?.temizle(); }
      }
      if (n.tur === 'dosya_yaz') {
        const yer = yazmaYeri(ayar, n);
        const sinir = this.s.sinirDenetle(dizin, ayar, `Dosya yaz: ${n.ad}`, n.telefon);
        if (sinir) return reddet(sinir, {}, kim);
        const y = await ham('GET', `/dosya-is/${n.id}/icerik?cihaz=${encodeURIComponent(ayar.cihaz)}`);
        const veri = Buffer.from(await y.arrayBuffer());
        if (veri.length !== n.boyut || crypto.createHash('sha256').update(veri).digest('hex') !== n.ozet) throw new DosyaHatasi('dosya_ozet');
        const ad = benzersizYaz(yer.dizin, n.ad, veri);
        const yol = yer.gelen ? path.join(yer.dizin, ad) : [yer.rel, ad].filter(Boolean).join('/');
        gunlukYaz(dizin, { olay: 'yaz', ...kim, yazilan: path.join(yer.dizin, ad) });
        this.s.bildir(mt(ayar, 'makine.bildirim.dosya_gonderdi', { ad: kimAd, cihaz: ayar.cihaz }), path.join(yer.dizin, ad));
        return bitir('bitti', { sonuc: { ad, yol, boyut: veri.length, hedef: n.hedef, klasor: yer.dizin } });
      }
    } catch (e) {
      return reddet(e instanceof DosyaHatasi ? e : e.message, e.kilitli ? { kilitli: true } : {}, kim);
    }
  }

  // Testler ve kapanış için: bütün işler bitene kadar bekler.
  async bekle() { while (this.calisan.size) await Promise.all([...this.calisan]); }
}

module.exports = { Dosyalar, kokCoz, icYolCoz, listele, ara, yazmaYeri, benzersizYaz, niyetDogrula, adNorm, yasakMi, turBul, gelenKlasoru, YAZ_ONAYI, AZAMI_SONUC, AZAMI_BOYUT };
