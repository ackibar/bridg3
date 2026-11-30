// Telefonun dili: tercih ('oto' | 'tr' | 'en') IndexedDB'de "dil" anahtarında durur; 'oto' telefonun dilidir
// (navigator.language), Türkçe dışındaki her dil İngilizce açılır. Bildirim düğmelerinin metinleri service worker için
// "swMetin" anahtarına yazılır (sw.js sözlüğü içe aktaramaz). Sunucuya bildirmek uygulama.js'in işi (POST /t/dil).
// Tarayıcıya bağlı değil (oku/yaz verilir): dil-secim.test.mjs Node'da dener.

import { dilAyarla, dilCoz, t } from './dil/dil.js';

export const DIL_TERCIHLERI = ['oto', 'tr', 'en'];

// Service worker'ın gösterdiği metinler (bildirim düğmeleri ve geri bildirimleri), etkin dilde.
export const swMetinleri = () => Object.fromEntries(['izin_ver', 'reddet', 'cevapla', 'ac_oku', 'yanitla', 'sonnet_gec', 'sikistir', 'ac',
  'karar_iletilemedi', 'gonderildi', 'gonderilemedi', 'model_degisimi', 'model_iletilemedi', 'model_gonderildi', 'model_oturum_yok', 'sikistirma_iletilemedi',
].map(k => [k, t(`bildirim.sw.${k}`)]));

export function dilDeposu({ oku, yaz, sistem = () => (typeof navigator !== 'undefined' ? navigator.language : '') }) {
  async function tercih() {
    const v = await oku('dil');
    return DIL_TERCIHLERI.includes(v) ? v : 'oto';
  }
  // Etkin dili kurar; döner { tercih, dil }.
  async function yukle() {
    const tc = await tercih();
    const dil = dilAyarla(dilCoz(tc, sistem()));
    await yaz('swMetin', { dil, ...swMetinleri() });
    return { tercih: tc, dil };
  }
  async function sec(yeni) {
    if (!DIL_TERCIHLERI.includes(yeni)) throw new Error(`bilinmeyen dil: ${yeni}`);
    await yaz('dil', yeni === 'oto' ? null : yeni);
    return yukle();
  }
  return { tercih, yukle, sec };
}
