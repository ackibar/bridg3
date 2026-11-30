// Uygulama ayarı (userData/ayar.json): görünüm, dil, SSH hedefleri, son seçimler.
// Dosya yolu verilir (ana.js app.getPath('userData'); testte geçici klasör). Dil: dilTercih ('oto' | 'tr' | 'en', kalıcı)
// ve dil (etkin: 'oto' ise sistem dili, Türkçe dışı İngilizce).

const fs = require('fs');
const path = require('path');
const { dilCoz } = require('../../ortak/dil/dil.js');
const { eylemleriTemizle, profilleriTemizle } = require('./katman-eylem');
const { kisayolGecerliMi } = require('./katman-kip');
const { eslemeleriTemizle } = require('./yol-esle');
const modul = require('../../ortak/moduller.cjs');

// hesap: son seçilen yerel hesap no; chrome / bilgisayar: sohbetlerde Claude in Chrome ve bilgisayar kullanımı (chrome varsayılan açık, bilgisayar kapalı: -p kipinde çalışmıyor).
// acilirDuzey ('hepsi' | 'onemli' | 'kapali') ve acilirSes: açılır bildirim (ana/acilir*.js).
// kilitSure: boşta kalınca kilit (dakika; 0 kapalı, varsayılan; ana/kilit.js SURELER). kilitUyku: ekran kilitlenince ya da
// uykuda kilitle (varsayılan kapalı).
// katmanKisayol (üst katmanın genel kısayolu; '' varsayılana döner), katmanBaglam (bağlam satırı mesaja eklensin mi; varsayılan kapalı),
// katmanEylemler (genel hızlı eylem listesi; null varsayılana döner), katmanProfiller (uygulama profilleri; null varsayılana döner), katmanTema ('koyu' | 'acik'): ana/katman.js.
const IZINLI = ['yaziBoyu', 'durumGosterge', 'ssh', 'model', 'efor', 'kip', 'cwd', 'terminalAcik', 'oturumPanelGenislik', 'oturumPanelAcik', 'dil', 'hesap', 'chrome', 'bilgisayar', 'otomatikModel', 'acilirDuzey', 'acilirSes', 'sessizBitis', 'kilitSure', 'kilitUyku', 'bostaOtomatikSikistir', 'katmanKisayol', 'katmanBaglam', 'katmanEylemler', 'katmanProfiller', 'katmanTema', 'katmanOnbellekEsik', 'katmanOnbellekUyariKapali', 'istasyonSira', 'istasyonGizli', 'panoAcik', 'panoTelefon', 'driveKok', 'depolama', 'driveOtoNot', 'driveMdYedek', 'driveProjeAyna', 'driveProjeSinirMb', 'yolEslemeleri', 'claudeSahipleri', 'oturumDevirAcik', 'oturumDevirEsikToken', 'oturumDevirEsikSikistirma', 'oturumDevirEsikMesaj', 'oturumDevirEsikDakika', 'oturumArsivAcik', 'oturumDiziniAcik', 'oturumArsivGun', 'oturumDevirArsivAcik', 'sihirbaz', 'moduller'];
// Makinede kalan alanlar: yollar, SSH hedefleri, yerel hesap no, yerel servis/pencere durumu.
// Geri kalan izinli alanlar kullanıcı tercihidir: sunucuyla eşitlenir (tek kullanıcı; eski kişi başı kayıtlar okunmaz).
// Google Drive (drive-esitle.js): kök klasör, md yedeği, proje aynası, yol eşlemeleri makinededir;
// yuvarlanan devam notu (driveOtoNot) kullanıcı tercihidir.
const MAKINE_ALANLARI = new Set(['ssh', 'cwd', 'hesap', 'bilgisayar', 'terminalAcik', 'panoAcik', 'panoTelefon', 'driveKok', 'depolama', 'driveMdYedek', 'driveProjeAyna', 'driveProjeSinirMb', 'yolEslemeleri', 'claudeSahipleri', 'sihirbaz', 'moduller']);
const TERCIH_ALANLARI = IZINLI.filter(k => !MAKINE_ALANLARI.has(k));
const ISTASYONLAR = ['yayin', 'tezgah'];
const KILIT_SURELERI = [0, 5, 15, 30, 60];
const ACILIR_DUZEYLERI = ['hepsi', 'onemli', 'kapali'];
const DIL_TERCIHLERI = ['oto', 'tr', 'en'];

function istasyonSiraTemizle(girdi) {
  if (!Array.isArray(girdi)) return null;
  const sira = [...new Set(girdi.filter(x => ISTASYONLAR.includes(x)))];
  for (const id of ISTASYONLAR) if (!sira.includes(id)) sira.push(id);
  return sira;
}

