// Tek kullanıcı: kişi ayrımı kalktı. Tüm kayıtlar ortaktır; kullanici sütunu eski veride kalır (silinmez, taşınmaz) ama
// süzgeç değildir. Boş kullanici = Orhan (VARSAYILAN_KULLANICI), yazımda varsayılan odur.
// Acil durdurma herkes için tek; acil bildirimi burada.

import { VARSAYILAN_KULLANICI } from './ortak.js';
import { herkeseBildir } from './push.js';

export const sahip = (sutun = 'kullanici') => `COALESCE(${sutun}, '${VARSAYILAN_KULLANICI}')`;
export const yerTut = l => l.map(() => '?').join(', ');

// Acil durdurma açıldı bildirimi (her zaman gider). nereden: sözlük anahtarı (push.acil.nereden_*).
export async function acilAcildiBildir(env, nereden, cihaz = null) {
  return herkeseBildir(env, { tur: 'guvenlik', etiket: 'acil', git: '#acil', cihaz, baslik: { k: 'push.acil.acildi_baslik' }, govde: { k: 'push.acil.acildi_govde', d: { nereden } } });
}
