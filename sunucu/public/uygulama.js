// Köprü telefon uygulaması: eşleştirme, sohbet/oturum listesi, izinler, bildirim aboneliği,
// canlı bağlantı. Ekranlar hash ile seçilir: "#sohbet" oturum listesi, "#o/<id>" oturum,
// "#yeni", "#gecmis", "#kutuphane", "#ayarlar", "#acil", "#acil/at/<makine>" (bağlantı bildirimi), "#uzak", "#erisim/<istek>" uzak erişim onayı, "#terminal" (terminal.js),
// "#istasyon/<ad>" istasyon ekranı (istasyon.js).
// Alt menüde Sohbet, Kütüphane ve Ayarlar durur. Sol üstteki menü düğmesi istasyon çekmecesini açar (cekmece.js).

import { gorevEkrani } from './gorev.js';
import { kutuphaneEkrani } from './kutuphane.js';
import { kilitVarMi, kilitle, kilitDogrula, kilitKur } from './kilit.js';
import { ekranEkrani } from './ekran.js';
import { erisimSeritleri, erisimAcikSeridi, erisimBagla, erisimEkrani } from './erisim.js';
import { api, UYGULAMA, baglantiYaz, tunelAdresiYaz, tokenYukle, tokenYaz, YetkiHatasi, BaglantiHatasi, esc, proje, once, rozet, durumMetni, toast, onayIsteyiciAyarla, onayYaz, idbOku, idbYaz, imzaAnahtari } from './depo.js';
import { t, sayfayiCevir } from './dil/dil.js';
import { dilDeposu } from './dil-secim.js';
import { izinKarti, izinBagla, oturumEkrani, yeniEkrani } from './ekranlar.js';
import { canliBaglan, gecmisEkrani, ayarlarEkrani, uzaktaMi } from './ayarlar.js';
import { onbellekBilgisi, onbellekCipi, eklentilerEkrani } from './eklentiler.js';
import { yuvaBilgisi, gerekce } from './hesap.js';
import { uzakEkrani, acilEkrani, rutinlerEkrani, rutinYeniEkrani, dosyalarEkrani } from './bolumler.js';
import { paylasEkrani, paylasimKontrol, paylasimDinle, kameraSeridi, kameraBagla } from './paylas.js';
import { saatOnayBaslat, saatOnayGuncelle } from './saat-onay.js';
import { terminalEkrani } from './terminal.js';
import { olayYay, canliDurum } from './canli.js';
import { simge, LOGO, geriDugmesi } from './simge.js';
import { cekmeceKur, ISTASYON_SIRA, istasyonAcik } from './cekmece.js';
import { istasyonEkrani } from './istasyon.js';
import { SUZGECLER, suzgecOku, suzgecYaz, cihazaUyar } from './cihaz-suzgec.js';
import { baglamCipi, baglamEylemi, baglamBagla } from './baglam-cip.js';
import { gorevleriAyir, oturumIsciMi } from './gorev-mantik.js';

const kok = document.getElementById('uygulama');
const menu = document.getElementById('altMenu');
// dil: { tercih: 'oto' | 'tr' | 'en', dil: 'tr' | 'en' } (dil-secim.js); dilSec Ayarlar'daki seçiciden.
const u = { durum: null, ben: null, git, yenile, cikis: () => cikisYap(), dil: { tercih: 'oto', dil: 'tr' }, dilSec };
const diller = dilDeposu({ oku: idbOku, yaz: idbYaz });
const oturumlar = new Map();
let since = 0, ekran = null, canli = false, canliBaglanti = null;

function git(hash) {
  if (hash === '' || hash === '#') hash = '#sohbet';
  if (location.hash !== hash) location.hash = hash; else rota();
}

// Hangi ekranın alt menüde hangi bölüme ait olduğu; listede olmayan ekranlarda menü gizlenir
// (oturum ve terminal kendi yazma çubuğunu, onay ve acil ekranları kendi düğmelerini gösterir).
const BOLUM = { '#uzak': 'sohbet', '#ekran': 'sohbet', '#gorev': 'sohbet', '#rutinler': 'sohbet', '#dosyalar': 'sohbet',
  '#sohbet': 'sohbet', '#gecmis': 'sohbet', '#yeni': 'sohbet', '#kutuphane': 'kutuphane', '#ayarlar': 'ayarlar', '#eklentiler': 'ayarlar' };

