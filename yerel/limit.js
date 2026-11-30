// Claude hesabının kullanım sınırı ("You've hit your session limit · resets 5:10am (Europe/Istanbul)").
// Bir oturum sınıra takılınca hesap sıfırlanma saatine kadar "dolu" sayılır: durum <claude dizini>/kopru-dolu.json'a
// yazılır, eklentiler.js bunu kullanım özetiyle sunucuya bildirir (isciSec dolu işçiyi seçmez). Sınıra takılan görev
// reddedilmez; köprü dizinindeki ertelenen.json'a yazılıp "bekliyor"a döner, sıfırlanınca yeniden denenir (ajan.js).
// claude -p'nin stream-json çıktısındaki rate_limit_event de <claude dizini>/kopru-oran.json'a yazılır: hesabın
// güncel 5 saatlik doluluğunun en taze kaynağı (.claude.json'daki önbellek yalnız ara sıra yenilenir).

const fs = require('fs');
const os = require('os');
const path = require('path');

const claudeDizini = ayar => ayar.claude_dizin || path.join(os.homedir(), '.claude');
const DOLU_DOSYA = 'kopru-dolu.json', ORAN_DOSYA = 'kopru-oran.json', ERTELENEN_DOSYA = 'ertelenen.json';
const VARSAYILAN_BEKLEME_MS = 60 * 60000; // sıfırlanma saati okunamazsa

