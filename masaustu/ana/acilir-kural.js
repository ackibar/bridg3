// Açılır bildirimin (ekranın sağ alt köşesindeki küçük pencere, ana/acilir.js) saf kuralları: ne zaman çıkar, ne
// yazar, istasyon şeridindeki ve uzak görevlerdeki değişimden hangi olaylar doğar. Electron'a bağlı değildir (test edilir).

// Olay türleri. onemli: "Yalnız önemli" düzeyinde de çıkar. Önemli kartlar kendiliğinden kapanmaz (kullanıcı unutmasın):
// × ile, karta tıklanınca, o sohbet / istasyon Bridg3'te açılınca ya da izin / soru cevaplanınca kapanır.
// ara: turun ortasındaki ara mesaj (yalnız "Hepsi" düzeyinde); ARA_SURE_MS sonra kendiliğinden kapanır.
// KESİN KURAL: Açılır bildirim yalnız 3 durumda çıkar:
// 1. Claude izin/onay istediğinde (izin, gorev-onay, soru)
// 2. Kullanıcının KENDİ açtığı ana oturum bittiğinde (bitti)
// 3. Bir şey bozulduğunda (hata, gorev-hata)
// Başka hiçbir şey açılır bildirim üretmez (iş bitti, görev geldi/bitti, ara mesaj, istasyon vb. YOK).
const TURLER = {
  bitti: { onemli: true },
  hata: { onemli: true, ariza: true },
  izin: { onemli: true },
  soru: { onemli: true },
  'gorev-onay': { onemli: true }, // işçi yuvasına gelen görevin Başlat / Reddet onayı (yerel/gorev-onay.js)
  'gorev-hata': { onemli: true, ariza: true },
};
const DUZEYLER = ['onemli', 'kapali'];
const VARSAYILAN_DUZEY = 'onemli';
const SURE_MS = 15000;
const CEVAP_KAPANIS_MS = 2000; // karttan cevaplanınca sonuç ("İzin verildi") bu kadar görünür
const AZAMI_GORUNUR = 3; // fazlası "+N"
const GENIS_AZAMI = 8; // "+N"e tıklanınca bekleyenlerin hepsi (en çok bu kadar) açılır

const duzeyCoz = d => (d === 'kapali' ? 'kapali' : VARSAYILAN_DUZEY);

// Kullanıcı bu olayın yerine zaten bakıyor mu: Bridg3 penceresi odakta ve o sohbet (anahtar) ya da istasyon görünür.
// gorunur: arayüzün bildirdiği görünür yerler ('s:<anahtar>' sohbet bölmesi, 'i:<ad>' istasyon ekranı).
function bakiyorMu({ anahtar, istasyon } = {}, { pencereOdakta = false, gorunur = [] } = {}) {
  if (!pencereOdakta) return false;
  const g = new Set(gorunur);
  return (!!anahtar && g.has(`s:${anahtar}`)) || (!!istasyon && g.has(`i:${istasyon}`));
}

// Açılır bildirim çıkmalı mı. olay: { tur, anahtar?, istasyon? }; durum: { duzey, pencereOdakta, gorunur }.
// Döner: null (çıkmaz) ya da { kalici: true, sure: null }.
// Ayarlar'daki "Dene" kuralı atlar (acilir.js zorla).
function acilirKarari(olay, durum = {}) {
  const tur = TURLER[olay?.tur];
  if (!tur) return null;
  const duzey = duzeyCoz(durum.duzey);
  // "Kapalı" düzeyi yalnız 3. maddeyi (arıza/hata) bırakır
  if (duzey === 'kapali' && !tur.ariza) return null;
  if (bakiyorMu(olay, durum)) return null;
  return { kalici: true, sure: null };
}

