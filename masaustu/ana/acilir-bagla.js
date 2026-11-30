// Açılır bildirimi uygulamaya bağlar (ana.js): pencere yöneticisi (acilir.js), sohbet olayları (acilir-olay.js), arka plan
// ölçümleri (acilir-izle.js: istasyon şeritleri, başka yuvadaki görevler) ve arayüzün görünür yerleri ('gorunur-bildir').
//
// macOS / Windows sistem bildirimleriyle ilişki: tur bitişi, izin, soru, istasyon ve uzak görev olayları YALNIZ burada
// (açılır pencerede) duyurulur; bunlar için sistem bildirimi yoktur (çift bildirim olmaz). Gelen görev (Başlat / Oku /
// Reddet düğmeli), gelen dosya ve telefondan gelen oturum komutu sistem bildirimi olarak kalır (Bildirim Merkezi'nde
// geçmişi ve düğmeleri işe yarar); onlar burada çıkmaz.

const acilirOlay = require('./acilir-olay');
const kural = require('./acilir-kural');
const sessizSure = require('./sessiz-sure');

// o: { electron: { BrowserWindow, screen, ipcMain, app }, MAC, t, ayar() (uygulama ayarı), pencere() (ana pencere ya da null),
//      ac(hedef) (Bridg3'ü öne getirip hedefi açar), hesapBilgisi(no) → { no, ad } | null (tek hesapta null),
//      istasyonlar: { tezgah, yayin } (ana/istasyon-*.js), gorev: { olcum, yerel } | null, izle: arka plan ölçümü açık mı,
//      onay: { cevapla(id, karar: 'basla' | 'reddet') → bool, kapandi(id) (kart × ile / tıklayarak kapatıldı: 15 dk sonra yeniden çıkar) } | null
//      (görev başlatma onayı kartı, onay-izleyici.js),
//      yanit: { durum(anahtar, id) → { acikIzinler, sorular } | null, izin(anahtar, id, karar), soru(anahtar, id, cevaplar) }
//      (ana.js'in sohbet-izin / sohbet-cevap yolu: sohbetteki kart da kapanır) }
function bagla(o) {
  const { electron: { BrowserWindow, screen, ipcMain, app }, MAC, t } = o;
  let gorunur = [];
  let sessizBitis = sessizSure.etkinMi(o.ayar().sessizBitis) ? Number(o.ayar().sessizBitis) : 0;
  let sessizSayisi = 0, sessizZamanlayici = null;
  const kritik = new Set();
  const sessiz = () => sessizSure.etkinMi(sessizBitis);
  function durumYayinla() {
    o.bildirimDurumu?.({ sessiz: sessiz(), sayi: sessizSayisi, kritik: kritik.size });
    acilir?.yenile();
  }
  function sessizKur(bitis) {
    const onceSessiz = sessiz();
    sessizBitis = Number(bitis) || 0;
    clearTimeout(sessizZamanlayici);
    if (sessizBitis && !sessiz()) { sessizBitis = 0; o.sessizBitisYaz?.(0); }
    if (onceSessiz && !sessiz()) sessizSayisi = 0;
    if (sessiz()) sessizZamanlayici = setTimeout(() => sessizKur(sessizBitis), Math.min(sessizSure.kalan(sessizBitis), 2147483647));
    durumYayinla();
  }
  function sessiziDegistir() {
    if (sessiz()) { sessizSayisi = 0; sessizKur(0); }
    else { const bitis = sessizSure.bitisHesapla(); o.sessizBitisYaz?.(bitis); sessizKur(bitis); acilir?.sessizeGec(); }
  }
  function kritikGuncelle(anahtar, kimlik, varMi) {
    const id = `${anahtar}:${kimlik}`;
    if (varMi) kritik.add(id); else kritik.delete(id);
    durumYayinla();
  }
  const durum = () => { const p = o.pencere(); return { pencereOdakta: !!(p && !p.isDestroyed() && p.isVisible() && p.isFocused()), gorunur }; };
  const acilir = require('./acilir').kur({
    BrowserWindow, screen, ipcMain, app, MAC, durum,
    // sessiz: deneme kopyası (BRIDG3_DENEME) ses çalmaz; kullanıcı denemeler sırasında rahatsız olmasın.
    ayar: () => { const a = o.ayar(); return { duzey: kural.duzeyCoz(a.acilirDuzey), ses: a.acilirSes !== false && !o.sessiz }; },
    sessiz, sessizdeBildirim: () => { sessizSayisi++; durumYayinla(); }, sessiziDegistir,
    ac: o.ac,
    metin: () => ({ fazla: n => t('masaustu.acilir.fazla', { n }), kapat: t('ortak.kapat'), daralt: t('masaustu.acilir.daralt'),
      birSaatSessiz: t('masaustu.acilir.bir_saat_sessiz'), sessiziKapat: t('masaustu.acilir.sessizi_kapat'),
      izinVer: t('ortak.izin_ver'), baslat: t('masaustu.acilir.baslat'), reddet: t('ortak.reddet'), bridg3te: t('masaustu.acilir.bridg3te'),
      sonuc: ad => t({ izin: 'masaustu.acilir.izin_verildi', baslat: 'masaustu.acilir.baslatildi', red: 'masaustu.acilir.reddedildi', cevap: 'masaustu.acilir.cevaplandi' }[ad] || 'masaustu.acilir.gecersiz') }),
    // Kullanıcı görev onayı kartını kapattı: onay reddedilmez, izleyici kartı süre sonra yeniden gösterir.
    kapandi: kart => { if (kart.eylem?.tur === 'onay' && kart.izinId) o.onay?.kapandi?.(kart.izinId); },
    // Karttan cevap: yalnız sohbetin hâlâ açık izin kimliğine (kural.cevapDogrula); eskimişse null.
    cevap: async (kart, cevap) => {
      // Görev başlatma onayı (onay-izleyici.js): sohbet yok; cevap istek dosyasının yanına yazılır, ilk cevap geçer.
      if (kart.eylem?.tur === 'onay') {
        const karar = cevap?.karar === 'izin' ? 'basla' : cevap?.karar === 'red' ? 'reddet' : null;
        if (!karar || !kart.izinId || !o.onay?.cevapla(kart.izinId, karar)) return null;
        return karar === 'basla' ? 'baslat' : 'red';
      }
      const d = kart.anahtar ? o.yanit.durum(kart.anahtar, kart.izinId) : null;
      const c = d && kural.cevapDogrula(kart, cevap, d);
      if (!c) return null;
      if (c.tur === 'izin') return o.yanit.izin(kart.anahtar, kart.izinId, c.karar) ? c.karar : null;
      return o.yanit.soru(kart.anahtar, kart.izinId, c.cevaplar) ? 'cevap' : null;
    },
  });

  // Arayüz görünür yerlerini bildirir ('s:<anahtar>' sohbet bölmeleri, 'i:<ad>' istasyon ekranı); yalnız ana pencereden.
  ipcMain.on('gorunur-bildir', (e, l) => {
    const p = o.pencere();
    if (!p || e.sender !== p.webContents) return;
    gorunur = (Array.isArray(l) ? l : []).slice(0, 24).map(String).filter(x => /^[si]:[\w:-]{1,80}$/.test(x));
    acilir.gorunurDegisti();
  });
  // Ayarlar'daki "Dene": örnek kart (düzey "Kapalı" ise de görünür); yalnız ana pencereden ve kilitli değilken.
  ipcMain.handle('acilir-dene', e => {
    const p = o.pencere();
    if (!p || e.sender !== p.webContents || o.ayar().acilirDuzey === 'kapali' && o.kilitli?.()) return false;
    return acilir.olay({ kimlik: 'dene', tur: 'bitti', kaynak: { simge: 'sohbet', ad: `${t('masaustu.bolum.sohbet')} · Bridg3` },
      baslik: t('masaustu.acilir.bitti'), ozet: t('masaustu.acilir.dene_ozet'), hedef: { bolum: 'ayarlar' } }, { zorla: true });
  });

  // Ana pencere öne gelince kullanıcının artık baktığı yerin kartları kapanır.
  function pencereBagla(p) { p.on('focus', () => acilir.gorunurDegisti()); }

  // Sohbet olayı (ana.js sohbetAc): kart göster / kaldır. s.istasyon: istasyon sohbeti; s.gorev: gelen görevin sohbeti.
  function sohbetOlayi(anahtar, s, e) {
    const r = acilirOlay.sohbetOlayi(e, s, { anahtar, t, hesap: o.hesapBilgisi(s.hesap) });
    if (e?.tur === 'bitti' || e?.tur === 'kapandi') {
      for (const id of [...kritik]) if (id.startsWith(`${anahtar}:`)) kritik.delete(id);
      durumYayinla();
    }
    if (!r) return;
    if (r.kaldir) { kritikGuncelle(anahtar, e.id, false); acilir.kaldir(r.kaldir); return; }
    if (e.tur === 'izin') kritikGuncelle(anahtar, e.id, true);
    // Tur bitti: o sohbetin bekleyen izin kartı kalmaz.
    if (e.tur === 'bitti' || e.tur === 'kapandi') {
      acilir.kaldirSuz(x => x.kimlik.startsWith(`izin:${anahtar}:`));
    }
    acilir.olay(r.goster);
  }
  // Sohbetten (ya da telefondan) cevaplandı: kart kapanır. Karttan cevaplanıyorsa kart sonucu gösterip kendisi kapanır.
  const izinCevaplandi = (anahtar, id) => { kritikGuncelle(anahtar, id, false); const k = `izin:${anahtar}:${id}`; if (!acilir.yigin.bul(k)?.sonuc) acilir.kaldir(k); };
  const sohbetKapandi = anahtar => {
    for (const id of [...kritik]) if (id.startsWith(`${anahtar}:`)) kritik.delete(id);
    durumYayinla();
    return acilir.kaldirSuz(x => x.anahtar === anahtar);
  };

  // Arka plan ölçümleri: Tezgâh (kargolanacak sipariş), Yayın Merkezi (onay bekleyen gönderi, kanal hatası), uzak görev.
  let izleyici = null;
  if (o.izle) {
    const { tezgah, yayin } = o.istasyonlar;
    izleyici = require('./acilir-izle').izle({
      istasyonlar: [
        { ad: 'tezgah', olcum: () => tezgah.serit(), olaylar: kural.tezgahOlaylari },
        { ad: 'yayin', olcum: () => yayin.olaySerit(), olaylar: kural.ymOlaylari },
      ],
      aktif: ad => o.istasyonAktif?.(ad) !== false,
      gorev: o.gorev,
      // İşçi (uzak) görev kartı varsayılan kapalı (kullanıcı 19 Eki: "alt ajanların görevleri bildirim olarak gelmesin");
      // görevler İşçiler ekranında görünür. Açmak için ayar: gorevBildirimi = true.
      olay: x => {
        if (!x.istasyon && o.ayar?.().gorevBildirimi !== true) return;
        acilir.olay(x.istasyon ? acilirOlay.istasyonKarti(x, { t }) : acilirOlay.gorevKarti(x, { t }));
      },
    });
  }
  // Canlı haber: görev değiştiyse uzak görevler hemen okunur.
  const canliOlay = x => { if (x?.tur === 'degisti' && (!x.kaynak || x.kaynak === 'gorev')) izleyici?.gorevHaberi(); };

  sessizKur(sessizBitis);
  // Görev başlatma onayı kartı (onay-izleyici.js): kural geçmezse (kapalı düzey, kilit) false döner; izleyici yeniden dener.
  const onayGoster = k => acilir.olay(require('./onay-izleyici').kart(k, { t }));
  const onayKaldir = id => acilir.kaldir(require('./onay-izleyici').kimlik(id));
  return { acilir, pencereBagla, sohbetOlayi, onayGoster, onayKaldir, izinCevaplandi, sohbetKapandi, canliOlay, sessiziDegistir,
    kapat: () => { clearTimeout(sessizZamanlayici); izleyici?.kapat(); acilir.kapat(); } };
}

module.exports = { bagla };
