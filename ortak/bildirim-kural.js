// Ortak bildirim kuralları (sunucu, telefon, masaüstü, servis aynı kuralı kullanır).
// KESİN KURAL (değişmez):
// Bildirim (telefon, saat, Mac, Windows masaüstü) YALNIZ şu üç durumda gelir:
//   1. Claude izin/onay istediğinde (izin, gorev-onay, soru).
//   2. Kullanıcının KENDİ açtığı ana oturum bittiğinde ya da kullanıcıya soru sorduğunda.
//   3. Bir şey bozulduğunda (servis düştü, kota bitti, hata/arıza, acil durdurma/güvenlik).
// Başka HİÇBİR şey bildirim üretmez: işçi/havuz/Gemini/OpenCode/rutin/devir işi bitti, görev başladı/bitti,
// dosya geldi, görev geldi, oturum açıldı/kapandı, ara mesaj, önbellek uyarısı, bekçi, özet, kopyalandı vb.

export const SEVIYELER = ['onemli', 'kapali'];
// Eski kayıtlarda 'hepsi' varsa 'onemli' sayılır (kuralı delmez):
export const seviyeAl = s => (s === 'kapali' ? 'kapali' : 'onemli');

// Madde 3: Bir şey bozulduğunda (güvenlik, hata/arıza, acil durdurma, servis, kota)
export const MADDE_3_HER_ZAMAN = new Set(['guvenlik', 'kapat', 'test']);
export const MADDE_3_ARIZA = new Set(['guvenlik', 'hata', 'komut', 'gorev-hata', 'servis', 'kota']);

// Madde 1: Claude izin/onay istediğinde
export const MADDE_1_ONAY = new Set(['izin', 'gorev-onay', 'soru']);

// Madde 2: Kullanıcının KENDİ açtığı ana oturum bittiğinde ya da kullanıcıya soru sorduğunda
export const MADDE_2_OTURUM = new Set(['bitti', 'yanit']);

// Yasaklı türler: uygulama içi listede/rozette görünebilir ama ASLA bildirim (sesli/sessiz) üretmez
export const YASAKLI_TURLER = new Set([
  'yazi', 'ara', 'bekci', 'ozet', 'onbellek', 'limit',
  'basladi', 'kapandi', 'gorev', 'dosya', 'oturum', 'yeni',
  'surdur', 'istasyon', 'pano', 'kopyalandi'
]);

// Görev, işçi, havuz, rutin, devir oturumları kullanıcının ana oturumu değildir
export const ISCI_OTURUM_KAYNAKLARI = new Set(['gorev', 'isci', 'havuz', 'rutin', 'gemini', 'opencode']);

