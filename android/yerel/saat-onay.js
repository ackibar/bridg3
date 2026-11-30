// Saatin muzik tuslariyla (MediaSession: ▶ = onayla, ⏭ = reddet) bekleyen onaylari yanitlama koprusu (Java: SaatOnayPlugin).
// giris.js bunu window.bridg3Yerel'e ekler; ortak arayuz (sunucu/public/saat-onay.js) bu yontemleri cagirir.
import { registerPlugin } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

const SaatOnay = registerPlugin('SaatOnay');

export const saatOnayKoprusu = {
  // Bekleyen onay varken MediaSession + kisa omurlu on plan servisini acar.
  saatOnayAc: (bildirim, sureMs, id) => SaatOnay.ac({ bildirim, sureMs, ...(id ? { id } : {}) }),
  // Onay yanitlaninca, zaman asiminda ya da onay kalmayinca MediaSession'i kapatir.
  saatOnayKapat: () => SaatOnay.kapat(),
  // Ayarlardaki "Saatten onay (medya tuslari)" anahtarini yerel tercihe yazar; kapaliysa acik oturumu da kapatir.
  saatOnayAyar: (acik, bildirim) => SaatOnay.ayar({ acik: !!acik, bildirim }),
  // Dinleyici baglanmadan once basilan tus varsa ({ karar, id } | null) doner ve temizler.
  async saatOnayBekleyen() {
    const { karar, id } = await SaatOnay.bekleyen();
    return karar ? { karar, id: id || null } : null;
  },
  // Saatte ▶ ("onay") ya da ⏭ ("red") tusuna basildiginda cagirilir.
  saatOnayDinle(fn) {
    const h = SaatOnay.addListener('tus', e => { if (e?.karar) fn(e.karar, e.id || null); });
    return () => h.then(x => x.remove());
  },
  // Arka planda ya da on planda FCM onay bildirimi geldiginde WebView'un hemen /t/durum yenilemesi icin cagirilir.
  saatOnayBildirimDinle(fn) {
    const h1 = SaatOnay.addListener('bildirim', e => fn(e || null));
    const h2 = PushNotifications.addListener('pushNotificationReceived', () => fn(null));
    return () => {
      h1.then(x => x.remove()).catch(() => {});
      h2.then(x => x.remove()).catch(() => {});
    };
  },
};
