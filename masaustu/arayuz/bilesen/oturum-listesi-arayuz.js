// Sohbet listesinin düzeni (VS Code oturum listesi + Finder etiketleri gibi): "Sabitlenenler" bölümü (sürükle-bırak ile
// sıralı), kullanıcının elle yaptığı katlanır gruplar (oturum-gruplari.js), gruba girmemiş oturumlar başlıksız düz liste, satırlarda etiket noktaları ve sağ tık menüsü (yeniden adlandır, gruba taşı,
// sabitle, etiketler). Arama kutusu: oturum-arama.js. sohbet.js satırları her zamanki gibi düz çizer; uygula() onları yerinden alıp
// gruplara dizer — böylece satırın içeriği (hesap rozeti, yıldız, tıklama) bu modülden bağımsız kalır.
// Mantık: oturum-listesi-duzen.js. Kayıt: ana/oturum-duzen.js (window.kopru.oturumDuzen / oturumDuzenDegistir).

import { esc, simge, hataBildir } from '../ortak.js';
import { t, etkinDil, yerelKod } from '/ortak/dil/dil.js';
import { RENKLER, duzenle, etiketleri, sabitMi, sabitTasi, gorunurler, isciMi, otomatikMi } from './oturum-listesi-duzen.js';
import { grupDenetimi, yerindeDuzenle, kutusu } from './oturum-gruplari.js';

let sonEtkinlikBicim = null, sonEtkinlikDil = null;
function sonEtkinlikTarih(zaman) {
  const dil = etkinDil();
  if (!sonEtkinlikBicim || sonEtkinlikDil !== dil) {
    sonEtkinlikDil = dil;
    sonEtkinlikBicim = new Intl.DateTimeFormat(yerelKod(dil), { dateStyle: 'medium', timeStyle: 'short' });
  }
  return sonEtkinlikBicim.format(new Date(zaman));
}

const OLAY = 'oturum-duzen'; // Ayarlar'da etiket adı değişince sohbet listesi yenilenir
let duzenNesnesi = { etiketler: {}, sabitler: [], katli: [], etiketAdlari: {}, gruplar: [], oturumGrubu: {}, isciGoster: false, gorunur: [] };

export const etiketAdi = (duzen, renk) => duzen?.etiketAdlari?.[renk] || t(`masaustu.etiket.${renk}`);
const nokta = (renk, ad) => `<i class="od-nokta ${renk}" title="${esc(ad)}"></i>`;

