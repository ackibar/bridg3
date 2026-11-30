// Cihaz ailesi: Mac, Mac-2, Mac-GM, Mac-OC… "mac"; Win, Win-2, Win-GM… "win" (sunucu/src/bildirim-kural.js cihazAilesi ile aynı kural).
// Oturum listesi süzgeci Tümü / Mac / Windows; bildirim seçiminden ayrıdır ve bu telefonda saklanır.

export const SUZGECLER = ['tumu', 'mac', 'win'];
const ANAHTAR = 'cihaz-suzgec';

export const cihazAilesi = ad => (/^mac/i.test(String(ad || '')) ? 'mac' : /^win/i.test(String(ad || '')) ? 'win' : null);
export const suzgecAl = s => (SUZGECLER.includes(s) ? s : 'tumu');
// Ailesi bilinmeyen cihaz her süzgeçte görünür.
export const cihazaUyar = (ad, suzgec) => suzgecAl(suzgec) === 'tumu' || !cihazAilesi(ad) || cihazAilesi(ad) === suzgec;

export const suzgecOku = depo => { try { return suzgecAl(depo?.getItem(ANAHTAR)); } catch { return 'tumu'; } };
export const suzgecYaz = (depo, s) => { try { depo?.setItem(ANAHTAR, suzgecAl(s)); } catch {} };