// İstasyon çekmecesi düğmesi dört bölümün kök ekranlarında ve istasyon ekranında; geri düğmeli alt ekranlarda yok.
const CEKMECELI = ['#sohbet', '#kutuphane', '#ayarlar'];
const istasyonYolu = h => /^#istasyon\/(\w+)$/.exec(h);

function menuAyarla(h, menusuz = false) {
  // İstasyon ekranında alt menü durur ama hiçbir bölüm seçili değildir (istasyonlar çekmecededir).
  const bolum = menusuz ? undefined : istasyonYolu(h) ? 'istasyon' : BOLUM[h === '#' ? '' : h];
  document.body.classList.toggle('cekmeceli', !menusuz && (CEKMECELI.includes(h) || !!istasyonYolu(h)));
  menu.hidden = !bolum;
  document.body.classList.toggle('menulu', !!bolum);
  kok.dataset.ekran = (h.slice(1).split('/')[0]) || 'sohbet';
  menu.querySelectorAll('[data-bolum]').forEach(a => {
    const secili = a.dataset.bolum === bolum;
    a.classList.toggle('secili', secili);
    if (secili) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

function rota() {
  let h = location.hash;
  if (h === '' || h === '#') {
    history.replaceState(null, '', '#sohbet');
    h = '#sohbet';
  }
  window.scrollTo(0, 0);
  // Önceki ekranın açtığı alttan sayfa ve dinleyiciler kapanır (istasyon ekranı).
  try { ekran?.kapat?.(); } catch {}
  menuAyarla(h);
  if (h.startsWith('#o/')) {
    const [id, ek] = h.slice(3).split('/'); // "#o/<id>/yaz": bildirimdeki "Yanıtla", yazma kutusu açık gelir
    const oid = decodeURIComponent(id);
    if (!/^[\w-]{1,64}$/.test(oid)) return git('#');
    ekran = oturumEkrani(kok, u, oid, { odak: ek === 'yaz' });
  }
  else if (h.startsWith('#erisim/')) {
    const id = decodeURIComponent(h.slice(8));
    if (!/^[\w-]{1,64}$/.test(id)) return git('#');
    ekran = erisimEkrani(kok, u, id);
  }
  else if (h === '#sohbet') { ekran = { ciz: sohbetCiz }; sohbetCiz(); }
  else if (h === '#yeni') ekran = yeniEkrani(kok, u);
  else if (h === '#gecmis') ekran = gecmisEkrani(kok, u);
  else if (h === '#ayarlar') ekran = ayarlarEkrani(kok, u, bildirimAc);
  else if (h === '#eklentiler') ekran = eklentilerEkrani(kok, u);
  else if (h === '#ekran') ekran = ekranEkrani(kok, u);
  else if (h === '#gorev') ekran = gorevEkrani(kok, u);
  else if (h === '#kutuphane') ekran = kutuphaneEkrani(kok, u);
  else if (h === '#uzak') ekran = uzakEkrani(kok, u);
  else if (h === '#acil' || h.startsWith('#acil/at/')) ekran = acilEkrani(kok, u, h.startsWith('#acil/at/') ? decodeURIComponent(h.slice(9)) : null);
  else if (h === '#rutinler') ekran = rutinlerEkrani(kok, u);
  else if (h === '#rutin-yeni') ekran = rutinYeniEkrani(kok, u);
  else if (h.startsWith('#rutin/')) {
    const id = decodeURIComponent(h.slice(7));
    if (!/^[0-9a-f]{16}$/.test(id)) return git('#rutinler');
    ekran = rutinYeniEkrani(kok, u, id);
  }
  else if (h === '#terminal') ekran = terminalEkrani(kok, u);
  else if (h === '#dosyalar') ekran = dosyalarEkrani(kok, u);
  else if (h === '#paylas') ekran = paylasEkrani(kok, u);
  else if (istasyonYolu(h)) {
    const ad = istasyonYolu(h)[1];
    if (!ISTASYON_SIRA.includes(ad) || !istasyonAcik(ad)) return git('#');
    ekran = istasyonEkrani(kok, u, ad);
  }
  else return git('#sohbet');
}

async function durumYukle() {
  const d = await api('GET', `/t/durum?since=${Math.max(0, since - 5000)}`);
  for (const o of d.oturumlar) oturumlar.set(o.id, o);
  since = d.simdi;
  u.durum = { ...d, oturumlar: [...oturumlar.values()] };
}

// Canlı haberler sık gelebilir: kısa sürede gelenler tek yenilemede birleşir.
// Yalnız tek bir işi ilgilendiren haber (terminal, dosya işi) ve kütüphane, durum özetini değiştirmez: tam yenileme
// yapılmaz; işi bekleyen (canli.js dinleyicileri) ve açık ekran (olay) kendi çeker. Eski sunucu kaynak göndermez.
const DURUMSUZ = new Set(['terminal', 'dosya_is', 'kutuphane', 'istasyon']);
function haberGeldi(o) {
  // Kendi sunucun: tünel adresi değişti (mac-sunucu/sunucu.mjs tunelDegisti); sonraki istekler ve canlı kanal yeni adrese gider.
  if (o?.tur === 'tunel_adresi') { tunelAdresiYaz(o.adres).catch(() => {}); return; }
  olayYay(o);
  try { ekran?.olay?.(o); } catch {}
  if (!DURUMSUZ.has(o?.kaynak)) yakindaYenile();
}
let yenileZamani;
function yakindaYenile() {
  clearTimeout(yenileZamani);
  yenileZamani = setTimeout(yenile, 150);
}

async function yenile() {
  try {
    await durumYukle();
    saatOnayGuncelle(u.durum);
    baglantiSeridi(false);
    menuSayisi();
    if (ekran?.ciz) ekran.ciz(); else { ekran?.durumGeldi?.(); await ekran?.yenile?.(); }
  } catch (e) {
    if (e instanceof YetkiHatasi) return cikisYap();
    if (e instanceof BaglantiHatasi) return baglantiSeridi(true);
    toast(e.message);
  }
}

// Mac'e ulaşılamazken her ekranın üstünde ince kırmızı şerit durur; bağlantı gelince kalkar.
function baglantiSeridi(kopuk) {
  document.getElementById('baglantiYok').hidden = !kopuk;
  document.body.classList.toggle('kopuk', kopuk);
}

// Alt menüde Sohbet'in üstünde, yanıtını bekleyen oturum sayısı.
function menuSayisi() {
  const n = (u.durum?.oturumlar || []).filter(o => o.durum === 'yanit').length;
  const s = document.getElementById('sohbetSayi');
  s.hidden = !n;
  s.textContent = n > 9 ? '9+' : String(n || '');
}

// Oturum satırı: sade, tek satır (masaüstündeki oturum listesi gibi): durum noktası, proje · başlık; yalnız bir şey
// bekleyen oturumda (izin, yanıt) rozet. Saat, kullanıcı adı ve hesap rozeti yok.
function oturumKarti(o) {
  return `<div class="oturum-satir tik" data-oturum="${esc(o.id)}" role="button" tabindex="0" title="${esc(o.son_mesaj || '')}">
    <span class="os-durum ${esc(o.durum)}" aria-label="${esc(durumMetni(o.durum))}"></span>
    <span class="os-ad">${esc(proje(o.cwd))}${o.baslik ? `<span class="os-baslik"> · ${esc(o.baslik)}</span>` : ''}</span>
    ${baglamCipi(o)}${['onay', 'yanit'].includes(o.durum) ? rozet(o.durum) : ''}${baglamEylemi(o)}</div>`;
}

function bekleniyor(baslik) {
  kok.innerHTML = `<div class="ust">${LOGO}<h1>${baslik}</h1></div><p class="bos">${t('ortak.yukleniyor')}</p>`;
}

// Görev durum kodu (basladi, bekliyor...) okunur metne çevrilir; bilinmeyen kod olduğu gibi kalır (masaüstü gorev-grubu.js ile aynı sözlük).
const GOREV_DURUMLARI = ['bekliyor', 'basladi', 'bitti', 'reddedildi', 'hata'];
const gorevDurumu = d => (GOREV_DURUMLARI.includes(d) ? t(`masaustu.gorev.durum.${d}`) : d);

function gorevGrubu(d) {
  const gruplar = gorevleriAyir(d);
  const grup = (ad, liste) => `<details class="tel-gorev-alt"><summary>${t(`sohbet.gorevler.${ad}`, { n: liste.length })}</summary>${liste.map(g => `<div class="tel-gorev"><b>${esc(g.baslik)}</b><span class="alt">${esc(g.takili ? t('sohbet.gorevler.takili_etiket') : gorevDurumu(g.durum))} · ${esc(once(g.guncel, d.simdi))}${g.neden ? ` · ${esc(gerekce(g))}` : ''}</span>${g.rapor ? `<details class="rapor"><summary>${t('sohbet.gorevler.rapor')}</summary><div class="kod">${esc(g.rapor)}</div></details>` : ''}${['bekliyor', 'basladi'].includes(g.durum) ? `<button class="dugme kucuk tehlike" data-gorev-iptal="${esc(g.id)}">${t('ortak.iptal_et')}</button>` : ''}</div>`).join('')}</details>`;
  const sayi = gruplar.giden.length + gruplar.takilan.length + gruplar.gelen.length;
  return `<details class="tel-gorevler" id="telGorevler"><summary>${t('sohbet.gorevler.baslik')}${sayi ? ` <span class="sayi">${sayi}</span>` : ''}</summary>
    ${gruplar.gelen.length ? grup('gelen', gruplar.gelen) : ''}${gruplar.takilan.length ? grup('takilan', gruplar.takilan) : ''}${gruplar.giden.length ? grup('giden', gruplar.giden) : ''}
    ${sayi ? '' : `<p class="bos">${t('sohbet.gorevler.bos')}</p>`}<button class="dugme kucuk" id="gorevAc">${simge('arti', 16)}${t('sohbet.gorevler.gonder')}</button></details>`;
}

function durumMini(d) {
  const makine = new Set(d.cihazlar.filter(c => c.cevrimici).map(c => yuvaBilgisi(d, c.ad).makine)).size;
  const bekleyen = d.izinler.length + (d.bekleyenTelefonlar || []).length + (d.erisimIstekleri || []).length;
  return `<div class="tel-durum"><span class="nokta ${canli && makine ? 'acik' : ''}"></span><span>${t('sohbet.durum', { makine })}</span><span>·</span><span>${t('sohbet.onay_bekleyen', { n: bekleyen })}</span></div>
    ${d.tamKilit ? `<div class="serit kirmizi">${t('sohbet.tam_kilit')}</div>` : ''}${d.acil ? `<div class="serit kirmizi">${t('sohbet.acil')}</div>` : ''}`;
}

// Sohbet: bütün oturumlar (cihaz süzgeciyle), yeni oturum ve arama.
function sohbetCiz() {
  const d = u.durum;
  if (!d) return bekleniyor(t('menu.sohbet'));
  const cihazSuz = suzgecOku(localStorage);
  const benim = c => cihazaUyar(c, cihazSuz);
  const tumOturumlar = d.oturumlar.filter(o => benim(o.cihaz)).sort((a, b) => b.guncel - a.guncel);
  const liste = tumOturumlar.filter(o => !oturumIsciMi(o));
  const izinBekliyor = new Set(d.izinler.map(i => i.oturum));
  const aktif = liste.filter(o => o.durum !== 'kapandi').sort((a, b) =>
    Number(izinBekliyor.has(b.id) || b.durum === 'yanit') - Number(izinBekliyor.has(a.id) || a.durum === 'yanit') || b.guncel - a.guncel);
  const kapanan = liste.filter(o => o.durum === 'kapandi' && o.kaynak !== 'gecmis').slice(0, 30);
  const izinler = d.izinler.filter(i => benim(i.cihaz));
  const say = s => aktif.filter(o => o.durum === s).length;
  const ozet = [izinler.length && t('sohbet.ozet.onay', { n: izinler.length }), say('calisiyor') && t('sohbet.ozet.calisiyor', { n: say('calisiyor') }), say('yanit') && t('sohbet.ozet.yanit', { n: say('yanit') })].filter(Boolean);

  kok.innerHTML = `
    <div class="ust"><h1>${t('menu.sohbet')}</h1>
      <button class="dugme simge" id="gecmis" type="button" aria-label="${esc(t('sohbet.ara_gecmis'))}" title="${esc(t('sohbet.ara_gecmis'))}">${simge('ara')}</button>
      <button class="dugme ana hap" id="yeni" type="button">${simge('arti', 16)}${t('sohbet.yeni')}</button></div>
    ${durumMini(d)}
    ${(d.bekleyenTelefonlar || []).map(tl => `<div class="serit kirmizi">${t(tl.tur === 'masaustu' ? 'ana.telefon.istek_masaustu' : 'ana.telefon.istek', { ad: esc(tl.ad) })}${t('ana.telefon.sen_degilsen', { zaman: esc(once(tl.olusma)) })}<div class="satir bosluk"><button class="dugme kucuk" data-telefon-onay="${esc(tl.id)}" data-karar="red">${t('ortak.reddet')}</button><button class="dugme kucuk ana" data-telefon-onay="${esc(tl.id)}" data-karar="onay">${t('ortak.onayla')}</button></div></div>`).join('')}
    ${erisimSeritleri(d)}
    ${erisimAcikSeridi(d)}
    <div class="satir suzgec-satir"><select class="cip-secim" id="cihazSuz" aria-label="${esc(t('sohbet.cihaz_suzgeci'))}">
      ${SUZGECLER.map(k => `<option value="${k}" ${cihazSuz === k ? 'selected' : ''}>${esc(t(k === 'tumu' ? 'ortak.tumu' : `ayarlar.bildirim.cihaz.${k}`))}</option>`).join('')}
    </select></div>
    <p class="ozet-satir">${ozet.length ? ozet.join(' · ') : t('sohbet.ozet.bos')}${izinler.length ? ` <button type="button" class="dikkat" id="izinlereGit">${t('sohbet.onaylara_git')}</button>` : ''}</p>
    ${aktif.length ? aktif.map(oturumKarti).join('') : `<p class="bos">${t('sohbet.bos')}</p>`}
    ${kapanan.length ? `<details id="kapanan"><summary>${t('sohbet.kapanan', { n: kapanan.length })}</summary>${kapanan.map(oturumKarti).join('')}</details>` : ''}
    ${gorevGrubu(d)}
    ${kameraSeridi()}`;

  const acikDetay = document.getElementById('kapanan');
  if (acikDetay && sessionOku('kapananAcik') === '1') acikDetay.open = true;
  acikDetay?.addEventListener('toggle', () => sessionYaz('kapananAcik', acikDetay.open ? '1' : '0'));
  kok.querySelector('#cihazSuz').onchange = e => { suzgecYaz(localStorage, e.target.value); sohbetCiz(); };
  baglamBagla(kok, sohbetCiz);
  kok.querySelectorAll('[data-oturum]').forEach(k => k.onclick = () => git(`#o/${encodeURIComponent(k.dataset.oturum)}`));
  kok.querySelector('#izinlereGit')?.addEventListener('click', () => git(''));
  kok.querySelector('#gorevAc').onclick = () => git('#gorev');
  kok.querySelectorAll('[data-telefon-onay]').forEach(b => b.onclick = async () => {
    const karar = b.dataset.karar, onay = karar === 'onay';
    if (!confirm(t(onay ? 'ana.telefon.onay_soru' : 'ana.telefon.red_soru'))) return;
    try { if (onay && await kilitVarMi()) await kilitDogrula(); await api('POST', `/t/telefon/${encodeURIComponent(b.dataset.telefonOnay)}/onay`, { karar }); toast(t(onay ? 'ortak.onaylandi' : 'ortak.reddedildi')); yenile(); }
    catch (e) { toast(e.message || t('ana.telefon.dogrulanamadi')); }
  });
  kok.querySelectorAll('[data-gorev-iptal]').forEach(b => b.onclick = async () => {
    if (!confirm(t('sohbet.gorevler.iptal_soru'))) return;
    try { await api('POST', `/t/gorev/${encodeURIComponent(b.dataset.gorevIptal)}/iptal`); toast(t('ortak.iptal_edildi')); yenile(); } catch (e) { toast(e.message); }
  });
  erisimBagla(kok, u);
  kameraBagla(kok, git);
  kok.querySelector('#yeni').onclick = () => git('#yeni');
  kok.querySelector('#gecmis').onclick = () => git('#gecmis');
}

function sessionOku(k) { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } }
function sessionYaz(k, v) { try { sessionStorage.setItem(k, v); } catch {} }

// --- Bildirimler ---

function b64uint8(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}

async function abonelikEsitle(sor) {
  // Uygulamada bildirim Firebase'den gelir: jeton sunucuya "fcm:" aboneliği olarak kaydedilir.
  if (UYGULAMA) {
    const jeton = await window.bridg3Yerel?.bildirimJetonu(sor);
    if (!jeton) return false;
    await api('POST', '/t/abone/fcm', { jeton });
    await digerKullanicilaraAbone('/t/abone/fcm', { jeton });
    return true;
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !u.ben?.vapid) return false;
  if (Notification.permission !== 'granted') {
    if (!sor || (await Notification.requestPermission()) !== 'granted') return false;
  }
  const kayit = await navigator.serviceWorker.ready;
  const abonelik = await kayit.pushManager.getSubscription()
    || await kayit.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uint8(u.ben.vapid) });
  await api('POST', '/t/abone', abonelik.toJSON());
  return true;
}

