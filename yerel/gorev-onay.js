// Görev başlatma onayı: işçi yuvasına (Mac-GM, Mac-CX, Mac-OC, Claude işçileri) gelen ve kendiliğinden başlamayan görev
// "Başlat / Reddet" diye sorulur. Eskiden yalnız osascript / MessageBox penceresiydi; servis launchd altında çalıştığı için
// pencere çoğu zaman görünmüyor, cevapsız kalan görev düşüyordu. Şimdi aynı soru üç yerden birden sorulur, ilk cevap kazanır:
//   1. Bridg3 açılır bildirimi (sağ alt köşe): servis isteği <ana köprü dizini>/gorev-onay/<id>.json olarak bırakır,
//      Bridg3 (masaustu/ana/onay-izleyici.js) kartı gösterir, cevabı <id>.cevap dosyasına yazar. Bridg3 açıkken
//      izleyici işareti (.izleyici) tazelenir; işaret geçerliyse pencere açılmaz.
//   2. Telefon: sunucuya araç izni gibi (POST /izin, arac "GorevOnay") gider; bekleyen onaylar listesine ve anlık bildirime
//      düşer. Başlat imzalı onayla gelir (araç izniyle aynı kural: imza, özet ve kullanıcı denetlenir); Reddet imzasız da olur.
//   3. Yedek pencere (osascript / MessageBox): yalnız Bridg3 kapalıysa, görev başına bir kez.
// Cevap gelmezse görev düşmez: süre dolunca "cevapsız" döner ama istek dosyası ve telefondaki onay yerinde kalır, servis bir
// sonraki turda aynı isteğe yeniden bağlanır (yinelenen bildirim ya da yeni kayıt açılmaz). Görev başka yerden başlar / reddedilir /
// iptal olursa istek temizlenir. Cevaplanınca öbür yerler kapanır (dosya silinir → kart gider; telefon kaydı "vazgeçildi").
// Electron'a ve ağa bağımlı değildir: istemci, pencere ve zaman sahte verilerek test edilir (gorev-onay.test.js).

const fs = require('fs');
const path = require('path');
const imza = require('./imza');
const { maskele } = require('./maske');
const oturumSahibi = require('./oturum-sahibi');
const yerelKullanici = require('./yerel-kullanici');
const { pidYasiyor } = require('../mcp/masaustu-isaret');

const ARAC = 'GorevOnay'; // sunucu/src/makine.js GOREV_ONAY ile aynı
const KLASOR = 'gorev-onay';
const ISARET = '.izleyici';
const KIMLIK = /^\w[\w-]{0,63}$/;
const ISARET_TAZE_MS = 3 * 60 * 1000; // Bridg3 izleyicisi dakikada bir tazeler
const BAYAT_MS = 7 * 86400000; // bu kadar eski istek kuyruktan atılır (sunucu görevi de o zamana kadar düşer)
const ISTEK_SURESI_MS = 600 * 1000; // tek soruşta beklenen süre (eski pencerenin süresi)
const YOKLAMA_MS = 1500;
const GOREV_YOKLAMA_MS = 10000; // görevin hâlâ "bekliyor" olduğu bu aralıkla denetlenir
const TELEFON_YENIDEN_MS = 30000; // sunucuya ulaşılamadıysa telefon kaydı bu aralıkla yeniden denenir
const METIN_AZAMI = 300;
const KARARLAR = { basla: 'basla', reddet: 'reddet' };

const klasor = dizin => path.join(dizin, KLASOR);
const istekYolu = (dizin, id) => path.join(klasor(dizin), `${id}.json`);
const cevapYolu = (dizin, id) => path.join(klasor(dizin), `${id}.cevap`);

