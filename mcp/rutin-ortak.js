// Sunucu (sunucu/src/rutin.js, esbuild ile paketlenir) ile eklenti ve servisin ortak kullandığı saf
// işlevler: rutinin zaman hesabı ve rutin kaydının biçimi (işçi seçimi: isci-sec.js). Bağımlılıksız;
// Node'da ve Workers'ta aynı sonucu verir (saat dilimi Intl ile).
//
// Rutin kaydı (rutinTemizle çıktısı):
//   { id: 16 hex, ad, metin, zaman, saat_dilimi, kime: 'otomatik' | cihaz adı, model | null, efor | null,
//     kutuphane: [kimlik], bildir, onay_iste, acik }
//   zaman: { tur: 'gunluk' | 'haftaici' | 'saatlik', saat: 'SS:DD' }
//        | { tur: 'haftalik', saat, gun: 1 (Pzt) … 7 (Paz) } | { tur: 'aylik', saat, gun: 1 … 31 }
//   saatlik: her saat, saatin dakikasında (SS yok sayılır). aylik: ay kısaysa ayın son günü.
// İmzalanan alanlar rutinAlanlari(kayıt): null yerine '' konur ki iki tarafın kanonik JSON'u aynı olsun.
//   makine: { tur: 'ekip', mac: HMAC(ekip, 'rutin', alanlar) } (mcp/ekip.js)
//   telefon: imzalı niyet { tur: 'rutin', islem: 'yaz', rutin: id, ozet: sha256hex(kanonik(alanlar)) }

const { MODELLER, EFORLAR } = require('./isci-sec');

const ZAMAN_TURLERI = ['gunluk', 'haftaici', 'haftalik', 'aylik', 'saatlik'];
const VARSAYILAN_DILIM = 'Europe/Istanbul';

const cihazAdi = ad => {
  const s = String(ad || '').trim();
  return /^[\p{L}\p{N} _.-]{1,32}$/u.test(s) && /[\p{L}\p{N}]/u.test(s) ? s : null;
};

