// Açık sekmeler çubuğu (VS Code'daki gibi) ve oturum panelinin katlanması. Çubuk sohbetin sağ tarafının üst şeridinde
// durur (yükseklik eklemez). Sekme bir sohbettir: tıklayınca etkin bölmede açılır, başka bölmede açıksa o bölme etkin
// olur; × ya da orta tık kapatır (claude süreci kapanmaz, sohbet listede kalır), sürükleyerek sıralanır, sağ tıkta
// kapat / diğerlerini / sağdakileri kapat / sabitle. Bölmede gösterilen her sohbet kendiliğinden sekme olur.
// Listede ⌘ (Ctrl) tık ya da orta tık "yeni sekmede aç" (arka planda), ⇧⌘ tık yeni bölme. Panel: düğme ve ⌘\ (Ctrl+\).
// Mantık: sekme-mantik.js, baglam-cipi-mantik.js. Bölmeler sohbet.js'te kalır; bu modül yalnız verilen işlevlerle onları sürer.

import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import * as S from './sekme-mantik.js';
import {
  PANEL_VARSAYILAN_GENISLIK,
  panelGenislikSinirla,
  panelDarMi,
  panelKisayoluMu,
  panelDurumOku,
  panelDurumYaz,
} from './baglam-cipi-mantik.js';

const GECICI = /^(s\d+|gorev:.+|taslak:.+)$/; // süreç ve görev anahtarları: uygulama kapanınca geri gelmez

