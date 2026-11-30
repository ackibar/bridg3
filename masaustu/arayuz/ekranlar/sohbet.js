// Sohbet (VS Code'un yerine): solda oturumlar (açık sohbetler + ~/.claude/projects dökümleri), sağda 1..4 sohbet
// bölmesi (1 tam genişlik, 2 yan yana, 3 üstte iki + altta tam, 4 ise 2x2 ızgara) ve altta açılıp kapanan terminal.
// Hedef "bu makine" ise claude bu makinede kalıcı oturumla çalışır; başka cihaz seçilirse görev olarak gider.

import { esc, simge, once, modelAdi, MODEL_ADI, eforAdlari, kipAdlari, bildir, hataBildir, hesapRengi, gerekce, secimHatasi, medyaAdresi, seyrekle } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { olayDinle } from '/ortak/canli.js';
import { mesajZamani } from '../bilesen/mesaj-altbilgisi.mjs';
import { metinCiz } from '../bilesen/mesaj.js';
import { ekCipi, mesajEkleri } from '../bilesen/ek.js';
import { gorselGorevi, gorselKipDurumu } from '../bilesen/gorsel-kip.mjs';
import { medyaKartlari, medyaDavranisi } from '../bilesen/medya-karti.js';
import { goruntuleyiciAc } from '../bilesen/medya-goruntuleyici.js';
import { gorselDugmesiPasifMi, gorselBasligi, gorselSonucuCoz, dosyaAdi } from '../bilesen/gorsel-uret.js';
import { gorevGerekenleri } from '../bilesen/gorev-gerekenleri.mjs';
import { terminalPaneli } from '../bilesen/terminal.js';
import { grupOzeti } from '../bilesen/arac-grup.js';
import { altKartYoneticisi } from '../bilesen/alt-ajan-karti.js';
import { durumAdimlari } from '../bilesen/durum-adimlar.js';
import { durumIsciler } from '../bilesen/durum-isciler.js';
import { oturumDuzeni } from '../bilesen/oturum-listesi-arayuz.js';
import { oturumArsivi } from '../bilesen/oturum-arsiv-arayuz.js';
import { kaldiginIsler } from '../bilesen/kaldigin-isler.js';
import { gorevGrubu } from '../bilesen/gorev-grubu.js';
import { isciGrubu } from '../bilesen/isci-grubu.js';
import { oturumArama } from '../bilesen/oturum-arama.js';
import { sekmeCubugu } from '../bilesen/sekme-cubugu.js';
import { soruKarti } from '../bilesen/soru-karti.js';
import { metinEkle } from '../bilesen/ses.js';
import { canliKayitBaslat } from '../bilesen/ses-canli-kayit.js';
import { cokHesap, yerelHesap, yerelHesaplar, yerelHesapAdi, hesapRozeti, sonHesap, yerelHesapNo, yerelHesapHedef } from '../bilesen/hesap.js';
import { yerelCliTuru, hedefSatirlari } from '../bilesen/hesap-secim.js';
import { baglamYonetici } from '../bilesen/baglam-cipi.js';
import { secimDenetimi } from '../bilesen/secim-paneli.js';
import { otomatikModelSec, modelEtiketiHtml } from '../bilesen/otomatik-model.js';
import { devamMetni, devamHedefi, gorevAdimi } from '../bilesen/gorev-takip.js';
import { hedefTuru, secenekler as modelSecenekleri, varsayilanSecim as saglayiciVarsayilani, listeAdi } from '../bilesen/model-secenek.js';
import { telefonOlayiCoz } from '../bilesen/telefon-mesaj.js';
import { AZAMI_BOLME, DEPO_ANAHTARI, izgaraTanimi, durumKur, bolmeEkle, bolmeKapat, bolmeSec, bolmeleriOku, bolmeleriYaz, bolmeBaslikMetni } from '../bilesen/bolmeler.js';
import { alttaMi, kaydirmaYenile } from '../bilesen/akis-kaydirma.js';
import { kotaKartiEkle } from '../bilesen/kota-gecis-karti.js';
import { topluCizim, girdiZamanlayici, degisinceYaz, kutuBoyutlayici } from '../bilesen/cizim-zamanlama.mjs';

const AZAMI = 100 * 1024 * 1024;