function jsonOku(dosya, varsayilan = null) {
  try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return varsayilan; }
}
function atomikYaz(dosya, veri) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  const gecici = `${dosya}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(veri), { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}

const AYLAR = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

// Zaman diliminin verilen andaki UTC farkı (ms). Dilim tanınmazsa null.
function dilimFarki(dilim, an) {
  let p;
  try {
    p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: dilim, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(an)).map(x => [x.type, Number(x.value)]));
  } catch { return null; }
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(an / 1000) * 1000;
}

// Dilimdeki duvar saatini (yıl, ay, gün, saat, dakika) UTC ms'ye çevirir; dilim yoksa makinenin yerel saati.
function duvarSaati(dilim, y, ay, g, s, dk) {
  if (!dilim) return new Date(y, ay, g, s, dk).getTime();
  const tahmin = Date.UTC(y, ay, g, s, dk);
  let an = tahmin - dilimFarki(dilim, tahmin);
  an = tahmin - dilimFarki(dilim, an); // yaz saati geçişinde ikinci düzeltme
  return an;
}

function dilimTarihi(dilim, an) {
  if (!dilim) { const d = new Date(an); return { y: d.getFullYear(), ay: d.getMonth(), g: d.getDate() }; }
  const d = new Date(an + dilimFarki(dilim, an));
  return { y: d.getUTCFullYear(), ay: d.getUTCMonth(), g: d.getUTCDate() };
}

// Hata metninden sıfırlanma anı (UTC ms). Biçimler:
//   "resets 5:10am (Europe/Istanbul)", "resets 5am", "resets 17:10 (UTC)", "resets Oct 21, 5pm (Europe/Istanbul)",
//   "resets Oct 21 at 5:10 PM", eski "Claude AI usage limit reached|1792289400". Okunamazsa null.
function sifirlanmaOku(metin, simdi = Date.now()) {
  const s = String(metin || '');
  const epoch = /limit reached\|(\d{10,13})/i.exec(s);
  if (epoch) return epoch[1].length === 10 ? Number(epoch[1]) * 1000 : Number(epoch[1]);
  const m = /resets?\s+(?:at\s+)?(?:(?:on\s+)?([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*(?:\(([^)]+)\))?/i.exec(s);
  if (!m) return null;
  let saat = Number(m[3]);
  const dk = Number(m[4] || 0), ogle = m[5]?.toLowerCase();
  if (saat > 23 || dk > 59 || (ogle && (saat < 1 || saat > 12))) return null;
  if (ogle === 'p' && saat < 12) saat += 12;
  if (ogle === 'a' && saat === 12) saat = 0;
  let dilim = m[6]?.trim() || null;
  if (dilim && dilimFarki(dilim, simdi) == null) dilim = null;
  const bugun = dilimTarihi(dilim, simdi);
  if (m[1]) {
    const ay = AYLAR[m[1].toLowerCase()];
    if (ay == null) return null;
    let an = duvarSaati(dilim, bugun.y, ay, Number(m[2]), saat, dk);
    if (an < simdi - 180 * 86400000) an = duvarSaati(dilim, bugun.y + 1, ay, Number(m[2]), saat, dk); // yıl dönümü
    return an;
  }
  let an = duvarSaati(dilim, bugun.y, bugun.ay, bugun.g, saat, dk);
  if (an <= simdi) an = duvarSaati(dilim, bugun.y, bugun.ay, bugun.g + 1, saat, dk);
  return an;
}

// Claude'un sonucu kullanım sınırına takıldığını mı söylüyor? Döner: { sifirlanma, metin } ya da null.
// sonuc: stream-json "result" olayı (is_error/api_error) ya da hata metni. Başarılı bir yanıtın içinde
// "session limit" geçmesi sınır sayılmaz; yalnız hata olan sonuç ya da hata metni bakılır.
const SINIR_DESENI = /(hit your (session|weekly|opus|sonnet|usage)[\w ]* limit|(session|weekly|5-hour|usage) limit reached|usage_limit_reached)/i;
function sinirMi(sonuc, simdi = Date.now()) {
  if (!sonuc) return null;
  const nesne = typeof sonuc === 'object';
  const metin = nesne ? String(sonuc.result || '') : String(sonuc);
  if (nesne && !sonuc.is_error) return null;
  if (!(SINIR_DESENI.test(metin) || (nesne && sonuc.api_error === 'usage_limit_reached'))) return null;
  return { sifirlanma: sifirlanmaOku(metin, simdi) || simdi + VARSAYILAN_BEKLEME_MS, metin: metin.slice(0, 300) };
}

// Hesap dolu mu? Döner: { sifirlanma, zaman, metin } (sıfırlanma geçmemişse) ya da null.
function doluOku(ayar, simdi = Date.now()) {
  const d = jsonOku(path.join(claudeDizini(ayar), DOLU_DOSYA));
  return d && d.sifirlanma > simdi ? d : null;
}
function doluYaz(ayar, sifirlanma, metin = '', simdi = Date.now()) {
  atomikYaz(path.join(claudeDizini(ayar), DOLU_DOSYA), { sifirlanma, zaman: simdi, metin: String(metin).slice(0, 300) });
}

// stream-json rate_limit_event'i: { status, resetsAt (sn), rateLimitType, utilization?, unifiedWindows: { five_hour: { utilization, resetsAt } } }.
// utilization HER ZAMAN kesirdir: Claude Code onu anthropic-ratelimit-unified-5h-utilization başlığından olduğu gibi
// alır (sınırlanmaz); sınırı aşan/ödemesiz uzatmadaki hesapta 1'den büyük olur (1.02 = %102). Eski "≤1 ise ×100"
// kestirimi 1.02'yi %1 sayıyordu: dolu hesap en boş görünüyordu (18 Eki, Ek hesap). kopru-limit.json'daki
// used_percentage ve .claude.json'daki utilization ise 0-100'dür (eklentiler.js).
// Döner: kaydedilen { zaman, durum, tur, sifirlanma, pencereler: { ad: { yuzde, sifirlanma, zaman } } }; "rejected" ise hesap dolu da yazılır.
const kesirYuzde = u => Math.round(u * 100);
function oranKaydet(ayar, bilgi, simdi = Date.now()) {
  if (!bilgi || typeof bilgi !== 'object') return null;
  const ms = v => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : null);
  const pencereler = {};
  for (const [ad, w] of Object.entries(bilgi.unifiedWindows || {})) {
    if (w && Number.isFinite(w.utilization)) pencereler[ad] = { yuzde: kesirYuzde(w.utilization), sifirlanma: ms(w.resetsAt) };
  }
  // unifiedWindows yoksa üst düzey utilization, rateLimitType penceresinin (yoksa 5 saatliğin) ölçümüdür.
  const tur = bilgi.rateLimitType === 'seven_day' ? 'seven_day' : bilgi.rateLimitType == null || bilgi.rateLimitType === 'five_hour' ? 'five_hour' : null;
  if (tur && !pencereler[tur] && Number.isFinite(bilgi.utilization)) pencereler[tur] = { yuzde: kesirYuzde(bilgi.utilization), sifirlanma: ms(bilgi.resetsAt) };
  for (const w of Object.values(pencereler)) w.zaman = simdi;
  // Olay her zaman iki pencereyi taşımaz (sınır olayında çoğu kez yalnız five_hour): önceki kayıttaki öbür pencere kendi
  // ölçüm zamanıyla korunur, yoksa haftalık ölçüm bir sonraki olaya kadar kaybolur (Ek hesap, 26 Eki). Sıfırlanması geçmiş
  // eski pencere taşınmaz.
  const onceki = jsonOku(path.join(claudeDizini(ayar), ORAN_DOSYA));
  for (const [ad, w] of Object.entries(onceki?.pencereler || {})) {
    if (pencereler[ad] || !w || !Number.isFinite(w.yuzde)) continue;
    const z = Number(w.zaman || onceki.zaman);
    if (!(z > 0) || (w.sifirlanma && w.sifirlanma <= simdi)) continue;
    pencereler[ad] = { yuzde: w.yuzde, sifirlanma: w.sifirlanma ?? null, zaman: z };
  }
  const kayit = { zaman: simdi, durum: bilgi.status || null, tur: bilgi.rateLimitType || null, sifirlanma: ms(bilgi.resetsAt), pencereler };
  try { atomikYaz(path.join(claudeDizini(ayar), ORAN_DOSYA), kayit); } catch {}
  // Aşım kredisiyle sürüyorsa (isUsingOverage) hesap dolu sayılmaz.
  if (bilgi.status === 'rejected' && !bilgi.isUsingOverage) {
    try { doluYaz(ayar, kayit.sifirlanma || simdi + VARSAYILAN_BEKLEME_MS, `rate_limit_event: ${bilgi.rateLimitType || 'rejected'}`, simdi); } catch {}
  }
  return kayit;
}
const oranOku = ayar => jsonOku(path.join(claudeDizini(ayar), ORAN_DOSYA));

// Sınır nedeniyle bekletilen görevler (köprü dizini): { id: { sifirlanma, zaman, oturum?, yarida? } }.
// yarida: görev başlamıştı (onaylanmıştı), sınıra takılıp "bekliyor"a döndü; yeniden denemede onay sorulmaz.
const ertelenenler = dizin => jsonOku(path.join(dizin, ERTELENEN_DOSYA), {});
function ertele(dizin, id, sifirlanma, ek = {}) {
  const e = ertelenenler(dizin);
  e[id] = { ...ek, sifirlanma, zaman: Date.now() };
  atomikYaz(path.join(dizin, ERTELENEN_DOSYA), e);
}
function erteleKaldir(dizin, id) {
  const e = ertelenenler(dizin);
  if (!(id in e)) return null;
  const k = e[id];
  delete e[id];
  atomikYaz(path.join(dizin, ERTELENEN_DOSYA), e);
  return k;
}

// Sınırda görev bekletilsin mi (ayar.limit_yeniden_dene: false ise eski davranış, görev reddedilir).
const yenidenDenensin = ayar => ayar.limit_yeniden_dene !== false;

// Görev oturumu sınıra takıldı (servis.js terminaldeBaslat): yeniden deneme açıksa görev ertelenir ve "bekliyor"a
// döner (sıfırlanınca ajan.js yeniden başlatır), kapalıysa reddedilir. istemci: { gorev(id), gorevGuncelle(id, durum, rapor) }.
// ek: sinirMi sonucu (+ oturum). Döner: 'bekliyor' | 'reddedildi' | null (görev artık "basladi" değil).
async function gorevSinirda(dizin, ayar, istemci, g, ek) {
  const guncel = await istemci.gorev(g.id).catch(() => null);
  if (guncel?.durum !== 'basladi') return null;
  if (!yenidenDenensin(ayar)) {
    await istemci.gorevGuncelle(g.id, 'reddedildi', `Çalıştırılamadı: ${ek.metin || ''}`);
    return 'reddedildi';
  }
  ertele(dizin, g.id, ek.sifirlanma, { yarida: true, oturum: ek.oturum || null });
  await istemci.gorevGuncelle(g.id, 'bekliyor', `Hesap oturum sınırında (${ek.metin || 'kullanım sınırı'}). ${saatMetni(ek.sifirlanma)} (İstanbul) sonra kendiliğinden yeniden denenecek.`);
  return 'bekliyor';
}

const saatMetni = an => new Date(an).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

module.exports = { sifirlanmaOku, sinirMi, doluOku, doluYaz, oranKaydet, oranOku, ertelenenler, ertele, erteleKaldir, yenidenDenensin, gorevSinirda, saatMetni, claudeDizini };
