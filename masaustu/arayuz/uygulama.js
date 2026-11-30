// Bridg3 masaüstü arayüzü: solda simge menüsü (Sohbet, Kütüphane, Terminal | istasyonlar: Yayın Merkezi, Tezgâh, Stüdyo | Diğer, Ayarlar).
// Her bölüm kendi kökünde bir kez kurulur ve gizlenip gösterilir; sohbet ve terminal geçişte kaybolmaz.
// Görevler Sohbet listesinde (bilesen/gorev-grubu.js), makineler ve acil durdurma "Diğer" menüsünde (bilesen/diger-menu.js).
// Bileşenler yalnız window.kopru API'sini kullanır (Electron'a doğrudan bağlı değildir).

import { simge, LOGO, esc, bildir, hataBildir, hesapAdi, ozetAdlari } from './ortak.js';
import { t, dilAyarla, SOZLUKLER } from '/ortak/dil/dil.js';
import { kilitliysaCiz } from './acilis-mantik.js';
import { kopruSarmala } from './ipc-uyari-mantik.js';
import { acilEkrani } from './ekranlar/acil.js';
import { sohbetEkrani } from './ekranlar/sohbet.js';
import { kutuphaneEkrani } from './ekranlar/kutuphane.js';
import { ayarlarEkrani } from './ekranlar/ayarlar.js';
import { terminalEkrani } from './ekranlar/terminal.js';
import { iscilerEkrani } from './ekranlar/isciler.js';
import { bildirimlerEkrani } from './ekranlar/bildirimler.js';
import { bildirimOzeti } from './bilesen/bildirim-mantik.js';
import { istasyonYmEkrani } from './ekranlar/istasyon-ym.js';
import { istasyonTezgahEkrani } from './ekranlar/istasyon-tezgah.js';
import { canliKur } from './canli.js';
import { gelenGorevler } from './bilesen/gelen-gorev.js';
import { kullanimPaneli } from './bilesen/kullanim-paneli.js';
import { digerMenu } from './bilesen/diger-menu.js';
import { kilitEkrani } from './bilesen/kilit.js';
import { ilkKurulumEkrani } from './bilesen/ilk-kurulum.js';
import { sihirbazEkrani } from './bilesen/sihirbaz.js';
import { ISTASYONLAR, istasyonMenusuCiz } from './bilesen/menu-ayari.js';

// Hesap adları ("Hesap 1") gösterimde etkin dile çevrilir: özet, seçim önizlemesi ve gönderilen görevin yanıtı.
// window.kopru contextBridge'den donmuş gelir; Proxy değişmezlik kuralına takılır, kopyası sarılır.
let ipcEksik = false, ipcUyariHazir = false, ipcUyariGosterildi = false;
const h = kopruSarmala(window.kopru, () => ipcYenidenBaslatUyarisi());
const hesapli = ad => async (...a) => { const r = await h[ad](...a); if (r?.hesap) r.hesap = hesapAdi(r.hesap); return r; };
const kopru = { ...h, ozet: async (...a) => ozetAdlari(await h.ozet(...a)), secimOnizle: hesapli('secimOnizle'), gorevGonder: hesapli('gorevGonder') };
const BOLUMLER = ['sohbet', 'kutuphane', 'terminal', 'ayarlar'];
// İstasyonlar (iş alanı modülleri) çekirdek bölümlerden sonra, ince çizgiyle ayrılmış dizilir; Ayarlar en sonda kalır.
// Kısayollar (Ctrl/Cmd+1..4) çekirdek bölümlerde kalır.
const KURUCU = { acil: acilEkrani, sohbet: sohbetEkrani, kutuphane: kutuphaneEkrani, terminal: terminalEkrani, isciler: iscilerEkrani, bildirimler: bildirimlerEkrani, ayarlar: ayarlarEkrani, yayin: istasyonYmEkrani, tezgah: istasyonTezgahEkrani };

document.documentElement.classList.add(kopru.platform === 'darwin' ? 'mac' : 'win');

