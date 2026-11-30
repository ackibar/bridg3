// Bağlam izleme (Bridg3 masaüstü): claude oturumlarının bağlam boyutu, önbellek durumu ve hesabın haftalık kota yüzdesi.
// Çekirdek kütüphane yerel/baglam.js (tumOturumlar, durumu) okur; bu modül 3 dk'da bir tarar, liste değişince arayüze
// "baglam:guncel" yayınlar (bağlam çipi sessiz gösterir). Kütüphane yoksa izleme boş çalışır.
// Token tasarrufu kuralları (kullanıcı kararı 25-26 Eki, KESİN): bu modül HİÇ bildirim göndermez (masaüstü ya da telefon),
// kendiliğinden /compact, devir ya da yeni oturum başlatmaz. Eski uyarı ve boşta sıkıştırma kodu silindi; ayar.json'daki
// baglam_uyari / bostaOtomatikSikistir okunmaz. Köprü ayarı baglam_esik ({ sari, kirmizi }) yalnız durumu'ya geçer.
// Eylemler (arayüz "baglam:eylem", yalnız kullanıcı tıklamasıyla): compact → oturuma "/compact"; yonetici (+ hedef) → yönetici
// devri akışı (yonetici-devir.js). Yalnız uygulamada açık oturuma gönderilir (kapalıysa "acik_degil").

const fs = require('fs');
const os = require('os');
const path = require('path');
const { t } = require('./dil');

const TARAMA_MS = 3 * 60 * 1000; // yerel/baglam mtime süzgeçli önbellekle çalışır; 1 dk'lık yoklama gereksiz
const KIMLIK = /^[\w-]{1,64}$/;
const EYLEMLER = new Set(['compact', 'yonetici']);

// Ayar: baglam_esik yalnız iki sayı ise geçerli (durumu varsayılanına döner).
function esikOku(e) {
  return e && Number.isFinite(e.sari) && Number.isFinite(e.kirmizi) ? { sari: e.sari, kirmizi: e.kirmizi } : undefined;
}

