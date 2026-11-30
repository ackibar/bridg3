// Sohbetten gönderilen görevin canlı takibi (saf; test/gorev-takip.test.js). Her hedef (Codex, OpenCode, Gemini CLI,
// Claude yuvaları, Windows, otomatik) aynı yoldan: görevin durumu, ilerleme satırı (işçi nabzı, sunucuda
// görev "basladi" iken rapor alanı) ve sonuç sohbete düşer. Sonraki mesaj aynı işçiye "[[bridg3-devam:<id>]]"
// işaretiyle gider; işçi önceki CLI oturumunu sürdürür (yerel/sohbet-devam.js).
export const BITTI = ['bitti', 'hata', 'reddedildi', 'iptal'];
export const ALINMADI_MS = 45000; // bu süre "bekliyor" kalırsa sohbete durum satırı düşer
const CEVRIMICI_MS = 5 * 60000;

export const devamMetni = (metin, oncekiGorev) => (oncekiGorev ? `${metin}\n\n[[bridg3-devam:${oncekiGorev}]]` : metin);

// Sohbetin sonraki mesajı önceki görevin işçisine gider mi? (aynı hedef seçiliyse)
export function devamHedefi(g) {
  return g?.sonGorev && g.sonGorevKime && g.sonGorevHedef === g.hedef ? { kime: g.sonGorevKime, devam: g.sonGorev } : null;
}

const cevrimici = (c, simdi) => (c ? (c.cevrimici !== undefined ? !!c.cevrimici : c.son == null || simdi - c.son < CEVRIMICI_MS) : false);

// Bir görevin son hâlinden sohbete yazılacaklar. iz: görünümdeki takip kaydı (değiştirilir).
// Döner: { olaylar: [{ tur, metin }], durum: metin|null (gösterge), bitti: bool }
export function gorevAdimi(iz, gorev, { cihazlar = [], simdi = Date.now(), t = k => k } = {}) {
  const olaylar = [];
  if (!gorev) return { olaylar, durum: iz.durum || null, bitti: false };
  if (BITTI.includes(gorev.durum)) {
    const sonuc = String(gorev.rapor || gorev.sonuc || '').trim();
    olaylar.push(sonuc ? { tur: gorev.durum === 'bitti' ? 'metin' : 'bilgi', metin: gorev.durum === 'bitti' ? sonuc : `${t(`masaustu.gorev.durum.${gorev.durum}`)}: ${sonuc}` }
      : { tur: 'bilgi', metin: t(`masaustu.gorev.durum.${gorev.durum}`) });
    return { olaylar, durum: null, bitti: true };
  }
  if (gorev.durum === 'basladi') {
    const ilerleme = String(gorev.rapor || '').trim();
    if (!iz.basladi) { iz.basladi = true; iz.durum = t('masaustu.sohbet.calisiyor'); }
    // Sohbet gibi: ilerleme akışa satır olarak düşmez, yalnız gösterge satırında görünür.
    if (ilerleme && ilerleme !== iz.sonIlerleme) { iz.sonIlerleme = ilerleme; iz.durum = ilerleme.slice(0, 160); }
    return { olaylar, durum: iz.durum, bitti: false };
  }
  // bekliyor: işçi henüz almadı (onay bekliyor ya da çevrimdışı)
  const c = cihazlar.find(x => x.ad === gorev.kime);
  if (!iz.uyarildi && simdi - (iz.gonderim ?? simdi) > ALINMADI_MS) {
    iz.uyarildi = true;
    olaylar.push({ tur: 'bilgi', metin: cevrimici(c, simdi) ? t('masaustu.sohbet.gorev_alinmadi', { yer: gorev.kime }) : t('masaustu.sohbet.isci_cevrimdisi', { yer: gorev.kime }) });
  }
  iz.durum = t('masaustu.sohbet.gorev_bekliyor');
  return { olaylar, durum: iz.durum, bitti: false };
}
