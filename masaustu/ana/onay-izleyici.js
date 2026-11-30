// Görev başlatma onayı kartları (servis ↔ Bridg3). İşçi yuvasına gelen ve kendiliğinden başlamayan görev için servis
// <ana köprü dizini>/gorev-onay/<id>.json bırakır (yerel/gorev-onay.js); burası klasörü izler (fs.watch + 15 sn yoklama),
// her yeni istek için açılır bildirimde "kimden → kime: başlık" kartı ve Başlat / Reddet düğmeleri gösterir, cevabı
// <id>.cevap olarak yazar. İstek dosyası silinince (telefondan cevaplandı, görev başka yerden başladı, iptal oldu) kart kapanır.
// Açıkken .izleyici işareti dakikada bir tazelenir: servis işaret geçerliyken yedek pencere (osascript) açmaz. Kart gösterilemiyorsa
// (açılır bildirim kapalı, uygulama kilitli) işaret tazelenmez; birkaç dakika sonra servis yedek pencereyi açar.
// Kullanıcı kartı kapatırsa (× ya da tıklayıp İşçiler'deki listeye gitmek) onay reddedilmez: istek bekler (telefonda ve listede durur),
// kart YENIDEN_MS (15 dk) sonra yeniden çıkar ya da kullanıcı listeden "Kartı göster" derse hemen çıkar.
// Bekleyen onayların listesi (Bridg3 > İşçiler) buradan beslenir: liste() ve her değişimde degisti() olayı; listeden Başlat / Reddet cevapla()dır.
// Electron'a bağlı değildir (testte sahte bağımlılıklar); acilir-bagla.js kartı gösterir ve cevabı buraya iletir.

const fs = require('fs');

const YOKLAMA_MS = 15000; // fs.watch her zaman haber vermez; yedek yoklama seyrek
const ISARET_MS = 60000;
const YENIDEN_MS = 15 * 60 * 1000; // kapatılan kart bu kadar sonra yeniden gösterilir
const kimlik = id => `gorev-onay:${id}`;

// İstek kaydı → açılır bildirim kartı (acilir.js olay). Başlık "kimden → kime: başlık"; özet metnin ilk ~300 karakteri.
function kart(k, { t }) {
  const baslik = `${k.kimden} → ${k.kime}: ${k.baslik}`;
  return { kimlik: kimlik(k.id), tur: 'gorev-onay', kaynak: { simge: 'plan', ad: t('masaustu.acilir.gorev_onay') }, baslik,
    ozet: String(k.metin || '').slice(0, 300), hedef: { bolum: 'isciler' }, eylem: { tur: 'onay' }, izinId: k.id };
}

// Arayüz listesindeki satır: yalnız gösterilecek alanlar (metin ilk 300 karakter, kart ile aynı).
const satir = k => ({ id: k.id, kimden: k.kimden, kime: k.kime, baslik: k.baslik, metin: String(k.metin || '').slice(0, 300), zaman: k.zaman });

