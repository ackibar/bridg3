// Aynı makinedeki yuvalar arası görevler (Mac, Mac-2, Mac-GM, Mac-CX, Mac-OC, Mac-OC2, Mac-OR): sunucuya (Cloudflare Worker + D1)
// hiç gitmez, yerel dosya deposunda durur. Gönderen ve alan bu makinenin yuvasıysa gorev_gonder / gorev_oku / gorev_guncelle /
// gorevler ve `kopru havuz dagit` buradan çalışır; sunucu kapalıyken de sürer. Telefon özeti yerel-ayna.js'te (yalnız durum değişince).
//
// Depo: ~/.cihaz-koprusu/yerel-gorev/ (KOPRU_YEREL_GOREV_DIZIN ile değişir)
//   yuvalar.json          bu makinenin yuvaları (servis her açılışta yazar; "yerel mi" kararı buradan)
//   g/<id>.json           görev kaydı (sunucudaki gorevler satırıyla aynı alanlar; kimlik "y-" + 16 onaltılık)
//   ek/<görev>.json       göreve eklenen dosyalar (yerelden yerele kopya; sunucu/R2 kullanılmaz)
//   sunucu-onbellek.json  son bilinen sunucu durumu (cihazlar, hesaplar, otomatik); sunucu kapalıyken seçim bundan yapılır
// Kayıt değişimleri görev başına kilit dizini altında okunup yazılır (servis ve MCP süreçleri aynı depoyu kullanır).

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DURUMLAR = ['bekliyor', 'basladi', 'bitti', 'reddedildi', 'iptal'];
const BITMIS = new Set(['bitti', 'reddedildi', 'iptal']);
const BITMIS_OMUR_MS = 7 * 86400000, ESKI_OMUR_MS = 30 * 86400000;
const KIMLIK = /^y-[0-9a-f]{16}$/;
const TELEFON = 'telefon'; // iptalUygula: kararı telefon verdi (sunucu özetinden gelir)
const YUVA_ONBELLEK_MS = 5000;
const NABIZ_OZET_MS = 9 * 60000;      // telefon özetinde nabız en çok bu sıklıkta (sunucu takılı sınırı 15 dk)
const YAZMA_KILIDI_MS = 30000;        // telefon özeti yazan sürecin dosyadaki işareti bu süreden sonra sahipsiz sayılır
const EK_BEKLE_MS = 10 * 60000, EK_INDIRME_MS = 2 * 60000; // ekli görevde gönderen ve indirme bekleme üst sınırı

const kok = () => process.env.KOPRU_YEREL_GOREV_DIZIN || path.join(require('./kok').veriKoku(), 'yerel-gorev');
const gYolu = id => path.join(kok(), 'g', `${id}.json`);
const hataYap = (kod, mesaj) => Object.assign(new Error(`${kod} ${mesaj}`), { durum: kod });
const jsonOku = d => { try { return JSON.parse(fs.readFileSync(d, 'utf8')); } catch { return null; } };
const uyku = ms => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };

