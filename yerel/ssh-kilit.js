// SSH anahtarlarının (~/.ssh/authorized_keys) tek yazıcısı. Ana kural: Mac'e giden SSH yolu Bridg3'ten
// kendiliğinden ya da yanlışlıkla kapanamaz. Dosyaya yalnız bilinçli dört iş dokunur (YETKILER):
//   cihaz-at   telefondan "Cihazı at": o makinenin anahtar satırları çıkar, çıkanlar yedeklenir
//   tam-kilit  telefondan ya da Windows'tan "Tam kilit": bütün satırlar kilit yedeğine taşınır, dosya boş kalır
//   kilit-ac   Mac'in başında "kopru kilit-ac": kilit yedeği bayt bayt geri konur (SSH oturumundan çalışmaz)
//   birak      eski "ssh_yonet" kurulumundan kalan saklı satırları geri koyar (yalnız ekler, hiçbir satır silmez)
// Uzak erişimi kapatma (erisim.kapat/denetle/ac) ve acil durdurma yolları korumaAltinda() içinde çalışır:
// orada yalnız tam-kilit yazabilir, başka her yazma hata fırlatır.
//
// Seçenekler (o): { dizin, anahtarDosyasi, makineAnahtarlari, kuru, gunluk }.
// Kilit yedeği <köprü dizini>/ssh-kilit/ altında, kaydı <köprü dizini>/ssh-kilit.json'da durur.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const { trMetin, nedenKodu } = require('./dil');

const YETKILER = new Set(['cihaz-at', 'tam-kilit', 'kilit-ac', 'birak']);
const KORUNAN_YOLLAR = new Set(['kapat', 'acil', 'ac']);
// Makine → authorized_keys satırlarının yorumları (ayar.erisim.makine_anahtarlari ile değişir).
const VARSAYILAN_MAKINE_ANAHTARLARI = { PC1: ['pc1-mac'] };
const ISARET = '# kopru-erisim';

const baglam = new AsyncLocalStorage();
const korumaAltinda = (yol, is) => baglam.run({ yol }, is);
const korunanYol = () => baglam.getStore()?.yol || null;

const anahtarDosyasi = o => o.anahtarDosyasi || path.join(os.homedir(), '.ssh', 'authorized_keys');
const kayitDosyasi = o => path.join(o.dizin, 'ssh-kilit.json');
const yedekDizini = o => path.join(o.dizin, 'ssh-kilit');
const atilanDizini = o => path.join(o.dizin, 'atilan-anahtarlar');
const saklamaDosyasi = o => path.join(o.dizin, 'erisim-anahtarlari'); // eski ssh_yonet kurulumunun saklı satırları

const iki = n => String(n).padStart(2, '0');
const damga = (t = new Date()) => `${t.getFullYear()}${iki(t.getMonth() + 1)}${iki(t.getDate())}-${iki(t.getHours())}${iki(t.getMinutes())}${iki(t.getSeconds())}`;
const ozetle = metin => crypto.createHash('sha256').update(metin).digest('hex');
const kacis = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const metinOku = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const jsonOku = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const satirlar = metin => (metin ? metin.split('\n') : []);
const anahtarSatiriMi = s => s.trim() && !s.trim().startsWith('#');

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

// Köprü dizinindeki dosyalar (yedekler, kayıt): kuru kipte yazılmaz.
function yanDosyaYaz(o, dosya, icerik) {
  if (o.kuru) return void o.gunluk?.('ssh (kuru): yazılmadı', dosya);
  atomikYaz(dosya, icerik);
}

// authorized_keys'e tek yazma yolu. yetki YETKILER'den olmalı; kapatma/acil yolunda yalnız tam-kilit geçer.
function anahtarlariYaz(o, metin, yetki) {
  if (!YETKILER.has(yetki)) throw new Error(`authorized_keys yazılamaz: yetki yok (${yetki})`);
  const yol = korunanYol();
  if (KORUNAN_YOLLAR.has(yol) && yetki !== 'tam-kilit') throw new Error(`SSH satırlarına "${yol}" yolundan yalnız tam kilit dokunabilir (${yetki} reddedildi)`);
  if (o.kuru) return void o.gunluk?.(`ssh (kuru): authorized_keys yazılmadı (${yetki})`);
  atomikYaz(anahtarDosyasi(o), metin);
}

