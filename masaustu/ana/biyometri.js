// Biyometri yeteneği (Mac'te Touch ID, Windows'ta Windows Hello) açılışı bekletmeden belirlenir.
// systemPreferences.canPromptTouchID() / hello.kullanilabilirMi() ana süreçte yavaşlayabilir (ölçüm: bir turda
// pencere oluşmadan 30 sn). Bu yüzden yetenek arka planda, en çok 3 sn beklenerek bulunur; aşarsa "yok" sayılır.
// electron'a bağlı değildir: bul() dışarıdan verilir (test/biyometri.test.js).

const VARSAYILAN_MS = 3000;

// bul(): { tur: 'touchid' | 'hello', dogrula(neden) } ya da { tur: null } (söz de olabilir). Asla reddetmez:
// sonuç { tur, dogrula? } ya da { tur: null, zamanAsimi: true } / { tur: null, hata }.
async function belirle(bul, { ms = VARSAYILAN_MS, zamanlayici = { kur: setTimeout, kaldir: clearTimeout } } = {}) {
  let zaman = null;
  const asim = new Promise(coz => {
    zaman = zamanlayici.kur(() => coz({ asim: true }), Math.max(0, Number(ms) || 0));
    zaman?.unref?.();
  });
  try {
    const s = await Promise.race([
      Promise.resolve().then(bul).then(deger => ({ deger }), hata => ({ hata })),
      asim,
    ]);
    if (s.asim) return { tur: null, zamanAsimi: true };
    if (s.hata) return { tur: null, hata: s.hata };
    return s.deger && s.deger.tur ? { tur: s.deger.tur, dogrula: s.deger.dogrula } : { tur: null };
  } finally {
    if (zaman) zamanlayici.kaldir(zaman);
  }
}

// Yer tutucu biyometri hemen kullanılabilir (tur: null); belirleme arka planda biter ve hedefi günceller.
// Dönen { biyometri, bitti }: çağıran bitti'yi beklemez; pencere açılışı sürer.
function arkaPlanda(bul, { hedef = { tur: null }, ...secenek } = {}) {
  const bitti = belirle(bul, secenek).then(sonuc => {
    if (sonuc.tur) {
      hedef.tur = sonuc.tur;
      hedef.dogrula = sonuc.dogrula;
    }
    return sonuc;
  });
  return { biyometri: hedef, bitti };
}

module.exports = { belirle, arkaPlanda, VARSAYILAN_MS };