async function bildirimAc() {
  try {
    if (await abonelikEsitle(true)) { u.bildirimAcik = true; toast(t('bildirim.acik')); ekran?.ciz?.(); } else toast(t('bildirim.izin_yok'));
  } catch (e) { toast(t('bildirim.acilamadi', { mesaj: e.message })); }
}

// --- Dil (dil-secim.js) ---

// Telefonun dili sunucudaki kayda yazılır: bildirimler ve hata metinleri o dilde gelir. hep: değişmese de gönder.
async function dilBildir(hep) {
  const dil = u.dil.dil;
  if (!u.ben || (!hep && u.ben.dil === dil)) return;
  try { await api('POST', '/t/dil', { dil }); u.ben.dil = dil; } catch {}
}

// Ayarlar → Dil / Language: kalıcı yazılır, kabuk metinleri ve açık ekran yeniden çizilir.
async function dilSec(tercih) {
  u.dil = await diller.sec(tercih);
  sayfayiCevir();
  await dilBildir(true);
  saatOnayBaslat(u);
  rota();
}

// --- Eşleştirme ---

function eslestirCiz() {
  ekran = null;
  menuAyarla('', true);
  const kod = new URLSearchParams(location.hash.slice(1)).get('kod') || '';
  kok.innerHTML = UYGULAMA ? `
    <div class="karsilama">${LOGO}<h1>${t('eslestir.baslik')}</h1>
    <p class="alt-yazi">${t('eslestir.ipucu_qr')}</p></div>
    <label for="ad">${t('eslestir.telefon_adi')}</label><input type="text" id="ad" value="${esc(t('eslestir.varsayilan_ad'))}" maxlength="40">
    <button class="dugme ana genis-dugme" id="tara">${t('eslestir.qr_tara')}</button>
    <button class="dugme genis-dugme" id="kodGir">${t('eslestir.kod_yaz')}</button>
    <div id="kodAlani" hidden><label for="yerelKod">${t('eslestir.yerel_kod')}</label>
    <input type="text" id="yerelKod" inputmode="numeric" autocomplete="one-time-code" maxlength="7">
    <button class="dugme ana genis-dugme" id="koddan">${t('eslestir.baglan')}</button></div>
    <p class="alt-yazi" id="yerelDurum" hidden></p>
    <p class="alt-yazi">${t('eslestir.yerel_ipucu')}</p>` : `
    <div class="karsilama">${LOGO}<h1>${t('eslestir.baslik')}</h1>
    <p class="alt-yazi">${t('eslestir.ipucu_kod')}</p></div>
    <label for="kod">${t('eslestir.kod')}</label><input type="text" id="kod" autocomplete="one-time-code" autocapitalize="characters" maxlength="9" value="${esc(kod)}">
    <label for="ad">${t('eslestir.telefon_adi')}</label><input type="text" id="ad" value="${esc(t('eslestir.varsayilan_ad'))}" maxlength="40">
    <button class="dugme ana genis-dugme" id="eslestir">${t('eslestir.eslestir')}</button>`;
  const eslestir = async kod => {
    try {
      const v = await api('POST', '/t/eslestir', { kod, ad: kok.querySelector('#ad').value });
      await tokenYaz(v.token);
      history.replaceState(null, '', '/');
      await basla();
      if (!UYGULAMA) bildirimAc();
    } catch (e) { toast(e.message); }
  };
  if (!UYGULAMA) return void (kok.querySelector('#eslestir').onclick = () => eslestir(kok.querySelector('#kod').value));
  // Kendi sunucun (bridg3://bagla QR ya da 6 rakam): yerel ağdaki bilgisayar bulunur, orada "İzin ver" denince token gelir.
  // Sunucu adresi koda gömülü değil: bulunan adres baglantiYaz ile saklanır (yerel-eslesme.js, mac-sunucu/eslesme.mjs).
  const yerelBaglan = async (yap) => {
    const durumP = kok.querySelector('#yerelDurum');
    const yaz = m => { durumP.hidden = !m; durumP.textContent = m || ''; };
    kok.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      const ye = await import('./yerel-eslesme.js');
      yaz(t('eslestir.araniyor'));
      const r = await yap(ye, { tur: 'telefon', ad: kok.querySelector('#ad').value, durum: () => yaz(t('eslestir.bekliyor')) });
      // Tünel varsa telefon onu kullanır (https); yerel adres yalnız adres bulmak için saklanır.
      await baglantiYaz(ye.baglantiKaydi(r));
      await tokenYaz(r.token);
      history.replaceState(null, '', '/');
      await basla();
    } catch (e) {
      yaz('');
      toast(e?.kod ? t(`eslestir.yerel_hata.${e.kod}`) : e.message);
      kok.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
  };
  kok.querySelector('#kodGir').onclick = () => { kok.querySelector('#kodAlani').hidden = false; kok.querySelector('#kodGir').hidden = true; kok.querySelector('#yerelKod').focus(); };
  kok.querySelector('#koddan').onclick = () => yerelBaglan((ye, o) => ye.koddanBaglan({ ...o, kod: kok.querySelector('#yerelKod').value }));
  // QR: "bridg3:" + base64url JSON { s: Worker adresi, i/g: kapı anahtarı, c: eşleştirme kodu } (bkz. yerel/kopru.js eslestir).
  kok.querySelector('#tara').onclick = async () => {
    let d;
    try {
      const metin = await window.bridg3Yerel.tara();
      if (!metin) return;
      if (metin.startsWith('bridg3://bagla?')) {
        const ye = await import('./yerel-eslesme.js');
        const qr = ye.qrCoz(metin);
        if (!qr) throw new Error(t('eslestir.kod_eksik'));
        return void yerelBaglan((m, o) => m.qrIleBaglan({ ...o, qr }));
      }
      if (!metin.startsWith('bridg3:')) throw new Error(t('eslestir.bridg3_degil'));
      d = JSON.parse(decodeURIComponent(escape(atob(metin.slice(7).replace(/-/g, '+').replace(/_/g, '/')))));
      if (!/^https:\/\//.test(d.s) || !d.c) throw new Error(t('eslestir.kod_eksik'));
    } catch (e) { return toast(t('eslestir.qr_okunamadi', { mesaj: e.message })); }
    await baglantiYaz({ taban: d.s.replace(/\/+$/, ''), kapiId: d.i, kapi: d.g });
    eslestir(d.c);
  };
}

// Çıkış (ya da anahtar iptal edildi): anahtar silinir, eşleştirme ekranı açılır.
async function cikisYap() {
  canliBaglanti?.kapat(); canliBaglanti = null;
  saatOnayGuncelle(null);
  oturumlar.clear(); since = 0; u.durum = null; u.ben = null;
  await idbYaz('profiller', null).catch(() => {}); // eski çok kullanıcı kaydı
  await tokenYaz(null);
  if (UYGULAMA) await baglantiYaz(null);
  eslestirCiz();
}

let zamanlayici;
function zamanla() {
  clearTimeout(zamanlayici);
  // Canlı bağlıyken yoklama yalnız yedek; bağlantı yoksa sık yoklanır.
  zamanlayici = setTimeout(async () => { if (!document.hidden && ekran) await yenile(); zamanla(); }, canli ? 20000 : 3000);
}

// Bağlanamayınca gösterilen bilgi ekranı (menüsüz).
function bilgiEkrani(ikon, metin, ipucu = '', dugme = '') {
  menuAyarla('', true);
  kok.innerHTML = `<div class="karsilama">${LOGO}<h1>Bridg3</h1></div>
    <div class="bilgi-kutu">${simge(ikon, 22)}<p>${esc(metin)}</p></div>
    ${ipucu ? `<p class="ipucu">${ipucu}</p>` : ''}${dugme}`;
}

async function basla() {
  try {
    u.ben = await api('GET', '/t/ben');
  } catch (e) {
    if (e instanceof YetkiHatasi) return cikisYap();
    if (e.veri?.onayBekliyor) {
      bilgiEkrani('bekle', e.message, t('baglanti.onay_ipucu'));
      basla.zamanlayici = setTimeout(basla, 5000);
      return;
    }
    if (e instanceof BaglantiHatasi) {
      // Tailscale açılınca ya da Mac uyanınca kendiliğinden bağlanır.
      bilgiEkrani('baglanti', e.message, t(UYGULAMA ? 'baglanti.ipucu_uygulama' : 'baglanti.ipucu_web'),
        `<button class="dugme genis-dugme" id="yenidenDene">${t('ortak.yeniden_dene')}</button>`);
      kok.querySelector('#yenidenDene').onclick = () => { clearTimeout(basla.zamanlayici); basla(); };
      basla.zamanlayici = setTimeout(basla, 5000);
      return;
    }
    bilgiEkrani('uyari', t('baglanti.baglanilamadi', { mesaj: e.message }));
    return;
  }
  // Eski (yalnız telefonda doğrulanan) kilit sunucuya taşınır; sunucudaki kilit telefonda da işaretlenir.
  if (!UYGULAMA && !u.ben.kilit && await kilitVarMi()) {
    try { await kilitKur(); u.ben.kilit = true; toast(t('baglanti.kilit_baglandi')); } catch { toast(t('baglanti.kilit_baglanamadi')); }
  } else if (u.ben.kilit && !(await kilitVarMi())) await idbYaz('kilit', 'sunucu');
  try {
    await idbYaz('telefonId', u.ben.id);
    const acik = await imzaAnahtari();
    if (u.ben.imzaAcik !== acik) await api('POST', '/t/imza-anahtari', { acik });
  } catch (e) { toast(t('baglanti.imza_hazirlanamadi', { mesaj: e.message })); }
  dilBildir(false);
  // Uygulamada ilk açılışta izin bir kez sorulur; sonra yalnız jeton tazelenir.
  abonelikEsitle(UYGULAMA).then(a => { if (UYGULAMA) { u.bildirimAcik = a; ekran?.ciz?.(); } }).catch(() => {});
  rota();
  paylasimDinle(git);
  paylasimKontrol(git);
  await saatOnayBaslat(u);
  await yenile();
  zamanla();
  canliBaglanti?.kapat();
  canliBaglanti = canliBaglan(haberGeldi, acik => {
    canli = acik;
    canliDurum(acik);
    ekran?.ciz?.();
    zamanla();
  });
}

if (!UYGULAMA && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
window.addEventListener('hashchange', () => { if (u.ben) rota(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && u.ben) yenile(); });
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.git) git(e.data.git); else if (u.ben) yenile(); });

onayIsteyiciAyarla(() => kilitle());

(async () => {
  u.dil = await diller.yukle();
  sayfayiCevir();
  cekmeceKur(u);
  if (!(await tokenYukle())) return eslestirCiz();
  if (await kilitVarMi()) await kilitle();
  basla();
})();