// o: { dizin (köprü dizini), onay (yerel/gorev-onay.js), etkin() → kullanıcı, goster(k), kaldir(k), degisti(liste) (liste değişince),
//      gunluk, izle (fs.watch yerine), aralik (setInterval yerine), simdi }. goster(k) → false: kart çıkmadı (sonra yeniden denenir).
// Döner: { tara, liste() → satırlar, cevapla(id, karar, kaynak?) → bool, kapandi(id), kartGoster(id) → bool, durdur }.
function izleyici({ dizin, onay, etkin = () => null, goster, kaldir, degisti = () => {}, gunluk = () => {}, izle = fs.watch, aralik = setInterval, simdi = Date.now }) {
  const gosterilen = new Set(); // bu oturumda kartı çıkmış istekler
  const ertelenen = new Map(); // kapatılan kart → yeniden gösterileceği an
  let kapali = false, gosterilemedi = false, sonImza = '';
  const uygun = k => !k.kullanici || k.kullanici === etkin(); // başkasının görevi bu kullanıcıya gösterilmez (telefonu o kullanıcıya gider)
  // Bekleyen onaylar: bu kullanıcıya uygun, henüz cevaplanmamış istekler (eskiden yeniye).
  const liste = () => onay.bekleyenler(dizin, simdi()).filter(k => uygun(k) && !onay.cevapOku(dizin, k.id)).map(satir);
  const bildir = () => {
    const l = liste(), imza = JSON.stringify(l);
    if (imza === sonImza) return;
    sonImza = imza;
    try { degisti(l); } catch (e) { gunluk('degisti-hata', e.message); }
  };
  const tara = () => {
    if (kapali) return;
    const istekler = onay.bekleyenler(dizin, simdi());
    const var_ = new Set(istekler.map(k => k.id));
    gosterilemedi = false;
    for (const id of [...ertelenen.keys()]) if (!var_.has(id)) ertelenen.delete(id);
    for (const k of istekler) {
      if (gosterilen.has(k.id) || !uygun(k) || onay.cevapOku(dizin, k.id)) continue;
      if (ertelenen.has(k.id)) { if (simdi() < ertelenen.get(k.id)) continue; ertelenen.delete(k.id); } // 15 dk doldu: kart yeniden çıkar
      let cikti = false;
      try { cikti = goster(k) !== false; } catch (e) { gunluk('goster-hata', k.id, e.message); }
      if (cikti) gosterilen.add(k.id); else gosterilemedi = true;
    }
    for (const id of [...gosterilen]) {
      if (var_.has(id)) continue;
      gosterilen.delete(id);
      try { kaldir(id); } catch (e) { gunluk('kaldir-hata', id, e.message); }
    }
    bildir();
  };
  try { fs.mkdirSync(onay.klasor(dizin), { recursive: true, mode: 0o700 }); } catch {}
  onay.temizlik(dizin, simdi());
  const isaretle = () => { if (gosterilemedi) return; try { onay.isaretYaz(dizin, { simdi: simdi() }); } catch (e) { gunluk('isaret-hata', e.message); } };
  isaretle();
  let w = null;
  try { w = izle(onay.klasor(dizin), () => tara()); w?.on?.('error', () => {}); } catch {}
  const zaman = aralik(tara, YOKLAMA_MS), isaretZaman = aralik(isaretle, ISARET_MS);
  zaman?.unref?.(); isaretZaman?.unref?.();
  tara();
  return {
    tara,
    liste,
    // Karttan ya da listeden cevap: yalnız bu dizindeki bilinen istek ve ilk cevap geçer. Listeden gelen cevapta (kaynak 'liste')
    // kart da hemen kapanır; karttan gelende kart kendi sonucunu ("Görev başlatılıyor") gösterip kapanır.
    cevapla: (id, karar, kaynak) => {
      let ok = false;
      try { ok = onay.cevapYaz(dizin, id, karar, simdi()); } catch {}
      if (ok && kaynak === 'liste' && gosterilen.delete(id)) { try { kaldir(id); } catch (e) { gunluk('kaldir-hata', id, e.message); } }
      if (ok) bildir();
      return ok;
    },
    // Kullanıcı kartı kapattı (× ya da tıkladı): onay reddedilmez, kart YENIDEN_MS sonra yeniden çıkar. Bu izleyicinin isteği değilse false.
    kapandi: id => {
      if (!gosterilen.delete(id)) return false;
      ertelenen.set(id, simdi() + YENIDEN_MS);
      return true;
    },
    // Listeden "Kartı göster": erteleme beklenmez. Kart çıkmazsa (kapalı düzey, kilit) false; izleyici sonra yeniden dener.
    kartGoster: id => {
      const k = onay.bekleyenler(dizin, simdi()).find(x => x.id === id);
      if (!k || !uygun(k) || onay.cevapOku(dizin, id)) return false;
      ertelenen.delete(id);
      tara();
      return gosterilen.has(id);
    },
    gosterilenler: () => [...gosterilen],
    durdur() { kapali = true; clearInterval(zaman); clearInterval(isaretZaman); try { w?.close(); } catch {} try { onay.isaretSil(dizin); } catch {} },
  };
}

module.exports = { izleyici, kart, kimlik, satir, YENIDEN_MS };