// Kilit haberi dinlemeye en başta başlar: ayar ve durum beklenirken gelen kilitleme (açılışta kişi seçimi, boşta kilit) kaçmasın.
kopru.onKilit(() => location.reload());
// Dil önce kurulur: ekranlar etkin dilde çizilir (Ayarlar'da değişince sayfa yeniden yüklenir).
const ayar = await kopru.ayarAl();
dilAyarla(ayar.dil);

function ipcYenidenBaslatUyarisi() {
  ipcEksik = true;
  if (!ipcUyariHazir || ipcUyariGosterildi) return;
  ipcUyariGosterildi = true;
  const b = document.createElement('div');
  b.className = 'bildirim ipc-yeniden-baslat';
  const yazi = document.createElement('span');
  yazi.textContent = t('masaustu.ipc_yeniden_baslat');
  b.append(yazi);
  if (typeof kopru.yenidenBaslat === 'function') {
    const dugme = document.createElement('button');
    dugme.type = 'button';
    dugme.className = 'dugme kucuk';
    dugme.textContent = t('masaustu.ipc_yeniden_baslat_dugme');
    dugme.onclick = () => kopru.yenidenBaslat().catch(() => {});
    b.append(dugme);
  }
  document.querySelector('.ipc-yeniden-baslat')?.remove();
  document.body.append(b);
}
ipcUyariHazir = true;
if (ipcEksik) ipcYenidenBaslatUyarisi();
kopru.anaSurumDurumu?.().then(s => { if (s?.degisti) ipcYenidenBaslatUyarisi(); }).catch(() => {});

// Kilit (çok kullanıcı, ana/kilit.js): kilitliyse yalnız kişi seçimi ve doğrulama çizilir, uygulamanın geri kalanı kurulmaz
// (ana süreç de kilitliyken öbür kanallara cevap vermez). Kilit açılınca ya da kilitlenince sayfa baştan yüklenir.
const kilitCiz = d => {
  const kk = document.createElement('div');
  kk.className = 'kilit-kok';
  document.body.append(kk);
  kilitEkrani(kk, kopru, d);
  document.documentElement.dataset.hazir = 'kilit'; // duman testi (ana/duman.js): kilit ekranı çizildi
  return new Promise(() => {}); // kilit açılınca sayfa yeniden yüklenir
};
const kilitMetinleri = Object.values(SOZLUKLER).map(s => s['masaustu.kilit.kilitli']);
const kilitDurumu = await kopru.kilitDurum().catch(() => ({ kilitli: false }));
if (kilitDurumu.kilitli) await kilitCiz(kilitDurumu);

// İlk kurulum sihirbazı (kendi kurulumu, ana/sihirbaz.js): yalnız köprü hiç kurulmamışken. "Var olan Bridg3'üme bağla" →
// aşağıdaki katılma ekranı; "Yeni Bridg3 kur" bitince sayfa yenilenir (yerel sunucu ayarıyla baştan).
const sihirbazDurumu = await kopru.sihirbazDurum?.().catch(() => null);
let sihirbazBagla = false;
if (sihirbazDurumu?.gerek) {
  const sk = document.createElement('div');
  sk.className = 'kilit-kok';
  document.body.append(sk);
  document.documentElement.dataset.hazir = 'sihirbaz';
  const sonuc = await sihirbazEkrani(sk, kopru, sihirbazDurumu);
  sk.remove();
  if (sonuc === 'yeni') { location.reload(); await new Promise(() => {}); }
  sihirbazBagla = true;
}

// İlk kurulum (paketli uygulama, ana/ilk-kurulum.js): köprü kurulu değilse davet kodu ekranı; bitince ya da "Şimdi değil" ile uygulama kurulur.
const ilkDurum = await kopru.ilkKurulumDurum().catch(() => ({ gerek: false }));
if (ilkDurum.gerek || sihirbazBagla) {
  const ik = document.createElement('div');
  ik.className = 'kilit-kok';
  document.body.append(ik);
  document.documentElement.dataset.hazir = 'ilk-kurulum'; // ilk kurulum ekranı çizildi; ekran kapanınca aşağıda 'ana' yazılır
  await ilkKurulumEkrani(ik, kopru, ilkDurum);
}