// Turun başındaki ileti kullanıcıdan değil: sistem/ajan iletisi, alt ajan bildirimi, loop, monitor
export const SISTEM_ISTEM = /^\s*(<|\[SYSTEM NOTIFICATION|Another Claude session|\[Cross-session|This session is being continued|Stop hook feedback|\[Cihaz Köprüsü\]|Bu oturum için kısa bir dev|\bDEVİR\b|ScheduleWakeup|LoopWakeup|\bloop wakeup\b|\[Monitor|\bTask\s+(?:id\b|[a-z0-9_\-]+\s+(?:completed|failed|finished))|\bTask\s+(?:completed|failed|finished))/i;

// İşçi istemleri (masaustu/ana/kullanici-oturum.js ISCI_METNI ile aynı)
export const ISCI_METNI = /Bu bir git worktree'si|ÇALIŞMA KLASÖRÜ|WORKING FOLDER \(READY\)|Bridg3 \/ Cihaz Köprüsü görevi|Kimse ekranı izlemiyor/i;

// Ek sistem göstergeleri (alt ajan bitişi, monitor, döngü uyandırması)
export function sistemMetniMi(m) {
  const s = String(m ?? '').trim();
  if (!s) return true;
  if (SISTEM_ISTEM.test(s) || ISCI_METNI.test(s)) return true;
  // XML benzeri etiket başlangıcı (<task-notification>, <agent-message>, <system-reminder> vb.)
  if (/^<[a-z0-9_\-:]+/i.test(s)) return true;
  // Özel sistem kalıpları
  if (/\[(?:SYSTEM\s+NOTIFICATION|Monitor|ScheduleWakeup|Cross-session)/i.test(s)) return true;
  if (/^(?:ScheduleWakeup|LoopWakeup|Monitor:)/i.test(s)) return true;
  return false;
}

export function kullaniciIstemiMi(metin) {
  const m = String(metin ?? '').trim();
  return !!m && !sistemMetniMi(m);
}

// tetikler: bu oturumun son 'bitti'sinden sonraki 'istem' ve 'telefon' olayları ({ tur, metin })
export function kullaniciTuruMu(tetikler) {
  if (!Array.isArray(tetikler) || tetikler.length === 0) return false;
  return tetikler.some(t => t?.tur === 'telefon' || (t?.tur === 'istem' && kullaniciIstemiMi(t?.metin)));
}

// Tur sonu ('bitti', 'yanit') telefona yalnız kullanıcının turundan gider
export const TUR_OLAYLARI = new Set(['bitti', 'yanit']);

// 'yuksek' (sesli), 'dusuk' (sessiz) ya da 'gereksiz' (gönderilmez).
// KESİN KURAL gereği ara mesaj, bekçi, özet, önbellek gibi türler artık 'gereksiz'dir.
export function bildirimOnemi(v) {
  if (v == null) throw new TypeError('Veri null veya undefined olamaz');
  if (typeof v !== 'object') return 'yuksek';
  if (MADDE_3_HER_ZAMAN.has(v.tur)) return 'yuksek';
  if (v.isci || YASAKLI_TURLER.has(v.tur)) return 'gereksiz';
  if (MADDE_3_ARIZA.has(v.tur)) return 'yuksek';
  if (MADDE_1_ONAY.has(v.tur)) return 'yuksek';
  if (v.tur === 'rutin' && v.onay_iste) return 'yuksek';
  if (MADDE_2_OTURUM.has(v.tur)) {
    if (v.kullaniciTuru === false) return 'gereksiz';
    return 'yuksek';
  }
  return 'gereksiz';
}

// Rol bildirim seviyesi (roller.json "bildirim.seviye"). Saf kalır: dosyayı okuyan taraf (mac-sunucu, masaüstü)
// rollerAyarla(ayar) ile verir. Verilmezse (roller.json yok) hiçbir şey değişmez. Rol seviyesi yalnız KISAR:
// 'kapali' rolün 1. ve 2. madde bildirimlerini keser, 3. madde (arıza/güvenlik) her zaman gider.
let rolDurumu = null;
export function rollerAyarla(ayar) {
  rolDurumu = null;
  if (!ayar || typeof ayar !== 'object' || !Array.isArray(ayar.roller)) return false;
  const seviye = new Map(), baglanti = new Map();
  let yonetici = null;
  for (const r of ayar.roller) {
    if (!r || typeof r.id !== 'string') continue;
    seviye.set(r.id, seviyeAl(r.bildirim && r.bildirim.seviye));
    if (r.tur === 'yonetici' && !yonetici) yonetici = r.id;
  }
  for (const b of Array.isArray(ayar.baglantilar) ? ayar.baglantilar : []) {
    if (!b || typeof b.rol !== 'string') continue;
    const adlar = [b.id, ...(Array.isArray(b.yuvalar) ? b.yuvalar : []), ...(b.havuz && Array.isArray(b.havuz.yuvalar) ? b.havuz.yuvalar : [])];
    for (const a of adlar) if (typeof a === 'string' && a && !baglanti.has(a)) baglanti.set(a, b.rol);
  }
  rolDurumu = { seviye, baglanti, yonetici };
  return true;
}
// Olayın rolü: v.rol, yoksa işçi adı (v.isci metinse) bağlantı/yuva eşleşmesi, işçi değilse yönetici.
export function rolSeviyesi(v) {
  if (!rolDurumu || !v || typeof v !== 'object') return 'onemli';
  let rol = typeof v.rol === 'string' ? v.rol : null;
  if (!rol && typeof v.isci === 'string') rol = rolDurumu.baglanti.get(v.isci) || null;
  if (!rol && !v.isci && !(v.kaynak && ISCI_OTURUM_KAYNAKLARI.has(v.kaynak))) rol = rolDurumu.yonetici;
  return (rol && rolDurumu.seviye.get(rol)) || 'onemli';
}

// 'sesli' | 'sessiz' | 'yok' (gönderilmez).
// KESİN KURAL: YALNIZ 3 durumda bildirim (sesli) gider; kapalıda yalnız 3. madde gider; sessiz sistem bildirimi YOKTUR.
export function bildirimKarari(v, seviye) {
  if (v == null) throw new TypeError('Veri null veya undefined olamaz');
  if (typeof v !== 'object') return 'yok';
  const s = rolSeviyesi(v) === 'kapali' ? 'kapali' : seviyeAl(seviye);

  // Kapatma ve test sinyalleri
  if (v.tur === 'kapat') return 'sesli';
  if (v.tur === 'test') return 'sesli';

  // 3. Madde: Bir şey bozulduğunda (servis düştü, kota bitti, hata/arıza, acil durdurma/güvenlik)
  // Seviye "kapali" olsa bile kesilmez!
  if (MADDE_3_ARIZA.has(v.tur)) {
    return 'sesli';
  }

  // "Kapalı" seviyesi yalnız 3. maddeyi (arıza/güvenlik) bırakır; izin ve oturum bildirimleri gitmez
  if (s === 'kapali') return 'yok';

  // Yasaklı türler hiçbir koşulda bildirim üretmez (işçi bitti, görev geldi/bitti, dosya geldi, ara mesaj, önbellek vb.)
  if (YASAKLI_TURLER.has(v.tur)) return 'yok';

  // 1. Madde: Claude izin/onay istediğinde
  if (MADDE_1_ONAY.has(v.tur)) {
    return 'sesli';
  }
  // Rutin onay istiyorsa 1. maddeye girer
  if (v.tur === 'rutin' && v.onay_iste) {
    return 'sesli';
  }

  // 2. Madde: Kullanıcının KENDİ açtığı ana oturum bittiğinde ya da soru sorduğunda
  if (MADDE_2_OTURUM.has(v.tur)) {
    // İşçi/havuz/görev/rutin oturumları ASLA bildirim üretmez
    if (v.isci || (v.kaynak && ISCI_OTURUM_KAYNAKLARI.has(v.kaynak))) return 'yok';
    // Kullanıcı turu değilse bildirim gitmez
    if (v.kullaniciTuru === false) return 'yok';
    if (v.tetikler && !kullaniciTuruMu(v.tetikler)) return 'yok';
    return 'sesli';
  }

  // Kural dışındaki hiçbir şey bildirim üretmez
  return 'yok';
}

// Cihaz ailesi ve süzme
export const CIHAZ_SECIMLERI = ['mac', 'win', 'ikisi'];
export const cihazSecimiAl = s => (CIHAZ_SECIMLERI.includes(s) ? s : 'ikisi');
export const cihazAilesi = ad => (/^mac/i.test(String(ad || '')) ? 'mac' : /^win/i.test(String(ad || '')) ? 'win' : null);

const SECIMDEN_BAGIMSIZ = new Set(['guvenlik', 'hata', 'komut', 'kapat', 'test', 'erisim', 'servis', 'kota']);

export function cihazaGider(v, secim) {
  const s = cihazSecimiAl(secim);
  if (s === 'ikisi' || SECIMDEN_BAGIMSIZ.has(v?.tur) || v?.acil) return true;
  const aile = cihazAilesi(v?.cihaz);
  return !aile || aile === s;
}