function atomikYaz(dosya, nesne) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  const gecici = `${dosya}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(nesne), { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}
const jsonOku = dosya => { try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return null; } };
const sil = dosya => { try { fs.unlinkSync(dosya); } catch {} };
const metin = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

// Görevden kuyruk kaydı: yalnız gösterilecek alanlar (metnin ilk ~300 karakteri).
function temizle(g, simdi = Date.now()) {
  if (!g || !KIMLIK.test(String(g.id))) return null;
  return { id: String(g.id), kimden: metin(String(g.kimden ?? ''), 60), kime: metin(String(g.kime ?? ''), 60), baslik: metin(String(g.baslik ?? ''), 200),
    metin: metin(String(g.metin ?? ''), METIN_AZAMI), kullanici: g.kullanici && KIMLIK.test(String(g.kullanici)) ? String(g.kullanici) : null, zaman: simdi, izin: null };
}

// Servis: isteği kuyruğa bırakır. Aynı görev için kayıt varsa onu döner (servis yeniden başlasa da telefon kaydı çoğalmaz).
function kuyrugaYaz(dizin, g, simdi = Date.now()) {
  const var_ = jsonOku(istekYolu(dizin, String(g?.id)));
  if (var_ && KIMLIK.test(String(var_.id))) return var_;
  const k = temizle(g, simdi);
  if (!k) throw new Error('geçersiz onay isteği');
  atomikYaz(istekYolu(dizin, k.id), k);
  return k;
}
function izinYaz(dizin, id, izin) {
  const k = jsonOku(istekYolu(dizin, id));
  if (k) atomikYaz(istekYolu(dizin, id), { ...k, izin });
}
const kaydiOku = (dizin, id) => (KIMLIK.test(String(id)) ? jsonOku(istekYolu(dizin, id)) : null);

// Bekleyen istekler (eskiden yeniye). Bayat ve bozuk dosyalar sayılmaz.
function bekleyenler(dizin, simdi = Date.now()) {
  let adlar = [];
  try { adlar = fs.readdirSync(klasor(dizin)); } catch { return []; }
  return adlar.filter(a => a.endsWith('.json')).map(a => jsonOku(path.join(klasor(dizin), a)))
    .filter(k => k && KIMLIK.test(String(k.id)) && simdi - (k.zaman || 0) < BAYAT_MS).sort((a, b) => a.zaman - b.zaman);
}
const bekleyenVarMi = (dizinler, id) => (Array.isArray(dizinler) ? dizinler : [dizinler]).some(d => !!kaydiOku(d, id));

// Bridg3: kartın cevabı. Yalnız bilinen istek ve karar; ilk cevap kazanır (var olan cevap ezilmez).
function cevapYaz(dizin, id, karar, simdi = Date.now()) {
  if (!KARARLAR[karar] || !kaydiOku(dizin, id) || fs.existsSync(cevapYolu(dizin, id))) return false;
  atomikYaz(cevapYolu(dizin, id), { karar, zaman: simdi });
  return true;
}
function cevapOku(dizin, id) {
  const c = jsonOku(cevapYolu(dizin, id));
  return c && KARARLAR[c.karar] ? c.karar : null;
}
function kaldir(dizin, id) { sil(istekYolu(dizin, id)); sil(cevapYolu(dizin, id)); }

// Bayat ve sahipsiz dosyaları süpürür (isteği olmayan .cevap, eski istek).
function temizlik(dizin, simdi = Date.now()) {
  let adlar = [];
  try { adlar = fs.readdirSync(klasor(dizin)); } catch { return; }
  for (const a of adlar) {
    const dosya = path.join(klasor(dizin), a);
    if (a.endsWith('.json')) { const k = jsonOku(dosya); if (!k || simdi - (k.zaman || 0) >= BAYAT_MS) sil(dosya); }
    else if (a.endsWith('.cevap') && !fs.existsSync(path.join(klasor(dizin), `${a.slice(0, -6)}.json`))) sil(dosya);
    else if (a.endsWith('.tmp')) { try { if (simdi - fs.statSync(dosya).mtimeMs > 60000) sil(dosya); } catch {} }
  }
}

// Bridg3 izleyici işareti: pid ve zaman; geçerli: süreç yaşıyor ve işaret taze.
function isaretYaz(dizin, { pid = process.pid, simdi = Date.now() } = {}) { atomikYaz(path.join(klasor(dizin), ISARET), { pid, zaman: simdi }); }
function isaretSil(dizin, pid = process.pid) {
  const i = jsonOku(path.join(klasor(dizin), ISARET));
  if (i && i.pid !== pid) return false;
  sil(path.join(klasor(dizin), ISARET));
  return true;
}
function izleyiciAcikMi(dizin, { simdi = Date.now(), yasiyor = pidYasiyor } = {}) {
  const i = jsonOku(path.join(klasor(dizin), ISARET));
  return !!i && typeof i.zaman === 'number' && simdi - i.zaman <= ISARET_TAZE_MS && !!yasiyor(i.pid);
}

// Telefonda ve kartta görünen özet: "başlık\nkimden → kime\n\nmetin". Telefonun onayı bu metnin özetine bağlanır
// (gizli değerler önce maskelenir, sunucuya giden de bu metindir).
function ozetle(k) { return String(maskele(`${k.baslik}\n${k.kimden} → ${k.kime}\n\n${k.metin}`)).trim(); }

// Telefon kararı (sunucudaki izin kaydı) → 'basla' | 'reddet' | null (bekliyor / yok sayıldı) | 'gecersiz' (imzasız ya da uyuşmayan başlat).
// Kanca.js izinIste ile aynı kural: başlat yalnız imzalı, bu isteğe, bu karara ve görülen metne bağlı, yetkili kullanıcıdan gelir.
// sahip: görevin sahibi (yoksa yuvanın yerel kullanıcısı); imzalı niyetin kullanıcısı o ya da yönetici olmalı.
function telefonKarari(dizin, izinId, i, ozetOzeti, sahip, dogrula = imza.dogrula) {
  if (!i) return null;
  if (i.durum === 'red') return 'reddet';
  if (i.durum !== 'izin' && i.durum !== 'hep') return null;
  let n = null;
  if (i.niyet) {
    try {
      n = dogrula(dizin, i.niyet, i.imza, { turler: ['izin'], yas: 3600 * 1000 });
      if (n.izin !== izinId || n.karar !== i.durum || n.ozet !== ozetOzeti
        || !oturumSahibi.izinli(n.kullanici, sahip)) n = null;
    } catch { n = null; }
  }
  return n ? 'basla' : 'gecersiz';
}

const uyku = ms => new Promise(r => setTimeout(r, ms));

// Servisin tek çağrısı: görevi sorar, ilk cevabı döner.
// o: { dizin (isteğin bırakıldığı ana köprü dizini), imzaDizini (güvenilen telefonlar; varsayılan dizin), istemci (json(yontem, yol, govde)),
//      g (görev), pencere(g) → { sonuc: Promise<'basla'|'reddet'|''>, iptal() } (yedek pencere), gorevDurumu() → Promise<string|null>,
//      sureMs, yoklamaMs, simdi, uyu, gunluk, dogrula, bildirilen: Set (bu süreçte penceresi açılmış görevler) }
// Döner: 'basla' | 'reddet' | '' (süre doldu; istek ve telefon kaydı yerinde) | 'artik' (görev artık bekliyor değil; temizlendi).
async function sor(o) {
  const { dizin, istemci, g, pencere, gorevDurumu, sureMs = ISTEK_SURESI_MS, yoklamaMs = YOKLAMA_MS, simdi = Date.now, uyu = uyku,
    gunluk = () => {}, dogrula = imza.dogrula, bildirilen = new Set() } = o;
  const imzaDizini = o.imzaDizini || dizin;
  const k = kuyrugaYaz(dizin, g, simdi());
  const sahip = k.kullanici || yerelKullanici.makineYereli(imzaDizini).kullanici;
  const ozet = ozetle(k);
  const ozetOzeti = imza.ozetHex(ozet);
  let izin = k.izin || null, telefonDenemesi = 0, sonGorevYoklamasi = simdi(), pen = null, sonuc = null, kaynak = null;
  const son = simdi() + sureMs;

  const izinAc = async () => {
    telefonDenemesi = simdi();
    try {
      ({ id: izin } = await istemci.json('POST', '/izin', { oturum: `gorev-${k.id}`, arac: ARAC, gonderen: k.kimden, ozet }));
      izinYaz(dizin, k.id, izin);
    } catch (e) { izin = null; gunluk('görev onayı telefona gidemedi', k.id, e.message); }
  };
  const izinDurumu = async () => {
    try { return await istemci.json('GET', `/izin/${izin}`); } catch (e) { return /^404\b/.test(e.message) ? { durum: 'yok' } : null; }
  };
  const vazgec = () => (izin ? istemci.json('POST', `/izin/${izin}/vazgec`, {}).catch(() => {}) : Promise.resolve());
  const bitir = async kimden => {
    pen?.iptal?.();
    if (kimden !== 'telefon') await vazgec(); // telefondaki bildirim ve bekleyen kaydı kapanır
    kaldir(dizin, k.id);
  };

  // Mevcut telefon kaydı sunucuda hâlâ bekliyorsa yeniden bağlanılır; düşmüşse (iki saat sonra sunucu "gecti" yapar) yenisi açılır.
  if (izin) {
    const i = await izinDurumu();
    if (i && !['bekliyor', 'izin', 'hep', 'red'].includes(i.durum)) izin = null;
  }
  if (!izin) await izinAc();

  try {
    for (;;) {
      // 1. Bridg3 kartından gelen cevap.
      const yerel = cevapOku(dizin, k.id);
      if (yerel) { sonuc = yerel; kaynak = 'bridg3'; break; }
      // 2. Yedek pencere (Bridg3 kapalıysa, görev başına bir kez).
      if (!pen && pencere && !bildirilen.has(k.id) && !izleyiciAcikMi(dizin, { simdi: simdi() })) {
        bildirilen.add(k.id);
        pen = pencere(g);
        pen.sonuc.then(c => { if (KARARLAR[c]) { sonuc = c; kaynak = 'pencere'; } }).catch(() => {});
      }
      if (sonuc) break;
      // 3. Telefon.
      if (izin) {
        const i = await izinDurumu();
        const c = i ? telefonKarari(imzaDizini, izin, i, ozetOzeti, sahip, dogrula) : null;
        if (c === 'basla' || c === 'reddet') { sonuc = c; kaynak = 'telefon'; break; }
        if (c === 'gecersiz') {
          gunluk('görev onayı: telefonun imzasız ya da uyuşmayan başlat kararı yok sayıldı', k.id);
          await vazgec(); izin = null; telefonDenemesi = simdi() + 10 * 60000; // telefon kaydı 10 dk sonra yenilenir
        }
        else if (i && i.durum === 'yok') izin = null;
        else if (i && !['bekliyor'].includes(i.durum)) izin = null; // "gecti": yeniden açılır
      } else if (simdi() - telefonDenemesi >= TELEFON_YENIDEN_MS) await izinAc();
      // Görev başka yerden (telefon görev ekranı, öbür istemci) başladı / iptal oldu mu.
      if (gorevDurumu && simdi() - sonGorevYoklamasi >= GOREV_YOKLAMA_MS) {
        sonGorevYoklamasi = simdi();
        const d = await gorevDurumu().catch(() => null);
        if (d && d !== 'bekliyor') { await bitir('artik'); return 'artik'; }
      }
      if (simdi() >= son) { pen?.iptal?.(); return ''; } // istek ve telefon kaydı yerinde kalır
      await uyu(Math.min(yoklamaMs, Math.max(1, son - simdi())));
    }
  } catch (e) { pen?.iptal?.(); throw e; }
  await bitir(kaynak);
  return sonuc;
}

module.exports = { ARAC, KLASOR, ISTEK_SURESI_MS, YOKLAMA_MS, klasor, temizle, kuyrugaYaz, izinYaz, kaydiOku, bekleyenler, bekleyenVarMi,
  cevapYaz, cevapOku, kaldir, temizlik, isaretYaz, isaretSil, izleyiciAcikMi, ozetle, telefonKarari, sor };