const u = {
  kopru,
  ayar,
  // Durum sorgusu ile bu çağrı arasında kilit devreye girdiyse ("Bridg3 kilitli") siyah kalmak yerine kilit ekranı çizilir.
  calisanlar: await kopru.calisanlar().catch(async hata => {
    if (await kilitliysaCiz({ kopru, hata, metinler: kilitMetinleri, ciz: kilitCiz })) await new Promise(() => {});
    throw hata;
  }),
  ekranlar: {},
  simdiki: null,
  git,
  gorunumUygula() {
    document.documentElement.classList.remove('kucuk', 'buyuk');
    if (u.ayar.yaziBoyu !== 'orta') document.documentElement.classList.add(u.ayar.yaziBoyu);
  },
};
u.gorunumUygula();

const menu = document.getElementById('menu');
menu.setAttribute('aria-label', t('masaustu.menu.etiket'));
const bolum = document.getElementById('bolum');
const menuDugmesi = (id, sinif = '') => `<button type="button"${sinif ? ` class="${sinif}"` : ''} data-bolum="${id}" aria-label="${esc(t(`masaustu.bolum.${id}`))}" title="${esc(t(`masaustu.bolum.${id}`))}">${simge(id, 22)}</button>`;
// İşçiler ve Bildirimler çekirdek bölümlerden sonra menüde yer alır ama kısayol numarası almaz (Ctrl/Cmd+1..4 yerinde kalır).
const CEKIRDEK = [...BOLUMLER.filter(id => id !== 'ayarlar'), 'isciler', 'bildirimler'];
menu.innerHTML = `${LOGO}${CEKIRDEK.map(id => menuDugmesi(id)).join('')}${menuDugmesi('ayarlar', 'alt')}`;
menu.querySelectorAll('[data-bolum]').forEach(b => { b.onclick = () => git(b.dataset.bolum); });
// Ayarlar'ın üstünde "Diğer" (⋯): gelen klasörü ve Mac dışında Mac ekranına bağlan.
digerMenu(u, menu, menu.querySelector('[data-bolum="ayarlar"]'));
// Menünün altında kalan kullanım simgesi (üstüne gelince hesapların 5 saatlik / haftalık kalanı).
kullanimPaneli(u, menu);
u.menuCiz = () => istasyonMenusuCiz(menu, u);
u.menuCiz();

let gelen = null; // bilesen/gelen-gorev.js (aşağıda kurulur)
// Bölüm bir kez kurulur; gösterilmeden de kurulabilir (telefondan gelen komut Sohbet'i arka planda kurar).
function kur(ad) {
  let e = u.ekranlar[ad];
  if (!e) {
    const kok = document.createElement('section');
    kok.className = 'bolum-ic';
    kok.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
    kok.hidden = u.simdiki !== ad;
    bolum.append(kok);
    e = u.ekranlar[ad] = { kok, ...(KURUCU[ad](kok, u) || {}) };
  }
  return e;
}

function git(ad, arg) {
  if (!KURUCU[ad]) ad = 'sohbet';
  for (const [k, e] of Object.entries(u.ekranlar)) {
    e.kok.hidden = k !== ad;
    if (k !== ad) e.gizle?.();
  }
  u.simdiki = ad;
  const e = kur(ad);
  e.kok.hidden = false;
  const menudeki = ad === 'acil' ? 'sohbet' : ad;
  menu.querySelectorAll('[data-bolum]').forEach(b => b.classList.toggle('secili', b.dataset.bolum === menudeki));
  e.goster?.(arg);
  gelen?.bolum(ad);
  setTimeout(gorunurBildir, 0);
}