// Satırın yorumu (sondaki " # kopru-erisim" işareti atılarak) verilen yorumlardan biriyle bitiyor mu
// (büyük/küçük harf ayırmadan: "pc1-mac" ile "PC1-MAC" aynı makinedir).
function yorumEslesir(s, yorumlar) {
  if (!anahtarSatiriMi(s)) return false;
  let t = s.trimEnd();
  if (t.endsWith(` ${ISARET}`)) t = t.slice(0, -(ISARET.length + 1)).trimEnd();
  return yorumlar.some(y => y && new RegExp(`\\s${kacis(y)}$`, 'i').test(t));
}

const makineAnahtarlari = o => (o.makineAnahtarlari && typeof o.makineAnahtarlari === 'object' ? o.makineAnahtarlari : VARSAYILAN_MAKINE_ANAHTARLARI);
const yorumlariBul = (o, makine) => {
  const e = Object.entries(makineAnahtarlari(o)).find(([ad]) => ad.toLocaleLowerCase('tr-TR') === String(makine || '').toLocaleLowerCase('tr-TR'));
  return Array.isArray(e?.[1]) ? e[1].map(String).filter(Boolean) : [];
};

const kilitKaydi = o => jsonOku(kayitDosyasi(o));
const kilitliMi = o => !!kilitKaydi(o);

// --- Cihazı at ---

// Makinenin anahtar satırları authorized_keys'ten (ve varsa kilit yedeğinden, eski saklama dosyasından)
// çıkarılır; çıkanlar <dizin>/atilan-anahtarlar/<makine>-<damga> dosyasına yedeklenir. Döner: { cikan, yedek, uyari, uyariKod }
// (uyari Türkçe metin, uyariKod aynısı kodla; telefon kendi dilinde gösterir).
function cihazAt(o, makine) {
  const yorumlar = yorumlariBul(o, makine);
  if (!yorumlar.length) { const uyariKod = nedenKodu('cihaz_at_eslesme_yok', { makine: String(makine) }); return { cikan: 0, yedek: null, uyari: trMetin(uyariKod.k, uyariKod.d), uyariKod }; }
  const cikanlar = [];
  const ayikla = metin => {
    const l = satirlar(metin);
    const kalan = l.filter(s => !yorumEslesir(s, yorumlar));
    cikanlar.push(...l.filter(s => yorumEslesir(s, yorumlar)));
    return kalan.length === l.length ? null : kalan.join('\n');
  };
  const dosya = anahtarDosyasi(o), metin = metinOku(dosya);
  const yeni = ayikla(metin);
  const k = kilitKaydi(o);
  const kilitYedegi = k?.yedek ? metinOku(k.yedek) : null;
  const yeniYedek = ayikla(kilitYedegi);
  const sakli = metinOku(saklamaDosyasi(o));
  const yeniSakli = ayikla(sakli);
  if (!cikanlar.length) return { cikan: 0, yedek: null };
  const yedek = path.join(atilanDizini(o), `${String(makine).replace(/[^\p{L}\p{N}_-]/gu, '_')}-${damga()}`);
  // Önce yedek: süreç yarıda kalsa da çıkan satır kaybolmaz.
  yanDosyaYaz(o, yedek, `${[...new Set(cikanlar.map(s => s.trim()))].join('\n')}\n`);
  if (yeni !== null) anahtarlariYaz(o, yeni, 'cihaz-at');
  if (yeniYedek !== null) {
    yanDosyaYaz(o, k.yedek, yeniYedek);
    yanDosyaYaz(o, kayitDosyasi(o), JSON.stringify({ ...k, ozet: ozetle(yeniYedek) }, null, 2));
  }
  if (yeniSakli !== null) yanDosyaYaz(o, saklamaDosyasi(o), yeniSakli);
  o.gunluk?.('ssh: cihaz atıldı', makine, cikanlar.length);
  return { cikan: new Set(cikanlar.map(s => s.trim())).size, yedek };
}

// --- Tam kilit ---

