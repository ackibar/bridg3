'use strict';
// Ek bölümler (modül bayrakları): kişiye özel istasyon ve işler (Tezgâh, Yayın Merkezi, finans, Premiere) bayrak arkasındadır.
// Ayar: { moduller: { tezgah, yayin_merkezi, finans, premiere } } (yalnız kullanıcının açıkça verdiği değerler; boolean).
// Varsayılan kural: sunucu_modu 'yerel' DEĞİLSE (mevcut kurulum) hepsi AÇIK = bugünkü davranış birebir; 'yerel' iken hepsi KAPALI,
// kullanıcı Ayarlar > Ek bölümler'den açar. Açık verilen değer her zaman varsayılanı ezer.
// CommonJS (yerel/ ve masaustu/ana/); ES yüzü ortak/moduller.js. Bağımlılıksız, dosyaya YAZMAZ.

const MODULLER = ['tezgah', 'yayin_merkezi', 'finans', 'premiere'];
// Masaüstü / telefon istasyon kimliği → modül adı.
const ISTASYON_MODUL = { tezgah: 'tezgah', yayin: 'yayin_merkezi' };

// Kendi kurulumu paketi (ortak/kimlik.cjs; paket.json tur 'kendi') da 'yerel' sayılır: sihirbazdan önce de bölümler kapalı gelir.
const yerelMi = ayar => ayar?.sunucu_modu === 'yerel' || require('./kimlik.cjs').kendiPaketi();

// Varsayılan değerler (kullanıcı seçimi hariç).
function varsayilan(ayar) {
  const acik = !yerelMi(ayar);
  return Object.fromEntries(MODULLER.map(m => [m, acik]));
}

// Etkin değerler: varsayılan + kullanıcının verdiği boolean'lar. Bilinmeyen anahtar yok sayılır.
function etkin(ayar) {
  const s = ayar?.moduller && typeof ayar.moduller === 'object' && !Array.isArray(ayar.moduller) ? ayar.moduller : {};
  const sonuc = varsayilan(ayar);
  for (const m of MODULLER) if (typeof s[m] === 'boolean') sonuc[m] = s[m];
  return sonuc;
}

// Bilinmeyen ad (modül olmayan çekirdek bölüm) her zaman açık sayılır. ayar: { sunucu_modu, moduller } (köprü ayarı ya da
// masaüstü ayarı); verilmezse varsayılan kural (yerel değil = açık).
function modulAcik(ad, ayar) {
  const m = ISTASYON_MODUL[ad] || ad;
  if (!MODULLER.includes(m)) return true;
  return etkin(ayar)[m];
}

// Kullanıcı verisinden temiz seçim (yalnız bilinen anahtar, yalnız boolean); geçersizse null.
function temizle(girdi) {
  if (!girdi || typeof girdi !== 'object' || Array.isArray(girdi)) return null;
  const s = {};
  for (const m of MODULLER) if (typeof girdi[m] === 'boolean') s[m] = girdi[m];
  return s;
}

module.exports = { MODULLER, ISTASYON_MODUL, varsayilan, etkin, modulAcik, temizle };
