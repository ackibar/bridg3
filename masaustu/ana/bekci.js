// Bekçi (çalışırken bozulan arayüzü toparlar). Arayüz (arayuz/acilis.js) 10 sn'de bir ana sürece nabız yollar
// ({ cizildi }); 30 sn nabız gelmezse, render süreci çökerse, sayfa yüklenemezse ya da 30 sn takılı kalırsa (unresponsive)
// sayfa yeniden yüklenir. Yeniden yüklemeden sonra sağlıklı nabız gelmeden bir hata daha olursa (art arda 2 başarısız
// yükleme) pencere GÜVENLİ KİP sayfasına (arayuz/guvenli.html) geçer: hiçbir modüle bağlı olmayan statik sayfa; "Yeniden
// yükle", "Son sağlam sürümle aç", günlük yolu ve hata özeti. electron'a doğrudan bağlı değildir: pencere, zamanlayıcı ve saat
// dışarıdan verilir (test/bekci.test.js). Pencere görünür değilken (tepside gizli, küçültülmüş) nabız aranmaz: Chromium gizli
// sayfanın zamanlayıcılarını dakikada bire indirir; görünür olunca ya da uyanınca süre baştan sayılır.

const NABIZ_SINIRI = 30000; // bu kadar nabız yoksa arayüz takılı sayılır
const KONTROL_ARALIGI = 5000;
const SAGLIK_SURESI = 60000; // sağlıklı nabızdan sonra bu kadar ayakta kalırsa başarısız yükleme sayacı sıfırlanır
const YANITSIZ_BEKLEME = 10000; // 'unresponsive' bu süre sürerse yeniden yükleme (araya 'responsive' girerse vazgeçilir)
const AZAMI_DENEME = 2;
const BIRLESTIRME = 3000; // aynı bozulmanın art arda olayları (çökme + yükleme hatası) tek hata sayılır