const bicimler = new Map();
function bicim(dilim) {
  let b = bicimler.get(dilim);
  if (!b) {
    b = new Intl.DateTimeFormat('en-US', { timeZone: dilim, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    bicimler.set(dilim, b);
  }
  return b;
}

function saatDilimiGecerli(dilim) {
  if (typeof dilim !== 'string' || !dilim || dilim.length > 64) return false;
  try { bicim(dilim); return true; } catch { return false; }
}

// t anının o saat dilimindeki takvim parçaları.
function yerel(t, dilim) {
  const p = Object.fromEntries(bicim(dilim).formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, dk: p.minute, sn: p.second };
}

// Saat dilimi farkı (yerel − UTC, ms) t anında.
function fark(t, dilim) {
  const p = yerel(t, dilim);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.dk, p.sn) - Math.floor(t / 1000) * 1000;
}

// Yerel takvim zamanı → UTC anı. Yaz saatine geçişte olmayan saat ileri kayar, iki kez yaşanan saat ilkini alır.
// Adaylar 12 saat önceki ve sonraki farkla bulunur (geçiş anının iki yanı).
function yereldenUtc(y, m, d, h, dk, dilim) {
  const tahmin = Date.UTC(y, m - 1, d, h, dk);
  const adaylar = [tahmin - fark(tahmin - 12 * 3600 * 1000, dilim), tahmin - fark(tahmin + 12 * 3600 * 1000, dilim)];
  const tutan = adaylar.filter(t => { const p = yerel(t, dilim); return p.y === y && p.m === m && p.d === d && p.h === h && p.dk === dk; });
  return tutan.length ? Math.min(...tutan) : Math.max(...adaylar);
}

const aydakiGun = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// Yerel takvim gününün (y, m, d) çalışma anları, artan sırada.
function gununAnlari(z, dilim, y, m, d) {
  const hg = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
  const uyar = z.tur === 'haftaici' ? hg <= 5 : z.tur === 'haftalik' ? hg === z.gun
    : z.tur === 'aylik' ? d === Math.min(z.gun, aydakiGun(y, m)) : true;
  if (!uyar) return [];
  const [sa, dk] = z.saat.split(':').map(Number);
  const saatler = z.tur === 'saatlik' ? [...Array(24).keys()] : [sa];
  return [...new Set(saatler.map(h => yereldenUtc(y, m, d, h, dk, dilim)))].sort((a, b) => a - b);
}

// sonra'dan (ms) kesin sonraki ilk çalışma anı.
function sonrakiZaman(z, dilim, sonra) {
  const p = yerel(sonra, dilim);
  for (let i = -1; i <= 400; i++) {
    const g = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    for (const t of gununAnlari(z, dilim, g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate())) if (t > sonra) return t;
  }
  return null;
}

// simdi'ye kadarki (dahil) son çalışma anı. Kaçırılan tetikler biriktirilmez: yalnız bu çalışır.
function oncekiZaman(z, dilim, simdi) {
  const p = yerel(simdi, dilim);
  for (let i = 1; i >= -400; i--) {
    const g = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    for (const t of gununAnlari(z, dilim, g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate()).reverse()) if (t <= simdi) return t;
  }
  return null;
}

// t rutinin takvimindeki bir an mı (sunucu takvim dışı tetik uyduramasın; işçi denetler).
const tetikMi = (z, dilim, t) => Number.isSafeInteger(t) && sonrakiZaman(z, dilim, t - 1) === t;

// Doğrulama hatası: Türkçe metin (message; makine ve MCP okur) ve kodu (kod: sözlükte hata.rutin_*, d değişkenleri).
// Sunucu telefona kodla döndürür (src/rutin.js), telefon kendi dilinde gösterir. Metin sözlüktekiyle aynı (dil.test.mjs).
const RutinHatasi = (kod, metin, d) => Object.assign(new Error(metin), { kod: `hata.rutin_${kod}`, ...(d ? { d } : {}) });

// Kural E3: abonelikli CLI işçisinde (Claude, Codex, Gemini) rutin en sık 30 dakikada bir çalışır. Zaman türlerinin en
// sığı saatlik olduğundan bugün hep sağlanır; yeni (daha sık) bir tür eklenirse doğrulama onu burada (MCP rutin_yaz,
// sunucu src/rutin.js, ekip) reddeder. Servis tarafı da aynı aralığı uygular (yerel/kural-e.js kapi).
const ENKISA_ARALIK_DK = 30;
const ARALIK_DK = Object.freeze({ saatlik: 60, gunluk: 1440, haftaici: 1440, haftalik: 10080, aylik: 40320 });
const aralikDk = z => ARALIK_DK[z?.tur] ?? null;

function zamanTemizle(z) {
  if (typeof z === 'string') { try { z = JSON.parse(z); } catch { z = null; } }
  if (!z || typeof z !== 'object' || !ZAMAN_TURLERI.includes(z.tur)) throw RutinHatasi('zaman_tur', `zaman.tur şunlardan biri olmalı: ${ZAMAN_TURLERI.join(', ')}`, { liste: ZAMAN_TURLERI.join(', ') });
  if (!(aralikDk(z) >= ENKISA_ARALIK_DK)) throw RutinHatasi('zaman_aralik', 'rutin en sık 30 dakikada bir çalışabilir');
  const saat = String(z.saat ?? '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(saat)) throw RutinHatasi('zaman_saat', 'zaman.saat SS:DD biçiminde olmalı');
  const s = { tur: z.tur, saat };
  if (z.tur === 'haftalik' || z.tur === 'aylik') {
    const gun = Number(z.gun), azami = z.tur === 'haftalik' ? 7 : 31;
    if (!Number.isInteger(gun) || gun < 1 || gun > azami) throw (z.tur === 'haftalik' ? RutinHatasi('zaman_gun_hafta', 'zaman.gun 1 (Pazartesi) … 7 (Pazar) olmalı') : RutinHatasi('zaman_gun_ay', 'zaman.gun 1 … 31 olmalı'));
    s.gun = gun;
  }
  return s;
}

const bayrak = (v, varsayilan) => (v === undefined || v === null ? varsayilan : v === true || v === 1 || v === '1' || v === 'true');
const liste = v => { if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } } return Array.isArray(v) ? v : []; };

