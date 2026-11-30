// Android'e özgü yetenekler: ortak arayüz (sunucu/public) bunları window.bridg3Yerel üzerinden çağırır.
// hazirla.mjs bu dosyayı esbuild ile www/yerel.js olarak paketler ve index.html'e ekler.
import { BarcodeScanner, BarcodeFormat } from '@capacitor-mlkit/barcode-scanning';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { PushNotifications } from '@capacitor/push-notifications';
import { Browser } from '@capacitor/browser';
import { CapacitorHttp } from '@capacitor/core';
import { cevirici, dilCoz } from '../../sunucu/public/dil/dil.js';
import { paylasimKoprusu } from './paylas.js';
import { saatOnayKoprusu } from './saat-onay.js';

// Metinler arayüzün diliyle: sayfa dili kurunca <html lang> onu taşır (dil.js dilAyarla). Kanallar sayfadan önce kurulduğu
// için dil tercihi IndexedDB'den ("dil", dil-secim.js) okunur; yoksa telefonun dili.
const sayfaDili = () => cevirici(document.documentElement.lang === 'en' ? 'en' : 'tr');
function tercihOku() {
  return new Promise(coz => {
    try {
      const r = indexedDB.open('kopru', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('ayar');
      r.onerror = () => coz(null);
      r.onsuccess = () => { const g = r.result.transaction('ayar').objectStore('ayar').get('dil'); g.onsuccess = () => coz(g.result ?? null); g.onerror = () => coz(null); };
    } catch { coz(null); }
  });
}

// Bildirim kanalları: önemli olanlar sesli; Claude'un ara mesajları sessiz (sunucu fcm.js channel_id).
// Aynı kimlikle yeniden kurmak yalnız adı günceller (dil değişince sonraki açılışta).
tercihOku().then(tercih => {
  const t = cevirici(dilCoz(tercih, navigator.language));
  PushNotifications.createChannel({ id: 'kopru', name: t('android.kanal.kopru'), importance: 4, visibility: 1 }).catch(() => {});
  PushNotifications.createChannel({ id: 'sessiz', name: t('android.kanal.sessiz'), importance: 2, visibility: 1 }).catch(() => {});
});
// Bildirime dokununca ilgili ekran açılır (sunucu data.git: "#o/<oturum>"). Bildirim bu telefondaki öbür kullanıcınınsa
// (data.kullanici) önce o kullanıcıya geçiş istenir (parmak izi; uygulama.js "#gec/").
PushNotifications.addListener('pushNotificationActionPerformed', e => {
  const { git, kullanici } = e.notification?.data || {};
  if (kullanici) location.hash = `#gec/${encodeURIComponent(kullanici)}/${encodeURIComponent(git || '#')}`;
  else if (git) location.hash = git;
});

window.bridg3Yerel = {
  ...paylasimKoprusu,
  ...saatOnayKoprusu,
  // QR okur; iptal edilirse null. Google kod tarayıcısı kamerayı kendisi açar: uygulamaya kamera izni gerekmez.
  async tara() {
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!available) {
      await BarcodeScanner.installGoogleBarcodeScannerModule();
      throw new Error(sayfaDili()('android.tarayici_indiriliyor'));
    }
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
    return barcodes[0]?.rawValue || null;
  },
  // Bildirim izni ister (sor=false ise yalnız izin varsa) ve FCM kayıt jetonunu döner; izin yoksa null.
  async bildirimJetonu(sor) {
    let { receive } = await PushNotifications.checkPermissions();
    if (receive !== 'granted' && sor) ({ receive } = await PushNotifications.requestPermissions());
    if (receive !== 'granted') return null;
    const jeton = new Promise((coz, red) => {
      PushNotifications.addListener('registration', t => coz(t.value));
      PushNotifications.addListener('registrationError', e => red(new Error(e.error || sayfaDili()('android.kayit_hatasi'))));
    });
    await PushNotifications.register();
    return jeton;
  },
  // Parmak izi (yoksa ekran kilidi) ister; iptal ya da başarısızlıkta hata fırlatır.
  async parmakIzi(neden) {
    await BiometricAuth.authenticate({
      reason: neden, cancelTitle: sayfaDili()('android.parmak_izi.vazgec'), allowDeviceCredential: true,
      androidTitle: 'Bridg3', androidSubtitle: neden, androidConfirmationRequired: false,
    });
  },
  // Kendi sunucun: yerel ağdaki bilgisayara http isteği. Sayfa https://localhost içinde olduğu için tarayıcı fetch'i yerel
  // http'ye gidemez (karışık içerik); istek yerel katmandan (CapacitorHttp) gider. Yalnız özel ağ adresleri (10/8, 172.16/12,
  // 192.168/16) ve /bagla uçları: başka bir yere http açılmaz. Kullanan: sunucu/public/yerel-eslesme.js (eşleşme, adres bulma).
  async yerelHttp({ url, method = 'GET', headers = {}, data, zaman = 1500 }) {
    const m = /^http:\/\/(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}:\d{1,5}\/bagla(\/[a-z]+)?$/.exec(String(url));
    const a = m && [Number(m[1]), Number(m[2])];
    if (!a || !(a[0] === 10 || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168))) throw new Error('yerel_degil');
    const r = await CapacitorHttp.request({ url, method, headers, data, connectTimeout: zaman, readTimeout: zaman, responseType: 'json' });
    return { status: r.status, data: r.data };
  },
  // İstasyon sitesini uygulama içi tarayıcıda (Custom Tabs) açar: giriş çerezi Chrome'da kalır, dosya alanı kamerayı açar.
  async siteAc(url) {
    if (!/^https:\/\//.test(url)) throw new Error('https');
    await Browser.open({ url, toolbarColor: '#0A0A0B', presentationStyle: 'fullscreen' });
  },
};