// o: { tumOturumlar, durumu (yerel/baglam.js), claudeDizinleri, ayar() → köprü ayarı, acikAnahtar(oturum) → sohbet anahtarı
// ya da null, gonder(anahtar, metin), devret ({ baslat({ anahtar, hedef }) → { ok, neden? }; yonetici-devir.js)}, yayinla(liste),
// telefon ({ liste }; oturum listesinin sessiz eşitlemesi, bildirim değil), kota(claudeDizini) → haftalık kota | null (baglam-kota.js),
// tumKota() → tüm Claude hesaplarının kota satırları (kota-tum.js; her kayda tumKota olarak eklenir), aralik, saat, zamanlayici, temizle, gunluk }. Döner: { liste(), tara(), eylem({ oturum, eylem }), baslat(), durdur() }.
function baglamIzle({ tumOturumlar, durumu, claudeDizinleri = [], ayar = () => ({}), acikAnahtar = () => null, gonder = () => {},
  devret = null, yayinla = () => {}, telefon = null, kota = () => null, tumKota = () => [], aralik = TARAMA_MS, saat = Date.now, zamanlayici = setInterval,
  temizle = clearInterval, gunluk = () => {} }) {
  let son = [], sonJson = null, kapali = false, saatli = null;

  // Tek tarama: kayıtları oku, durumu ve kotayı ekle, değişmişse yayınla. Bildirim yok.
  function tara() {
    if (kapali) return son;
    let kayitlar;
    try { kayitlar = tumOturumlar({ claudeDizinleri, sonSaat: 24 }) || []; }
    catch (e) { gunluk('tara-hata', e.message); return son; }
    const a = ayar() || {};
    const esik = esikOku(a.baglam_esik);
    const simdi = saat();
    let tum = [];
    try { tum = tumKota() || []; } catch (e) { gunluk('kota-hata', e.message); }
    const liste = kayitlar.map(k => {
      const d = durumu(k, esik, simdi);
      let kt = null;
      try { kt = kota(k.claudeDizini) || null; } catch (e) { gunluk('kota-hata', e.message); }
      return { hesap: k.hesap ?? null, oturum: k.oturum, baslik: k.baslik ?? null, proje: k.proje ?? null, token: k.token, renk: d.renk, endTurn: k.endTurn === true,
        onbellek: d.onbellek, kalanDk: d.kalanDk, ttlDk: k.ttlDk ?? null, kota: kt, tumKota: tum, ...(devret ? {} : { devirYok: true }) };
    });
    const json = JSON.stringify(liste);
    if (json !== sonJson) { sonJson = json; son = liste; yayinla(liste); }
    // telefon: { liste(liste) } (baglam-telefon.js; sessiz veri eşitlemesi); hatası masaüstünü etkilemez.
    try { Promise.resolve(telefon?.liste(liste)).catch(e => gunluk('telefon-hata', e.message)); } catch (e) { gunluk('telefon-hata', e.message); }
    return son;
  }

  // Arayüzden eylem: oturum uygulamada açıksa metin gider; değilse reddedilir (kapalı oturuma yazılmaz).
  function eylem({ oturum, eylem: tur, hedef } = {}) {
    const kimlik = String(oturum || ''), tip = String(tur || '');
    if (!KIMLIK.test(kimlik) || !EYLEMLER.has(tip)) return { ok: false, neden: t('masaustu.baglam.gecersiz') };
    const anahtar = acikAnahtar(kimlik);
    if (!anahtar) return { ok: false, neden: t('masaustu.baglam.acik_degil') };
    if (tip === 'yonetici') {
      if (!devret) return { ok: false, neden: t('masaustu.baglam.gecersiz') };
      const { ok, neden } = devret.baslat({ anahtar, hedef: String(hedef || '') });
      return ok ? { ok: true } : { ok: false, neden };
    }
    try {
      gonder(anahtar, '/compact');
      return { ok: true };
    } catch (e) { return { ok: false, neden: String(e?.message || e).slice(0, 300) }; }
  }

  return {
    liste: () => son,
    tara,
    eylem,
    baslat() {
      tara();
      saatli = zamanlayici(tara, aralik);
      saatli?.unref?.();
    },
    durdur() { kapali = true; if (saatli) temizle(saatli); saatli = null; },
  };
}

// Üretim bağlantısı: yerel/baglam.js (çekirdek kütüphane) yoksa boş ve reddeden bir izleyici döner.
function kur({ veri, ayar, acikAnahtar, gonder, devret, yayinla, telefon, gunluk }) {
  const yol = path.join(veri.DEPO, 'yerel', 'baglam.js');
  if (!fs.existsSync(yol)) {
    return { liste: () => [], tara: () => [], eylem: () => ({ ok: false, neden: t('masaustu.baglam.kutuphane_yok') }), baslat() {}, durdur() {} };
  }
  const k = require(yol);
  const ev = os.homedir();
  let kota = () => null;
  try { kota = require('./baglam-kota').kotaOkuyucu({ kotaOku: require(path.join(veri.DEPO, 'yerel', 'kota-oku.js')) }); }
  catch (e) { gunluk?.('kota-yok', e.message); }
  // Tüm hesapların kotası (sol menü kullanım paneliyle aynı kaynak, 30 sn önbellekli); yeni değer gelince liste yeniden yayınlanır.
  let izleyici = null, tumKota = () => [];
  try { tumKota = require('./kota-tum').tumKotaKaynagi({ ozet: () => require('./kullanim').ozet(), degisti: () => izleyici?.tara() }); }
  catch (e) { gunluk?.('kota-yok', e.message); }
  izleyici = baglamIzle({ tumOturumlar: k.tumOturumlar, durumu: k.durumu, claudeDizinleri: require('../../ortak/roller.cjs').claudeDizinleri(ev) /* Kural A */,
    ayar, acikAnahtar, gonder, devret, yayinla, telefon, kota, tumKota, gunluk });
  return izleyici;
}

module.exports = { baglamIzle, esikOku, kur, TARAMA_MS };