export function sohbetEkrani(kok, u) {
  const gorunumler = new Map(); // anahtar (açık sohbet) ya da "g:<oturum>" (yalnız geçmiş) → görünüm
  let gecmisListe = [], gecmisHarita = new Map(), cihazlar = [], hesapListe = [], benimAdim = null, benimHesap = null;
  const gecmisHaritaYenile = () => { gecmisHarita = new Map(gecmisListe.map(x => [x.id, x])); };
  // Nokta her yerde hesabın rengi: bu makine kendi hesabının, otomatik nötr (gri), hesap kendi rengi.
  // Bu makinede iki hesap varsa (bilesen/hesap.js) yerel sohbetin rengi seçilen yerel hesabın sunucudaki hesabından.
  const yerelSunucuHesabi = no => (!cokHesap(u) ? benimHesap
    : cihazlar.find(c => c.ad === yerelHesap(u, no)?.cihaz)?.hesap || (Number(no || 1) === 1 ? benimHesap : null));
  const hedefRengi = (h, no) => (h === 'otomatik' ? '' : hesapRengi(hesapListe, h === 'yerel' ? yerelSunucuHesabi(no) : h));
  // Yerel sohbetin yer adı: tek hesapta "Hesap 1 · Mac" (benimAdim), iki hesapta seçilen hesabınki.
  const yerelAd = no => (cokHesap(u) ? yerelHesapAdi(u, no || 1, cihazlar) : benimAdim || t('masaustu.bu_makine'));
  const varsayilanSecim = () => ({ hedef: 'yerel', hesap: sonHesap(u), model: u.ayar.model, efor: u.ayar.efor, kip: u.ayar.kip, cwd: u.ayar.cwd });

  kok.innerHTML = `<div class="sohbet">
    <aside class="oturumlar"><div class="serit"></div><button type="button" class="oturumlar-serit" data-panel-serit hidden></button>
      <div class="bas-o"><h2>${t('masaustu.sohbet.oturumlar')}</h2><div class="bas-o-eylem"><button class="yuvarlak ince" id="yeni" type="button" title="${esc(t('masaustu.sohbet.yeni_sohbet'))}" aria-label="${esc(t('masaustu.sohbet.yeni_sohbet'))}">${simge('arti', 18)}</button><button class="yuvarlak ince panel-daralt" id="panelDaralt" data-panel-daralt type="button"></button></div></div>
      <div id="baglamToplam"></div><div id="bekciDurum"></div>
      <div class="ara-kutu"><input class="oturum-ara" id="ara" type="search" placeholder="${esc(t('masaustu.sohbet.ara'))}" aria-label="${esc(t('masaustu.sohbet.ara'))}" title="${esc(t('masaustu.sohbet.ara_ipucu', { tus: u.kopru.platform === 'darwin' ? '⌘K' : 'Ctrl+K' }))}"></div>
      <div class="gelen-sohbet" data-gelen-yuva></div>
      <div data-isci-yuva></div>
      <div data-gorev-yuva></div>
      <div data-kaldigin-yuva hidden></div>
      <div class="oturum-liste" id="liste"></div>
      <div class="oturumlar-tutamak" data-panel-tutamak title="${esc(t('masaustu.terminal.boyutlandir'))}"></div></aside>
    <div class="sohbet-sag">
      <div class="serit"></div>
      <div class="bolmeler" id="bolmeler" data-adet="1" data-duzen="tek"></div>
      <div id="terminal" hidden></div>
    </div></div>`;
  const $ = s => kok.querySelector(s);
  u.gelenYuva?.('sohbet', $('[data-gelen-yuva]')); // gelen görev kartları (bilesen/gelen-gorev.js)
  const isciler = isciGrubu(u, $('[data-isci-yuva]')); // katlanır İşçiler grubu
  const gorevler = gorevGrubu(u, $('[data-gorev-yuva]'), { yenile: () => isciYenile() }); // katlanır Görevler grubu
  const baglam = baglamYonetici(u, {
    toplamEl: $('#baglamToplam'),
    bekciEl: $('#bekciDurum'),
    yenile: () => {
      baglam.uygula($('#liste'));
    },
  });
  const bolmelerEl = $('#bolmeler');
  const acikBolmeler = [];
  // Düzen kullanıcıya göre saklanır: kullanıcı geçişinde öbürünün açık sohbetleri geri yüklenmez.
  const depoAnahtari = u.ayar.kullanici ? `${DEPO_ANAHTARI}.${u.ayar.kullanici}` : DEPO_ANAHTARI;
  let bolmeDurum = bolmeleriOku(window.localStorage, depoAnahtari);
  const etkinBolme = () => acikBolmeler[bolmeDurum.etkin] || acikBolmeler[0] || null;
  // Liste düzeni (gruplar, etiketler, sabitlenenler): satırın oturumu, son etkinliği (açık sohbet: şimdi), klasörü ve
  // tek satırın işaretleri (çalışıyor / izin, sahibi). Liste dizilince sekme çubuğu da tazelenir (aşağıda kurulur).
  let sekme = null;
  // Tek arama kutusu oturum listesini süzer.
  const arama = oturumArama(u, { kutu: $('#ara'), panel: $('.oturumlar'), liste: $('#liste'), degisti: () => listeCiz() });
  const duzen = oturumDuzeni(u, { liste: $('#liste'), arama, adlandir: oturumuAdlandir, devamNotuylaYeni: ayniOturumdaDevam, baskaCihazdaDevam, yenile: () => listeCiz(), uygulandi: () => sekme?.ciz(), ekMenu: a => [...(sekme?.ekMenu(a) || []), ...oncekiMenu(a)], silMenu: a => arsiv?.menu(a) || [], bilgi: anahtar => {
    const g = gorunumler.get(anahtar) || [...gorunumler.values()].find(v => v.uzakGorev === anahtar);
    const oturum = anahtar.startsWith('g:') ? anahtar.slice(2) : g?.oturum || null;
    const o = oturum ? gecmisHarita.get(oturum) || null : null;
    const acik = !!g && !anahtar.startsWith('g:');
    const uzak = !!(o?.uzak || g?.uzak);
    const uzakDurum = g?.uzakDurum || o?.durum || 'kapandi';
    // gorev: görev oturumu (döküm ya da kendiliğinden başlayan gelen görev); gorevElle: Başlat ile açılan gelen görev.
    return { oturum, baslik: g?.baslik || o?.baslik || '', ilkBaslik: o?.ilkBaslik || '', kelimeler: o?.kelimeler || [], guncel: acik ? Date.now() : o?.guncel, cwd: o?.cwd || g?.cwd || '', model: modelAdi(o?.model || g?.model), acik,
      mesgul: acik ? !!g.mesgul : (uzak && uzakDurum === 'calisiyor'),
      izin: acik ? !!g.izinler?.size : (uzak && uzakDurum === 'onay'),
      kullanici: o?.kullanici || null, gorev: !!o?.gorev || !!o?.isci || g?.gorev === 'oto', gorevElle: g?.gorev === 'elle',
      uzak, cihaz: o?.cihaz || g?.uzakCihaz || null, makine: o?.makine || g?.uzakMakine || null };
  } });
  // Devam oturumunun satırı (devir zinciri; eski oturum listede ayrı satır değil): sağ tıkta önceki oturumu açma.
  function oncekiMenu(anahtar) {
    const id = anahtar.startsWith('g:') ? anahtar.slice(2) : gorunumler.get(anahtar)?.oturum;
    const onceki = id && gecmisHarita.get(id)?.oncekiler?.[0];
    return onceki ? [{ ad: t('masaustu.sekme.onceki_oturum'), yap: () => etkinBolme()?.sec(`g:${onceki}`) }] : [];
  }
  // Oturum arşivi: sağ tıkta Özetle ve sil / Sil, N günden eskileri temizle, arşiv / not zayıf etiketi, not görünümü (bilesen/oturum-arsiv-arayuz.js).
  const arsiv = oturumArsivi(u, { liste: $('#liste'), yenile: () => listeYenile(), notlaBaslat: r => etkinBolme()?.devamNotuylaBaslat({ ...r, oturum: undefined, eskiOturum: null }),
    bilgi: anahtar => {
      const id = anahtar.startsWith('g:') ? anahtar.slice(2) : null, o = id ? gecmisHarita.get(id) || null : null;
      if (id) return { oturum: id, baslik: o?.baslik || '', arsiv: !!o?.arsiv, notZayif: !!o?.notZayif, acik: false, uzak: !!o?.uzak };
      // Bölmesi kapatılmış ama süreci hâlâ açık oturum (listede mavi noktalı): boşta ve hiçbir bölmede görünmüyorsa silinebilir;
      // silmeden önce süreç kapatılır (once), yoksa ana süreç "çalışan oturum" diye reddeder.
      const g = gorunumler.get(anahtar), go = g?.oturum && gecmisHarita.get(g.oturum);
      const gorunur = !!g?.bolme && !g.bolme.kapali && acikBolmeler.includes(g.bolme);
      if (!g?.oturum || !g.anahtar || g.uzak || g.uzakGorev || g.mesgul || g.izinler?.size || gorunur) return { oturum: null, acik: true };
      return { oturum: g.oturum, baslik: g.baslik || go?.baslik || '', arsiv: !!go?.arsiv, notZayif: !!go?.notZayif, acik: false, uzak: false,
        once: async () => { await u.kopru.sohbetKapat(g.anahtar); for (const [k, v] of gorunumler) if (v === g) gorunumler.delete(k); } };
    } });
  // Devam notuyla devam: aynı oturum açılır ve /compact gönderilir; yeni oturum açılmaz, ad ve geçmiş kalır (oturum kuralı, 26 Eki).
  async function ayniOturumdaDevam(oturum) {
    if (!oturum) return;
    try { await (etkinBolme() || acikBolmeler[0])?.ayniOturumdaOzetle(oturum); } catch (e) { hataBildir(e); }
  }
  // Başka cihazda devam et: devam notu (ucuz model) Drive'a ve sunucuya yazılır; öbür cihazda "Kaldığın işler"de görünür.
  async function baskaCihazdaDevam(oturum) {
    if (!oturum) return;
    bildir(t('masaustu.sohbet.devam_notu_hazirlaniyor'));
    try {
      const r = await u.kopru.baskaCihazdaDevam(oturum);
      bildir(t(r?.git?.dal ? 'masaustu.kaldigin.yazildi_git' : 'masaustu.kaldigin.yazildi', { dal: r?.git?.dal || '' }));
    } catch (e) { hataBildir(e); }
  }
  // Kaldığın işler (başka cihazda bırakılanlar): tam geçmişle aynı oturum ya da notla yeni sohbet.
  const kaldigin = kaldiginIsler(kok.querySelector('[data-kaldigin-yuva]'), u, {
    oturumAc: async oturum => { await listeYenile(); await etkinBolme()?.sec(`g:${oturum}`); },
    notlaBaslat: async r => { const b = etkinBolme() || acikBolmeler[0]; if (b) await b.devamNotuylaBaslat({ ...r, oturum: undefined, eskiOturum: null }); },
  });
  // Yeniden adlandırma (ana süreç dökümüne custom-title yazar; telefon ve sekmeler aynı adı görür). Boş ad varsayılan.
  async function oturumuAdlandir(oturum, ad) {
    const { baslik } = await u.kopru.oturumAdi(oturum, ad);
    for (const g of gorunumler.values()) if (g.oturum === oturum) { g.baslik = baslik; g.bolme?.ustCiz(); }
    const o = gecmisHarita.get(oturum);
    if (o) o.baslik = baslik;
    listeCiz();
  }

  // --- Terminal paneli ---
  const termKok = $('#terminal');
  const terminal = terminalPaneli(termKok, u, { kapandi: () => terminalGoster(false) });
  async function terminalGoster(acik) {
    termKok.hidden = !acik;
    kok.querySelectorAll('[data-b="terminalAc"]').forEach(b => b.classList.toggle('acik', acik));
    if (acik) await terminal.hazirla();
    u.kopru.ayarYaz({ terminalAcik: acik });
  }

  // --- Görünüm: bir sohbetin akışı ---
  function yeniGorunum(o) {
    const s = varsayilanSecim();
    const g = { anahtar: null, oturum: null, baslik: t('masaustu.sohbet.yeni_sohbet'), cwd: s.cwd, model: s.model, efor: s.efor, kip: s.kip, hedef: 'yerel', hesap: s.hesap,
      elleModel: false, mesgul: false, canli: null, canliMetin: '', araclar: new Map(), izinler: new Map(), gosterge: null, bolme: null, ...o };
    if (String(g.hedef || '').startsWith('makine:')) g.hedef = 'otomatik';
    g.el = document.createElement('div');
    g.el.className = 'akis-ic';
    return g;
  }
  // Durum göstergesi: ayar durumGosterge 'adimlar' (bilesen/durum-adimlar.js) ya da 'sade' (eski üç nokta + tek kelime).
  const adimlar = durumAdimlari({ t, ayar: () => u.ayar.durumGosterge, dil: () => u.ayar.dil,
    hesapAdi: g => (cokHesap(u) && g.hesap ? t('masaustu.profil.hesap', { no: g.hesap }) : '') });
  const gosterge = g => {
    if (!g.mesgul) { g.gosterge?.remove(); g.gosterge = null; adimlar.kaldir(g); arkaCiz(g); return; }
    if (!g.gosterge) g.gosterge = document.createElement('div');
    if (g.gosterge.parentNode !== g.el || g.gosterge.nextSibling !== arkaSinir(g)) g.el.insertBefore(g.gosterge, arkaSinir(g));
    if (!adimlar.ciz(g)) {
      g.gosterge.className = 'dusunuyor'; g.gosterge.onclick = null;
      degisinceYaz(g.gosterge, 'innerHTML', `<span class="noktalar"><i></i><i></i><i></i></span>${g.durumYazi || t('masaustu.sohbet.dusunuyor')}`);
    }
    arkaCiz(g); // ana oturum satırı tur başlayınca gelir
  };
  // Arka planda süren işçiler (bilesen/durum-isciler.js): tur bitse de görünür; her zaman akışın en altında, adım çizgisinin altında.
  const arkaPlan = durumIsciler({ t, ayar: () => u.ayar.durumGosterge, dil: () => u.ayar.dil,
    hesapAdi: g => (cokHesap(u) && g.hesap ? t('masaustu.profil.hesap', { no: g.hesap }) : '') });
  const arkaSinir = g => (g.arkaEl?.parentNode === g.el ? g.arkaEl : null);
  const altSinir = g => g.gosterge || arkaSinir(g);
  const cizimGorunur = g => !document.hidden && !kok.hidden && g.el.isConnected;
  function saatleriDurdur(g) {
    clearInterval(g.arkaTik); g.arkaTik = null;
    adimlar.duraklat(g);
  }
  function saatleriYenile() {
    for (const g of gorunumler.values()) {
      if (!cizimGorunur(g)) saatleriDurdur(g);
      else { arkaCiz(g); if (g.mesgul) gosterge(g); }
    }
  }
  document.addEventListener('visibilitychange', saatleriYenile);
  function arkaCiz(g) {
    const h = arkaPlan.html(g, { sabitSure: true });
    if (!h) { clearInterval(g.arkaTik); g.arkaTik = null; g.sonArkaHtml = ''; g.arkaEl?.remove(); g.arkaEl = null; return; }
    if (!g.arkaEl) {
      g.arkaEl = document.createElement('div');
      g.arkaEl.className = 'durum-isciler';
      g.arkaEl.onclick = ev => { const k = ev.target.closest?.('[data-kapat]'); if (!k) return; arkaPlan.kapat(g, k.dataset.kapat); arkaCiz(g); };
    }
    if (g.sonArkaHtml !== h) { g.arkaEl.innerHTML = h; g.sonArkaHtml = h; }
    arkaPlan.sureleriYenile(g.arkaEl);
    if (g.arkaEl.parentNode !== g.el || g.arkaEl.nextSibling) g.el.append(g.arkaEl);
    if (!arkaPlan.saatGerekli(g)) { clearInterval(g.arkaTik); g.arkaTik = null; }
    else if (cizimGorunur(g)) g.arkaTik ??= setInterval(() => {
      if (cizimGorunur(g)) arkaCiz(g); else saatleriDurdur(g);
    }, 1000); // yalnız görünen işçinin süresi canlı; yeşil satırlar düşer
  }
  document.addEventListener('durum-gosterge-degisti', () => { for (const g of gorunumler.values()) { arkaCiz(g); if (g.mesgul) gosterge(g); } });

  function ekle(g, html) {
    const e = document.createElement('div');
    e.innerHTML = html;
    const n = e.firstElementChild;
    const siradaMi = n.classList.contains('sirada');
    if (siradaMi) g.siradaSayi = (g.siradaSayi || 0) + 1;
    // Süren turun çıktısı sıradaki mesajların üstüne girer; "Sırada" balonları akışın sonunda kalır.
    const ilkSira = !siradaMi && g.siradaSayi ? g.el.querySelector(':scope > .ben.sirada') : null;
    g.el.insertBefore(n, ilkSira || altSinir(g));
    budala(g);
    return n;
  }
  // DOM'da son DOM_SINIR öge kalır; eskiler g.eski'de bekler (sonu en yeni), yukarı kaydırınca parça parça geri gelir.
  // Kullanıcı yukarıda okurken budanmaz (kayma olmasın); alta inince sıradaki eklemede budanır.
  const DOM_SINIR = 50, ESKI_PARCA = DOM_SINIR;
  function budala(g) {
    if (g.el.children.length <= DOM_SINIR || (g.bolme && !g.bolme.altta())) return;
    g.eski ??= [];
    while (g.el.children.length > DOM_SINIR) {
      const n = g.el.firstElementChild;
      if (n === g.gosterge || n === g.arkaEl || n === g.canli || n.classList.contains('sirada')) break;
      g.eski.push(n); n.remove();
    }
  }

  // Sıradaki (claude'a yazılmış ama henüz işlenmemiş) mesajların "Sırada" işareti kalkar.
  const siradakileriAc = g => { if (!g.siradaSayi) return; g.siradaSayi = 0; g.el.querySelectorAll('.ben.sirada').forEach(n => { n.classList.remove('sirada'); n.querySelector('.sirada-e')?.remove(); }); };

  function olayUygula(g, e, { gecmis = false, canli = false } = {}) {
    const b = g.bolme;
    const asagiKal = gecmis || (b && b.altta());
    // Tur bittikten sonra gelen etkinlik: claude sıradaki mesajla yeni tura başladı.
    if (!gecmis && !g.mesgul && ['parca', 'dusunuyor', 'metin', 'arac', 'izin'].includes(e.tur)) g.mesgul = true;
    switch (e.tur) {
      case 'basladi': if (e.oturum) { g.oturum = e.oturum; if (!gecmis) durumKaydet(); } break;
      case 'ben': {
        const ben = telefonOlayiCoz(e);
        if (!ben) break;
        if (ben.telefon) {
          if (g.sonTelefon === ben.metin) break;
          g.sonTelefon = ben.metin;
          g.canli = null;
        } else {
          g.sonTelefon = null;
        }
        mesajIsaretle(g, ekle(g, `<div class="ben${ben.sirada ? ' sirada' : ''}${ben.telefon ? ' telefon' : ''}">${ben.telefon ? `<span class="tel-etiket">${esc(ben.etiket)}</span>` : ''}${ben.ekler?.length ? mesajEkleri(ben.ekler) : ''}<div class="balon">${esc(ben.metin)}</div>${ben.model ? modelEtiketiHtml(ben.model, MODEL_ADI) : ''}${ben.sirada ? `<span class="sirada-e">${t('masaustu.sohbet.sirada')}</span>` : ''}</div>`), { ...ben, timestamp: e.timestamp });
        if (/^\/compact\b/i.test(ben.metin)) {
          g.kompaktDurum?.remove();
          g.kompaktDurum = ekle(g, `<div class="bilgi-satir kompakt-durum">${esc(t('masaustu.sohbet.sikistiriliyor'))}</div>`);
        }
        break;
      }
      case 'ben-islendi': {
        // claude sıradaki mesajı şimdi okudu (çoğu kez tur ortasında): balon, o ana kadarki çıktının altına iner.
        const n = g.el.querySelector(':scope > .ben.sirada');
        if (!n) break;
        n.classList.remove('sirada'); n.querySelector('.sirada-e')?.remove();
        g.siradaSayi = Math.max(0, (g.siradaSayi || 1) - 1);
        g.el.insertBefore(n, (g.siradaSayi ? g.el.querySelector(':scope > .ben.sirada') : null) || altSinir(g));
        g.canli = null; // sonraki metin balonun altında yeni cevap olarak başlar
        break;
      }
      case 'parca':
        g.sonTelefon = null;
        if (!g.canli) { g.canli = ekle(g, '<div class="cevap"></div>'); g.canliMetin = ''; }
        g.canliMetin += e.metin;
        g.durumYazi = t('masaustu.sohbet.yaziyor');
        cizSonra(g);
        break;
      case 'metin':
        g.sonTelefon = null;
        if (g.canli) { g.canli.innerHTML = `${metinCiz(e.metin)}${e.model ? modelEtiketiHtml(e.model, MODEL_ADI) : ''}`; mesajIsaretle(g, g.canli, e); g.canli = null; g.canliMetin = ''; }
        else mesajIsaretle(g, ekle(g, `<div class="cevap">${metinCiz(e.metin)}${e.model ? modelEtiketiHtml(e.model, MODEL_ADI) : ''}</div>`), e);
        break;
      case 'dusunuyor': if (!g.canli) g.durumYazi = t('masaustu.sohbet.dusunuyor'); break;
      case 'arac': {
        g.canli = null;
        // Agent / Task aracı: satır yerine katlanabilir alt ajan kartı (adımları alt-* olaylarıyla dolar).
        if (e.alt) { altKartlari(g).ac(e); g.durumYazi = t('masaustu.sohbet.calisiyor'); break; }
        const n = aracGrubu(g).querySelector('.arac-liste').appendChild(document.createElement('div'));
        n.className = `arac ${gecmis ? 'bitti' : 'bekliyor'}`;
        n.dataset.ad = e.ad || String(e.ozet).split(':')[0];
        n.innerHTML = `<i></i><span>${esc(e.ozet)}</span>`;
        g.araclar.set(e.id, n);
        grupCiz(n);
        g.durumYazi = t('masaustu.sohbet.calisiyor');
        break;
      }
      case 'alt-metin': case 'alt-arac': case 'alt-arac-sonuc': case 'alt-bitti': altKartlari(g).olay(e); break;
      case 'arac-sonuc': { if (g.altKart?.olay(e)) break; const n = g.araclar.get(e.id); if (n) { n.className = `arac ${e.hata ? 'hata' : 'bitti'}`; grupCiz(n); } break; }
      case 'izin': {
        if (e.sorular || e.arac === 'AskUserQuestion') { g.izinler.set(e.id, soruKarti(e, { ekle: h => ekle(g, h), anahtar: () => g.anahtar, kopru: u.kopru, kapat: y => izinKapat(g, e.id, y) })); g.durumYazi = t('masaustu.sohbet.izin_bekliyor'); break; }
        const n = ekle(g, `<div class="izin-k" data-izin-id="${esc(e.id)}">
          <div class="satir"><span class="nokta turuncu"></span><b>${t('masaustu.sohbet.izin_istiyor', { arac: esc(e.arac) })}</b></div>
          ${e.aciklama ? `<div class="bilgi-satir">${esc(e.aciklama)}</div>` : ''}
          <div class="eylem">${esc(e.girdi?.command || e.girdi?.file_path || e.ozet)}</div>
          <div class="satir"><button class="dugme turuncu kucuk" data-karar="izin">${t('ortak.izin_ver')}</button><button class="dugme bos-d kucuk" data-karar="red">${t('ortak.reddet')}</button></div></div>`);
        n.querySelectorAll('[data-karar]').forEach(d => d.onclick = async () => {
          try { await u.kopru.sohbetIzin(g.anahtar, e.id, d.dataset.karar); izinKapat(g, e.id, t(d.dataset.karar === 'izin' ? 'masaustu.sohbet.izin_verildi' : 'ortak.reddedildi')); }
          catch (x) { hataBildir(x); }
        });
        g.izinler.set(e.id, n);
        g.durumYazi = t('masaustu.sohbet.izin_bekliyor');
        break;
      }
      case 'izin-iptal': izinKapat(g, e.id, t('masaustu.sohbet.gerekmiyor')); break;
      case 'izin-karar': izinKapat(g, e.id, t(e.karar === 'izin' ? 'masaustu.sohbet.izin_verildi' : 'ortak.reddedildi')); break;
      case 'kota-gecis': kotaKartiEkle(g, e, { ekle, kopru: u.kopru, hata: hataBildir }); break;
      case 'medya': ekle(g, `<div class="cevap">${medyaKartlari(e.ogeler)}</div>`); break;
      case 'bitti':
        g.mesgul = false; g.canli = null; g.sonTelefon = null; siradakileriAc(g);
        if (e.oturum) { g.oturum = e.oturum; if (!gecmis) durumKaydet(); }
        for (const n of g.araclar.values()) if (n.classList.contains('bekliyor')) { n.className = 'arac bitti'; grupCiz(n); }
        g.altKart?.turBitti();
        if (e.hata && e.sonuc) ekle(g, `<div class="hata-satir">${esc(e.sonuc)}</div>`); // durdurmada sonuç boş gelir
        break;
      case 'kapandi':
        g.mesgul = false; g.canli = null; g.sonTelefon = null; siradakileriAc(g);
        if (e.hata) ekle(g, `<div class="hata-satir">${t('masaustu.sohbet.claude_kapandi', { hata: esc(e.hata) })}</div>`);
        break;
      case 'komut-cikti':
        if (e.metin) {
          g.kompaktDurum?.remove(); g.kompaktDurum = null;
          ekle(g, `<div class="komut-cikti"><span>${esc(e.metin)}</span></div>`);
        }
        break;
      case 'kompakt-bitti':
        if (g.kompaktDurum) g.kompaktDurum.textContent = t('masaustu.sohbet.sikistirildi');
        else ekle(g, `<div class="bilgi-satir">${esc(t('masaustu.sohbet.sikistirildi'))}</div>`);
        g.kompaktDurum = null;
        break;
      case 'bilgi': ekle(g, `<div class="bilgi-satir">${esc(e.metin)}</div>`); break;
    }
    if (!gecmis) adimlar.olay(g, e);
    arkaPlan.olay(g, e, { gecmis, canli }); // g.anaModel bu olayda set edilir; gösterge onu okumadan önce
    if (!gecmis) gosterge(g);
    if (e.tur === 'arac-sonuc' && (e.gorev || e.havuz)) gorevYoklaKur(); // gorev_gonder / havuz dagit: işçinin durumu yoklamadan izlenir
    if (!gecmis && ['arac', 'arac-sonuc', 'alt-bitti', 'kapandi', 'bitti'].includes(e.tur)) arkaCiz(g); // yalnız canlı olaylarda; geçmiş yüklenince goster() çizer
    if (b) { b.dugmeler(); b.yeniIcerik(!gecmis && !asagiKal); if (asagiKal) b.asagi(); }
  }
  // Görünümün alt ajan kartları (bilesen/alt-ajan-karti.js); kartın açık/kapalı durumu yeniden çizimde korunur.
  const altKartlari = g => (g.altKart ??= altKartYoneticisi({ ekle: h => ekle(g, h), t }));
  // Arka arkaya gelen araç satırları tek bir açılır-kapanır özet satırında toplanır (varsayılan kapalı;
  // kapalıyken yalnız süren adım görünür). Araya metin ya da izin kartı girince yeni grup başlar.
  function aracGrubu(g) {
    const sonraki = (g.siradaSayi ? g.el.querySelector(':scope > .ben.sirada') : null) || altSinir(g);
    const onceki = sonraki ? sonraki.previousElementSibling : g.el.lastElementChild;
    if (onceki?.classList.contains('arac-grup')) return onceki;
    return ekle(g, '<div class="arac-grup kapali"><button type="button" class="arac-ozet"><span class="ok"></span><span class="oz"></span></button><div class="arac-liste"></div></div>');
  }
  // Geçmişte yüzlerce ardışık araç olayı aynı grubu değiştirir; son durum
  // çizilmeden önce bir kez özetlenir (N olay için N tam DOM taraması yerine).
  const grupCizSonra = topluCizim(grup => {
    const l = [...grup.querySelectorAll('.arac')];
    const { adim, sayim, suren, hata } = grupOzeti(l.map(n => ({ ad: n.dataset.ad, durum: ['bekliyor', 'hata'].find(d => n.classList.contains(d)) || 'bitti' })));
    grup.classList.toggle('tek', l.length === 1);
    grup.querySelector('.oz').innerHTML = esc(t('masaustu.sohbet.arac_ozet', { n: adim, sayim }))
      + (suren ? ` · <em>${t('masaustu.calisiyor')}</em>` : '') + (hata ? ` · <span class="nokta kirmizi kucuk"></span><b class="hata-y">${t('masaustu.sohbet.hata_sayisi', { n: hata })}</b>` : '');
  });
  function grupCiz(satir) { grupCizSonra(satir.closest('.arac-grup')); }
  const hamMesajMetni = new WeakMap();
  function mesajAltbilgisi(n, e) {
    const tarih = e.timestamp ? new Date(e.timestamp) : new Date();
    const istamp = Number.isNaN(tarih.getTime()) ? new Date() : tarih;
    const dil = u.ayar.dil === 'en' ? 'en-GB' : 'tr-TR';
    const gorunen = mesajZamani(istamp, new Date(), dil);
    n.insertAdjacentHTML('beforeend', `<div class="mesaj-alt"><time datetime="${istamp.toISOString()}">${esc(gorunen)}</time><button type="button" data-mesaj-kopyala aria-label="${esc(t('ortak.kopyala'))}" title="${esc(t('ortak.kopyala'))}">⧉</button><span class="kopya-durum" aria-live="polite"></span></div>`);
  }
  function mesajIsaretle(_g, n, e) {
    if (typeof e.metin === 'string') hamMesajMetni.set(n, e.metin);
    mesajAltbilgisi(n, e);
  }
  function izinKapat(g, id, yazi) {
    const n = g.izinler.get(id);
    if (!n) return;
    n.classList.add('karar');
    n.querySelector('.satir:last-child').innerHTML = `<span class="ipucu">${esc(n.dataset.kapanis || yazi)}</span>`; // soru kartı: verilen cevap
    g.izinler.delete(id);
    g.durumYazi = t('masaustu.sohbet.calisiyor');
  }
  // Akan metin her parçada değil, en çok ~10 kez/sn çizilir (uzun cevapta her karede tüm metni yeniden işlemek ağır).
  function cizSonra(g) {
    if (g.cizBekliyor) return;
    g.cizBekliyor = true;
    setTimeout(() => requestAnimationFrame(() => {
      g.cizBekliyor = false;
      if (g.canli) { g.canli.innerHTML = metinCiz(g.canliMetin); if (g.bolme?.altta()) g.bolme.asagi(); }
    }), 100);
  }

  u.kopru.onSohbet((anahtar, e) => {
    const g = gorunumler.get(anahtar);
    if (g) {
      if (e.baslik && e.baslik !== g.baslik) {
        g.baslik = e.baslik;
        g.bolme?.ustCiz();
      }
      olayUygula(g, e);
    }
    if (['basladi', 'bitti', 'kapandi', 'izin', 'izin-iptal', 'izin-karar'].includes(e.tur)) listeCiz();
  });

  async function uzakOturumTazele(g) {
    if (!g?.uzak || !g?.oturum || g.uzakTazeleniyor) return;
    g.uzakTazeleniyor = true;
    try {
      const gec = await u.kopru.uzakOturumYokla(g.oturum, g.sonOlayId || 0);
      if (!gec) return;
      if (gec.sonOlayId > (g.sonOlayId || 0)) g.sonOlayId = gec.sonOlayId;
      if (gec.baslik && (!g.baslik || g.baslik === t('masaustu.sohbet.oturum'))) g.baslik = gec.baslik;
      const yeniOlaylar = Array.isArray(gec.olaylar) ? gec.olaylar : [];
      if (yeniOlaylar.length && g.uzakBeklemeBilgisi) {
        g.el.querySelector('.bilgi-satir')?.remove();
        g.uzakBeklemeBilgisi = false;
      }
      for (const e of yeniOlaylar) {
        if (e.tur === 'ben' && g.sonUzakGonderilen && e.metin === g.sonUzakGonderilen) {
          g.sonUzakGonderilen = null;
          continue;
        }
        olayUygula(g, e);
      }
      const calisiyor = gec.durum === 'calisiyor' || (gec.komutlar || []).length > 0;
      g.uzakDurum = gec.durum || g.uzakDurum;
      if (calisiyor !== !!g.mesgul) {
        g.mesgul = calisiyor;
        if (calisiyor) g.durumYazi = t('masaustu.sohbet.uzakta_calisiyor', { yer: g.uzakMakine || g.uzakCihaz || t('masaustu.sohbet.uzak') });
        gosterge(g);
      }
      g.bolme?.ustCiz();
      g.bolme?.dugmeler();
      listeCiz();
    } catch {}
    finally { g.uzakTazeleniyor = false; }
  }

  // Ayar ve oturum haberleri (arayuz/canli.js olayYay): sol liste kendiliğinden yenilenir, en çok 3 sn'de bir.
  const listeSeyrek = seyrekle(() => listeYenile(), 3000);
  olayDinle(olay => {
    if (olay?.kaynak === 'ayar') {
      duzen.yukle();
      listeSeyrek();
      return;
    }
    if (olay?.kaynak === 'oturum') {
      if (olay.id) {
        const acikUzak = [...gorunumler.values()].find(v => v.uzak && v.oturum === olay.id);
        if (acikUzak) uzakOturumTazele(acikUzak);
      }
      listeSeyrek();
    }
  });

  // --- Sol liste ---
  const listeEl = $('#liste');
  listeEl.addEventListener('click', async e => {
    const b = e.target.closest?.('[data-ac]');
    if (!b || !listeEl.contains(b)) return;
    const anahtar = b.dataset.ac;
    if (e.metaKey || e.ctrlKey) return yeniBolmedeAc(anahtar);
    await etkinBolme()?.sec(anahtar);
  });
  function seciliSatirGuncelle() {
    const etkin = etkinBolme()?.secili();
    listeEl.querySelectorAll('[data-ac]').forEach(b => {
      const k = b.dataset.ac;
      b.classList.toggle('secili', k.startsWith('g:') ? k.slice(2) === etkin?.oturum
        : k === (etkin?.anahtar || etkin?.uzakGorev));
    });
    sekme?.ciz();
  }
  async function listeYenile() {
    try {
      gecmisListe = await u.kopru.oturumlar();
      gecmisHaritaYenile();
      if (gecmisListe.some(o => o.duzenTasindi)) duzen.yukle(); // eski oturumun sabiti devam oturumuna taşındı
      for (const g of gorunumler.values()) {
        if (!g.oturum) continue;
        const o = gecmisHarita.get(g.oturum);
        if (o?.baslik && o.baslik !== g.baslik && (!g.baslik || g.baslik === t('masaustu.sohbet.yeni_sohbet') || g.baslik === t('masaustu.sohbet.oturum'))) {
          g.baslik = o.baslik;
          g.bolme?.ustCiz();
        }
      }
    } catch (e) { hataBildir(e); }
    listeCiz();
  }

  // Sohbet listesi: açık bölmeler üstte, geçmiş oturumlar altta. Favoriler kaldırılmış olsa da
  // arama, oturum düzeni ve bağlam menüsü bu satırların aynı data-ac sözleşmesini kullanır.
  function listeCiz() {
    const liste = listeEl;
    const etkinG = etkinBolme()?.secili();
    const acik = [...gorunumler.values()].filter(g => g.anahtar || g.uzakGorev)
      .sort((a, b) => Number(!!b.izinler?.size) - Number(!!a.izinler?.size));
    const acikOturumlar = new Set(acik.map(g => g.oturum).filter(Boolean));
    const oturumOf = anahtar => anahtar.startsWith('g:') ? anahtar.slice(2) : gorunumler.get(anahtar)?.oturum;
    const satir = (anahtar, baslik, alt, nokta, secili, rozet = '') => {
      const id = oturumOf(anahtar) || '';
      return `<div class="o-sat" data-oturum="${esc(id)}"><button class="o${secili ? ' secili' : ''}" type="button" data-ac="${esc(anahtar)}" title="${esc(baslik)}"><b>${nokta ? `<span class="nokta ${nokta}"></span>` : ''}<span class="o-ad">${esc(baslik)}</span>${rozet}</b><span>${esc(alt)}</span></button></div>`;
    };
    liste.innerHTML = [
      ...acik.map(g => satir(g.anahtar || g.uzakGorev, g.baslik,
        [g.hedef === 'yerel' ? yerelAd(g.hesap) : g.hedef === 'otomatik' ? t('masaustu.sohbet.otomatik_hesap') : hesapListe.find(x => x.id === g.hedef)?.ad || g.hedef,
          modelAdi(g.model), g.izinler?.size ? t('masaustu.izin_bekliyor') : g.mesgul ? t('masaustu.calisiyor') : t('ortak.acik')].filter(Boolean).join(' · '),
        hedefRengi(g.hedef, g.hesap), etkinG === g, g.hedef === 'yerel' ? hesapRozeti(u, g.hesap) : '')),
      ...gecmisListe.filter(o => !acikOturumlar.has(o.id)).map(o => satir(`g:${o.id}`, o.baslik,
        [klasorAdi(o.cwd), modelAdi(o.model), once(o.guncel)].filter(Boolean).join(' · '), null,
        etkinG?.oturum === o.id, hesapRozeti(u, o.hesap))),
    ].join('') || `<p class="bos">${t('masaustu.sohbet.oturum_yok')}</p>`;
    arsiv.uygula();
    duzen.uygula();
    baglam.uygula(liste);
  }

  const klasorAdi = c => (c ? String(c).split(/[\\/]/).filter(Boolean).pop() : '');
  // Uzun yol baştan kısalır: /Users/ad/a/b/c → …/b/c (tam yol title'da).
  function kisaYol(c) {
    const y = String(c || '');
    if (y.length <= 32) return y;
    const a = y.includes('\\') ? '\\' : '/';
    const p = y.split(/[\\/]/).filter(Boolean);
    let s = p.pop() || y;
    while (p.length && s.length + p.at(-1).length < 30) s = `${p.pop()}${a}${s}`;
    return `…${a}${s}`;
  }
  const kisaModel = m => Object.keys(MODEL_ADI).find(k => String(m || '').includes(k)) || null;
  const karsilama = () => `<div class="karsilama">${simge('sohbet', 32)}<b>${t('masaustu.sohbet.karsilama')}</b><span>${t('masaustu.sohbet.karsilama_alt')}</span></div>`;

  // --- Bölme yönetimi (1..4 bölme) ---
  const kayitAnahtari = g => (g?.oturum || g?.anahtar || g?.uzakGorev || null);
  function durumKaydet() {
    if (!acikBolmeler.length) return;
    const anahtarlar = acikBolmeler.map(b => kayitAnahtari(b.secili()));
    const etkin = Math.max(0, Math.min(anahtarlar.length - 1, bolmeDurum.etkin));
    bolmeDurum = bolmeleriYaz(window.localStorage, { bolmeler: anahtarlar, etkin }, depoAnahtari);
    u.gorunurDegisti?.();
  }
  function duzenCiz() {
    const izgara = izgaraTanimi(acikBolmeler.length);
    bolmelerEl.dataset.adet = String(izgara.adet);
    bolmelerEl.dataset.duzen = izgara.duzen;
    const dolu = acikBolmeler.length >= AZAMI_BOLME;
    acikBolmeler.forEach((b, i) => {
      b.kok.dataset.bolme = String(i);
      b.kok.classList.toggle('etkin', i === bolmeDurum.etkin);
      const bolD = b.kok.querySelector('[data-bolme-bol]');
      if (bolD) bolD.disabled = dolu;
    });
  }
  function bolmeEtkinYap(b) {
    const idx = acikBolmeler.indexOf(b);
    if (idx < 0 || idx === bolmeDurum.etkin) {
      duzenCiz();
      return;
    }
    bolmeDurum = bolmeSec(bolmeDurum, idx);
    duzenCiz();
    seciliSatirGuncelle();
    durumKaydet();
  }
  function bolmeOlustur() {
    const el = document.createElement('main');
    bolmelerEl.append(el);
    const b = bolmeKur(el);
    acikBolmeler.push(b);
    b.yeniSohbet({ odakla: false, kaydet: false }); // her bölme boş taslakla başlar (üst çubuk hemen çizilir)
    return b;
  }
  // Anahtarın (açık sohbet, "g:<oturum>", oturum ya da görev) şu an bir bölmede gösterilen görünümü.
  function bolmedekiGorunum(anahtar) {
    const id = String(anahtar || '').replace(/^g:/, '');
    const g = gorunumler.get(anahtar) || [...gorunumler.values()].find(v => v.oturum === id || v.uzakGorev === anahtar);
    return g?.bolme && acikBolmeler.includes(g.bolme) ? g : null;
  }
  async function yeniBolmedeAc(anahtar = null) {
    // Aynı sohbet iki bölmede açılmaz: zaten açıksa o bölmeye odaklanılır.
    const acik = anahtar && bolmedekiGorunum(anahtar);
    if (acik) { bolmeEtkinYap(acik.bolme); acik.bolme.odakla(); return acik.bolme; }
    if (acikBolmeler.length >= AZAMI_BOLME) return null;
    bolmeDurum = bolmeEkle(bolmeDurum, anahtar);
    const b = bolmeOlustur();
    duzenCiz();
    if (anahtar) await b.sec(anahtar, { odakla: true, kaydet: true });
    else b.yeniSohbet({ odakla: true, kaydet: true });
    return b;
  }
  function bolmeKaldir(b) {
    const idx = acikBolmeler.indexOf(b);
    if (idx < 0) return;
    b.temizleKayit();
    const eskiG = b.secili();
    if (acikBolmeler.length > 1) b.kapali = true;
    if (eskiG && !eskiG.anahtar && !eskiG.oturum && !eskiG.uzakGorev) {
      for (const [k, v] of gorunumler) if (v === eskiG) gorunumler.delete(k);
    }
    if (acikBolmeler.length === 1) {
      if (eskiG) eskiG.bolme = null;
      bolmeDurum = bolmeKapat(bolmeDurum, 0);
      b.yeniSohbet({ odakla: true, kaydet: true });
      return;
    }
    if (eskiG) eskiG.bolme = null;
    b.kok.remove();
    acikBolmeler.splice(idx, 1);
    bolmeDurum = bolmeKapat(bolmeDurum, idx);
    duzenCiz();
    listeCiz();
    durumKaydet();
    etkinBolme()?.odakla();
  }

  // --- Tek bölme kurucusu (sohbetEkrani bölme başına bir kez çağrılır) ---
  function bolmeKur(bolmeKok) {
    let secili = null, ekler = [], nedenSayac = 0, kayit = null, canli = null, gorselKipi = false;
    const secim = varsayilanSecim();
    bolmeKok.className = 'sohbet-ana bolme';
    bolmeKok.innerHTML = `
      <div class="sohbet-ust" data-b="ust"></div>
      <div class="akis" data-b="akis"></div>
      <div class="yaz" data-b="yaz">
        <div class="ekler" data-b="ekler" hidden></div>
        <div class="secim-pano" data-b="secimPano" role="group" aria-label="${esc(t('masaustu.sohbet.secim'))}" hidden></div>
        <textarea data-b="girdi" rows="1" placeholder="${esc(t('masaustu.sohbet.girdi'))}"></textarea>
        <div class="satir-y">
          <button class="yuvarlak ince" data-b="atac" type="button" data-ipucu="${esc(t('masaustu.diyalog.dosya'))}" aria-label="${esc(t('masaustu.diyalog.dosya'))}">${simge('ek', 20)}</button>
          <button class="yuvarlak ince gorsel-kip" data-b="gorselKip" type="button" aria-pressed="false" title="${esc(t('masaustu.sohbet.gorsel_kipi'))}" aria-label="${esc(t('masaustu.sohbet.gorsel_kipi'))}">${simge('resim', 20)}</button>
          <button class="yuvarlak ince${termKok.hidden ? '' : ' acik'}" data-b="terminalAc" type="button" title="${esc(t('masaustu.ana.kisayol.terminal'))}" aria-label="${esc(t('masaustu.ana.kisayol.terminal'))}">${simge('terminal', 20)}</button>
          <button class="yuvarlak ince mikrofon" data-b="mikrofon" type="button" data-ipucu="${esc(t('masaustu.sohbet.sesle_yaz'))}" aria-label="${esc(t('masaustu.sohbet.sesle_yaz_baslat'))}">${simge('mikrofon', 20)}</button>
          <button class="secim-notu" data-b="secimNotu" type="button" aria-haspopup="true" aria-expanded="false"></button>
          <span class="bosluk"></span><span class="ipucu" data-b="ipucu"></span>
          <button class="yuvarlak gonder" data-b="gonder" type="button" title="${esc(t('ortak.gonder'))}" aria-label="${esc(t('ortak.gonder'))}" disabled>${simge('gonder', 18)}</button>
        </div>
      </div>
      <div class="birak" data-b="birak" hidden>${simge('yukari', 40)}<b>${t('masaustu.sohbet.birak')}</b><span>${t('masaustu.sohbet.birak_alt')}</span></div>`;
    const b$ = ad => bolmeKok.querySelector(`[data-b="${ad}"]`);
    const akis = b$('akis'), girdi = b$('girdi'), gonderD = b$('gonder'), gorselD = b$('gorselKip'), ipucuEl = b$('ipucu');
    function gorselKipAyar(acik) {
      gorselKipi = !!acik;
      gorselD.setAttribute('aria-pressed', String(gorselKipi));
      gorselD.classList.toggle('acik', gorselKipi);
      gorselD.title = t(gorselKipi ? 'masaustu.sohbet.gorsel_kipi_kapat' : 'masaustu.sohbet.gorsel_kipi');
      gorselD.setAttribute('aria-label', gorselD.title);
      girdi.placeholder = t(gorselKipi ? 'masaustu.sohbet.gorsel_yer' : 'masaustu.sohbet.girdi');
      dugmeler();
    }
    gorselD.onclick = () => gorselKipAyar(gorselKipDurumu(gorselKipi, 'toggle'));
    const altta = () => alttaMi(akis);
    let altaSabit = true, okunmamis = 0, sonTop = 0, gorunumDegisiyor = false;
    const kaydirmaD = document.createElement('button');
    kaydirmaD.type = 'button'; kaydirmaD.className = 'akisa-asagi'; kaydirmaD.hidden = true;
    kaydirmaD.setAttribute('aria-label', t('masaustu.sohbet.en_alta'));
    kaydirmaD.innerHTML = '<span>↓</span><i hidden></i>';
    const kaydirmaNokta = kaydirmaD.querySelector('i');
    b$('yaz').prepend(kaydirmaD);
    const asagi = ({ smooth = false } = {}) => {
      akis.scrollTo({ top: akis.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
      okunmamis = 0; rozetYenile(true);
    };
    function rozetYenile(alttaDeger = altta()) {
      degisinceYaz(kaydirmaNokta, 'hidden', !okunmamis);
      degisinceYaz(kaydirmaNokta, 'textContent', okunmamis > 9 ? '9+' : String(okunmamis));
      degisinceYaz(kaydirmaD, 'hidden', alttaDeger || !secili);
    }
    function yeniIcerik(yeni) { if (yeni) okunmamis++; rozetYenile(); }
    akis.addEventListener('scroll', () => {
      if (gorunumDegisiyor) return;
      altaSabit = altta(); sonTop = akis.scrollTop;
      if (secili) { secili.altaSabit = altaSabit; secili.scrollTop = sonTop; }
      if (sonTop < 300 && secili?.eski?.length) eskiYukle(secili);
      if (altaSabit) okunmamis = 0;
      rozetYenile(altaSabit);
    }, { passive: true });
    function eskiYukle(g) {
      const once = akis.scrollHeight;
      g.el.prepend(...g.eski.splice(-ESKI_PARCA));
      akis.scrollTop += akis.scrollHeight - once;
      sonTop = g.scrollTop = akis.scrollTop;
    }
    kaydirmaD.onclick = () => asagi({ smooth: true });
    kaydirmaD.onkeydown = e => e.stopPropagation();
    kaydirmaD.addEventListener('click', () => { okunmamis = 0; });
    const boyutIzleyici = new ResizeObserver(() => {
      if (gorunumDegisiyor) return;
      akis.scrollTop = kaydirmaYenile({ sabitAltta: altaSabit, oncekiTop: sonTop, scrollHeight: akis.scrollHeight, clientHeight: akis.clientHeight });
      rozetYenile();
    });
    boyutIzleyici.observe(bolmeKok);

    b$('terminalAc').onclick = () => terminalGoster(termKok.hidden);

    medyaDavranisi(akis, u.kopru); // medya kartları: oynatma, görüntüleyici, Finder'da göster
    // Kod bloklarındaki ve görsel sonuçlarındaki düğmeler.
    akis.addEventListener('click', async e => {
      const ozet = e.target.closest('.arac-ozet');
      if (ozet) { ozet.parentElement.classList.toggle('kapali'); return; }
      if (secili?.altKart?.tikla(e.target)) return;
      const mesajKopyala = e.target.closest('[data-mesaj-kopyala]');
      if (mesajKopyala) {
        const mesaj = mesajKopyala.closest('.ben, .cevap');
        const metin = hamMesajMetni.get(mesaj) ?? ([...(mesaj?.children || [])].filter(x => !x.classList.contains('mesaj-alt')).map(x => x.innerText || x.textContent).join('\n'));
        try { await u.kopru.kopyala(metin); mesajKopyala.title = t('ortak.kopyalandi'); mesajKopyala.parentElement.querySelector('.kopya-durum').textContent = t('ortak.kopyalandi'); setTimeout(() => { if (mesajKopyala.isConnected) { mesajKopyala.title = t('ortak.kopyala'); mesajKopyala.parentElement.querySelector('.kopya-durum').textContent = ''; } }, 1200); } catch (x) { hataBildir(x); }
        return;
      }
      const gGoster = e.target.closest('[data-gorsel-goster]'), gAc = e.target.closest('[data-gorsel-ac]');
      if (gGoster) { u.kopru.yoluGoster(gGoster.dataset.gorselGoster).catch(hataBildir); return; }
      if (gAc) {
        const kutu = gAc.closest('.gorsel-sonuc');
        const ogeler = [...(kutu?.querySelectorAll('.gorsel-kart') || [])].map(n => ({ yol: n.dataset.yol, ad: n.dataset.ad, tur: 'gorsel' }));
        const idx = Number(gAc.dataset.gorselAc) || 0;
        if (ogeler.length && typeof goruntuleyiciAc === 'function') goruntuleyiciAc(ogeler, idx, u.kopru);
        else if (ogeler[idx]?.yol) u.kopru.yoluAc(ogeler[idx].yol).catch(hataBildir);
        return;
      }
      const kopyala = e.target.closest('[data-kopyala]'), calistir = e.target.closest('[data-calistir]'), ac = e.target.closest('[data-ac]');
      if (kopyala || calistir) {
        const kod = e.target.closest('.kod').querySelector('pre').textContent;
        if (kopyala) { await u.kopru.kopyala(kod); bildir(t('ortak.kopyalandi')); }
        else { await terminalGoster(true); terminal.calistir(kod); }
      }
      if (ac) u.kopru.yoluAc(ac.dataset.ac).catch(hataBildir);
    });

    // --- Seçimler (hedef/hesap, model, efor, izin kipi): mesaj kutusunun altında tek denetim (bilesen/secim-paneli.js) ---
    const deger = k => {
      const v = secili ? secili[k] : secim[k];
      return k === 'hedef' && String(v || '').startsWith('makine:') ? 'otomatik' : v;
    };
    const hedefAd = h => (h === 'yerel' ? yerelAd(deger('hesap')) : h === 'otomatik' ? t('masaustu.sohbet.otomatik_hesap') : hesapListe.find(x => x.id === h)?.ad || h);
    // Nottaki kısa hedef: yerelde hesabın adı ("Hesap 1"), uzakta hedefin adı.
    const hedefKisa = () => {
      if (deger('hedef') !== 'yerel') return hedefAd(deger('hedef'));
      if (!cokHesap(u)) return benimHesap || t('masaustu.bu_makine');
      return yerelSunucuHesabi(deger('hesap')) || t('masaustu.profil.hesap', { no: deger('hesap') || 1 });
    };
    // Hedef bu makinede canlı çalışır mı: yerel Claude ya da bu makinede kurulu Claude dışı hesap (cli-oturum.js).
    const cliTuru = h => (h && h !== 'yerel' ? yerelCliTuru(h, hesapListe, cihazlar) : null);
    const canliHedef = h => h === 'yerel' || !!cliTuru(h);
    const hedefKilitli = () => false; // canlı sohbetten başka hesap seçilirse sonraki mesaj görev olur
    function secimDurumu() {
      const uzak = !canliHedef(deger('hedef'));
      const kipVar = deger('hedef') === 'yerel';
      // Tek biçim: her hesap bir satır, aynı renkli nokta (bu makinedeki Claude hesabı ayrı "bu makine" satırı olmaz;
      // hesabın satırı yerel değeri taşır). Otomatik ve makineye yönlendirme ayrı küçük bölümde.
      const nokta = (hid, deger_) => `<span class="nokta kucuk ${hid ? hesapRengi(hesapListe, hid) : hedefRengi('yerel', Number(String(deger_).split(':')[1]) || 1)}"></span>`;
      const hedefler = hedefSatirlari({ hesaplar: hesapListe, cihazlar, yereller: yerelHesaplar(u), cok: cokHesap(u), yerelAd: no => yerelAd(no), kapali: t('masaustu.sohbet.kapali_parantez') })
        .map(([v, ad, hid]) => [v, ad, nokta(hid, v)]);
      // "Mac'te yap / Windows'ta yap" kalktı (7 Kas, kullanıcı kararı): iki makine Drive'daki ortak kütüphaneyi kullanır.
      const digerler = [['otomatik', t('masaustu.sohbet.hedef_otomatik')]];
      const hedefDeger = deger('hedef') === 'yerel' && cokHesap(u) ? `yerel:${deger('hesap') || 1}` : deger('hedef');
      const rozet = `<span class="nokta kucuk ${hedefRengi(deger('hedef'), deger('hesap'))}"></span>`;
      // MODEL/EFOR satırları hedefin sağlayıcısına göre (ortak/modeller.json); efor kavramı yoksa satır gizli.
      const tur = hedefTuru(deger('hedef'), hesapListe);
      const ms = modelSecenekleri(tur, deger('model'));
      const eforAd = Object.fromEntries(ms.eforlar.map(e => [e, eforAdlari()[e] || e]));
      const parca = [hedefKisa(), listeAdi(tur, deger('model')) || MODEL_ADI[deger('model')] || modelAdi(deger('model')), ms.eforlar.length ? eforAd[deger('efor')] || deger('efor') : null, kipVar ? kipAdlari()[deger('kip')] || deger('kip') : null].filter(Boolean);
      return {
        not: `${rozet}<span class="sp-metin">${esc(parca.join(' · '))}</span>`,
        baslik: parca.join(' · '),
        kilitli: hedefKilitli(),
        gruplar: [
          { alan: 'hedef', ad: t('masaustu.sohbet.nerede_calissin'), simdiki: hedefDeger, secenekler: hedefler, dikey: true,
            kilitli: hedefKilitli(), kilitAd: `${deger('hedef') === 'yerel' ? hesapRozeti(u, deger('hesap')) : ''}${esc(hedefAd(deger('hedef')))}` },
          { alan: 'hedef', ad: '', simdiki: hedefDeger, secenekler: digerler, dikey: true, ek: true },
          { alan: 'model', ad: t('masaustu.sohbet.model'), simdiki: deger('model'), secenekler: ms.modeller },
          ...(ms.eforlar.length ? [{ alan: 'efor', ad: t('masaustu.sohbet.efor'), simdiki: deger('efor'), secenekler: Object.entries(eforAd) }] : []),
          ...(!kipVar ? [] : [{ alan: 'kip', ad: t('masaustu.sohbet.izin_kipi'), simdiki: deger('kip'), secenekler: Object.entries(kipAdlari()) }]),
        ],
      };
    }
    async function degis(alan, v) {
      const g = secili;
      if (alan === 'hedef') {
        if (String(v).startsWith('yerel:')) {
          const no = Number(String(v).slice(6));
          if (g?.anahtar || g?.oturum) v = yerelHesapHedef(no, hesapListe, cihazlar, yerelHesaplar(u));
          else { hesapSec(no, { ciz: false }); v = 'yerel'; }
          if (!v) return;
        }
        // Yeni sohbetin başlangıç hesabı bu makinedeki bir hesapsa onu canlı oturum olarak aç.
        if (g && !g.anahtar && !g.oturum && v !== 'yerel') {
          const no = yerelHesapNo(v, hesapListe, cihazlar, yerelHesaplar(u));
          if (no) { g.hesap = no; secim.hesap = no; v = 'yerel'; }
        }
      }
      // Hesap değişip sağlayıcı değişirse model/efor o sağlayıcının varsayılanına döner.
      const eskiTur = hedefTuru(deger('hedef'), hesapListe);
      const yeniTur = alan === 'hedef' ? hedefTuru(v, hesapListe) : eskiTur;
      if (alan === 'hedef' && yeniTur !== eskiTur) {
        const vs = saglayiciVarsayilani(yeniTur, u.ayar.model, u.ayar.efor);
        for (const hedefNesne of [g || secim]) { hedefNesne.model = vs.model; hedefNesne.efor = vs.efor; hedefNesne.elleModel = false; }
      }
      if (g) {
        g[alan] = v;
        if (alan === 'model') g.elleModel = true;
        if (g.anahtar && alan !== 'hedef' && alan !== 'cwd') {
          try { if (await u.kopru.sohbetDegistir(g.anahtar, { [alan]: v })) olayUygula(g, { tur: 'bilgi', metin: t('masaustu.sohbet.ayar_degisti') }); } catch (e) { hataBildir(e); }
        }
      } else {
        secim[alan] = v;
        if (alan === 'model') secim.elleModel = true;
      }
      if (['model', 'efor', 'kip', 'cwd'].includes(alan) && !((alan === 'model' || alan === 'efor') && yeniTur !== 'claude')) { u.ayar[alan] = v; u.kopru.ayarYaz({ [alan]: v }); }
      ustCiz();
      listeCiz();
    }
    const secimD = secimDenetimi({ dugme: b$('secimNotu'), pano: b$('secimPano'), durum: secimDurumu, degis });

    // --- Üst çubuk: başlık, klasör (uzakta seçimin gerekçesi), Böl ve × ---
    function hedefOnizleYenile() {
      girdiIsleri.onizlemeyiIptalEt();
      const n = ++nedenSayac;
      if (canliHedef(deger('hedef'))) return;
      const gerekenler = gorevGerekenleri(girdi.value, ekler.filter(e => !e.hata));
      u.kopru.secimOnizle({ kime: deger('hedef'), cwd: deger('cwd'), gerekenler }).then(s => {
        const yer = b$('hedefNeden');
        if (!yer || n !== nedenSayac) return;
        yer.classList.toggle('hata', !!s?.hata);
        yer.textContent = s?.hata ? secimHatasi(s) : `${t('masaustu.sohbet.gorev_olarak')} · ${s.hesap}${s.makine ? ` · ${s.makine}` : ''}${s.neden ? ` — ${gerekce(s)}` : ''}`;
        yer.title = yer.textContent;
      }).catch(() => {});
    }
    function ustCiz() {
      ++nedenSayac; // Eski hedefe ait uçuşta olan yanıt artık bu başlığı değiştiremez.
      girdiIsleri.onizlemeyiIptalEt();
      const uzak = !canliHedef(deger('hedef'));
      const uzakOturum = !uzak && !!secili?.uzak;
      const uzakYer = secili?.uzakMakine || secili?.uzakCihaz || t('masaustu.sohbet.uzak');
      const dolu = acikBolmeler.length >= AZAMI_BOLME;
      const baslik = bolmeBaslikMetni(secili?.baslik, t('masaustu.sohbet.yeni_sohbet'));
      const rozet = uzakOturum
        ? `<span class="od-kisi od-uzak" title="${esc(t('masaustu.sohbet.uzak_oturum_ipucu', { yer: uzakYer }))}">${esc(uzakYer)}</span>`
        : (secili?.hedef === 'yerel' || !secili?.hedef) ? hesapRozeti(u, secili?.hesap) : '';
      b$('ust').innerHTML = `
        <div class="bolme-baslik" data-b="bolmeBaslik" title="${esc(baslik)}"><span class="bolme-baslik-metin">${esc(baslik)}</span>${rozet}</div>
        <span class="bosluk"></span>
        ${duzen.ustDugme(secili?.oturum)}
        ${uzak ? `<span class="hedef-neden" data-b="hedefNeden" aria-live="polite">${t('masaustu.sohbet.gorev_olarak')} · ${t('masaustu.sohbet.seciliyor')}</span>` : `<button class="klasor" data-b="klasor" type="button" title="${esc(deger('cwd'))}">${esc(kisaYol(deger('cwd')))}</button>`}
        <button class="bolme-bol" data-bolme-bol type="button" title="${esc(t('masaustu.sohbet.bol_ipucu'))}" aria-label="${esc(t('masaustu.sohbet.bol_ipucu'))}" ${dolu ? 'disabled' : ''}>${esc(t('masaustu.sohbet.bol'))}</button>
        <button class="bolme-kapat" data-bolme-kapat type="button" title="${esc(t('masaustu.sohbet.bolme_kapat'))}" aria-label="${esc(t('masaustu.sohbet.bolme_kapat'))}">×</button>`;
      secimD.ciz();
      const baslikEl = b$('bolmeBaslik');
      if (baslikEl && duzen.adlandirBaslat) {
        baslikEl.ondblclick = e => {
          if (!secili?.oturum) return;
          e.preventDefault();
          e.stopPropagation();
          const r = baslikEl.querySelector('.bolme-baslik-metin')?.getBoundingClientRect() || baslikEl.getBoundingClientRect();
          const h = Math.max(26, r.height);
          duzen.adlandirBaslat(secili.oturum, { left: r.left, top: r.top - (h - r.height) / 2, width: Math.max(140, r.width), height: h });
        };
      }
      if (uzak) hedefOnizleYenile();
      const k = b$('klasor');
      if (k) k.onclick = async () => {
        if (secili?.anahtar || secili?.oturum) return bildir(t('masaustu.sohbet.klasor_degismez'));
        const y = await u.kopru.klasorSec();
        if (y) degis('cwd', y);
      };
      bolmeKok.querySelector('[data-bolme-bol]').onclick = e => { e.stopPropagation(); yeniBolmedeAc(null); };
      bolmeKok.querySelector('[data-bolme-kapat]').onclick = e => { e.stopPropagation(); bolmeKaldir(bolme); };
    }

    async function sec(anahtar, { odakla = true, kaydet = true } = {}) {
      let g = gorunumler.get(anahtar);
      if (!g && !anahtar.startsWith('g:')) {
        g = [...gorunumler.values()].find(v => v.oturum === anahtar || v.uzakGorev === anahtar) || null;
      }
      if (!g && anahtar.startsWith('g:')) {
        const id = anahtar.slice(2);
        const canli = [...gorunumler.values()].find(v => v.oturum === id);
        if (canli) g = canli;
        else {
          const o = gecmisHarita.get(id);
          g = yeniGorunum({
            oturum: id, baslik: o?.baslik || t('masaustu.sohbet.oturum'), cwd: o?.cwd || secim.cwd,
            model: kisaModel(o?.model) || secim.model, hesap: o?.hesap || 1,
            uzak: !!o?.uzak, uzakCihaz: o?.cihaz || null, uzakMakine: o?.makine || o?.cihaz || null, uzakDurum: o?.durum || 'kapandi',
            // Claude dışı canlı sohbet (cli-kayit.js): hedef ve model kayıttan; devam mesajı aynı CLI oturumunda.
            ...(o?.saglayici ? { saglayici: o.saglayici, hedef: o.hedef || 'yerel', model: o.model || saglayiciVarsayilani(o.saglayici).model || secim.model } : {}),
          });
          gorunumler.set(anahtar, g);
          try {
            const gec = await u.kopru.gecmis(id);
            if (gec.uzak) {
              g.uzak = true;
              g.uzakCihaz = gec.cihaz || g.uzakCihaz;
              g.uzakMakine = gec.makine || g.uzakMakine || gec.cihaz || null;
              g.uzakDurum = gec.durum || g.uzakDurum;
              g.sonOlayId = gec.sonOlayId || 0;
              if (gec.cwd) g.cwd = gec.cwd;
              if (gec.baslik && (!o?.baslik || g.baslik === t('masaustu.sohbet.oturum'))) g.baslik = gec.baslik;
            }
            // Bu oturumun claude süreci ana süreçte hâlâ açıksa, bitişi yazılmamış arka plan ajanı sürüyordur (mevcut IPC; yeni yoklama yok).
            let surecAcik = false;
            if (!gec.uzak) try { surecAcik = (await u.kopru.calisanlar()).some(c => c.oturum === id); } catch {}
            for (const e of gec.olaylar) olayUygula(g, e, { gecmis: true, canli: surecAcik });
            if (!gec.olaylar.length) {
              const ileti = g.uzak
                ? t('masaustu.sohbet.uzak_yukleniyor', { yer: g.uzakMakine || g.uzakCihaz || t('masaustu.sohbet.uzak') })
                : t('masaustu.sohbet.mesaj_yok');
              olayUygula(g, { tur: 'bilgi', metin: ileti }, { gecmis: true });
              if (g.uzak) g.uzakBeklemeBilgisi = true;
            }
            if (g.uzak && (g.uzakDurum === 'calisiyor' || (gec.komutlar || []).length > 0)) {
              g.mesgul = true;
              g.durumYazi = t('masaustu.sohbet.uzakta_calisiyor', { yer: g.uzakMakine || g.uzakCihaz || t('masaustu.sohbet.uzak') });
              gosterge(g);
            }
          } catch (e) { olayUygula(g, { tur: 'bilgi', metin: t('masaustu.sohbet.dokum_okunamadi', { hata: e.message }) }, { gecmis: true }); }
        }
      }
      if (!g || bolme.kapali) return;
      goster(g, { odakla, kaydet });
    }

    function goster(g, { odakla = true, kaydet = true } = {}) {
      if (bolme.kapali) return;
      // Sohbet başka bir bölmede açıksa ikinci kez açılmaz; o bölme etkin olur.
      if (g.bolme && g.bolme !== bolme && acikBolmeler.includes(g.bolme)) {
        if (odakla) { bolmeEtkinYap(g.bolme); g.bolme.odakla(); }
        return;
      }
      if (secili && secili !== g) {
        saatleriDurdur(secili);
        if (secili.bolme === bolme) secili.bolme = null;
        if (!secili.anahtar && !secili.oturum && !secili.uzakGorev) {
          for (const [k, v] of gorunumler) if (v === secili) gorunumler.delete(k);
        }
      }
      gorunumDegisiyor = true;
      const sohbetDegisti = secili !== g;
      secili = g;
      if (sohbetDegisti) gorselKipAyar(gorselKipDurumu(gorselKipi, 'sohbet'));
      g.bolme = bolme;
      akis.replaceChildren(g.el);
      arkaCiz(g);
      if (g.mesgul) gosterge(g);
      if (!g.el.children.length) g.el.innerHTML = karsilama();
      altaSabit = g.altaSabit ?? true;
      sonTop = g.scrollTop ?? 0;
      ustCiz();
      if (g.gosterildi) {
        // İçerik ve düzen değişimleri zaten listeCiz'i çağırır. Önbellekteki
        // sekmeye dönüş yalnız seçili satırı değiştirir; gruplar/arama korunur.
        const etkin = etkinBolme()?.secili();
        $('#liste').querySelectorAll('[data-ac]').forEach(b => {
          const k = b.dataset.ac;
          b.classList.toggle('secili', k.startsWith('g:') ? k.slice(2) === etkin?.oturum
            : k === (etkin?.anahtar || etkin?.uzakGorev));
        });
        sekme?.ciz();
      } else listeCiz();
      g.gosterildi = true;
      dugmeler();
      u.gorunurDegisti?.();
      if (kaydet) durumKaydet();
      requestAnimationFrame(() => {
        if (secili !== g || bolme.kapali) return;
        if (altaSabit) asagi(); else akis.scrollTop = sonTop;
        g.altaSabit = altaSabit; g.scrollTop = akis.scrollTop; gorunumDegisiyor = false;
        boyutIzleyici.disconnect(); boyutIzleyici.observe(bolmeKok); boyutIzleyici.observe(g.el);
        rozetYenile();
      });
      if (odakla) girdi.focus();
    }

    // Yeni sohbetin yerel hesabı (karşılamadaki seçim ya da hedef listesi): son seçilen hatırlanır (uygulama ayarı "hesap").
    function hesapSec(no, { ciz = true } = {}) {
      const g = secili;
      if (!no || (g && (g.anahtar || g.oturum))) return;
      if (g) g.hesap = no;
      secim.hesap = no;
      u.ayar.hesap = no;
      u.kopru.ayarYaz({ hesap: no }).catch(() => {});
      if (!ciz) return;
      ustCiz(); listeCiz();
    }

    function yeniSohbet({ odakla = true, kaydet = true } = {}) {
      const g = yeniGorunum({ hedef: secim.hedef, hesap: secim.hesap, model: secim.model, efor: secim.efor, kip: secim.kip, cwd: secim.cwd });
      gorunumler.set(`taslak:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, g);
      goster(g, { odakla, kaydet });
    }

    // --- Ekler ---
    function eklerCiz() {
      const k = b$('ekler');
      k.hidden = !ekler.length;
      k.innerHTML = ekler.map(ekCipi).join('');
      k.querySelectorAll('[data-ek-sil]').forEach(d => d.onclick = () => { ekler.splice(Number(d.dataset.ekSil), 1); eklerCiz(); dugmeler(); });
      dugmeler();
    }
    function ekleriAl(l) {
      for (const e of l) {
        if (!e.hata && e.boyut > AZAMI) e.hata = t('masaustu.ek.buyuk', { ad: e.ad });
        if (!ekler.some(x => x.yol === e.yol)) ekler.push(e);
      }
      eklerCiz();
    }
    b$('atac').onclick = async () => ekleriAl(await u.kopru.dosyaSec());

    // Sürükle-bırak: bölmeye dosya girince mavi kesik çizgili alan görünür.
    const birak = b$('birak');
    let sayac = 0;
    const dosyaMi = e => [...(e.dataTransfer?.types || [])].includes('Files');
    bolmeKok.addEventListener('dragenter', e => { if (!dosyaMi(e)) return; e.preventDefault(); sayac++; birak.hidden = false; });
    bolmeKok.addEventListener('dragover', e => { if (dosyaMi(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    bolmeKok.addEventListener('dragleave', () => { if (--sayac <= 0) { sayac = 0; birak.hidden = true; } });
    bolmeKok.addEventListener('drop', async e => {
      e.preventDefault(); sayac = 0; birak.hidden = true;
      bolmeEtkinYap(bolme);
      if (!e.dataTransfer.files.length) return;
      try { ekleriAl(await u.kopru.ekBilgisi([...e.dataTransfer.files])); } catch (x) { hataBildir(x); }
    });

    // --- Sesle yazma: canlı (ses-canli-kayit.js: konuştukça kutuya akar) ya da yerel whisper yoksa
    // MediaRecorder → ana süreçte toplu çevirme → metin kutuya ---
    const mikD = b$('mikrofon');
    function mikCiz(durum) {
      mikD.classList.toggle('kayitta', durum === 'kayit' || durum === 'canli');
      mikD.disabled = durum === 'cevir';
      if (durum === 'canli') {
        mikD.setAttribute('aria-label', t('masaustu.sohbet.kaydi_durdur'));
        mikD.dataset.ipucu = t('masaustu.sohbet.canli_ipucu');
        return;
      }
      mikD.innerHTML = durum === 'kayit' ? '<span class="nokta kirmizi kucuk"></span>' : simge('mikrofon', 20);
      mikD.setAttribute('aria-label', t(durum === 'kayit' ? 'masaustu.sohbet.kaydi_durdur' : durum === 'cevir' ? 'masaustu.sohbet.yaziya_cevriliyor' : 'masaustu.sohbet.sesle_yaz_baslat'));
      mikD.dataset.ipucu = t(durum === 'kayit' ? 'masaustu.sohbet.durdur_esc' : durum === 'cevir' ? 'masaustu.sohbet.yaziya_cevriliyor' : 'masaustu.sohbet.sesle_yaz');
    }
    async function kayitBaslat() {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return hataBildir(new Error(t('masaustu.sohbet.ses_desteklenmiyor')));
      let akim;
      try { akim = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (e) {
        const izin = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
        return hataBildir(new Error(izin ? t('masaustu.sohbet.mikrofon_izni') : t('masaustu.sohbet.mikrofon_acilamadi', { hata: e?.message || e })));
      }
      if (await canliVar()) {
        try {
          canli = await canliKayitBaslat({ akim, girdi, dugme: mikD, kopru: u.kopru, dil: navigator.language, olay: { hata: hataBildir } });
          mikCiz('canli');
          girdi.focus();
          return;
        } catch (e) { console.warn(e); } // canlı açılamadı: toplu yola düş
      }
      const tur = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(x => MediaRecorder.isTypeSupported(x)) || '';
      const kaydedici = new MediaRecorder(akim, tur ? { mimeType: tur } : undefined);
      const k = kayit = { kaydedici, akim, parcalar: [], bas: Date.now() };
      kaydedici.ondataavailable = e => { if (e.data.size) k.parcalar.push(e.data); };
      // Bölme kapatılınca (temizleKayit) kayıt yazıya çevrilmez.
      kaydedici.onstop = () => { if (!k.iptal) kayitBitti(k, kaydedici.mimeType || tur || 'audio/webm'); };
      kaydedici.start(1000);
      kayit.zaman = setInterval(() => mikCiz('kayit'), 500);
      mikCiz('kayit');
    }
    function kayitDurdur() { if (kayit && kayit.kaydedici.state !== 'inactive') kayit.kaydedici.stop(); }
    // Canlı yol yalnız yerel whisper varsa (Mac: whisper-server/cli + model); yoksa (ör. Windows) bugünkü toplu yol.
    let canliDurum = null, canliGonderim = false;
    const canliVar = () => (canliDurum ||= (u.kopru.sesCanliDurum?.() || Promise.resolve(null)).then(d => !!d?.canli, () => false));
    // Canlı kaydı bitirir: son bölüm kesinleşir (Enter/Gönder de önce bunu bekler).
    async function canliBitir() {
      const c = canli;
      if (!c) return;
      mikCiz('cevir');
      try { await c.bitir(); } finally {
        if (canli === c) { canli = null; mikCiz(); }
      }
    }
    function temizleKayit() {
      if (canli) { canli.iptal(); canli = null; mikCiz(); }
      if (!kayit) return;
      const k = kayit;
      kayit = null;
      k.iptal = true;
      clearInterval(k.zaman);
      try { if (k.kaydedici.state !== 'inactive') k.kaydedici.stop(); } catch {}
      try { k.akim.getTracks().forEach(x => x.stop()); } catch {}
      mikCiz();
    }
    async function kayitBitti(k, tur) {
      clearInterval(k.zaman);
      k.akim.getTracks().forEach(x => x.stop());
      kayit = null;
      const blob = new Blob(k.parcalar, { type: tur });
      if (!blob.size) return mikCiz();
      mikCiz('cevir');
      try {
        const { metin } = await u.kopru.desifre(new Uint8Array(await blob.arrayBuffer()), tur, navigator.language);
        if (!metin) bildir(t('masaustu.sohbet.ses_anlasilamadi'));
        const r = metinEkle(girdi.value, metin, girdi.selectionStart ?? girdi.value.length);
        girdi.value = r.deger;
        girdi.dispatchEvent(new Event('input'));
        girdi.focus();
        girdi.setSelectionRange(r.imlec, r.imlec);
      } catch (e) { hataBildir(e); }
      mikCiz();
    }
    mikD.onclick = () => (canli ? canliBitir().then(() => girdi.focus()) : kayit ? kayitDurdur() : kayitBaslat());
    bolmeKok.addEventListener('keydown', e => {
      if (e.key === 'End' && e.target !== girdi) { e.preventDefault(); asagi({ smooth: true }); return; }
      if (e.key !== 'Escape' || !(kayit || canli)) return;
      e.preventDefault(); e.stopPropagation();
      canli ? canliBitir() : kayitDurdur();
    }, true);

    // --- Gönderme ---
    let gorselGonderiliyor = false;
    const girdiBoyut = kutuBoyutlayici(girdi, 220);
    const girdiIsleri = girdiZamanlayici({
      boyutla: () => { if (!bolme.kapali) girdiBoyut.guncelle(); },
      onizle: () => { if (!bolme.kapali) hedefOnizleYenile(); },
    });
    function dugmeler() {
      const g = secili;
      const mesgul = !!g?.mesgul;
      const dolu = /\S/.test(girdi.value) || ekler.some(e => !e.hata);
      // Kutu doluysa her zaman Gönder (çalışırken sıraya girer); boşken çalışıyorsa Durdur.
      const durdurK = mesgul && !dolu;
      degisinceYaz(gonderD, 'disabled', !mesgul && !dolu);
      degisinceYaz(gorselD, 'disabled', gorselGonderiliyor);
      degisinceYaz(gonderD, 'className', `yuvarlak ${durdurK ? 'durdur' : 'gonder'}`);
      const ikon = durdurK ? 'durdur' : gorselKipi ? 'resim' : 'gonder';
      if (gonderD.dataset.ikon !== ikon) { gonderD.innerHTML = simge(ikon, 18); gonderD.dataset.ikon = ikon; }
      const baslik = durdurK ? t('ortak.durdur') : t(gorselKipi ? 'masaustu.sohbet.gorsel_gonder' : 'ortak.gonder');
      if (gonderD.title !== baslik) { gonderD.title = baslik; gonderD.setAttribute('aria-label', baslik); }
      degisinceYaz(ipucuEl, 'textContent', mesgul ? t('masaustu.sohbet.esc_durdur') : '');
    }
    girdi.addEventListener('input', () => {
      ++nedenSayac; // Yeni tuş eski önizleme yanıtını hemen geçersiz kılar.
      dugmeler();
      girdiIsleri.degisti(!canliHedef(deger('hedef')));
    });
    girdi.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); gonder(); }
      if (e.key === 'Escape' && secili?.mesgul) durdur();
      if (e.key === 'Escape' && gorselKipi) gorselKipAyar(gorselKipDurumu(gorselKipi, 'escape'));
    });
    gonderD.onclick = () => (gonderD.classList.contains('durdur') ? durdur() : gonder());
    function durdur() { if (secili?.anahtar) u.kopru.sohbetDurdur(secili.anahtar).catch(hataBildir); }

    async function gorselGonder(metinDis = null, gorunumDis = null, eskiSatir = null) {
      if (canli) {
        if (canliGonderim) return;
        canliGonderim = true;
        try { await canliBitir(); } finally { canliGonderim = false; }
      }
      const metin = metinDis ?? girdi.value.trim();
      if (gorselDugmesiPasifMi(metin, gorselGonderiliyor)) return;
      const g = gorunumDis || secili || (yeniSohbet(), secili);
      if (g.uzakGorev) {
        gecikenGorseller.delete(g.uzakGorev.replace(/^gorev:/, ''));
        gorselKayitlariYaz();
      }
      if (g.el.querySelector('.karsilama')) g.el.innerHTML = '';
      if (!eskiSatir) {
        if (g.baslik === t('masaustu.sohbet.yeni_sohbet')) g.baslik = metin.split('\n')[0].slice(0, 60);
        olayUygula(g, { tur: 'ben', metin });
      }
      eskiSatir?.remove();
      const satir = ekle(g, `<div class="bilgi-satir gorsel-durum" data-gorsel-durum><span class="nokta mavi kucuk"></span><span>${esc(t('masaustu.sohbet.gorsel_uretiliyor'))}</span></div>`);
      if (!metinDis) temizle(); asagi();
      gorselGonderiliyor = true; dugmeler();
      try {
        const r = await u.kopru.gorevGonder({ kime: 'gemini', cwd: g.cwd, baslik: gorselBasligi(metin), metin });
        if (r?.hata) throw Object.assign(new Error(r.hata), { hataKod: r.hataKod });
        g.uzakGorev = `gorev:${r.id}`;
        for (const [k, v] of gorunumler) if (v === g) gorunumler.delete(k); // taslak anahtarı kalırsa listede iki satır olur
        gorunumler.set(g.uzakGorev, g);
        const kayit = { id: String(r.id), g, satir, metin, baslik: g.baslik, olusma: Date.now(), durum: 'bekliyor' };
        bekleyenGorseller.set(String(r.id), kayit);
        gorselKaydiYaz(kayit);
        if (!gorselZamanlayici) gorselZamanlayici = setInterval(() => { if (!document.hidden) isciYenile(); }, 3000);
      } catch (e) {
        gorselHataCiz(satir, secimHatasi({ hata: e.message, hataKod: e.hataKod }));
      } finally {
        gorselGonderiliyor = false; dugmeler();
      }
      ustCiz(); listeCiz(); durumKaydet(); asagi();
    }

    async function gonder() {
      // Sesle yazarken Enter/Gönder: önce son söz kesinleşir, sonra gider (beklerken ikinci Enter yok sayılır).
      if (canli) {
        if (canliGonderim) return;
        canliGonderim = true;
        try { await canliBitir(); } finally { canliGonderim = false; }
      }
      const g = secili || (yeniSohbet(), secili);
      const metin = girdi.value.trim();
      const gorselGorev = gorselGorevi(gorselKipi, metin, hesapListe);
      const gecerli = ekler.filter(e => !e.hata);
      if (!metin && !gecerli.length) return;
      if (gorselKipi && !gorselGorev) { bildir(t('masaustu.sohbet.gorsel_hedef_yok')); return; }
      // Görsel kipi: tek yol gorselGonder (bekleyen kayıt, yoklama, küçük resim, [GÖRSEL] başlığı).
      if (gorselGorev) return gorselGonder(null, g);
      const oncekiMesgul = !!g.mesgul;
      if (g.el.querySelector('.karsilama')) g.el.innerHTML = '';
      // Otomatik model seçimi (Ayarlar'dan açık ve kullanıcı elle model seçmediyse): kısa/basit → Sonnet, kod/uzun → Opus.
      const secilenModel = otomatikModelSec(metin, {
        otomatikAcik: u.ayar.otomatikModel === true,
        elleSecildi: !!g.elleModel,
        mevcutModel: g.model,
        ekSayisi: gecerli.length,
      });
      if (secilenModel.otomatik && g.model !== secilenModel.model) {
        g.model = secilenModel.model;
        if (g.anahtar && !oncekiMesgul) {
          try { await u.kopru.sohbetDegistir(g.anahtar, { model: g.model }); } catch {}
        }
      }
      const gosterilenModel = u.ayar.otomatikModel === true ? g.model : null;
      // Bu makinedeki Claude dışı hesap (Codex, OpenCode, Gemini CLI): yerel Claude gibi canlı oturum (cli-oturum.js).
      const cli = cliTuru(g.hedef);
      // Açık oturum başka sağlayıcınınsa (hesap değişti) yeni oturum açılır.
      if (g.anahtar && (g.saglayici || null) !== cli && (cli || g.hedef === 'yerel')) { g.anahtar = null; g.oturum = null; }
      // Başka cihaz: görev olarak gider (sohbette yine soru-cevap gibi görünür); bu makinede süreç açılmaz.
      if (g.hedef !== 'yerel' && !cli) {
        olayUygula(g, { tur: 'ben', metin, ekler: gecerli, model: gosterilenModel });
        try {
          // Aynı sohbetin sonraki mesajı: önceki görevin işçisine, oturumu sürdürme işaretiyle (bilesen/gorev-takip.js).
          const devam = devamHedefi(g);
          const hedefKime = String(g.hedef || '').startsWith('makine:') ? 'otomatik' : g.hedef;
          const r = await u.kopru.gorevGonder({ kime: devam ? devam.kime : hedefKime, cwd: g.cwd, metin: devamMetni(metin, devam?.devam), baslik: devam ? metin.split('\n')[0].slice(0, 80) : undefined, model: g.model, efor: g.efor,
            gerekenler: gorevGerekenleri(metin, gecerli), ekler: gecerli.map(e => e.yol) });
          if (r?.hata) throw Object.assign(new Error(r.hata), { hataKod: r.hataKod });
          g.uzakGorev = g.uzakGorev || `gorev:${r.id}`;
          (g.gorevKimlikleri ||= new Set()).add(String(r.id));
          g.sonGorev = String(r.id); g.sonGorevKime = r.kime || g.sonGorevKime; g.sonGorevHedef = g.hedef;
          (g.gorevIzleri ||= new Map()).set(String(r.id), { gonderim: Date.now() });
          g.mesgul = true; g.durumYazi = esc(t('masaustu.sohbet.gorev_bekliyor')); gosterge(g); gorevYoklaKur();
          if (g.baslik === t('masaustu.sohbet.yeni_sohbet')) g.baslik = metin.split('\n')[0].slice(0, 60);
          for (const [k, v] of gorunumler) if (v === g) gorunumler.delete(k);
          gorunumler.set(g.uzakGorev, g);
          // Sohbet gibi: "görev gönderildi" satırı yok; nerede çalıştığı gösterge satırında.
          g.durumYazi = esc(t('masaustu.sohbet.uzakta_calisiyor', { yer: `${r.hesap}${r.makine ? ` · ${r.makine}` : ''}` })); gosterge(g);
        } catch (e) { olayUygula(g, { tur: 'bilgi', metin: t('masaustu.sohbet.gorev_gonderilemedi', { hata: secimHatasi({ hata: e.message, hataKod: e.hataKod }) }) }); }
        temizle(); ustCiz(); listeCiz(); durumKaydet();
        return;
      }
      // Başka makinedeki uzak oturum: mesaj o makinenin oturumuna yönlendirilir ve canlı izlenir.
      if (g.uzak && !g.anahtar && g.oturum && g.hedef === 'yerel') {
        olayUygula(g, { tur: 'ben', metin, ekler: gecerli, model: gosterilenModel });
        g.sonUzakGonderilen = metin;
        g.mesgul = true;
        g.durumYazi = t('masaustu.sohbet.uzakta_calisiyor', { yer: g.uzakMakine || g.uzakCihaz || t('masaustu.sohbet.uzak') });
        gosterge(g);
        try {
          await u.kopru.uzakOturumGonder(g.oturum, {
            metin, hedefCihaz: g.uzakCihaz, model: g.model, efor: g.efor, chrome: u.ayar.chrome !== false,
          });
          temizle();
          if (gecmisListe.find(o => o.id === g.oturum)?.isci) duzen.gorunur(g.oturum);
        } catch (e) {
          g.mesgul = oncekiMesgul; gosterge(g);
          hataBildir(e);
        }
        ustCiz(); listeCiz(); dugmeler(); durumKaydet(); asagi();
        return;
      }
      try {
        if (!g.anahtar) {
          const r = await u.kopru.sohbetAc({ oturum: g.oturum, cwd: g.cwd, model: g.model, efor: g.efor, kip: g.kip, baslik: g.oturum ? g.baslik : null, hesap: g.hesap || 1,
            ...(cli ? { saglayici: cli, hedef: g.hedef } : {}) });
          g.saglayici = cli;
          // Taslak / geçmiş anahtarı yerine sürecin anahtarı. Hesap ana süreçten (geçmiş oturum kendi hesabında açılır).
          for (const [k, v] of gorunumler) if (v === g) gorunumler.delete(k);
          g.anahtar = r.anahtar; g.cwd = r.cwd; if (r.hesap) g.hesap = r.hesap;
          gorunumler.set(r.anahtar, g);
        }
        if (g.baslik === t('masaustu.sohbet.yeni_sohbet') && metin) g.baslik = metin.split('\n')[0].slice(0, 60);
        olayUygula(g, { tur: 'ben', metin, ekler: gecerli, sirada: oncekiMesgul, model: gosterilenModel });
        g.mesgul = true; if (!oncekiMesgul) g.durumYazi = t('masaustu.sohbet.dusunuyor');
        gosterge(g);
        await u.kopru.sohbetGonder(g.anahtar, metin, gecerli.map(e => ({ yol: e.yol })));
        temizle();
        // Kullanıcı görev oturumuna kendisi yazdı: artık işçi oturumu sayılmaz (listede gizlenmez).
        if (g.oturum && (g.gorev === 'oto' || gecmisListe.find(o => o.id === g.oturum)?.gorev)) duzen.gorunur(g.oturum);
      } catch (e) {
        g.mesgul = oncekiMesgul; gosterge(g);
        hataBildir(e);
      }
      ustCiz(); listeCiz(); dugmeler(); durumKaydet(); asagi();
    }
    async function devamNotuylaBaslat(r = {}) {
      const eskiOturum = r.eskiOturum || r.oturum || secili?.oturum || null;
      if (eskiOturum && !gecmisListe.some(o => o.id === eskiOturum)) {
        const eskiG = [...gorunumler.values()].find(v => v.oturum === eskiOturum) || secili;
        gecmisListe.unshift({
          id: eskiOturum,
          baslik: r.baslik || eskiG?.baslik || t('masaustu.sohbet.oturum'),
          cwd: r.cwd || eskiG?.cwd || secim.cwd,
          model: eskiG?.model || secim.model,
          guncel: Date.now(),
          hesap: r.hesap || eskiG?.hesap || 1,
        });
      }
      const istem = String(r.istem || r.not || '').trim();
      const yeni = yeniGorunum({
        hedef: 'yerel',
        hesap: r.hesap || secili?.hesap || secim.hesap,
        model: secim.model,
        efor: secim.efor,
        kip: secim.kip,
        cwd: r.cwd || secili?.cwd || secim.cwd,
      });
      gorunumler.set(`taslak:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, yeni);
      goster(yeni, { odakla: true, kaydet: true });
      if (!istem) return yeni;
      yeni.el.innerHTML = '';
      const secilen = otomatikModelSec(istem, {
        otomatikAcik: u.ayar.otomatikModel === true,
        elleSecildi: !!yeni.elleModel,
        mevcutModel: yeni.model,
        ekSayisi: 0,
      });
      if (secilen.otomatik) yeni.model = secilen.model;
      const gosterilenModel = u.ayar.otomatikModel === true ? yeni.model : null;
      const ac = await u.kopru.sohbetAc({
        oturum: null,
        cwd: yeni.cwd,
        model: yeni.model,
        efor: yeni.efor,
        kip: yeni.kip,
        baslik: r.baslik || null,
        hesap: yeni.hesap || 1,
      });
      for (const [k, v] of gorunumler) if (v === yeni) gorunumler.delete(k);
      yeni.anahtar = ac.anahtar; yeni.cwd = ac.cwd; if (ac.hesap) yeni.hesap = ac.hesap;
      if (r.baslik) yeni.baslik = r.baslik;
      else yeni.baslik = istem.split('\n')[0].slice(0, 60);
      gorunumler.set(ac.anahtar, yeni);
      olayUygula(yeni, { tur: 'ben', metin: istem, model: gosterilenModel });
      yeni.mesgul = true; yeni.durumYazi = t('masaustu.sohbet.dusunuyor');
      gosterge(yeni);
      await u.kopru.sohbetGonder(yeni.anahtar, istem, []);
      ustCiz(); listeCiz(); dugmeler(); durumKaydet(); asagi();
      return yeni;
    }
    // Seçili oturuma girdi kutusundan yazılmış gibi /compact gider (yerel, uzak ve CLI yolları gonder()'de); taslak ve ekler geri konur.
    async function ayniOturumdaOzetle(oturum) {
      await sec(`g:${oturum}`, { odakla: true, kaydet: true });
      if (secili?.oturum !== oturum) return;
      if (secili.mesgul) { bildir(t('masaustu.sohbet.ozetle_mesgul')); return; }
      const taslak = girdi.value, eskiEkler = ekler, eskiKip = gorselKipi;
      girdi.value = '/compact'; ekler = []; gorselKipi = false;
      try { await gonder(); } finally { girdi.value = taslak; ekler = eskiEkler; gorselKipi = eskiKip; eklerCiz(); }
    }
    function temizle() { girdi.value = ''; girdi.style.height = 'auto'; ekler = []; eklerCiz(); }

    const bolme = {
      kok: bolmeKok,
      secili: () => secili,
      sec,
      goster,
      yeniSohbet,
      devamNotuylaBaslat,
      ayniOturumdaOzetle,
      ustCiz,
      dugmeler,
      altta,
      asagi,
      yeniIcerik,
      ekleriAl,
      temizleKayit,
      gorselYenidenDene: (g, m, satir) => gorselGonder(m, g, satir),
      odakla: () => girdi.focus(),
      // Üst katmandan gelen görev taslağı: istem kutuya yazılır (gönderilmez).
      istemYaz: m => { girdi.value = m; girdi.dispatchEvent(new Event('input')); girdi.focus(); },
    };

    bolmeKok.addEventListener('pointerdown', e => {
      if (e.target.closest('[data-bolme-kapat], [data-bolme-bol]')) return;
      bolmeEtkinYap(bolme);
    });
    bolmeKok.addEventListener('focusin', () => bolmeEtkinYap(bolme));

    return bolme;
  }

  $('#yeni').onclick = e => ((e.metaKey || e.ctrlKey) ? yeniBolmedeAc(null) : etkinBolme()?.yeniSohbet());
  // Başka bir bölüm etkin bölmeye dosya ekleyebilir: document.dispatchEvent(new CustomEvent('bridg3:ekle', { detail: [yol, …] })).
  document.addEventListener('bridg3:ekle', async e => { try { etkinBolme()?.ekleriAl(await u.kopru.ekYollari(e.detail || [])); } catch (x) { hataBildir(x); } });
  // Pencerenin başka yerine bırakılan dosya sayfayı açmasın.
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => e.preventDefault());

  // --- Görsel görevlerinin takibi ve küçük resim gösterimi ---
  const bekleyenGorseller = new Map();
  const gecikenGorseller = new Map();
  const gorselDepoAnahtari = `${depoAnahtari}.bekleyen-gorseller`;
  const gorselKayitlariOku = () => { try { return JSON.parse(localStorage.getItem(gorselDepoAnahtari) || '[]'); } catch { return []; } };
  function gorselKayitlariYaz() {
    try { localStorage.setItem(gorselDepoAnahtari, JSON.stringify([...bekleyenGorseller.values(), ...gecikenGorseller.values()].map(({ id, metin, olusma, durum, baslik }) => ({ id, metin, olusma, durum, baslik })))); } catch {}
  }
  function gorselKaydiYaz(k) { bekleyenGorseller.set(k.id, k); gorselKayitlariYaz(); }
  let gorselZamanlayici = null;
  const gosterAdi = () => t(u.kopru.platform === 'win32' ? 'masaustu.medya.goster_win' : 'masaustu.medya.goster_mac');
  function gorselHataCiz(satir, hata, yenidenDene) {
    satir.className = 'hata-satir';
    if (yenidenDene) {
      satir.innerHTML = `<span>${esc(t('masaustu.sohbet.gorsel_gecikti'))}</span> <button type="button" data-gorsel-yeniden>${esc(t('masaustu.sohbet.gorsel_yeniden_dene'))}</button>`;
      satir.querySelector('[data-gorsel-yeniden]').onclick = yenidenDene;
    } else satir.textContent = hata ? t('masaustu.sohbet.gorsel_hata', { hata }) : t('masaustu.sohbet.gorsel_bos');
  }
  function gorselSonucCiz(g, satir, dosyalar) {
    const asagiKal = g.bolme?.altta();
    satir.className = 'cevap gorsel-sonuc';
    satir.innerHTML = dosyalar.map((yol, i) => {
      const ad = dosyaAdi(yol);
      return `<div class="gorsel-kart" data-yol="${esc(yol)}" data-ad="${esc(ad)}">
        <button type="button" class="gorsel-kucuk" data-gorsel-ac="${i}" title="${esc(ad)}" aria-label="${esc(ad)}">
          <img src="${medyaAdresi(yol)}" alt="${esc(ad)}" loading="lazy" draggable="false">
        </button>
        <div class="gorsel-alt"><span class="gorsel-ad" title="${esc(yol)}">${esc(ad)}</span>
          <button type="button" class="gorsel-goster" data-gorsel-goster="${esc(yol)}" title="${esc(gosterAdi())}" aria-label="${esc(gosterAdi())}">${simge('dosya', 14)}</button>
        </div></div>`;
    }).join('');
    if (g.bolme) { g.bolme.yeniIcerik(!asagiKal); if (asagiKal) g.bolme.asagi(); }
  }
  function gorselleriYokla(gorevListesi = []) {
    if (!bekleyenGorseller.size) return;
    for (const [id, kayit] of bekleyenGorseller) {
      if (Date.now() - kayit.olusma >= 10 * 60 * 1000) {
        bekleyenGorseller.delete(id);
        kayit.durum = 'gecikti';
        gecikenGorseller.set(id, kayit);
        gorselKayitlariYaz();
        gorselHataCiz(kayit.satir, null, () => kayit.g.bolme?.gorselYenidenDene(kayit.g, kayit.metin, kayit.satir));
        continue;
      }
      const grv = gorevListesi.find(x => String(x.id) === id);
      if (!grv || (grv.durum !== 'bitti' && grv.durum !== 'reddedildi' && grv.durum !== 'hata')) continue;
      bekleyenGorseller.delete(id);
      gorselKayitlariYaz();
      const cozum = gorselSonucuCoz(grv);
      if (grv.durum === 'bitti' && cozum.tamam) gorselSonucCiz(kayit.g, kayit.satir, cozum.dosyalar);
      else gorselHataCiz(kayit.satir, grv.durum === 'bitti' ? null : cozum.hata);
    }
    if (!bekleyenGorseller.size && gorselZamanlayici) { clearInterval(gorselZamanlayici); gorselZamanlayici = null; }
  }

  for (const kayit of gorselKayitlariOku()) {
    if (!kayit?.id || !kayit.metin) continue;
    const g = yeniGorunum({ uzakGorev: `gorev:${kayit.id}`, hedef: 'gemini', baslik: kayit.baslik || kayit.metin.slice(0, 60) });
    olayUygula(g, { tur: 'ben', metin: kayit.metin }, { gecmis: true });
    const satir = ekle(g, `<div class="bilgi-satir gorsel-durum"><span class="nokta mavi kucuk"></span><span>${esc(t('masaustu.sohbet.gorsel_uretiliyor'))}</span></div>`);
    g.olusma = kayit.olusma || Date.now();
    gorunumler.set(g.uzakGorev, g);
    if (kayit.durum === 'gecikti' || Date.now() - g.olusma >= 10 * 60 * 1000) {
      kayit.durum = 'gecikti';
      gecikenGorseller.set(String(kayit.id), { ...kayit, g, satir });
      gorselHataCiz(satir, null, () => g.bolme?.gorselYenidenDene(g, kayit.metin, satir));
    } else {
      const bekleyen = { ...kayit, id: String(kayit.id), g, satir, olusma: g.olusma, durum: 'bekliyor' };
      bekleyenGorseller.set(bekleyen.id, bekleyen);
    }
  }
  gorselKayitlariYaz();
  if (bekleyenGorseller.size) gorselZamanlayici = setInterval(() => { if (!document.hidden) isciYenile(); }, 3000);

  // --- Açılış: localStorage'daki bölmeleri ve düzeni geri yükle ---
  const ilkAnahtarlar = [...bolmeDurum.bolmeler];
  const ilkEtkin = bolmeDurum.etkin;
  for (let i = 0; i < ilkAnahtarlar.length; i++) bolmeOlustur();
  bolmeDurum = durumKur({ bolmeler: ilkAnahtarlar, etkin: ilkEtkin });
  duzenCiz();

  // İşçi bilgisi canlı haberde de tazelenir: hesaplar, makineler, seçimin gerekçesi (arayuz/canli.js).
  let isciBayat = false; // gizliyken haber geldi: görününce tazelenir
  async function isciYenile(ilk) {
    if (!ilk) isciler.yenile();
    try {
      const o = await u.kopru.ozet();
      cihazlar = o.cihazlar || []; hesapListe = o.hesaplar?.liste || [];
      benimAdim = o.ben?.makine ? `${o.ben.hesap} · ${o.ben.makine}` : o.cihaz || null;
      benimHesap = o.ben?.hesap || null;
      gorevler.guncelle(o);
      gorevleriIsle(o.gorevler, o.cihazlar);
      gorselleriYokla(o.gorevler);
    } catch {}
    // Kullanıcı bir bölmenin üst çubuğunda seçim yaparken o bölme yeniden çizilmez.
    acikBolmeler.forEach(b => { if (ilk || !b.kok.contains(document.activeElement)) b.ustCiz(); });
    if (ilk) listeCiz();
  }
  isciYenile(true);
  // İşçi nabızları (her işçi ~10 sn) her biri özet okumasın: canlı haberle tazeleme en çok 3 sn'de bir.
  const isciSeyrek = seyrekle(() => { if (!kok.hidden && !document.hidden) isciYenile(); else isciBayat = true; }, 3000);

  // Sohbetten giden görevlerin canlı takibi: ilerleme, işçi almadı/çevrimdışı uyarısı ve sonuç aynı sohbete düşer.
  function gorevleriIsle(liste = [], cihazListe = cihazlar) {
    // Tur bitmiş olsa da süren işçi (tur içinde gönderilmiş görev) için alan güncellenir; gösterge ve sohbet akışına dokunmaz.
    for (const g of gorunumler.values()) if (arkaPlan.gorevIzleniyor(g)) { arkaPlan.gorevler(g, liste); arkaCiz(g); }
    for (const gorev of liste || []) {
      const g = [...gorunumler.values()].find(v => v.gorevKimlikleri?.has(String(gorev.id)));
      if (!g || (g.gorevSonuclari ||= new Set()).has(String(gorev.id))) continue;
      const iz = (g.gorevIzleri ||= new Map()).get(String(gorev.id)) || { gonderim: gorev.olusma || Date.now() };
      g.gorevIzleri.set(String(gorev.id), iz);
      const a = gorevAdimi(iz, gorev, { cihazlar: cihazListe, t });
      for (const olay of a.olaylar) olayUygula(g, olay);
      if (a.bitti) { g.gorevSonuclari.add(String(gorev.id)); g.gorevIzleri.delete(String(gorev.id)); }
      const acik = [...g.gorevIzleri.keys()].some(id => !g.gorevSonuclari.has(id));
      g.mesgul = acik; g.durumYazi = acik && a.durum ? esc(a.durum) : g.durumYazi; gosterge(g);
      if (a.olaylar.length) g.bolme?.yeniIcerik(true);
    }
  }
  let gorevYoklama = null;
  function gorevYoklaKur() {
    if (gorevYoklama) return;
    gorevYoklama = setInterval(async () => {
      const izlenen = [...gorunumler.values()].some(g => g.gorevIzleri?.size || arkaPlan.gorevIzleniyor(g));
      if (!izlenen) { clearInterval(gorevYoklama); gorevYoklama = null; return; }
      if (document.hidden) return;
      try { const o = await u.kopru.ozet(); cihazlar = o.cihazlar || cihazlar; gorevleriIsle(o.gorevler, o.cihazlar); } catch {}
    }, 4000);
  }

  (async () => {
    await yenidenBaglan();
    await listeYenile();
    for (let i = 0; i < acikBolmeler.length; i++) {
      const k = ilkAnahtarlar[i];
      const b = acikBolmeler[i];
      if (!k || !b) continue;
      const simdiki = b.secili();
      if (simdiki && (simdiki.anahtar || simdiki.oturum || simdiki.uzakGorev)) continue;
      const id = k.startsWith('g:') ? k.slice(2) : k;
      const canli = [...gorunumler.values()].find(g => g.anahtar === k || g.oturum === id || g.uzakGorev === k);
      if (canli) b.goster(canli, { odakla: false, kaydet: false });
      else if (gecmisListe.some(o => o.id === id)) await b.sec(`g:${id}`, { odakla: false, kaydet: false });
    }
    bolmeDurum = bolmeSec(bolmeDurum, ilkEtkin);
    duzenCiz();
    listeCiz();
    durumKaydet();
    etkinBolme()?.odakla();
  })();
  duzen.yukle();

  // Pencere yenilenince (⌘R) ana süreçte açık kalan claude süreçlerine aynı anahtarla yeniden bağlanır;
  // yoksa ilk mesajda aynı oturum için ikinci bir süreç açılırdı.
  async function yenidenBaglan() {
    let l = [];
    try { l = await u.kopru.calisanlar(); } catch { return; }
    const s = varsayilanSecim();
    for (const c of l) {
      if (gorunumler.has(c.anahtar)) continue;
      const g = yeniGorunum({ anahtar: c.anahtar, oturum: c.oturum || null, baslik: c.baslik || 'Sohbet', cwd: c.cwd || s.cwd, model: c.model || s.model, efor: c.efor || s.efor, kip: c.kip || s.kip, hesap: c.hesap || 1,
        ...(c.saglayici ? { saglayici: c.saglayici, hedef: c.hedef || 'yerel' } : {}) });
      gorunumler.set(c.anahtar, g);
      if (c.oturum && !c.saglayici) {
        try { for (const e of (await u.kopru.gecmis(c.oturum)).olaylar) olayUygula(g, e, { gecmis: true, canli: true }); } catch {}
      }
      for (const i of c.izinler || []) olayUygula(g, { tur: 'izin', id: i.id, arac: String(i.ozet).split(':')[0], ozet: i.ozet }, { gecmis: true });
      g.mesgul = !!c.mesgul;
      g.gorev = c.gorev || null; // gelen görev sohbeti: 'elle' | 'oto' (listede işçi)
      if (g.mesgul) { g.durumYazi = t('masaustu.sohbet.calisiyor'); gosterge(g); }
    }
  }
  if (u.ayar.terminalAcik) terminalGoster(true);

  // Telefondan gelen oturum komutu (ana/komut-kuyrugu.js): sohbet bölmede görünür; boş bölme yoksa yeni bölme açılır
  // (en çok AZAMI_BOLME), o da yoksa yalnız listede. Odak çalınmaz: Mac'in başındaki kişi yazmayı sürdürebilir.
  async function gelen(k) {
    if (!k?.anahtar) return;
    const onceVardi = gorunumler.has(k.anahtar);
    if (!onceVardi) await yenidenBaglan();
    const g = gorunumler.get(k.anahtar);
    if (!g) return;
    if (k.baslik) g.baslik = k.baslik;
    if (k.model) g.model = k.model;
    if (k.istem) {
      olayUygula(g, { tur: 'ben', metin: k.istem, sirada: onceVardi && g.mesgul });
      g.mesgul = true; g.durumYazi = t('masaustu.sohbet.dusunuyor'); gosterge(g);
    }
    if (k.tur === 'yeni' || k.tur === 'surdur') {
      const bolmede = g.bolme && acikBolmeler.includes(g.bolme);
      const bos = acikBolmeler.find(b => { const s = b.secili(); return !s || (!s.anahtar && !s.oturum && !s.uzakGorev); });
      if (!bolmede && bos) bos.goster(g, { odakla: false });
      else if (!bolmede && acikBolmeler.length < AZAMI_BOLME) {
        bolmeDurum = bolmeEkle(bolmeDurum, k.anahtar);
        const b = bolmeOlustur();
        duzenCiz();
        b.goster(g, { odakla: false });
      }
    }
    g.bolme?.ustCiz();
    listeCiz();
  }

  // Gelen görev (ana/gorev-alici.js) ana süreçte açılan sohbettir: görünümü çalışanlardan kurulur, görev istemi ilk mesaj
  // olarak görünür (claude kullanıcı mesajını geri yollamaz). Kendiliğinden başlayan görev yalnız listeye girer.
  async function gorevSohbeti({ anahtar, istem }) {
    if (!gorunumler.has(anahtar)) await yenidenBaglan();
    const g = gorunumler.get(anahtar);
    if (g && istem && !g.el.querySelector('.ben')) olayUygula(g, { tur: 'ben', metin: istem }, { gecmis: true });
    g?.bolme?.ustCiz();
    listeCiz();
    return g || null;
  }
  document.addEventListener('bridg3:gorev-sohbet', e => { gorevSohbeti(e.detail || {}).catch(() => {}); });

  // Açık sekmeler çubuğu ve oturum panelinin katlanması (bilesen/sekme-cubugu.js). Sekmenin anahtarı kayitAnahtari'dır;
  // sekme etkin (ya da verilen) bölmede açılır, başka bölmede açıksa o bölme etkin olur.
  const sekmeGorunumu = k => { const id = String(k || '').replace(/^g:/, ''); return gorunumler.get(k) || [...gorunumler.values()].find(v => v.oturum === id || v.anahtar === k || v.uzakGorev === k) || null; };
  sekme = sekmeCubugu(u, {
    kok, depoAnahtari: u.ayar.kullanici ? `bridg3.sekmeler.${u.ayar.kullanici}` : undefined, azamiBolme: AZAMI_BOLME,
    gorunum: sekmeGorunumu, kayit: kayitAnahtari, renk: g => hedefRengi(g.hedef, g.hesap), // hesap: tek-uygulama dalında yerel hesabın no'su
    gosterilen: () => acikBolmeler.map(b => ({ g: b.secili(), bolme: b })), etkinBolme, bolmeSayisi: () => acikBolmeler.length, bolmeIndeksi: b => acikBolmeler.indexOf(b),
    baslik: k => gecmisListe.find(o => o.id === k)?.baslik,
    async ac(k, b = etkinBolme()) {
      const g = sekmeGorunumu(k);
      if (g?.bolme && acikBolmeler.includes(g.bolme)) { bolmeEtkinYap(g.bolme); g.bolme.odakla(); return; } // aynı sohbet iki bölmede açılmaz
      if (!b) return;
      if (g) b.goster(g); else await b.sec(`g:${k}`);
    },
    yeniSohbet: (b = etkinBolme()) => b?.yeniSohbet(),
    yeniBolmede: anahtar => yeniBolmedeAc(anahtar),
  });
  sekme.ciz();

  return {
    gelen,
    gizle() { for (const g of gorunumler.values()) saatleriDurdur(g); },
    // Bölmelerde görünen açık sohbetlerin anahtarları (açılır bildirim, uygulama.js gorunurBildir).
    gorunurAnahtarlar: () => acikBolmeler.map(b => b.secili()?.anahtar).filter(Boolean),
    canli() { kaldigin.canliOlay(); if (kok.hidden) isciBayat = true; else isciSeyrek(); },
    goster(arg) {
      saatleriYenile();
      listeYenile();
      if (isciBayat) { isciBayat = false; isciYenile(); }
      if (arg?.terminalKomut) {
        terminalGoster(true).then(() => terminal.yaz?.(arg.terminalKomut));
      } else if (arg?.terminal) {
        terminalGoster(true);
      }
      if (arg?.ara) { arama.odakla(); return; } // ⌘K (uygulama.js)
      if (arg?.taslak !== undefined) { // üst katman: yeni sohbet, istem taslağı ve ekler
        const bl = etkinBolme();
        bl?.yeniSohbet(); bl?.istemYaz(arg.taslak);
        if (arg.yollar?.length) document.dispatchEvent(new CustomEvent('bridg3:ekle', { detail: arg.yollar }));
        return;
      }
      // Gelen görevin sohbeti ana süreçte açıldı: görünümü kurulunca gösterilir.
      if (arg?.anahtar && !gorunumler.has(arg.anahtar) && arg.istem !== undefined) {
        gorevSohbeti(arg).then(g => g && this.goster({ anahtar: arg.anahtar })).catch(hataBildir);
        return;
      }
      if (arg?.anahtar && gorunumler.has(arg.anahtar)) {
        const g = gorunumler.get(arg.anahtar);
        if (g.bolme && acikBolmeler.includes(g.bolme)) {
          bolmeEtkinYap(g.bolme);
          g.bolme.odakla();
        } else {
          etkinBolme()?.goster(g);
        }
      } else etkinBolme()?.odakla();
    },
  };
}