// Son cevabın ilk cümlesi: markdown işaretleri ve kod blokları atılır, boşluk tek, en çok azami karakter (iki satıra sığar).
function ilkCumle(metin, azami = 110) {
  let s = String(metin || '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/gm, '')
    .replace(/[*_`~|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const m = /^(.+?[.!?…])(\s|$)/.exec(s);
  if (m && m[1].length >= 12) s = m[1];
  if (s.length <= azami) return s;
  // Sözcüğün ortasından kesilmez (boşluk yoksa kesilir).
  const kes = s.slice(0, azami - 1), bosluk = kes.lastIndexOf(' ');
  return `${(bosluk > azami * 0.6 ? kes.slice(0, bosluk) : kes).replace(/[\s,;:–-]+$/, '')}…`;
}

// Karttan gelen cevabın denetimi (açılır pencere güvenilmez sayılır). kart: yığındaki kart ({ eylem, izinId });
// cevap: { karar: 'izin' | 'red' } ya da { secenek: <sıra> }; acikIzinler: sohbetin hâlâ bekleyen izin kimlikleri;
// sorular: motorun o izin için tuttuğu sorular (soru değilse / eskimişse null). Döner: { tur: 'izin', karar } |
// { tur: 'soru', cevaplar } | null (eskimiş kimlik, cevaplanmış kart, geçersiz cevap).
function cevapDogrula(kart, cevap, { acikIzinler = [], sorular = null } = {}) {
  if (!kart?.eylem || kart.sonuc || !kart.izinId || !acikIzinler.includes(kart.izinId) || !cevap || typeof cevap !== 'object') return null;
  if (kart.eylem.tur === 'izin') return ['izin', 'red'].includes(cevap.karar) ? { tur: 'izin', karar: cevap.karar } : null;
  if (kart.eylem.tur === 'secenek') {
    const q = Array.isArray(sorular) && sorular.length === 1 ? sorular[0] : null;
    const i = cevap.secenek;
    if (!q || q.multiSelect || !Number.isInteger(i) || i < 0 || i >= (q.options || []).length) return null;
    return { tur: 'soru', cevaplar: { [q.question]: String(q.options[i].label) } };
  }
  return null;
}

// Soru karttan cevaplanabilir mi: tek soru, tek seçim, 1-4 şık (çok sorulu / çok seçimli / yazı gereken Bridg3'te).
const basitSoru = sorular => Array.isArray(sorular) && sorular.length === 1 && !sorular[0]?.multiSelect
  && Array.isArray(sorular[0].options) && sorular[0].options.length >= 1 && sorular[0].options.length <= 4;

// --- İstasyon olayları: şerit verisinin iki ölçümü arasındaki değişim (ilk ölçüm yalnız tabandır, olay doğurmaz) ---

// Tezgâh (istasyon-tezgah.js ozetSerit): kargolanacak sipariş sayısı artınca. Döner: [{ istasyon, tur, kimlik, sayi, fark }].
function tezgahOlaylari(onceki, simdi) {
  if (!onceki || !simdi || onceki.hata || simdi.hata) return [];
  const a = Number(onceki.siparis?.kargoBekliyor) || 0, b = Number(simdi.siparis?.kargoBekliyor) || 0;
  return b > a ? [{ istasyon: 'tezgah', tur: 'kargo', kimlik: 'tezgah:kargo', sayi: b, fark: b - a }] : [];
}

// Yayın Merkezi (istasyon-ym.js olaySerit): yeni onay bekleyen gönderi ve bağlıyken yenilenmesi gereken hale düşen kanal.
// onay: [{ id, baslik, marka }]; markalar: [{ id, ad, kanallar: [{ id, ad, tur, durum }] }].
function ymOlaylari(onceki, simdi) {
  if (!onceki || !simdi || onceki.hata || simdi.hata) return [];
  const l = [];
  if (Array.isArray(onceki.onay) && Array.isArray(simdi.onay)) {
    const eski = new Set(onceki.onay.map(g => g.id));
    for (const g of simdi.onay) if (!eski.has(g.id)) l.push({ istasyon: 'yayin', tur: 'onay', kimlik: `yayin:onay:${g.id}`, baslik: g.baslik || '', marka: g.marka || '' });
  }
  const kanallar = m => (m || []).flatMap(x => (x.kanallar || []).map(k => ({ ...k, marka: x.ad })));
  const eskiDurum = new Map(kanallar(onceki.markalar).map(k => [k.id, k.durum]));
  for (const k of kanallar(simdi.markalar)) {
    const d = eskiDurum.get(k.id);
    if (k.durum === 'yenilenmeli' && d && d !== 'yenilenmeli') l.push({ istasyon: 'yayin', tur: 'kanal', kimlik: `yayin:kanal:${k.id}`, kanal: k.ad || k.tur, marka: k.marka || '' });
  }
  return l;
}

// --- Uzak görevler: kullanıcının başka yuvada (Mac-2, Windows…) biten işleri (veri.ozet gorevler) ---
// onceki: Map(id → durum) ya da null (ilk ölçüm: taban). yerel: bu makinedeki yuvaların adları (onların görevi sohbet
// olarak burada çalışır, sohbetin bitişinden bildirilir; iki kez çıkmasın). Döner: { durumlar, olaylar }.
const SONLU = ['bitti', 'hata', 'kapandi'];
// Kartın yeri: hesap ve makine ("Codex · Mac", "Ek hesap · Mac"); hesap bilinmiyorsa (adı yuva adıyla aynı) yalnız makine.
const yerAdi = g => (g.hesap && g.makine && g.hesap !== g.kime && g.hesap !== g.makine ? `${g.hesap} · ${g.makine}` : g.makine || g.hesap || g.kime || '');
function gorevGecisleri(onceki, gorevler, { yerel = [] } = {}) {
  const durumlar = new Map((gorevler || []).map(g => [g.id, g.durum]));
  if (!onceki) return { durumlar, olaylar: [] };
  const olaylar = [];
  for (const g of gorevler || []) {
    if (yerel.includes(g.kime) || g.gizli) continue; // gizli: başkasının işi (başlıksız)
    const d = onceki.get(g.id);
    if (!d || SONLU.includes(d) || !SONLU.includes(g.durum)) continue;
    // KESİN KURAL: görev bitti bildirimi YOK; yalnız hata/arıza (Madde 3) bildirim üretir
    if (g.durum !== 'bitti') {
      olaylar.push({ tur: 'gorev-hata', kimlik: `gorev:${g.id}`, id: g.id, baslik: g.baslik || '', yer: yerAdi(g) });
    }
  }
  return { durumlar, olaylar };
}

// --- Yığın: açık bildirimler. Yenisi altta (köşeye en yakın); aynı kimlikle gelen yerinde güncellenir (aynı sohbetin ara
// mesajından sonra "İş bitti" ikinci kart açmaz). En çok AZAMI_GORUNUR görünür; fazlası "+N" (eskiler). ---
// genis: "+N"e tıklandı, bekleyenler açık (en çok GENIS_AZAMI); kart sayısı azamiye inince kendiliğinden kapanır.
class Yigin {
  constructor(azami = AZAMI_GORUNUR) { this.azami = azami; this.ogeler = []; this.genis = false; }
  get sinir() { if (this.ogeler.length <= this.azami) this.genis = false; return this.genis ? GENIS_AZAMI : this.azami; }
  // Döner: true (yeni kart) | false (var olan güncellendi).
  ekle(b) {
    const i = this.ogeler.findIndex(x => x.kimlik === b.kimlik);
    if (i >= 0) { this.ogeler.splice(i, 1); this.ogeler.push(b); return false; }
    this.ogeler.push(b);
    return true;
  }
  kaldir(kimlik) { const n = this.ogeler.length; this.ogeler = this.ogeler.filter(x => x.kimlik !== kimlik); return n !== this.ogeler.length; }
  kaldirSuz(fn) { const s = this.ogeler.filter(fn).map(x => x.kimlik); s.forEach(k => this.kaldir(k)); return s; }
  bul(kimlik) { return this.ogeler.find(x => x.kimlik === kimlik) || null; }
  get gorunur() { return this.ogeler.slice(-this.sinir); }
  get fazla() { return Math.max(0, this.ogeler.length - this.sinir); }
}

module.exports = { TURLER, DUZEYLER, VARSAYILAN_DUZEY, SURE_MS, CEVAP_KAPANIS_MS, AZAMI_GORUNUR, GENIS_AZAMI, cevapDogrula, basitSoru, duzeyCoz, bakiyorMu, acilirKarari, ilkCumle, tezgahOlaylari, ymOlaylari, gorevGecisleri, Yigin };