// Bütün satırlar kilit yedeğine taşınır, dosya boş bırakılır. Önce yedek yazılır ve kaydedilir.
// Kilit zaten varsa ve dosyaya arada satır eklendiyse onlar ek yedeğe alınır, dosya yine boşalır.
function tamKilit(o, { neden = 'tam-kilit', kimden = null } = {}) {
  const dosya = anahtarDosyasi(o), metin = metinOku(dosya);
  const k = kilitKaydi(o);
  if (k) {
    if (!metin) return { kilitli: true, yeni: false, satir: 0 };
    const ek = path.join(yedekDizini(o), `authorized_keys-ek-${damga()}`);
    yanDosyaYaz(o, ek, metin);
    yanDosyaYaz(o, kayitDosyasi(o), JSON.stringify({ ...k, ekler: [...(k.ekler || []), ek] }, null, 2));
    anahtarlariYaz(o, '', 'tam-kilit');
    return { kilitli: true, yeni: false, satir: satirlar(metin).filter(anahtarSatiriMi).length };
  }
  const yedek = path.join(yedekDizini(o), `authorized_keys-${damga()}`);
  if (metin !== null) yanDosyaYaz(o, yedek, metin);
  yanDosyaYaz(o, kayitDosyasi(o), JSON.stringify({ yedek: metin === null ? null : yedek, vardi: metin !== null, ozet: metin === null ? null : ozetle(metin), zaman: Date.now(), neden, kimden }, null, 2));
  if (metin) anahtarlariYaz(o, '', 'tam-kilit');
  o.gunluk?.('ssh: tam kilit', satirlar(metin).filter(anahtarSatiriMi).length);
  return { kilitli: true, yeni: true, satir: satirlar(metin).filter(anahtarSatiriMi).length };
}

// --- Kilidi açma (yalnız Mac'in başında) ---

const SSH_ORTAMI = ['SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY'];
const sshOturumuMu = (ortam = process.env) => SSH_ORTAMI.some(a => ortam[a]);

// Kilit yedeği geri konur: dosya boşsa bayt bayt, arada satır eklenmişse yedeğin sonuna eklenir.
// Ek yedeklerdeki (kilitliyken eklenip taşınan) satırlar geri konmaz, yalnız sayılır.
function kilitAc(o, { ortam = process.env } = {}) {
  if (sshOturumuMu(ortam)) throw new Error('kopru kilit-ac SSH oturumundan çalışmaz: Mac\'in başında, yerel terminalden çalıştırın.');
  const k = kilitKaydi(o);
  if (!k) return { acildi: false, satir: 0 };
  const dosya = anahtarDosyasi(o), simdiki = metinOku(dosya);
  let geri = null;
  if (k.vardi) {
    geri = metinOku(k.yedek);
    if (geri === null) throw new Error(`Kilit yedeği bulunamadı: ${k.yedek}`);
    if (k.ozet && ozetle(geri) !== k.ozet) throw new Error(`Kilit yedeği değişmiş görünüyor (özet tutmuyor): ${k.yedek}`);
    const yedekte = new Set(satirlar(geri).map(s => s.trim()));
    const ekli = satirlar(simdiki).filter(s => anahtarSatiriMi(s) && !yedekte.has(s.trim()));
    if (ekli.length) geri = `${geri}${geri && !geri.endsWith('\n') ? '\n' : ''}${ekli.join('\n')}\n`;
  } else if (simdiki) geri = simdiki;
  if (geri !== null && geri !== simdiki) anahtarlariYaz(o, geri, 'kilit-ac');
  if (o.kuru) o.gunluk?.('ssh (kuru): kilit kaydı silinmedi', kayitDosyasi(o));
  else fs.rmSync(kayitDosyasi(o), { force: true });
  o.gunluk?.('ssh: kilit açıldı');
  return { acildi: true, satir: satirlar(geri).filter(anahtarSatiriMi).length, ekler: (k.ekler || []).length };
}

module.exports = {
  YETKILER, VARSAYILAN_MAKINE_ANAHTARLARI, korumaAltinda, korunanYol, anahtarlariYaz, yorumEslesir, yorumlariBul,
  cihazAt, tamKilit, kilitAc, kilitliMi, kilitKaydi, sshOturumuMu, kayitDosyasi,
};