function bekciKur(pencere, { yaz = () => {}, guvenliAc, simdi = Date.now, zamanlayici = { kur: setTimeout, kaldir: clearTimeout, aralik: setInterval, aralikKaldir: clearInterval },
  nabizSiniri = NABIZ_SINIRI, kontrolAraligi = KONTROL_ARALIGI, saglikSuresi = SAGLIK_SURESI, yanitsizBekleme = YANITSIZ_BEKLEME } = {}) {
  const wc = pencere.webContents;
  const durum = { guvenli: false, deneme: 0, yenilenen: 0, sonNeden: null, sonNabiz: simdi(), cizildi: false, saglikli: false };
  let sonYenileme = 0, saglikZamani = null, yanitsizZamani = null, yuklemeBasi = null, durdu = false;
  const yok = () => durdu || pencere.isDestroyed?.() || wc.isDestroyed?.();
  const gorunur = () => pencere.isVisible?.() !== false && !pencere.isMinimized?.();
  const sifirlaSure = () => { durum.sonNabiz = simdi(); };

  function guvenliKip(neden) {
    if (durum.guvenli) return;
    durum.guvenli = true; durum.sonNeden = neden;
    yaz('guvenli-kip', neden);
    try { guvenliAc?.(neden); } catch (h) { yaz('guvenli-kip-hata', h?.message); }
  }

  // Bozulma bildirildi: yeniden yükle ya da (iki deneme sonuçsuzsa) güvenli kip. Dönüş: 'yenilendi' | 'guvenli' | 'atlandi'.
  function yenile(neden) {
    if (yok() || durum.guvenli) return 'atlandi';
    if (simdi() - sonYenileme < BIRLESTIRME && sonYenileme) { yaz('bekci-birlesti', neden); return 'atlandi'; }
    durum.sonNeden = neden;
    if (durum.deneme >= AZAMI_DENEME) { guvenliKip(`${neden} (${durum.deneme} yeniden yukleme sonuc vermedi)`); return 'guvenli'; }
    durum.deneme++; durum.yenilenen++; sonYenileme = simdi(); saglikZamani = null; durum.saglikli = false; durum.cizildi = false;
    sifirlaSure(); yuklemeBasi = simdi();
    yaz('bekci-yeniden-yukleme', `${neden} (deneme ${durum.deneme}/${AZAMI_DENEME})`);
    try { wc.reload(); } catch (h) { yaz('bekci-yeniden-yukleme-hata', h?.message); }
    return 'yenilendi';
  }

  // Arayüzden gelen nabız. cizildi: arayüz bir şey çizdi (kilit ekranı ya da bölüm). Çizilmeyen sayfa sağlıklı sayılmaz.
  function nabiz(veri) {
    if (yok() || durum.guvenli) return;
    sifirlaSure();
    durum.cizildi = !!veri?.cizildi;
    if (durum.cizildi && !durum.saglikli) {
      durum.saglikli = true; saglikZamani = simdi();
      if (durum.deneme) yaz('bekci-iyilesti', `deneme ${durum.deneme}`);
    }
    if (durum.saglikli && durum.deneme && simdi() - saglikZamani >= saglikSuresi) { durum.deneme = 0; yaz('bekci-sayac-sifir'); }
  }

  function kontrol() {
    if (yok() || durum.guvenli) return;
    if (!gorunur()) { sifirlaSure(); return; }
    if (durum.saglikli && durum.deneme && saglikZamani !== null && simdi() - saglikZamani >= saglikSuresi) { durum.deneme = 0; yaz('bekci-sayac-sifir'); }
    if (simdi() - durum.sonNabiz > nabizSiniri) {
      yaz('nabiz-yok', `${Math.round((simdi() - durum.sonNabiz) / 1000)} sn`);
      yenile('nabiz yok');
    } else if (!durum.cizildi && yuklemeBasi !== null && simdi() - yuklemeBasi > nabizSiniri) {
      yaz('cizim-yok', `${Math.round((simdi() - yuklemeBasi) / 1000)} sn`);
      yuklemeBasi = simdi();
      yenile('arayuz cizilmedi');
    }
  }

  wc.on('did-start-loading', () => { sifirlaSure(); yuklemeBasi = simdi(); durum.cizildi = false; });
  wc.on('render-process-gone', (_e, d) => {
    yaz('render-process-gone', `neden=${d?.reason} cikis=${d?.exitCode}`);
    if (d?.reason !== 'clean-exit') yenile(`render-process-gone: ${d?.reason}`);
  });
  wc.on('did-fail-load', (_e, kod, aciklama, url, anaCerceve) => {
    if (anaCerceve === false || kod === -3 || durum.guvenli) return; // alt çerçeve ve ERR_ABORTED hata sayılmaz
    yaz('did-fail-load', `${kod} ${aciklama} ${url}`);
    yenile(`did-fail-load: ${kod} ${aciklama}`);
  });
  wc.on('unresponsive', () => {
    yaz('unresponsive');
    if (yanitsizZamani) zamanlayici.kaldir(yanitsizZamani);
    yanitsizZamani = zamanlayici.kur(() => { yanitsizZamani = null; yenile('unresponsive'); }, yanitsizBekleme);
    yanitsizZamani?.unref?.();
  });
  wc.on('responsive', () => { yaz('responsive'); if (yanitsizZamani) { zamanlayici.kaldir(yanitsizZamani); yanitsizZamani = null; } });
  pencere.on?.('show', sifirlaSure);
  pencere.on?.('restore', sifirlaSure);

  const aralik = zamanlayici.aralik(kontrol, kontrolAraligi);
  aralik?.unref?.();
  const durdur = () => { durdu = true; zamanlayici.aralikKaldir(aralik); if (yanitsizZamani) zamanlayici.kaldir(yanitsizZamani); };
  pencere.once?.('closed', durdur);

  return {
    durum, nabiz, yenile, kontrol, durdur,
    uyandi: sifirlaSure, // bilgisayar uykudan döndü: gecikmiş zamanlayıcılar hata sayılmasın
    // Güvenli kipten "Yeniden yükle": sayaçlar sıfırlanır, çağıran sayfayı yükler.
    sifirla() { durum.guvenli = false; durum.deneme = 0; durum.saglikli = false; durum.cizildi = false; sonYenileme = 0; saglikZamani = null; sifirlaSure(); yuklemeBasi = simdi(); },
  };
}

module.exports = { bekciKur, NABIZ_SINIRI, KONTROL_ARALIGI, SAGLIK_SURESI, AZAMI_DENEME };