// API gövdesini ya da veritabanı satırını rutin kaydına çevirir; geçersizse hata fırlatır.
// Geçerli kayıtta tekrar uygulanınca aynısını verir (imzalayan ve saklayan aynı biçimi görür).
function rutinTemizle(g) {
  const id = String(g.id || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw RutinHatasi('id', 'id 16 haneli onaltılık olmalı');
  const ad = String(g.ad || '').trim(), metin = String(g.metin || '').trim();
  if (!ad || ad.length > 80) throw RutinHatasi('ad', 'ad gerekli (en çok 80 karakter)');
  if (!metin || metin.length > 50000) throw RutinHatasi('metin', 'metin gerekli (en çok 50.000 karakter)');
  const saat_dilimi = g.saat_dilimi || VARSAYILAN_DILIM;
  if (!saatDilimiGecerli(saat_dilimi)) throw RutinHatasi('saat_dilimi', 'saat dilimi geçersiz');
  const kime = g.kime === 'otomatik' || !g.kime ? 'otomatik' : cihazAdi(g.kime);
  if (!kime) throw RutinHatasi('kime', 'kime "otomatik" ya da cihaz adı olmalı');
  if (g.model && !MODELLER.includes(g.model)) throw RutinHatasi('model', `model şunlardan biri olmalı: ${MODELLER.join(', ')}`, { liste: MODELLER.join(', ') });
  if (g.efor && !EFORLAR.includes(g.efor)) throw RutinHatasi('efor', `efor şunlardan biri olmalı: ${EFORLAR.join(', ')}`, { liste: EFORLAR.join(', ') });
  return {
    id, ad, metin, zaman: zamanTemizle(g.zaman), saat_dilimi, kime, model: g.model || null, efor: g.efor || null,
    kutuphane: [...new Set(liste(g.kutuphane).map(String).filter(x => /^[0-9a-f]{16}$/.test(x)))].slice(0, 10),
    bildir: bayrak(g.bildir, true), onay_iste: bayrak(g.onay_iste, false), acik: bayrak(g.acik, true),
  };
}

// Okunur zaman: "Her gün 09:00", "Hafta içi 09:00", "Pazartesi 10:00", "Her ayın 1'i 09:00", "Saatte bir (:15)".
const GUNLER = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
// Türkçe ek son rakamın okunuşuna uyar: 1'i, 2'si, 3'ü, 6'sı, 9'u, 10'u, 20'si, 30'u.
const EK = { 0: 'u', 1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u' };
const ayinGunu = g => `${g}'${g === 20 ? 'si' : EK[g % 10]}`;
function zamanMetni(z) {
  if (!z) return '';
  if (z.tur === 'saatlik') return `Saatte bir (:${z.saat.slice(3)})`;
  const on = { gunluk: 'Her gün', haftaici: 'Hafta içi', haftalik: GUNLER[z.gun - 1], aylik: `Her ayın ${ayinGunu(z.gun)}` }[z.tur];
  return `${on} ${z.saat}`;
}

const rutinAlanlari = r => ({
  id: r.id, ad: r.ad, metin: r.metin, zaman: r.zaman, saat_dilimi: r.saat_dilimi, kime: r.kime,
  model: r.model || '', efor: r.efor || '', kutuphane: r.kutuphane || [], bildir: !!r.bildir, onay_iste: !!r.onay_iste, acik: !!r.acik,
});

module.exports = {
  ZAMAN_TURLERI, VARSAYILAN_DILIM, GUNLER, zamanMetni, ENKISA_ARALIK_DK, aralikDk,
  saatDilimiGecerli, sonrakiZaman, oncekiZaman, tetikMi, zamanTemizle, rutinTemizle, rutinAlanlari, yerel,
};
