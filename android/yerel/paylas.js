// Paylaş menüsü ve sistem kamerası köprüsü (Java: PaylasPlugin). giris.js bunu window.bridg3Yerel'e ekler.
// Arayüz (sunucu/public/paylas.js) yalnız bu üç yeteneği bilir; dosya içeriği ancak ac() çağrılınca okunur.
import { registerPlugin, Capacitor } from '@capacitor/core';

const Paylas = registerPlugin('Paylas');

// Önbellekteki dosya WebView'dan /_capacitor_file_/ yoluyla okunur; 100 MB üstü dosyanın yolu yoktur (yalnız uyarı için).
const ogeye = o => ({
  ad: o.ad, tur: o.tur, boyut: o.boyut, buyuk: !!o.buyuk,
  async ac() {
    if (!o.yol) throw new Error('buyuk');
    const y = await fetch(Capacitor.convertFileSrc(`file://${o.yol}`));
    if (!y.ok) throw new Error(`okunamadi ${y.status}`);
    return new File([await y.blob()], o.ad, { type: o.tur, lastModified: Date.now() });
  },
});

export const paylasimKoprusu = {
  // Paylaş menüsünden gelip henüz gönderilmemiş dosyalar (liste boş olabilir).
  async paylasimBekleyen() {
    const { dosyalar } = await Paylas.bekleyen();
    return (dosyalar || []).map(ogeye);
  },
  // Uygulama açıkken yeni paylaşım gelince çağrılır; dinleyiciyi kaldıran işlev döner.
  paylasimDinle(fn) {
    const h = Paylas.addListener('paylasim', () => fn());
    return () => h.then(x => x.remove());
  },
  // Gönderim bitince ya da vazgeçilince önbellek silinir.
  paylasimTemizle: () => Paylas.temizle(),
  // Sistem kamerası: tur 'foto' | 'video'. Çekilmezse null. Uygulamada kamera izni yoktur; çekimi sistem uygulaması yapar.
  async cek(tur) {
    const s = await Paylas.cek({ tur });
    return s.iptal ? null : ogeye(s);
  },
};
