'use strict';
// Telefona günlük özet (Mac'te yerel üretilir): son 24 saatte biten görevler, havuz, onay bekleyen dallar, kota ve vites.
// Teslim yeni sunucu ucu açmadan mevcut görev yolundan olur: köprü kendine "Günlük özet" görevi açar ve hemen
// başladı → bitti yapar; sunucu görev bitişini zaten telefona bildirir (push.js: başlık + raporun ilk 200 karakteri) ve
// telefondaki görev ekranı raporun tamamını gösterir. Bu yüzden raporun ilk iki satırı bildirim metnidir.
// Zamanlama: ayar.gunluk_ozet=false kapatır, ayar.gunluk_ozet_saat ("SS:DD", varsayılan 21:00, İstanbul saati).

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { oncekiZaman } = require('../mcp/rutin-ortak');
const vites = require('./vites');

const DILIM = 'Europe/Istanbul';
const BASLIK_ONEKI = 'Günlük özet';
const GUN_MS = 24 * 3600 * 1000;
const KACIRMA_MS = 3 * 3600 * 1000; // servis bu kadar süre kapalıysa o günün özeti atlanır
const YARIDA_MS = 2 * 3600 * 1000; // başladı ama bu kadar süredir kıpırdamayan görev "yarıda"
const AZAMI_SATIR = 12;

const kisalt = (m, n) => (String(m).length > n ? `${String(m).slice(0, n - 1)}…` : String(m));

// Özet görevleri kendi bildirimidir: listede sayılmaz.
const ozetGorevi = g => String(g.baslik || '').startsWith(BASLIK_ONEKI);

// Görev listesi (sunucu /durum gorevler) → son 24 saatin dökümü. Alıcı bu cihazlar olmayabilir (gönderen de olabilir): hepsi sayılır.
function gorevleriAyir(gorevler, simdi = Date.now()) {
  const l = (gorevler || []).filter(g => g && !ozetGorevi(g));
  const son = g => (g.guncel || 0) > simdi - GUN_MS;
  return {
    biten: l.filter(g => g.durum === 'bitti' && son(g)),
    reddedilen: l.filter(g => ['reddedildi', 'iptal'].includes(g.durum) && son(g)),
    yarida: l.filter(g => ['alindi', 'basladi', 'suruyor'].includes(g.durum) && (g.guncel || 0) < simdi - YARIDA_MS),
    calisan: l.filter(g => ['alindi', 'basladi', 'suruyor'].includes(g.durum) && (g.guncel || 0) >= simdi - YARIDA_MS),
  };
}

// Havuz (havuz.json): bekleyen iş sayısı.
const havuzBekleyen = kayitlar => (kayitlar || []).filter(k => k.durum === 'bekliyor').length;

// Onay bekleyenler: main'de olmayan commit'i bulunan worktree dalları. git: (argüman dizisi, cwd) → çıktı metni.
const gitCalistir = (arg, cwd) => execFileSync('git', arg, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });

function bekleyenDallar(depo, git = gitCalistir) {
  let cikti;
  try { cikti = git(['worktree', 'list', '--porcelain'], depo); } catch { return []; }
  const dallar = [];
  for (const blok of cikti.split(/\n\n+/)) {
    const m = /^branch refs\/heads\/(.+)$/m.exec(blok);
    if (!m || m[1] === 'main') continue;
    try {
      const n = Number(git(['rev-list', '--count', `main..${m[1]}`], depo).trim());
      if (n > 0) dallar.push({ dal: m[1], commit: n });
    } catch {}
  }
  return dallar.sort((a, b) => b.commit - a.commit || a.dal.localeCompare(b.dal));
}

// Hesap başına kota satırı: uzun pencere yüzdesi, vites ve hedef çizgisine göre önde/geride. Gemini gibi kapsamlı hesaplarda
// en kötü (en yüksek) kapsam gösterilir. Karar (vites.karar) ve ölçüm (kota-oku.oku) dışarıdan gelir.
function kotaSatirlari(olcumler, ayar = {}, simdi = Date.now()) {
  const kararlar = vites.karar(olcumler, ayar, simdi);
  return [...new Set(kararlar.map(k => k.hesap))].map(hesap => {
    const k = kararlar.filter(x => x.hesap === hesap).sort((a, b) => a.eszamanli - b.eszamanli)[0];
    const oz = (ayar.vites_hesaplar && ayar.vites_hesaplar[hesap]) || {};
    const hedefHam = oz.hedef ?? ayar.vites_hedef;
    const hedef = Number.isFinite(Number(hedefHam)) && hedefHam !== null && hedefHam !== undefined ? Math.min(100, Number(hedefHam)) : 92;
    const m = (olcumler || []).filter(x => x.hesap === hesap && !x.hata && Number.isFinite(Number(x.yuzde)) && (x.kapsam || '') === (k.kapsam || ''));
    const uzun = m.filter(x => ['hafta', 'ay'].includes(x.pencere)).sort((a, b) => (b.okunma || 0) - (a.okunma || 0))[0];
    const kisa = m.filter(x => x.pencere === '5s').sort((a, b) => (b.okunma || 0) - (a.okunma || 0))[0];
    let yon = null;
    if (uzun) {
      const { fark } = vites.sapma(uzun, hedef, simdi);
      yon = fark > 10 ? `hedefin %${Math.round(fark)} önünde` : fark < -10 ? `hedefin %${Math.round(-fark)} gerisinde` : 'hedef çizgisinde';
    }
    return { hesap, vites: k.vites, hafta: uzun ? Math.round(uzun.yuzde) : null, bes: kisa ? Math.round(kisa.yuzde) : null, yon, gerekce: k.gerekce };
  });
}