// Bu makinedeki sohbetlerin durumu (izin bekleyen varsa Sohbet simgesinde turuncu nokta).
function isaretle() {
  const izin = u.calisanlar.some(c => c.izinler.length);
  const b = menu.querySelector('[data-bolum="sohbet"]');
  b.querySelector('.isaret')?.remove();
  if (izin) b.insertAdjacentHTML('beforeend', `<span class="isaret" aria-label="${esc(t('masaustu.izin_bekliyor'))}"></span>`);
}
u.bildirimRozetGuncelle = v => {
  const b = menu.querySelector('[data-bolum="bildirimler"]');
  if (!b) return;
  b.querySelector('.isaret')?.remove();
  const s = bildirimOzeti(v?.bildirimler || []);
  if (s.okunmamis > 0 || s.bekleyenOnay > 0) {
    b.insertAdjacentHTML('beforeend', `<span class="isaret" aria-label="${esc(t('masaustu.bildirimler.filtre.okunmamis'))}"></span>`);
  }
};
kopru.onBildirimler?.(() => kopru.bildirimListe?.().then(v => u.bildirimRozetGuncelle(v)).catch(() => {}));
kopru.bildirimListe?.().then(v => u.bildirimRozetGuncelle(v)).catch(() => {});
kopru.onCalisanlar(l => {
  u.calisanlar = l;
  isaretle();
  for (const e of Object.values(u.ekranlar)) e.calisanlar?.(l);
});
kopru.onGit(ad => git(ad));
// Açılır bildirim (ana/acilir-bagla.js): kullanıcının baktığı yerler bildirilir (o sohbet / istasyon için bildirim çıkmaz;
// açık kart kapanır). Bölüm, bölme ve sekme değişiminden bildirilir; boşta yoklama yoktur.
let sonGorunur = '';
function gorunurBildir() {
  if (document.hidden && sonGorunur === '[]') return;
  const l = [];
  if (!document.hidden && u.simdiki === 'sohbet') l.push(...(u.ekranlar.sohbet?.gorunurAnahtarlar?.() || []).map(a => `s:${a}`));
  if (!document.hidden && ISTASYONLAR.includes(u.simdiki)) l.push(`i:${u.simdiki}`);
  const j = JSON.stringify(l);
  if (j !== sonGorunur) { sonGorunur = j; kopru.gorunurBildir(l); }
}
u.gorunurDegisti = gorunurBildir;
document.addEventListener('visibilitychange', gorunurBildir);
// Karta tıklandı: hedef bölüm (sohbetse o sohbet) açılır.
kopru.onAcilirAc(h => { git(h?.bolum || 'sohbet', h?.anahtar ? { anahtar: h.anahtar } : undefined); });
// Üst katmandan "Görev olarak işçiye gönder": Sohbet'te yeni sohbet, istem taslak olarak kutuda, ekler eklenmiş; hedefi kullanıcı seçer.
kopru.onKatmanGorev(g => { git('sohbet', { taslak: String(g?.metin || ''), yollar: Array.isArray(g?.yollar) ? g.yollar : [] }); });
// Bağlam menüsünden "Terminalde çalıştır": terminal panelini açar, komutu yazar ama çalıştırmaz.
kopru.onTerminalKomut?.(komut => git('sohbet', { terminalKomut: komut }));
// Telefondan gelen oturum komutu (ana/komut-kuyrugu.js): Sohbet bölümünde görünür; bölüm değiştirilmez.
kopru.onGelenKomut(k => kur('sohbet').gelen?.(k));

// Kısayollar: Ctrl/Cmd+1..4 bölümler; Ctrl/Cmd+K Sohbet'te oturum araması (bilesen/oturum-arama.js).
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  if (e.key.toLowerCase() === 'k' && (kopru.platform === 'darwin' ? e.metaKey : e.ctrlKey)) { e.preventDefault(); git('sohbet', { ara: true }); return; }
  const i = Number(e.key) - 1;
  if (BOLUMLER[i]) { e.preventDefault(); git(BOLUMLER[i]); }
});

// Canlı haberler (ana süreçteki WebSocket): ilgili ekran hemen yenilenir.
canliKur({ kopru, ekranlar: () => u.ekranlar });
// Bu yuvaya gelen görevlerin kartları (Sohbet'te).
gelen = gelenGorevler(u);
u.gelenYuva = (ad, el) => gelen.yuva(ad, el);

git('sohbet');
isaretle();
document.documentElement.dataset.hazir = 'ana'; // duman testi (ana/duman.js): ana ekran modülü yüklendi, ilk bölüm çizildi
