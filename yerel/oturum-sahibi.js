// Oturumların sahibi makinede (çok kullanıcı §3): telefondan gelen imzalı komut (sürdür, ad, geçmiş, sıkıştır, durdur,
// model), mesaj ve izin kararı yalnız oturumun sahibinden ya da yöneticiden kabul edilir. Sunucunun söylediği sahip yetkiye
// girmez; kayıt bu makinededir: <köprü dizini>/oturum-sahibi/<oturum> (içinde kullanıcı kimliği).
// Kaydı ilk yazan kalır (dosya "wx" ile açılır, sahip sonradan değişmez): servis telefon komutuyla ya da görevle açtığı
// oturuma komutun / görevin kullanıcısını, kanca SessionStart'ta KOPRU_KULLANICI ortamını ya da o anki yerel kullanıcıyı
// yazar (masaüstünden, VS Code'dan açılan oturum makinenin başındaki kişinindir). Kaydı olmayan (kanca bu sürümden önce
// açılmış) oturum makinenin o anki yerel kullanıcısınındır (sunucudaki oturumSahibi ile aynı kural).

const fs = require('fs');
const path = require('path');
const imza = require('./imza');

const KIMLIK = /^\w[\w-]{0,63}$/;
const klasor = dizin => path.join(dizin, 'oturum-sahibi');
const OMUR_MS = 60 * 24 * 3600 * 1000;

// Kayıttaki sahip ya da null.
function oku(dizin, oturum) {
  if (!KIMLIK.test(String(oturum || ''))) return null;
  try {
    const k = fs.readFileSync(path.join(klasor(dizin), oturum), 'utf8').trim();
    return imza.KULLANICI_KIMLIGI.test(k) ? k : null;
  } catch { return null; }
}

// İlk kayıt kalır. Döner: kayıttaki sahip (yeni yazılan ya da önceden olan) ya da null (geçersiz girdi).
function kaydet(dizin, oturum, kullanici) {
  if (!KIMLIK.test(String(oturum || '')) || !imza.KULLANICI_KIMLIGI.test(String(kullanici || ''))) return null;
  try {
    fs.mkdirSync(klasor(dizin), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(klasor(dizin), oturum), kullanici, { flag: 'wx', mode: 0o600 });
    return kullanici;
  } catch { return oku(dizin, oturum); }
}

// Oturumun sahibi: tek hesap ("yerel").
const sahibi = (_dizin, _oturum, _yerel) => imza.VARSAYILAN_KULLANICI;
// İmzalı niyetin kullanıcısı bu oturuma dokunabilir mi: kişi ayrımı kalktığı için evet.
const izinli = (_kullanici, _sahip) => true;

// Telefon komutunun dokunabileceği açık oturumlar: tek hesapta hepsi.
const izinliOturumlar = (liste, _kullanici, _sahibiFn) => liste;

// Eski kayıtları siler (servis açılışta çağırır).
function temizle(dizin, simdi = Date.now()) {
  let n = 0;
  try {
    for (const ad of fs.readdirSync(klasor(dizin))) {
      const f = path.join(klasor(dizin), ad);
      try { if (simdi - fs.statSync(f).mtimeMs > OMUR_MS) { fs.unlinkSync(f); n++; } } catch {}
    }
  } catch {}
  return n;
}

module.exports = { oku, kaydet, sahibi, izinli, izinliOturumlar, temizle, klasor };