const gorevAdi = g => `${kisalt(g.baslik || '?', 40)} (${g.kime || '?'})`;

// Tek ekranlık metin (en çok AZAMI_SATIR satır). Döner: { baslik, metin }; metnin ilk iki satırı bildirimde görünür.
function ozetMetni({ gorevler = {}, havuz = 0, dallar = [], kota = [], simdi = Date.now() } = {}) {
  const { biten = [], reddedilen = [], yarida = [], calisan = [] } = gorevler;
  const tarih = new Date(simdi).toLocaleDateString('tr-TR', { timeZone: DILIM, day: 'numeric', month: 'long' });
  const s = [];
  s.push(`Son 24 saat: ${biten.length} görev bitti${reddedilen.length ? `, ${reddedilen.length} reddedildi/iptal` : ''}${yarida.length ? `, ${yarida.length} yarıda` : ''}.`);
  s.push(`Onay bekleyen ${dallar.length} dal, havuzda ${havuz} iş${calisan.length ? `, ${calisan.length} görev çalışıyor` : ''}.`);
  if (biten.length) s.push(`Biten: ${biten.slice(0, 3).map(gorevAdi).join('; ')}${biten.length > 3 ? ` +${biten.length - 3}` : ''}`);
  const sorunlu = [...reddedilen.map(g => `${gorevAdi(g)} ${g.durum === 'iptal' ? 'iptal' : 'red'}`), ...yarida.map(g => `${gorevAdi(g)} yarıda`)];
  if (sorunlu.length) s.push(`Sorunlu: ${sorunlu.slice(0, 3).join('; ')}${sorunlu.length > 3 ? ` +${sorunlu.length - 3}` : ''}`);
  if (dallar.length) s.push(`Onay: ${dallar.slice(0, 4).map(d => `${kisalt(d.dal, 28)} (${d.commit})`).join(', ')}${dallar.length > 4 ? ` +${dallar.length - 4}` : ''}`);
  const kotaMax = AZAMI_SATIR - s.length;
  for (const k of kota.slice(0, Math.max(0, kotaMax))) {
    const sayi = k.hafta != null ? `%${k.hafta} uzun` : k.bes != null ? `%${k.bes} 5s` : 'ölçüm yok';
    s.push(`${k.hesap}: ${sayi}${k.yon ? `, ${k.yon}` : ''} → ${k.vites}`);
  }
  if (kota.length > kotaMax && kotaMax > 0) s[s.length - 1] += ` (+${kota.length - kotaMax} hesap)`;
  return { baslik: `${BASLIK_ONEKI} · ${tarih}`, metin: s.slice(0, AZAMI_SATIR).join('\n') };
}

// Girdilerin hepsi enjekte edilebilir (test). Varsayılanlar gerçek kaynaklardır.
async function uret({ ayar = {}, dizin, depo, simdi = Date.now(), gorevler, havuz, dallar, olcumler } = {}) {
  const g = gorevler || [];
  const h = havuz || (dizin ? require('./havuz').listele(dizin) : []);
  const d = dallar || (depo ? bekleyenDallar(depo) : []);
  const o = olcumler || await require('./kota-oku').oku().catch(() => []);
  return ozetMetni({ gorevler: gorevleriAyir(g, simdi), havuz: havuzBekleyen(h), dallar: d, kota: kotaSatirlari(o, ayar, simdi), simdi });
}

// Zamanı geldi mi: ayar açıksa ve bugünkü saat (gunluk_ozet_saat) geçmiş, o tetikten sonra gönderilmemiş, çok geç kalınmamışsa.
// Döner: tetik anı (ms) ya da null.
function zamaniGeldi(ayar, sonTetik, simdi = Date.now()) {
  if (ayar?.gunluk_ozet === false) return null;
  const saat = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(ayar?.gunluk_ozet_saat || '')) ? ayar.gunluk_ozet_saat : '21:00';
  const tetik = oncekiZaman({ tur: 'gunluk', saat }, DILIM, simdi);
  if (tetik == null || tetik <= (sonTetik || 0) || simdi - tetik > KACIRMA_MS) return null;
  return tetik;
}

const durumDosyasi = dizin => path.join(dizin, 'gunluk-ozet.json');
function sonTetikOku(dizin) { try { return Number(JSON.parse(fs.readFileSync(durumDosyasi(dizin), 'utf8')).sonTetik) || 0; } catch { return 0; } }
function sonTetikYaz(dizin, sonTetik) { fs.writeFileSync(durumDosyasi(dizin), JSON.stringify({ sonTetik }) + '\n', { mode: 0o600 }); }

// Teslim: istemci (mcp/istemci.js Istemci) kendine görev açar ve kapatır. Sunucu 'basladi' geçişini yalnız bekleyen
// görevden verir; işçi önce davranırsa (409) özet gönderilmemiş sayılır ve hata fırlar (gerçek bir görev oturumu açılmasın diye
// metin "işlem gerekmez" diye başlar).
async function gonder(istemci, { baslik, metin }) {
  const g = await istemci.gorevGonder({ kime: istemci.cihaz, baslik, metin: `(Bilgi kaydı, işlem gerekmez.)\n${metin}` });
  await istemci.gorevGuncelle(g.id, 'basladi', null);
  await istemci.gorevGuncelle(g.id, 'bitti', metin);
  return g.id;
}

module.exports = { uret, ozetMetni, gorevleriAyir, havuzBekleyen, bekleyenDallar, kotaSatirlari, zamaniGeldi, sonTetikOku, sonTetikYaz, gonder, ozetGorevi, BASLIK_ONEKI };
