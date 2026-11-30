// Sunucu bildirimlerini Bridg3'e getirir. Telefona giden uyarılar (Önbellek Bekçisi engeli, soğuk önbellek, disk, hata,
// güvenlik) sunucuda bildirim merkezine yazılır ve push/FCM ile yalnız telefona gider; masaüstüne canlı yol yoktu: liste
// ancak Bildirimler ekranı açılınca çekiliyordu. Bu izleyici listeyi aralıkla (2 dk; pencere gizliyken/uykudayken durur) çeker, daha önce görülmemiş
// okunmamış uyarılar için (1) arayüze 'bildirimler' olayı yollar (rozet ve açık liste yenilenir), (2) pencere odakta
// değilse macOS/Windows sistem bildirimi gösterir. İlk tarama yalnız hafızaya alır (açılışta toplu bildirim çıkmaz).
// Atlananlar: onay (açılır kart ve İşçiler ekranı zaten gösterir), gorev (işçi görevi bildirimi kapalı tercihi),
// oturum (açılır kart); yerel kaynaklı satırlar (yerelOnay / yerelGelen / yerelSohbet). Ayar: bildirimSunucu: false → kapalı.

const TURLER = new Set(['bekci', 'disk', 'uyari', 'hata', 'guvenlik', 'fatura']);
const ARALIK_MS = 2 * 60 * 1000;
const AZAMI_HAFIZA = 500;

// o: { liste() → Promise<{ bildirimler }> (bildirimler.js liste), odakta() → bool, bildir(baslik, govde, b), gonder(kanal, veri),
//      ayar() → uygulama ayarı, aktif() → bool (false iken yoklanmaz), aralik, zamanlayici, temizle, gunluk }.
// Döner: { tara() → Promise<yeni bildirimler>, baslat(), durdur() }.
function izle({ liste, odakta = () => false, bildir = () => {}, gonder = () => {}, ayar = () => ({}), aralik = ARALIK_MS,
  aktif = () => true, zamanlayici = setInterval, temizle = clearInterval, gunluk = () => {} }) {
  const gorulen = new Map(); // id → guncel
  let ilk = true, kapali = false, saatli = null, suruyor = false;

  const uygun = b => TURLER.has(b.tur) && !b.okundu && !b.yerelOnay && !b.yerelGelen && !b.yerelSohbet;

  async function tara() {
    if (kapali || suruyor || !aktif()) return []; // pencere gizli / sistem uykudayken yoklama yok
    suruyor = true;
    try {
      let sonuc;
      try { sonuc = await liste({ limit: 50 }); } catch (e) { gunluk('liste-hata', e.message); return []; }
      if (!sonuc || sonuc.sunucuHata) return [];
      const yeniler = [];
      for (const b of sonuc.bildirimler || []) {
        if (!b?.id) continue;
        const onceki = gorulen.get(b.id);
        const guncel = b.guncel || b.olusma || 0;
        gorulen.set(b.id, guncel);
        if (!uygun(b)) continue;
        if (onceki === undefined || guncel > onceki) yeniler.push(b);
      }
      if (gorulen.size > AZAMI_HAFIZA) for (const k of [...gorulen.keys()].slice(0, gorulen.size - AZAMI_HAFIZA)) gorulen.delete(k);
      const bekleyen = ilk ? [] : yeniler;
      ilk = false;
      if (!bekleyen.length) return [];
      if (ayar()?.bildirimSunucu === false) return [];
      try { gonder('bildirimler', { kaynak: 'sunucu', yeni: bekleyen.length }); } catch (e) { gunluk('gonder-hata', e.message); }
      if (!odakta()) {
        for (const b of bekleyen.slice(0, 3)) {
          try { bildir(String(b.baslik || '').slice(0, 80), String(b.govde || '').slice(0, 240), b); } catch (e) { gunluk('bildirim-hata', e.message); }
        }
      }
      return bekleyen;
    } finally { suruyor = false; }
  }

  return {
    tara,
    baslat() { tara(); saatli = zamanlayici(tara, aralik); saatli?.unref?.(); },
    durdur() { kapali = true; if (saatli) temizle(saatli); saatli = null; },
  };
}

module.exports = { izle, TURLER, ARALIK_MS };