// liste: #liste öğesi; bilgi(anahtar) → { oturum, baslik, guncel, cwd, model?, acik?, mesgul?, izin?, kullanici?, gorev?,
// gorevElle? }; yenile(): listeyi yeniden çizdirir (listeCiz). uygulandi(): liste dizilikten sonra (sekme çubuğu);
// ekMenu(anahtar) → sağ tık menüsünün başına eklenecek [{ ad, yap, kapali? }] (yeni sekmede / bölmede aç);
// silMenu(anahtar) → menünün sonuna ayraçla eklenecek [{ ad, yap }] (Özetle ve sil, Sil; oturum-arsiv-arayuz.js);
// adlandir(oturum, ad) → Promise: oturumu yeniden adlandırır (boş ad varsayılan); devamNotuylaYeni(oturum): devam notuyla yeni sohbet;
// baskaCihazdaDevam(oturum): devam notunu Drive'a ve sunucuya yazar (öbür cihazda Kaldığın işler'de görünür); arama: oturum-arama.js nesnesi.
export function oturumDuzeni(u, { liste, bilgi, yenile, uygulandi = () => {}, ekMenu = () => [], silMenu = () => [], adlandir = async () => {}, devamNotuylaYeni = null, baskaCihazdaDevam = null, arama = null }) {
  let duzen = duzenNesnesi;
  let menu = null, tasinan = null;
  const ad = r => etiketAdi(duzen, r);

  async function yukle() {
    try { duzen = duzenNesnesi = await u.kopru.oturumDuzen(); } catch {}
    ustDugmeleriCiz(); yenile();
  }
  async function degistir(islem) {
    try { duzen = duzenNesnesi = await u.kopru.oturumDuzenDegistir(islem); } catch (e) { hataBildir(e); return; }
    ustDugmeleriCiz(); yenile();
    if (menu) menu.yenile();
    return duzen;
  }
  const gruplar = grupDenetimi({ duzen: () => duzen, degistir, liste });
  window.addEventListener(OLAY, e => { duzen = duzenNesnesi = e.detail; ustDugmeleriCiz(); yenile(); });

  // --- Satırları gruplara dizer (listeCiz'den sonra çağrılır) ---
  function uygula() {
    const satirlar = [...liste.querySelectorAll(':scope > .o-sat')];
    if (!satirlar.length) return; // "oturum yok" iletisi olduğu gibi kalır
    const tum = satirlar.map(el => {
      const anahtar = el.querySelector('[data-ac]')?.dataset.ac || '';
      const b = bilgi(anahtar);
      const o = { anahtar, el, ...b, isci: isciMi(duzen, b.oturum, b.gorev, b) && !b.gorevElle };
      noktalariKoy(el, o.oturum);
      tekSatir(el, o);
      gruplar.satirSurukle(el, o.oturum);
      return o;
    });
    const sorgu = arama?.sorgu() || '';
    // Liste yalnız kullanıcının açtığı oturumlar (kullanıcı kararı 25 Eki). Otomatik oturumlar (köprü görevi, devir isteği, işçi)
    // listeye girmez; görevler kendi ekranında görünür. İzin ya da soru bekleyen işçi için listenin başında ince satır kalır.
    const { ogeler: hepsi } = gorunurler(tum, { isciGoster: true, sorgu, icerik: arama?.icerik() });
    const oto = hepsi.filter(o => otomatikMi(duzen, o));
    const ogeler = hepsi.filter(o => !oto.includes(o));
    const dikkat = oto.filter(o => o.izin);
    for (const o of ogeler) parcaKoy(o);
    const { sabitler, gruplar: bolumler } = duzenle(ogeler, duzen);
    const parcalar = [];
    if (dikkat.length) parcalar.push(dikkatSatiri(dikkat));
    if (sabitler.length) parcalar.push(bolum('sabit', `<span class="od-raptiye">${RAPTIYE}</span>${esc(t('masaustu.sohbet.duzen.sabitlenenler'))}`, '', sabitler, true));
    // Aramada boş kalan kullanıcı grupları görünmez; aramasızken boş grup da görünür (içine sürüklenebilsin).
    // "+ Yeni grup" kullanıcı gruplarının altında, gruba girmemiş oturumların (başlıksız düz bölüm) üstünde.
    for (const g of bolumler.filter(g => !sorgu.trim() || g.ogeler.length)) {
      if (g.tur === 'duz' && !sorgu.trim()) parcalar.push(gruplar.yeniGrupSatiri());
      const s = g.tur === 'duz' ? duzBolum(g.ogeler) : bolum(g.anahtar, esc(g.ad), '', g.ogeler, false, g.tur);
      gruplar.bolumBagla(s, g);
      parcalar.push(s);
    }
    if (!sorgu.trim() && !bolumler.some(g => g.tur === 'duz')) parcalar.push(gruplar.yeniGrupSatiri());
    liste.replaceChildren(...parcalar);
    if (!ogeler.length) {
      const ileti = !sorgu.trim() ? 'masaustu.sohbet.oturum_yok' : arama?.araniyor() ? 'masaustu.sohbet.ara_araniyor' : 'masaustu.sohbet.ara_bos';
      liste.insertAdjacentHTML('beforeend', `<p class="bos">${esc(t(ileti))}</p>`);
    }
    uygulandi();
  }
  // Aramada içerikte eşleşen satırın altında kısa parça (başlıkta eşleşende yok); tıklayınca eşleşen mesaja gidilir.
  function parcaKoy(o) {
    o.el.querySelector('.od-parca')?.remove();
    const b = o.el.querySelector('[data-ac]');
    if (!b) return;
    if (o.eslesme === 'icerik' && o.parca) {
      b.insertAdjacentHTML('beforeend', `<small class="od-parca">${arama.parcaHtml(o.parca)}</small>`);
      b.dataset.mesaj = o.uuid || '';
    } else delete b.dataset.mesaj;
  }
  // Gizli işçi oturumlarından izin ya da soru bekleyen varsa listenin başında ince satır: tıklayınca o oturum açılır
  // (birden çoksa ilki; hepsi için aç/kapa).
  function dikkatSatiri(l) {
    const d = document.createElement('button');
    d.type = 'button';
    d.className = 'od-dikkat';
    d.innerHTML = `<span class="od-durum izin"></span><span>${esc(t('masaustu.sohbet.duzen.isci_dikkat', { n: l.length }))}</span>`;
    d.title = l.map(o => o.baslik).filter(Boolean).join('\n');
    d.onclick = () => l[0].el.querySelector('[data-ac]')?.click();
    return d;
  }
  function bolum(anahtar, baslikHtml, ipucu, ogeler, sabit, tur = 'sabit') {
    const katli = duzen.katli.includes(anahtar);
    const s = document.createElement('section');
    s.className = `od-grup${sabit ? ' od-sabit' : ''}`;
    s.dataset.tur = tur;
    s.innerHTML = `<button type="button" class="od-baslik" aria-expanded="${!katli}"${ipucu ? ` title="${esc(ipucu)}"` : ''}><span class="od-ok"></span><span class="od-ad">${baslikHtml}</span><span class="od-sayi">${ogeler.length}</span></button><div class="od-ogeler"${katli ? ' hidden' : ''}></div>`;
    const kap = s.querySelector('.od-ogeler');
    for (const o of ogeler) {
      kap.append(o.el);
      if (sabit) surukleBagla(o.el, o.oturum);
    }
    s.querySelector('.od-baslik').onclick = () => degistir({ tur: 'katla', grup: anahtar, katli: !katli });
    return s;
  }
  // Gruba girmemiş oturumlar: başlıksız, katlanmayan düz bölüm (buraya bırakılan satır gruptan çıkar; oturum-gruplari.js).
  function duzBolum(ogeler) {
    const s = document.createElement('section');
    s.className = 'od-grup od-duz';
    s.dataset.tur = 'duz';
    s.innerHTML = '<div class="od-ogeler"></div>';
    s.firstChild.append(...ogeler.map(o => o.el));
    return s;
  }
  function noktalariKoy(el, oturum) {
    el.querySelector('.od-noktalar')?.remove();
    const l = etiketleri(duzen, oturum);
    if (!l.length) return;
    el.querySelector('.o b')?.insertAdjacentHTML('afterbegin', `<span class="od-noktalar" aria-label="${esc(l.map(ad).join(', '))}">${l.map(r => nokta(r, ad(r))).join('')}</span>`);
  }

  // Tek satır: solda renk noktaları, ortada başlık, sağda yalnız gerektiğinde işaret (başka kullanıcının oturumu, izin
  // bekliyor / çalışıyor, sabit). Alt satır (yer · model · zaman) gizlenir; tam tarih ve ayrıntı üstüne gelince ipucunda.
  function tekSatir(el, o) {
    const b = el.querySelector('.o'), ad = b?.querySelector('b');
    if (!ad) return;
    el.classList.add('od-tek');
    ad.querySelector('.od-isaret')?.remove();
    const eskiSol = ad.querySelector(':scope > .od-sol'); // yeniden uygulanırsa noktalar yuvadan çıkıp yeniden dizilir
    if (eskiSol) { eskiSol.replaceWith(...eskiSol.childNodes); }
    const isaret = [];
    if (o.uzak) isaret.push(`<span class="od-kisi od-uzak" title="${esc(t('masaustu.sohbet.uzak_oturum_ipucu', { yer: o.makine || o.cihaz || '?' }))}">${esc(o.makine || o.cihaz || t('masaustu.sohbet.uzak'))}</span>`);
    if (o.izin) isaret.push(`<span class="od-durum izin" title="${esc(t('masaustu.izin_bekliyor'))}"></span>`);
    else if (o.mesgul) isaret.push(`<span class="od-durum calisiyor" title="${esc(t('masaustu.calisiyor'))}"></span>`);
    if (sabitMi(duzen, o.oturum)) isaret.push(`<span class="od-raptiye" title="${esc(t('masaustu.sohbet.duzen.sabitlenenler'))}">${RAPTIYE}</span>`);
    // Renk noktaları sabit genişlikte bir yuvada: noktalı ve noktasız satırların başlıkları aynı hizada başlar.
    const sol = document.createElement('span');
    sol.className = 'od-sol';
    sol.append(...ad.querySelectorAll(':scope > .od-noktalar, :scope > .nokta'));
    ad.prepend(sol);
    if (isaret.length) ad.insertAdjacentHTML('beforeend', `<span class="od-isaret">${isaret.join('')}</span>`);
    const alt = b.querySelector(':scope > span')?.textContent || '';
    b.title = [ad.querySelector('.o-ad')?.textContent || '', o.acik ? alt : '', o.cwd || '', o.model || '',
      o.isci ? t('masaustu.sohbet.duzen.isci_oturumu') : '',
      !o.acik && o.guncel ? t('masaustu.sohbet.duzen.son_etkinlik', { zaman: sonEtkinlikTarih(o.guncel) }) : ''].filter(Boolean).join('\n');
  }

  // --- Sabitlenenler: sürükle-bırak ile sıralama ---
  function surukleBagla(el, oturum) {
    el.draggable = true;
    el.dataset.odSabit = oturum;
    el.addEventListener('dragstart', e => { tasinan = oturum; el.classList.add('od-tasiniyor'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', oturum); });
    el.addEventListener('dragend', () => { tasinan = null; el.classList.remove('od-tasiniyor'); izleriSil(); });
    el.addEventListener('dragover', e => {
      if (!tasinan || tasinan === oturum) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      izleriSil();
      el.classList.add(e.clientY > r.top + r.height / 2 ? 'od-birak-alt' : 'od-birak-ust');
    });
    el.addEventListener('dragleave', () => el.classList.remove('od-birak-alt', 'od-birak-ust'));
    el.addEventListener('drop', e => {
      if (!tasinan || tasinan === oturum) return;
      e.preventDefault();
      const sonra = el.classList.contains('od-birak-alt');
      izleriSil();
      degistir({ tur: 'sabit-sira', sira: sabitTasi(duzen.sabitler, tasinan, oturum, sonra) });
    });
  }
  const izleriSil = () => liste.querySelectorAll('.od-birak-alt, .od-birak-ust').forEach(x => x.classList.remove('od-birak-alt', 'od-birak-ust'));

  // --- Sağ tık ve başlık menüsü: sabitle, etiketler ---
  liste.addEventListener('contextmenu', e => {
    const b = e.target.closest('[data-ac]');
    const oturum = b && bilgi(b.dataset.ac).oturum;
    if (!oturum) return;
    e.preventDefault();
    menuAc(oturum, e.clientX, e.clientY, null, b.dataset.ac);
  });
  document.addEventListener('click', e => {
    const d = e.target.closest('[data-od-menu]');
    if (!d) return;
    const r = d.getBoundingClientRect();
    menuAc(d.dataset.odMenu, r.left, r.bottom + 4, d);
  });

  function menuAc(oturum, x, y, kaynak = null, anahtar = null) {
    const ek = anahtar ? ekMenu(anahtar) : [];
    const silm = anahtar ? silMenu(anahtar) : [];
    menuKapat();
    const el = document.createElement('div');
    el.className = 'od-menu';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', t('masaustu.sohbet.duzen.menu'));
    document.body.append(el);
    const altKapat = () => { el.querySelector('.od-alt')?.remove(); el.querySelector('[data-od-gruba]')?.setAttribute('aria-expanded', 'false'); };
    const ciz = () => {
      const l = etiketleri(duzen, oturum), sabit = sabitMi(duzen, oturum);
      el.innerHTML = `${ek.map((m, i) => `<button type="button" role="menuitem" data-od-ek="${i}"${m.kapali ? ' disabled' : ''}><span class="od-bos-simge"></span><span>${esc(m.ad)}</span></button>`).join('')}${ek.length ? '<div class="od-ayrac" role="separator"></div>' : ''}
        <button type="button" role="menuitem" data-od-devam><span class="od-bos-simge"></span><span>${esc(t('masaustu.sohbet.duzen.devam_notuyla_yeni'))}</span></button>
        ${baskaCihazdaDevam ? `<button type="button" role="menuitem" data-od-baska-cihaz><span class="od-bos-simge"></span><span>${esc(t('masaustu.sohbet.duzen.baska_cihazda_devam'))}</span></button>` : ''}
        <button type="button" role="menuitem" data-od-adlandir><span class="od-bos-simge"></span><span>${esc(t('masaustu.sohbet.duzen.yeniden_adlandir'))}</span></button>
        <button type="button" role="menuitem" data-od-gruba aria-haspopup="menu" aria-expanded="false"><span class="od-bos-simge"></span><span>${esc(t('masaustu.sohbet.duzen.gruba_tasi'))}</span><span class="od-alt-ok">›</span></button>
        <button type="button" role="menuitem" data-od-sabitle>${RAPTIYE}${esc(t(sabit ? 'masaustu.sohbet.duzen.sabit_kaldir' : 'masaustu.sohbet.duzen.sabitle'))}</button>
        <div class="od-ayrac" role="separator"></div><div class="od-menu-bas">${esc(t('masaustu.sohbet.duzen.etiketler'))}</div>
        ${RENKLER.map(r => `<button type="button" role="menuitemcheckbox" aria-checked="${l.includes(r)}" data-od-etiket="${r}">${nokta(r, ad(r))}<span>${esc(ad(r))}</span><span class="od-tik">${l.includes(r) ? simge('tamam', 12) : ''}</span></button>`).join('')}
        ${l.length ? `<div class="od-ayrac" role="separator"></div><button type="button" role="menuitem" data-od-temizle>${esc(t('masaustu.sohbet.duzen.etiketleri_kaldir'))}</button>` : ''}
        ${silm.length ? `<div class="od-ayrac" role="separator"></div>${silm.map((m, i) => `<button type="button" role="menuitem" data-od-sil="${i}"><span class="od-bos-simge"></span><span>${esc(m.ad)}</span></button>`).join('')}` : ''}`;
      el.querySelectorAll('[data-od-ek]').forEach(d => d.onclick = () => { menuKapat(); ek[Number(d.dataset.odEk)].yap(); });
      el.querySelectorAll('[data-od-sil]').forEach(d => d.onclick = () => { menuKapat(); silm[Number(d.dataset.odSil)].yap(); });
      const dv = el.querySelector('[data-od-devam]');
      if (dv) dv.onclick = () => { menuKapat(); devamNotuylaYeni?.(oturum); };
      const bc = el.querySelector('[data-od-baska-cihaz]');
      if (bc) bc.onclick = () => { menuKapat(); baskaCihazdaDevam?.(oturum); };
      // Yeniden adlandır: satır listede görünüyorsa yerinde, değilse (üst çubuktaki düğmeden) menünün yerinde.
      const ad_ = el.querySelector('[data-od-adlandir]');
      ad_.onclick = () => { const yer = satirKutusu(oturum) || kutusu(ad_); menuKapat(); adlandirBaslat(oturum, yer); };
      // Gruba taşı ›: üstüne gelince, tıklayınca ya da sağ okla alt menü açılır; başka öğeye gelince kapanır.
      const gb = el.querySelector('[data-od-gruba]');
      const altAc = odak => { const a = gruplar.altMenu(gb, oturum, { kapat: menuKapat, satirKutusu: () => satirKutusu(oturum) }); if (odak) a.querySelector('button')?.focus(); };
      gb.onclick = () => altAc(true);
      gb.onmouseenter = () => { if (!el.querySelector('.od-alt')) altAc(false); };
      el.querySelectorAll(':scope > button:not([data-od-gruba])').forEach(b => b.addEventListener('mouseenter', altKapat));
      el.querySelector('[data-od-sabitle]').onclick = () => { menuKapat(); degistir({ tur: 'sabitle', oturum, acik: !sabit }); };
      // Etiket seçince menü açık kalır (birden çok etiket verilebilir); Esc ya da dışarı tıklama kapatır.
      el.querySelectorAll('[data-od-etiket]').forEach(b => b.onclick = () => degistir({ tur: 'etiket', oturum, renk: b.dataset.odEtiket, acik: !l.includes(b.dataset.odEtiket) }));
      const tm = el.querySelector('[data-od-temizle]');
      if (tm) tm.onclick = () => { menuKapat(); degistir({ tur: 'etiket-temizle', oturum }); };
    };
    ciz();
    // Pencereden taşmaz.
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
    const disari = e => { if (!el.contains(e.target) && e.target !== kaynak) menuKapat(); };
    const tus = e => {
      const alt = el.querySelector('.od-alt'), altta = alt?.contains(document.activeElement);
      if (e.key === 'Escape' && altta) { e.preventDefault(); altKapat(); el.querySelector('[data-od-gruba]')?.focus(); return; }
      if (e.key === 'Escape') { menuKapat(); kaynak?.focus(); return; }
      if (e.key === 'ArrowLeft' && altta) { e.preventDefault(); altKapat(); el.querySelector('[data-od-gruba]')?.focus(); return; }
      if (e.key === 'ArrowRight' && document.activeElement?.dataset.odGruba !== undefined) { e.preventDefault(); document.activeElement.click(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const d = [...(altta ? alt : el).querySelectorAll(':scope > button:not(:disabled)')], i = d.indexOf(document.activeElement);
      d[(i + (e.key === 'ArrowDown' ? 1 : d.length - 1)) % d.length]?.focus();
    };
    setTimeout(() => document.addEventListener('mousedown', disari, true));
    document.addEventListener('keydown', tus, true);
    window.addEventListener('blur', menuKapat);
    menu = { el, yenile: () => { const odak = document.activeElement?.dataset?.odEtiket; ciz(); if (odak) el.querySelector(`[data-od-etiket="${odak}"]`)?.focus(); },
      kapat: () => { document.removeEventListener('mousedown', disari, true); document.removeEventListener('keydown', tus, true); window.removeEventListener('blur', menuKapat); el.remove(); } };
    el.querySelector('button:not(:disabled)')?.focus();
  }
  function menuKapat() { const m = menu; menu = null; m?.kapat(); }

  // --- Yeniden adlandırma: sağ tık menüsünden ya da başlığa çift tıklayınca, yerinde ---
  const satirOf = oturum => [...liste.querySelectorAll('[data-ac]')].find(b => b.offsetParent && bilgi(b.dataset.ac).oturum === oturum) || null;
  // Satırın başlık alanı (renk noktalarının sağından yıldızın soluna); satır görünmüyorsa null.
  function satirKutusu(oturum) {
    const b = satirOf(oturum), ad = b?.querySelector('.o-ad');
    if (!ad) return null;
    const r = b.getBoundingClientRect(), a = ad.getBoundingClientRect();
    return { left: a.left - 9, top: r.top + 1, width: r.right - a.left - 20, height: r.height - 2 }; // metin başlıkla aynı hizada (girdi iç boşluğu 8 + çerçeve 1)
  }
  function adlandirBaslat(oturum, yerSecim = null) {
    const yer = yerSecim || satirKutusu(oturum);
    if (!yer || !oturum) return;
    const simdiki = bilgi(satirOf(oturum)?.dataset.ac || `g:${oturum}`).baslik || '';
    yerindeDuzenle(yer, { deger: simdiki, yerTutucu: t('masaustu.sohbet.duzen.ad_varsayilan'), etiket: t('masaustu.sohbet.duzen.yeniden_adlandir'),
      kaydet: async ad => { try { await adlandir(oturum, ad); } catch (e) { hataBildir(e); } } });
  }
  liste.addEventListener('dblclick', e => {
    const b = e.target.closest('[data-ac]');
    if (!b || !e.target.closest('.o-ad')) return;
    const oturum = bilgi(b.dataset.ac).oturum;
    if (!oturum) return;
    e.preventDefault();
    adlandirBaslat(oturum);
  });

  // Sohbet üst çubuğundaki etiket düğmesi (ustCiz yerleştirir; tıklama yukarıdaki belge dinleyicisinde).
  const ustIcerik = oturum => {
    const l = etiketleri(duzen, oturum);
    return `${sabitMi(duzen, oturum) ? `<span class="od-raptiye">${RAPTIYE}</span>` : ''}${l.length ? l.map(r => nokta(r, ad(r))).join('') : ETIKET}`;
  };
  function ustDugme(oturum) {
    if (!oturum) return '';
    return `<button type="button" class="od-ust" data-od-menu="${esc(oturum)}" aria-haspopup="menu" title="${esc(t('masaustu.sohbet.duzen.menu'))}" aria-label="${esc(t('masaustu.sohbet.duzen.menu'))}">${ustIcerik(oturum)}</button>`;
  }
  function ustDugmeleriCiz() { document.querySelectorAll('[data-od-menu]').forEach(b => { b.innerHTML = ustIcerik(b.dataset.odMenu); }); }

  // gorunur(oturum): kullanıcı görev oturumuna kendisi yazdı; işçi sayılmaz (ana süreç kaydeder, düzen tazelenir).
  async function gorunur(oturum) {
    if (!oturum || duzen.gorunur?.includes(oturum)) return;
    try { duzen = duzenNesnesi = await u.kopru.oturumGorunur(oturum); yenile(); } catch {}
  }
  return { yukle, uygula, ustDugme, gorunur, adlandirBaslat };
}

// Ayarlar: etiket adları (boş bırakılan varsayılan renk adına döner). kap: .kart öğesi.
export async function etiketAdlariAyari(kap, u) {
  let duzen;
  try { duzen = await u.kopru.oturumDuzen(); } catch (e) { kap.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
  kap.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.ayarlar.etiket_ipucu'))}</p>
    <div class="od-ayar">${RENKLER.map(r => `<label class="od-ayar-satir">${nokta(r, t(`masaustu.etiket.${r}`))}<input class="girdi" data-od-ad="${r}" maxlength="40" value="${esc(duzen.etiketAdlari?.[r] || '')}" placeholder="${esc(t(`masaustu.etiket.${r}`))}" aria-label="${esc(t('masaustu.ayarlar.etiket_adi', { renk: t(`masaustu.etiket.${r}`) }))}"></label>`).join('')}</div>`;
  kap.querySelectorAll('[data-od-ad]').forEach(g => g.addEventListener('change', async () => {
    try {
      duzen = await u.kopru.oturumDuzenDegistir({ tur: 'etiket-adi', renk: g.dataset.odAd, ad: g.value });
      g.value = duzen.etiketAdlari?.[g.dataset.odAd] || '';
      window.dispatchEvent(new CustomEvent(OLAY, { detail: duzen }));
    } catch (e) { hataBildir(e); }
  }));
}

const RAPTIYE = '<svg class="simge" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/></svg>';
const ETIKET = '<svg class="simge" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/></svg>';