// o: { kok, depoAnahtari, gorunum(k), kayit(g), gosterilen() → [{ g, bolme }], etkinBolme(), baslik(k), renk(g),
//      ac(k, bolme?) (etkin ya da verilen bölmede), yeniSohbet(bolme?), yeniBolmede(anahtar), bolmeSayisi(), azamiBolme }
export function sekmeCubugu(u, o) {
  const mac = u?.kopru?.platform ? u.kopru.platform === 'darwin' : document.documentElement.classList.contains('mac');
  const tus = mac ? '⌘\\' : 'Ctrl+\\';
  const depo = window.localStorage;
  let d = S.sekmeleriOku(depo, o.depoAnahtari);
  let tasinan = null, menu = null, sonEtkin = null, sonKaydirilan = null, menude = null, sonListeHtml = null; // menude: sağ tıklanan sekme
  const kapanan = new Set(); // kapatılan ama bölmesi henüz değişmemiş sekmeler kendiliğinden geri eklenmez

  const sag = o.kok.querySelector('.sohbet-sag');
  const serit = sag.querySelector(':scope > .serit');
  const cubuk = document.createElement('div');
  cubuk.className = 'sk-cubuk';
  cubuk.innerHTML = `<button type="button" class="sk-panel" data-sk-panel></button>
    <div class="sk-liste" role="tablist" aria-label="${esc(t('masaustu.sekme.cubuk'))}"></div>
    <button type="button" class="sk-yeni" data-sk-yeni title="${esc(t('masaustu.sohbet.yeni_sohbet'))}" aria-label="${esc(t('masaustu.sohbet.yeni_sohbet'))}">+</button>`;
  serit.append(cubuk);
  serit.classList.add('sk-serit');
  const liste = cubuk.querySelector('.sk-liste');

  // --- Oturum paneli: genişlik (180..480 px, ≤220 px dar) ve katla / aç (ayar + localStorage) ---
  const sohbet = o.kok.querySelector('.sohbet');
  const panelEl = o.kok.querySelector('.oturumlar');
  const daraltDugme = panelEl?.querySelector('[data-panel-daralt]');
  const seritDugme = panelEl?.querySelector('[data-panel-serit]');
  const tutamakEl = panelEl?.querySelector('[data-panel-tutamak]');
  const baslangicPanel = panelDurumOku({ ayar: u?.ayar, depo });
  let mevcutGenislik = baslangicPanel.genislik;

  function genislikUygula(yeniGenislik, kaydet = true) {
    mevcutGenislik = panelGenislikSinirla(yeniGenislik);
    if (panelEl) {
      panelEl.style.width = `${mevcutGenislik}px`;
      panelEl.dataset.genislik = String(mevcutGenislik);
      panelEl.classList.toggle('dar', panelDarMi(mevcutGenislik));
    }
    if (kaydet) {
      panelDurumYaz({ genislik: mevcutGenislik }, { ayar: u?.ayar, ayarYaz: y => u?.kopru?.ayarYaz?.(y), depo });
    }
    return mevcutGenislik;
  }

  function panel(kapali, kaydet = true) {
    sohbet.classList.toggle('panel-kapali', kapali);
    const ad = t(kapali ? 'masaustu.sohbet.panel.goster' : 'masaustu.sohbet.panel.gizle', { tus });
    const gosterAd = t('masaustu.sohbet.panel.goster', { tus });
    const gizleAd = t('masaustu.sohbet.panel.gizle', { tus });
    const b = cubuk.querySelector('[data-sk-panel]');
    b.innerHTML = PANEL_SIMGE;
    b.title = ad; b.setAttribute('aria-label', ad); b.setAttribute('aria-pressed', String(!kapali));
    if (daraltDugme) {
      daraltDugme.innerHTML = PANEL_SIMGE;
      daraltDugme.title = gizleAd;
      daraltDugme.setAttribute('aria-label', gizleAd);
      daraltDugme.setAttribute('aria-expanded', String(!kapali));
    }
    if (seritDugme) {
      seritDugme.innerHTML = `<span class="oturumlar-serit-simge">${PANEL_SIMGE}</span>`;
      seritDugme.hidden = !kapali;
      seritDugme.title = gosterAd;
      seritDugme.setAttribute('aria-label', gosterAd);
    }
    if (kaydet) {
      panelDurumYaz({ acik: !kapali }, { ayar: u?.ayar, ayarYaz: y => u?.kopru?.ayarYaz?.(y), depo });
    }
  }

  genislikUygula(baslangicPanel.genislik, false);
  panel(!baslangicPanel.acik, false);
  cubuk.querySelector('[data-sk-panel]').onclick = () => panel(!sohbet.classList.contains('panel-kapali'));
  if (daraltDugme) daraltDugme.onclick = () => panel(!sohbet.classList.contains('panel-kapali'));
  if (seritDugme) seritDugme.onclick = () => panel(false);
  if (tutamakEl && panelEl) {
    tutamakEl.addEventListener('dblclick', e => {
      e.preventDefault();
      e.stopPropagation();
      genislikUygula(PANEL_VARSAYILAN_GENISLIK, true);
    });
    tutamakEl.addEventListener('pointerdown', e => {
      if (e.button !== 0 || sohbet.classList.contains('panel-kapali')) return;
      e.preventDefault();
      const basX = e.clientX;
      const basGenislik = panelEl.getBoundingClientRect().width || mevcutGenislik;
      panelEl.classList.add('surukleniyor');
      document.body.style.cursor = 'col-resize';
      try { tutamakEl.setPointerCapture(e.pointerId); } catch {}
      const hareket = ev => {
        genislikUygula(basGenislik + (ev.clientX - basX), false);
      };
      const bitir = ev => {
        tutamakEl.removeEventListener('pointermove', hareket);
        tutamakEl.removeEventListener('pointerup', bitir);
        tutamakEl.removeEventListener('pointercancel', bitir);
        try { tutamakEl.releasePointerCapture(ev.pointerId); } catch {}
        panelEl.classList.remove('surukleniyor');
        document.body.style.cursor = '';
        genislikUygula(mevcutGenislik, true);
      };
      tutamakEl.addEventListener('pointermove', hareket);
      tutamakEl.addEventListener('pointerup', bitir);
      tutamakEl.addEventListener('pointercancel', bitir);
    });
  }
  cubuk.querySelector('[data-sk-yeni]').onclick = () => o.yeniSohbet();
  document.addEventListener('keydown', e => {
    if (o.kok.hidden || e.altKey) return;
    if (panelKisayoluMu(e, mac ? 'darwin' : 'win32')) {
      e.preventDefault();
      panel(!sohbet.classList.contains('panel-kapali'));
    }
    // Ctrl+Tab / Ctrl+Shift+Tab: sıradaki / önceki sekme
    if (e.ctrlKey && e.key === 'Tab' && d.sekmeler.length > 1) {
      e.preventDefault();
      const i = d.sekmeler.findIndex(s => s.k === sonEtkin);
      ac(d.sekmeler[(i + (e.shiftKey ? d.sekmeler.length - 1 : 1)) % d.sekmeler.length].k);
    }
  });

  // --- Durum ---
  const kaydet = yeni => { if (JSON.stringify(yeni) !== JSON.stringify(d)) d = S.sekmeleriYaz(depo, yeni, o.depoAnahtari); };
  const sekmeAnahtari = anahtar => {
    if (String(anahtar).startsWith('g:')) return anahtar.slice(2);
    const g = o.gorunum(anahtar);
    return (g && o.kayit(g)) || anahtar;
  };
  const baslikOf = k => o.gorunum(k)?.baslik || o.baslik(k) || d.sekmeler.find(s => s.k === k)?.b || t('masaustu.sohbet.oturum');

  // listeCiz'den sonra (oturum-listesi-arayuz.js uygulandi): görünümlerle eşitle ve çiz.
  function ciz() {
    const goster = o.gosterilen().map(x => ({ ...x, k: x.g && o.kayit(x.g) })).filter(x => x.k);
    const etkinB = o.etkinBolme();
    let y = d;
    // Anahtarı değişen sohbet ("s3" → oturum kimliği) aynı sekmede kalır; gidilemeyecek geçici anahtarlar düşer.
    for (const s of d.sekmeler) {
      const g = o.gorunum(s.k);
      if (g && o.kayit(g) && o.kayit(g) !== s.k) y = S.yenidenAdlandir(y, s.k, o.kayit(g));
      else if (!g && GECICI.test(s.k)) y = S.kapat(y, s.k);
    }
    for (const k of [...kapanan]) if (!goster.some(x => x.k === k)) kapanan.delete(k);
    const etkin = goster.find(x => x.bolme === etkinB);
    for (const x of goster) if (!kapanan.has(x.k)) y = S.ekle(y, x.k, { b: x.g.baslik, yanina: x === etkin ? sonEtkin : null });
    for (const s of y.sekmeler) { const b = o.gorunum(s.k)?.baslik; if (b && b !== s.b) y = S.ekle(y, s.k, { b }); }
    kaydet(y);
    if (etkin) sonEtkin = etkin.k;
    if (tasinan) return; // sürüklerken yeniden çizilmez
    const cok = o.bolmeSayisi() > 1;
    const yeniHtml = d.sekmeler.map(s => {
      const g = o.gorunum(s.k), yer = goster.find(x => x.k === s.k);
      const durum = g?.izinler?.size ? ' izin' : g?.mesgul ? ' calisiyor' : '';
      const ad = baslikOf(s.k);
      return `<div class="sk${yer ? ' gorunur' : ''}${yer && yer === etkin ? ' etkin' : ''}${s.sabit ? ' sabit' : ''}${s.k === menude ? ' menude' : ''}${durum}" role="tab" draggable="true" data-sk="${esc(s.k)}" aria-selected="${!!(yer && yer === etkin)}" title="${esc(ad)}">
        <span class="nokta kucuk ${g ? esc(o.renk(g) || '') : ''}"></span><span class="sk-ad">${esc(ad)}</span>${cok && yer ? `<span class="sk-bolme">${o.bolmeIndeksi(yer.bolme) + 1}</span>` : ''}
        ${s.sabit ? `<button type="button" class="sk-kapat sk-raptiye" data-sk-coz title="${esc(t('masaustu.sekme.sabit_kaldir'))}" aria-label="${esc(t('masaustu.sekme.sabit_kaldir'))}">${RAPTIYE}</button>`
          : `<button type="button" class="sk-kapat" data-sk-kapat title="${esc(t('masaustu.sekme.kapat_ipucu'))}" aria-label="${esc(t('masaustu.sekme.kapat'))}">×</button>`}</div>`;
    }).join('');
    if (sonListeHtml !== yeniHtml) { liste.innerHTML = yeniHtml; sonListeHtml = yeniHtml; }
    // Etkin sekme değişince görünür alana gelir (her çizimde kaydırılırsa sağ tıklanan sekme kayar).
    if (sonEtkin !== sonKaydirilan) { sonKaydirilan = sonEtkin; liste.querySelector('.sk.etkin')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }

  // --- Eylemler ---
  function ac(k) {
    kapanan.delete(k);
    return o.ac(k);
  }
  // Kapanan sekmeler bir bölmede gösteriliyorsa bölme yanındaki (başka bölmede açık olmayan) sekmeye, yoksa boş sohbete geçer.
  async function kapatHepsi(kapanacak) {
    if (!kapanacak.length) return;
    const once = d;
    let y = d;
    for (const k of kapanacak) y = S.kapat(y, k);
    const goster = o.gosterilen().map(x => ({ ...x, k: x.g && o.kayit(x.g) }));
    for (const k of kapanacak) kapanan.add(k);
    kaydet(y);
    for (const x of goster.filter(x => kapanacak.includes(x.k))) {
      const haric = new Set([...goster.filter(z => z !== x).map(z => z.k), ...kapanacak]);
      const yeni = S.komsu(once, x.k, haric);
      if (yeni) await o.ac(yeni, x.bolme); else o.yeniSohbet(x.bolme);
    }
    ciz();
  }
  const kapatSekme = k => kapatHepsi([k]);

  liste.addEventListener('click', e => {
    const sk = e.target.closest('.sk');
    if (!sk) return;
    if (e.target.closest('[data-sk-kapat]')) { e.stopPropagation(); kapatSekme(sk.dataset.sk); return; }
    if (e.target.closest('[data-sk-coz]')) { e.stopPropagation(); kaydet(S.sabitle(d, sk.dataset.sk, false)); ciz(); return; }
    ac(sk.dataset.sk);
  });
  liste.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // orta tıkta kaydırma imleci açılmasın
  liste.addEventListener('auxclick', e => { const sk = e.target.closest('.sk'); if (sk && e.button === 1) { e.preventDefault(); kapatSekme(sk.dataset.sk); } });
  liste.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { liste.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

  // Sürükle-bırak ile sıralama (sabit sekmeler kendi bölgesinde kalır: sekme-mantik duzelt).
  liste.addEventListener('dragstart', e => {
    const sk = e.target.closest('.sk');
    if (!sk) return;
    tasinan = sk.dataset.sk;
    sk.classList.add('tasiniyor');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', tasinan);
  });
  const izSil = () => liste.querySelectorAll('.birak-on, .birak-arka').forEach(x => x.classList.remove('birak-on', 'birak-arka'));
  liste.addEventListener('dragover', e => {
    const sk = e.target.closest('.sk');
    if (!tasinan || !sk || sk.dataset.sk === tasinan) return;
    e.preventDefault();
    const r = sk.getBoundingClientRect();
    izSil();
    sk.classList.add(e.clientX > r.left + r.width / 2 ? 'birak-arka' : 'birak-on');
  });
  liste.addEventListener('drop', e => {
    const sk = e.target.closest('.sk');
    if (!tasinan || !sk) return;
    e.preventDefault();
    const sonra = sk.classList.contains('birak-arka');
    const k = tasinan;
    tasinan = null;
    kaydet(S.tasi(d, k, sk.dataset.sk, sonra));
    ciz();
  });
  liste.addEventListener('dragend', () => { if (tasinan) { tasinan = null; ciz(); } izSil(); });

  // --- Sağ tık menüsü ---
  liste.addEventListener('contextmenu', e => {
    const sk = e.target.closest('.sk');
    if (!sk) return;
    e.preventDefault();
    const k = sk.dataset.sk, s = d.sekmeler.find(x => x.k === k);
    if (!s) return;
    const i = d.sekmeler.indexOf(s);
    menude = k;
    sk.classList.add('menude');
    menuAc(e.clientX, e.clientY, [
      { ad: t('masaustu.sekme.kapat'), yap: () => kapatSekme(k) },
      { ad: t('masaustu.sekme.digerlerini_kapat'), yap: () => kapatHepsi(d.sekmeler.filter(x => x.k !== k && !x.sabit).map(x => x.k)), kapali: !d.sekmeler.some(x => x.k !== k && !x.sabit) },
      { ad: t('masaustu.sekme.sagdakileri_kapat'), yap: () => kapatHepsi(d.sekmeler.slice(i + 1).filter(x => !x.sabit).map(x => x.k)), kapali: !d.sekmeler.slice(i + 1).some(x => !x.sabit) },
      null,
      { ad: t(s.sabit ? 'masaustu.sekme.sabit_kaldir' : 'masaustu.sekme.sabitle'), yap: () => { kaydet(S.sabitle(d, k, !s.sabit)); ciz(); } },
      null,
      { ad: t('masaustu.sekme.yeni_bolmede_ac'), yap: () => o.yeniBolmede(o.gorunum(k) ? k : `g:${k}`), kapali: o.bolmeSayisi() >= o.azamiBolme },
    ]);
  });
  function menuAc(x, y, ogeler) {
    menuKapat();
    const el = document.createElement('div');
    el.className = 'od-menu sk-menu';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', t('masaustu.sekme.menu'));
    el.innerHTML = ogeler.map((m, i) => (m ? `<button type="button" role="menuitem" data-i="${i}"${m.kapali ? ' disabled' : ''}><span>${esc(m.ad)}</span></button>` : '<div class="od-ayrac" role="separator"></div>')).join('');
    document.body.append(el);
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
    el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { menuKapat(); ogeler[Number(b.dataset.i)].yap(); });
    const disari = e => { if (!el.contains(e.target)) menuKapat(); };
    const tusla = e => {
      if (e.key === 'Escape') { e.stopPropagation(); menuKapat(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const l = [...el.querySelectorAll('button:not(:disabled)')], j = l.indexOf(document.activeElement);
      l[(j + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus();
    };
    setTimeout(() => document.addEventListener('mousedown', disari, true));
    document.addEventListener('keydown', tusla, true);
    window.addEventListener('blur', menuKapat);
    menu = () => { document.removeEventListener('mousedown', disari, true); document.removeEventListener('keydown', tusla, true); window.removeEventListener('blur', menuKapat); el.remove(); };
    el.querySelector('button:not(:disabled)')?.focus();
  }
  function menuKapat() { const m = menu; menu = null; m?.(); menude = null; liste.querySelectorAll('.menude').forEach(x => x.classList.remove('menude')); }

  // --- Oturum listesinden: ⌘/orta tık yeni sekme (arka planda), ⇧⌘ tık yeni bölme ---
  function yeniSekme(anahtar) {
    const k = sekmeAnahtari(anahtar);
    kapanan.delete(k);
    kaydet(S.ekle(d, k, { b: baslikOf(k), yanina: sonEtkin }));
    ciz();
  }
  panelEl.addEventListener('click', e => {
    const b = e.target.closest('[data-ac]');
    if (!b || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault(); e.stopPropagation(); // satırın kendi tıklaması (aynı bölmede aç) çalışmaz
    if (e.shiftKey) o.yeniBolmede(b.dataset.ac); else yeniSekme(b.dataset.ac);
  }, true);
  panelEl.addEventListener('mousedown', e => { if (e.button === 1 && e.target.closest('[data-ac]')) e.preventDefault(); });
  panelEl.addEventListener('auxclick', e => {
    const b = e.target.closest('[data-ac]');
    if (b && e.button === 1) { e.preventDefault(); yeniSekme(b.dataset.ac); }
  });
  // Listenin sağ tık menüsüne eklenen öğeler (oturum-listesi-arayuz.js ekMenu).
  const ekMenu = anahtar => [
    { ad: t('masaustu.sekme.yeni_sekmede_ac'), yap: () => yeniSekme(anahtar) },
    { ad: t('masaustu.sekme.yeni_bolmede_ac'), yap: () => o.yeniBolmede(anahtar), kapali: o.bolmeSayisi() >= o.azamiBolme },
  ];

  return { ciz, yeniSekme, ekMenu, panel };
}

const PANEL_SIMGE = '<svg class="simge" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>';
const RAPTIYE = '<svg class="simge" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/></svg>';