function atomikYaz(dosya, nesne) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  const gecici = `${dosya}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(nesne), { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}

// Görev başına kilit (mkdir atomiktir). 5 sn'den eski kilit sahipsiz sayılıp kırılır.
function kilitli(id, is) {
  const kilit = path.join(kok(), 'kilit', id);
  fs.mkdirSync(path.dirname(kilit), { recursive: true, mode: 0o700 });
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(kilit); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(kilit).mtimeMs > 5000) { fs.rmdirSync(kilit); continue; } } catch {}
      if (i > 200) throw hataYap(503, 'görev kaydı meşgul');
      uyku(10);
    }
  }
  try { return is(); } finally { try { fs.rmdirSync(kilit); } catch {} }
}

// --- Yuva kaydı: hangi yuvalar bu makinede ---
let yuvaOnbellek = { zaman: 0, dizin: null, kume: new Set() };
function yuvalarYaz(adlar, simdi = Date.now()) {
  const liste = [...new Set((adlar || []).filter(a => typeof a === 'string' && a))].sort();
  const dosya = path.join(kok(), 'yuvalar.json');
  const var_ = jsonOku(dosya);
  if (var_ && JSON.stringify(var_.yuvalar) === JSON.stringify(liste)) return liste;
  atomikYaz(dosya, { yuvalar: liste, zaman: simdi });
  yuvaOnbellek = { zaman: 0, dizin: null, kume: new Set() };
  return liste;
}
function yuvalar() {
  const d = kok();
  if (yuvaOnbellek.dizin === d && Date.now() - yuvaOnbellek.zaman < YUVA_ONBELLEK_MS) return yuvaOnbellek.kume;
  const y = jsonOku(path.join(d, 'yuvalar.json'));
  yuvaOnbellek = { zaman: Date.now(), dizin: d, kume: new Set(Array.isArray(y?.yuvalar) ? y.yuvalar : []) };
  return yuvaOnbellek.kume;
}
const etkin = () => yuvalar().size > 1;
const yerelMi = (kimden, kime) => !!kimden && !!kime && yuvalar().has(kimden) && yuvalar().has(kime);
const yerelKimlik = id => KIMLIK.test(String(id || ''));

// --- Kayıtlar ---
const bos = v => (v == null || v === '' ? null : v);
function olustur(g, simdi = Date.now()) {
  const id = yerelKimlik(g.id) ? g.id : `y-${crypto.randomBytes(8).toString('hex')}`;
  const kayit = {
    id, kimden: String(g.kimden), kime: String(g.kime), baslik: String(g.baslik), metin: String(g.metin), proje: bos(g.proje),
    durum: 'bekliyor', rapor: null, olusma: simdi, guncel: simdi, kutuphane: bos(g.kutuphane), ekip_imza: bos(g.ekip_imza),
    model: bos(g.model), efor: bos(g.efor), gerekenler: bos(g.gerekenler), hesap: bos(g.hesap), makine: bos(g.makine),
    sabit: g.sabit ? 1 : 0, neden: bos(g.neden), ...(g.nedenler ? { nedenler: g.nedenler } : {}), kullanici: bos(g.kullanici),
    kaynak: ['havuz', 'rutin', 'devir'].includes(g.kaynak) ? g.kaynak : 'devir', oturum: null, rutin: null, yerel: 1,
    // ek_sayi/ek_bekle: ekli görev, gönderen ekleri yükleyip ekHazir diyene kadar alıcıda başlamaz (ekHazirMi)
    ...(Number(g.ekBekle) > 0 ? { ek_sayi: Number(g.ekBekle), ek_bekle: 1 } : {}),
    // ayna: sunucudaki telefon özetinin durumu (yerel-ayna.js): son yazılan durum, bekleyen yazma, yazması gereken yuva
    ayna: { durum: null, bekleyen: true, yazan: g.kimden },
  };
  atomikYaz(gYolu(id), kayit);
  return kayit;
}

const kayitOnbellek = new Map(); // id → { m: mtimeMs, kayit }
function getir(id) {
  if (!yerelKimlik(id)) return null;
  const dosya = gYolu(id);
  let m;
  try { m = fs.statSync(dosya).mtimeMs; } catch { kayitOnbellek.delete(id); return null; }
  const o = kayitOnbellek.get(id);
  if (o && o.m === m) return o.kayit;
  const kayit = jsonOku(dosya);
  if (!kayit) return null;
  kayitOnbellek.set(id, { m, kayit });
  return kayit;
}

function degistir(id, f) {
  return kilitli(id, () => {
    const eski = getir(id);
    if (!eski) throw hataYap(404, 'görev yok');
    const yeni = f({ ...eski, ayna: { ...eski.ayna } });
    if (yeni === eski) return eski;
    atomikYaz(gYolu(id), yeni);
    kayitOnbellek.delete(id);
    return yeni;
  });
}

// Sunucudaki gorevGuncelle kuralları: alıcı yürütür, gönderen yalnız iptal eder; 'basladi' yalnız bekleyen görevden
// (raporlu yeniden yazım hariç). Döner: { kayit, degisti }.
function guncelle(id, cihaz, durum, rapor, simdi = Date.now()) {
  if (!DURUMLAR.includes(durum)) throw hataYap(400, 'durum geçersiz');
  let degisti = false;
  const kayit = degistir(id, k => {
    const iptal = durum === 'iptal';
    if (cihaz !== TELEFON && (iptal ? cihaz !== k.kimden : cihaz !== k.kime)) throw hataYap(403, 'bu cihaz bu durumu veremez');
    const metin = rapor == null ? k.rapor : String(rapor).slice(0, 50000);
    if (durum === 'basladi' && !(k.durum === 'bekliyor' || (k.durum === 'basladi' && rapor != null))) throw hataYap(409, 'hata.gorev_baslamis');
    degisti = k.durum !== durum;
    return { ...k, durum, rapor: metin, guncel: simdi, ayna: { ...k.ayna, bekleyen: k.ayna.bekleyen || degisti, ...(degisti ? { yazan: cihaz === TELEFON ? k.ayna.yazan : cihaz } : {}), ...(degisti && durum === 'basladi' ? { nabiz: simdi } : {}) } };
  });
  return { kayit, degisti };
}

// Yürüten yuvanın nabzı: yerelde tutulur. Telefon özeti yalnız yeni oturum öğrenilince (izin bildirimleri işçiyi tanısın) ve en çok
// 9 dakikada bir yazılır (sunucu görevi 15 dakikada takılı sayar; D1 yazması az kalsın).
function nabiz(id, cihaz, ilerleme, oturum, simdi = Date.now()) {
  return degistir(id, k => {
    if (cihaz !== k.kime) throw hataYap(403, 'yalnız alıcı');
    if (k.durum !== 'basladi') return k;
    const yeniOturum = /^[\w-]{1,64}$/.test(String(oturum || '')) ? oturum : null;
    const yaz = (yeniOturum && yeniOturum !== k.oturum) || simdi - (k.ayna.nabiz || 0) >= NABIZ_OZET_MS;
    return { ...k, guncel: simdi, rapor: ilerleme == null ? k.rapor : String(ilerleme).slice(0, 500), oturum: yeniOturum || k.oturum,
      ...(yaz ? { ayna: { ...k.ayna, bekleyen: true, nabiz: simdi, yazan: cihaz } } : {}) };
  });
}

function modelYaz(id, cihaz, model) {
  return degistir(id, k => {
    if (cihaz !== k.kime) throw hataYap(403, 'yalnız alıcı');
    return k.durum === 'basladi' && k.model !== model ? { ...k, model } : k;
  });
}

// Ayna işareti: telefon özeti yazıldı (durum) ya da yazılamadı (bekleyen). Yazılan durum kaydın o anki durumundan eskiyse
// (özet uçuştayken durum ilerledi) bekleyen işareti kalır: yeni durum ayrıca yazılır. Yazma işareti her durumda kalkar.
function aynaIsaretle(id, durum, bekleyen, yazan) {
  return degistir(id, k => {
    const bek = bekleyen || k.durum !== durum;
    return k.ayna.durum === durum && k.ayna.bekleyen === bek && !k.ayna.yaziyor && !k.ayna.hata ? k
      : { ...k, ayna: { ...k.ayna, durum, bekleyen: bek, yaziyor: null, hata: null, ...(yazan ? { yazan } : {}) } };
  });
}

// Telefon özetini yazma işareti DOSYADA tutulur (servis ve MCP süreçleri aynı kaydı iki kez POST etmesin). Döner: bu süreç tuttu mu.
function aynaTut(id, simdi = Date.now()) {
  let tuttu = false;
  degistir(id, k => {
    if (k.ayna.yaziyor && simdi - k.ayna.yaziyor < YAZMA_KILIDI_MS) return k;
    tuttu = true;
    return { ...k, ayna: { ...k.ayna, yaziyor: simdi } };
  });
  return tuttu;
}
const aynaBirak = id => degistir(id, k => (k.ayna.yaziyor ? { ...k, ayna: { ...k.ayna, yaziyor: null } } : k));
// Sunucu özeti kalıcı reddetti (4xx): kayıt tekrar denenmez, yerelde kalır, temizlikte yaşına göre silinir.
const aynaHata = (id, mesaj) => degistir(id, k => ({ ...k, ayna: { ...k.ayna, yaziyor: null, bekleyen: false, hata: String(mesaj).slice(0, 200) } }));

// Telefondan gelen karar (sunucu özetinden): bitmemiş görev iptal ya da reddedildi olur, ayna zaten sunucuda.
function iptalUygula(id, durum = 'iptal', simdi = Date.now()) {
  const son = durum === 'reddedildi' ? 'reddedildi' : 'iptal';
  const k = getir(id);
  if (!k || BITMIS.has(k.durum)) return null;
  return degistir(id, x => (BITMIS.has(x.durum) ? x : { ...x, durum: son, guncel: simdi, ayna: { ...x.ayna, durum: son, bekleyen: false, yaziyor: null } }));
}

// Telefonun imzalı onayı (sunucu satırındaki ekip_imza ve imzanın bağlandığı olusma): yerel kayıt imzasızsa alır.
function imzaUygula(id, imza, olusma) {
  const k = getir(id);
  if (!k || k.ekip_imza || k.durum !== 'bekliyor' || !/^[0-9a-f]{64}$/.test(String(imza || ''))) return null;
  return degistir(id, x => (x.ekip_imza || x.durum !== 'bekliyor' ? x : { ...x, ekip_imza: imza, olusma: Number(olusma) || x.olusma }));
}

// Ekli görev: gönderen ekleri yükleyince ekHazir; alıcı da eklerin indiğini görene dek (en çok 2 dk) başlatmaz.
// Gönderen çökerse 10 dakika sonra görev eksiz de başlayabilir.
const ekHazir = id => degistir(id, k => (k.ek_bekle ? { ...k, ek_bekle: 0 } : k));
function ekHazirMi(k, indirilen, simdi = Date.now()) {
  if (!k?.ek_sayi || simdi - k.olusma > EK_BEKLE_MS) return true;
  return !k.ek_bekle && (indirilen >= k.ek_sayi || simdi - k.olusma > EK_INDIRME_MS);
}

function tumu() {
  let adlar = [];
  try { adlar = fs.readdirSync(path.join(kok(), 'g')); } catch { return []; }
  return adlar.filter(a => a.endsWith('.json')).map(a => getir(a.slice(0, -5))).filter(Boolean);
}

// Bu yuvanın görünür görevleri (sunucu /durum kuralı): alıcısı ya da göndereni bu yuva, ya da sahibi istenen kullanıcı. Eskiden yeniye.
function liste(cihaz, { since = 0, kullanici } = {}) {
  // Bitmemiş görevler since'e bakmadan gelir: saat farkı (sunucu ve yerel saat) yeni görevi kaçırmasın; aktif küme küçüktür.
  return tumu().filter(g => (g.guncel > since || !BITMIS.has(g.durum)) && (g.kime === cihaz || g.kimden === cihaz || (kullanici && g.kullanici === kullanici)))
    .sort((a, b) => a.guncel - b.guncel).slice(-200);
}
const aktifVarMi = cihaz => tumu().some(g => !BITMIS.has(g.durum) && (g.kime === cihaz || g.kimden === cihaz));
// Telefon özeti yazılamamış kayıtlar (yazan yuva kendi sunucu anahtarıyla yazar).
const aynaBekleyenler = cihaz => tumu().filter(g => g.ayna?.bekleyen && !g.ayna.hata && g.ayna.yazan === cihaz);

// --- Ekler: yerelden yerele kopya ---
function ekYaz(gorev, kayit) {
  if (!yerelKimlik(gorev)) return;
  kilitli(gorev, () => {
    const dosya = path.join(kok(), 'ek', `${gorev}.json`);
    atomikYaz(dosya, [...(jsonOku(dosya) || []), kayit]);
  });
}
const ekOku = gorev => (yerelKimlik(gorev) ? jsonOku(path.join(kok(), 'ek', `${gorev}.json`)) || [] : []);

// --- Sunucu önbelleği (sunucu kapalıyken yuva seçimi, otomatik başlatma ayarı) ---
let onbellekYazildi = 0;
function onbellekYaz(d, simdi = Date.now()) {
  if (simdi - onbellekYazildi < 60000) return;
  onbellekYazildi = simdi;
  const { gorevler, dosyalar, baskalari, paylar, ...geri } = d || {};
  try { atomikYaz(path.join(kok(), 'sunucu-onbellek.json'), { ...geri, _zaman: simdi }); } catch {}
}
const onbellekOku = () => jsonOku(path.join(kok(), 'sunucu-onbellek.json'));

// Bitmiş görevleri 7 gün, bitmemişleri 30 gün sonra siler (telefon özeti sunucuda kalır). Saatte bir çağrılır.
function temizle(simdi = Date.now()) {
  let silinen = 0;
  for (const g of tumu()) {
    if (simdi - g.guncel < (BITMIS.has(g.durum) ? BITMIS_OMUR_MS : ESKI_OMUR_MS) || (g.ayna?.bekleyen && !g.ayna.hata)) continue;
    try { fs.unlinkSync(gYolu(g.id)); fs.unlinkSync(path.join(kok(), 'ek', `${g.id}.json`)); } catch {}
    kayitOnbellek.delete(g.id); silinen++;
  }
  return silinen;
}

module.exports = { DURUMLAR, BITMIS, TELEFON, kok, yuvalarYaz, yuvalar, etkin, yerelMi, yerelKimlik, olustur, getir, guncelle, nabiz, modelYaz, aynaIsaretle, aynaTut, aynaBirak, aynaHata,
  iptalUygula, imzaUygula, ekHazir, ekHazirMi, liste, aktifVarMi, aynaBekleyenler, ekYaz, ekOku, onbellekYaz, onbellekOku, temizle };