function istasyonGizliTemizle(girdi) {
  if (!Array.isArray(girdi)) return null;
  return [...new Set(girdi.filter(x => ISTASYONLAR.includes(x)))];
}

// yol():ayar.json'un yolu; varsayilan: alan varsayılanları; kopruAyari(): köprünün ayarı (terminal_hedefleri); sistemDili(): app.getLocale().
function ayarDeposu({ yol, varsayilan = {}, kopruAyari = () => ({}), sistemDili = () => '' }) {
  const oku = () => { try { return JSON.parse(fs.readFileSync(yol(), 'utf8')); } catch { return {}; } };
  const yaz = a => { fs.mkdirSync(path.dirname(yol()), { recursive: true }); fs.writeFileSync(yol(), JSON.stringify(a, null, 2)); };

  function al() {
    const a = oku();
    const kopru = kopruAyari() || {};
    // Köprü ayarında hedef listesi varsa o da eklenir (terminal_hedefleri: [{ ad, ssh }]).
    const ssh = [...(a.ssh || varsayilan.ssh || []), ...(Array.isArray(kopru.terminal_hedefleri) ? kopru.terminal_hedefleri : [])];
    const dilTercih = DIL_TERCIHLERI.includes(a.dil) ? a.dil : 'oto';
    // Eski çok kullanıcılı şemanın alanları (kullanici, kullanicilar) dosyada kalır (silinmez), okunmaz.
    const { kullanici: _u, kullanicilar: _k, ...temiz } = a;
    if (temiz.istasyonSira !== undefined) {
      const s = istasyonSiraTemizle(temiz.istasyonSira);
      if (s) temiz.istasyonSira = s; else delete temiz.istasyonSira;
    }
    if (temiz.istasyonGizli !== undefined) {
      const g = istasyonGizliTemizle(temiz.istasyonGizli);
      if (g) temiz.istasyonGizli = g; else delete temiz.istasyonGizli;
    }
    // Ek bölümler (ortak/moduller.cjs): sunucu_modu 'yerel' değilse hepsi açık; dönen moduller etkin değerlerdir (ayar dosyasında yalnız kullanıcı seçimi durur).
    const moduller = modul.etkin({ sunucu_modu: kopru.sunucu_modu, moduller: temiz.moduller });
    return { ...varsayilan, ...temiz, ssh, dilTercih, dil: dilCoz(dilTercih, sistemDili()), moduller };
  }

  function alanUygula(a, k, deger) {
    if (deger === undefined) return;
    if (k === 'dil' && !DIL_TERCIHLERI.includes(deger)) return;
    if (k === 'hesap' && !(Number.isInteger(deger) && deger >= 1 && deger <= 9)) return;
    if ((k === 'chrome' || k === 'bilgisayar' || k === 'otomatikModel' || k === 'oturumPanelAcik' || k === 'bostaOtomatikSikistir' || k === 'panoAcik' || k === 'panoTelefon' || k === 'oturumDevirAcik' || k === 'oturumArsivAcik' || k === 'oturumDiziniAcik' || k === 'oturumDevirArsivAcik') && typeof deger !== 'boolean') return;
    if (k === 'oturumArsivGun') {
      const g = Number(deger);
      if (!Number.isFinite(g) || g < 1 || g > 365) return;
      a[k] = Math.floor(g);
      return;
    }
    if (k === 'oturumDevirEsikToken' || k === 'oturumDevirEsikSikistirma' || k === 'oturumDevirEsikMesaj' || k === 'oturumDevirEsikDakika') {
      const sayi = Number(deger);
      if (!Number.isFinite(sayi) || sayi < 1) return;
      a[k] = Math.round(sayi);
      return;
    }
    if (k === 'oturumPanelGenislik') {
      const g = Number(deger);
      if (!Number.isFinite(g)) return;
      a[k] = Math.round(Math.min(480, Math.max(180, g)));
      return;
    }
    if ((k === 'acilirSes' || k === 'kilitUyku') && typeof deger !== 'boolean') return;
    if (k === 'sessizBitis' && !(Number.isFinite(deger) && deger >= 0)) return;
    if (k === 'durumGosterge' && !['adimlar', 'sade'].includes(deger)) return;
    if (k === 'acilirDuzey' && !ACILIR_DUZEYLERI.includes(deger)) return;
    if (k === 'kilitSure' && !KILIT_SURELERI.includes(deger)) return;
    if (k === 'katmanBaglam' && typeof deger !== 'boolean') return;
    if (k === 'katmanOnbellekEsik') {
      const esik = Number(deger);
      if (!Number.isFinite(esik) || esik < 10000 || esik > 500000) return;
      a[k] = Math.round(esik);
      return;
    }
    if (k === 'katmanOnbellekUyariKapali' && typeof deger !== 'boolean') return;
    if (k === 'katmanTema' && !['koyu', 'acik'].includes(deger)) return;
    if (k === 'katmanKisayol' && deger !== '' && !kisayolGecerliMi(deger, process.platform)) return;
    if (k === 'katmanEylemler') {
      if (deger === null) { delete a[k]; return; }
      const l = eylemleriTemizle(deger);
      if (l) a[k] = l;
      return;
    }
    if (k === 'katmanProfiller') {
      if (deger === null) { delete a[k]; return; }
      const p = profilleriTemizle(deger);
      if (p) a[k] = p;
      return;
    }
    if (k === 'moduller') {
      if (deger === null) { delete a[k]; return; }
      const m = modul.temizle(deger);
      if (m) a[k] = { ...modul.temizle(a[k]), ...m };
      return;
    }
    if (k === 'istasyonSira') {
      if (deger === null) { delete a[k]; return; }
      const s = istasyonSiraTemizle(deger);
      if (s) a[k] = s;
      return;
    }
    if (k === 'istasyonGizli') {
      if (deger === null) { delete a[k]; return; }
      const g = istasyonGizliTemizle(deger);
      if (g) a[k] = g;
      return;
    }
    if ((k === 'driveOtoNot' || k === 'driveMdYedek' || k === 'driveProjeAyna') && typeof deger !== 'boolean') return;
    if (k === 'depolama') {
      if (deger === null) { delete a[k]; return; }
      const dp = require('./depolama').temizle(deger);
      if (dp) a[k] = dp;
      return;
    }
    if (k === 'sihirbaz') {
      // İlk kurulum sihirbazı (ana/sihirbaz.js): 'suruyor' | 'bitti'.
      if (deger === null) { delete a[k]; return; }
      if (deger !== 'suruyor' && deger !== 'bitti') return;
    }
    if (k === 'driveKok') {
      if (deger === null || deger === '') { delete a[k]; return; }
      if (typeof deger !== 'string' || !path.isAbsolute(deger) || deger.length > 500) return;
    }
    if (k === 'driveProjeSinirMb') {
      const n = Number(deger);
      if (!Number.isFinite(n)) return;
      a[k] = Math.round(Math.min(20000, Math.max(10, n)));
      return;
    }
    if (k === 'yolEslemeleri') {
      if (deger === null) { delete a[k]; return; }
      const l = eslemeleriTemizle(deger);
      if (l) a[k] = l;
      return;
    }
    if (k === 'claudeSahipleri') {
      if (deger === null) { delete a[k]; return; }
      if (!deger || typeof deger !== 'object' || Array.isArray(deger)) return;
      a[k] = Object.fromEntries(Object.entries(deger).filter(([d, v]) => path.isAbsolute(d) && /^[\w-]{1,32}$/.test(String(v))).slice(0, 20));
      return;
    }
    a[k] = deger;
  }

  // Yalnız izinli alanlar yazılır; bilinmeyen dil tercihi yok sayılır.
  function guncelle(yama = {}) {
    const a = oku();
    for (const k of IZINLI) alanUygula(a, k, yama[k]);
    yaz(a);
    return al();
  }

  // Kullanıcı tercihleri (TERCIH_ALANLARI): sunucuyla eşitlenen alt küme (ana.js kullaniciEsitle).
  function tercihlerAl() {
    const a = oku();
    const sonuc = {};
    for (const k of TERCIH_ALANLARI) if (a[k] !== undefined) sonuc[k] = a[k];
    // Ek bölümler: telefon etkin değerleri okur. Bizim kurulumda (yerel değil, seçim yok) alan yollanmaz; telefon boşta hepsini açık sayar.
    const kopru = kopruAyari() || {};
    if (kopru.sunucu_modu === 'yerel' || a.moduller !== undefined) sonuc.moduller = modul.etkin({ sunucu_modu: kopru.sunucu_modu, moduller: a.moduller });
    return sonuc;
  }

  function tercihlerUygula(tercihler = {}) {
    if (!tercihler || typeof tercihler !== 'object') return al();
    const a = oku();
    for (const k of TERCIH_ALANLARI) alanUygula(a, k, tercihler[k]);
    yaz(a);
    return al();
  }

  return { al, guncelle, tercihlerAl, tercihlerUygula };
}

module.exports = { ayarDeposu, IZINLI, TERCIH_ALANLARI, MAKINE_ALANLARI, DIL_TERCIHLERI, ISTASYONLAR, istasyonSiraTemizle, istasyonGizliTemizle };
