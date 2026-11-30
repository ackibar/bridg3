// Oturum notlari kategori penceresi: ustte arama, 6 ana kategori secici + sayilari,
// altta alt konuya gore gruplu ve tarihe gore (yeniden eskiye) tembel cizilen not basliklari.
// Tiklayinca mevcut notGoster ("bu notla devam et" dahil) acilir; sag tikla kategori/alt konu degistirilir.

import { esc, simge, bildir, hataBildir } from '../ortak.js';
import { t, tarih, sayi } from '/ortak/dil/dil.js';
import { kelimeler, vurguAraliklari } from './oturum-listesi-duzen.js';
import { yerindeDuzenle, kutusu } from './oturum-gruplari.js';
import {
  ILK_PARCA, EK_PARCA, kategoriDilAnahtari, notlariSuz,
  kategoriSayilari, notlariGrupla, dilimliGruplar, altKonuSecenekleri,
} from './oturum-not-kategori-duzen.js';

const ARAMA_BEKLEME_MS = 180;

const kategoriEtiketi = kat => {
  const anahtar = kategoriDilAnahtari(kat);
  return anahtar ? t(anahtar) : kat;
};

function notTarihi(ms) {
  const n = Number(ms);
  if (!(n > 0)) return '';
  const ayniYil = new Date(n).getFullYear() === new Date().getFullYear();
  return tarih(n, ayniYil ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

function vurguluHtml(metin, sorgu) {
  const s = String(metin || ''), k = kelimeler(sorgu);
  if (!k.length) return esc(s);
  let h = '', i = 0;
  for (const [b, bit] of vurguAraliklari(s, k)) {
    h += `${esc(s.slice(i, b))}<mark>${esc(s.slice(b, bit))}</mark>`;
    i = bit;
  }
  return h + esc(s.slice(i));
}

function kategoriMenusuAc(x, y, { not, kategoriler, altKonular, notlar, satirEl, secildi }) {
  document.querySelectorAll('.onk-menu').forEach(m => m.remove());
  const menu = document.createElement('div');
  menu.className = 'od-menu onk-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', t('masaustu.notlar.kategori_sec'));
  menu.innerHTML = kategoriler.map((kat, i) => `<button type="button" role="menuitem" data-kat-i="${i}" aria-haspopup="menu">
    <span class="od-tik">${kat === not.kategori ? simge('tamam', 12) : ''}</span>
    <span>${esc(kategoriEtiketi(kat))}</span>
    <span class="od-alt-ok">${simge('ileri', 12)}</span>
  </button>`).join('');
  document.body.append(menu);
  const mr = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - mr.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - mr.height - 8))}px`;

  const kapat = () => {
    document.removeEventListener('mousedown', disari, true);
    document.removeEventListener('keydown', tus, true);
    window.removeEventListener('blur', kapat);
    menu.remove();
  };
  const disari = e => { if (!menu.contains(e.target)) kapat(); };

  function altAc(dugme, kat) {
    menu.querySelector('.od-alt')?.remove();
    menu.querySelectorAll('[aria-expanded]').forEach(b => b.removeAttribute('aria-expanded'));
    dugme.setAttribute('aria-expanded', 'true');
    const secenekler = altKonuSecenekleri(altKonular, notlar, kat);
    const alt = document.createElement('div');
    alt.className = 'od-menu od-alt onk-alt-menu';
    alt.setAttribute('role', 'menu');
    alt.innerHTML = `${secenekler.map((a, i) => {
      const etkin = kat === not.kategori && a === not.alt_konu;
      return `<button type="button" role="menuitemradio" aria-checked="${etkin}" data-alt-i="${i}">
        <span class="od-tik">${etkin ? simge('tamam', 12) : ''}</span><span>${esc(a)}</span>
      </button>`;
    }).join('')}
    ${secenekler.length ? '<div class="od-ayrac" role="separator"></div>' : ''}
    <button type="button" role="menuitem" data-yeni-alt><span class="od-bos-simge"></span><span>${esc(t('masaustu.notlar.yeni_alt_konu'))}</span></button>`;
    menu.append(alt);
    const ur = menu.getBoundingClientRect(), kr = dugme.getBoundingClientRect(), ar = alt.getBoundingClientRect();
    alt.style.top = `${Math.max(8 - ur.top, Math.min(kr.top - ur.top - 6, innerHeight - ar.height - 8 - ur.top))}px`;
    alt.style.left = ur.right + ar.width + 4 > innerWidth ? `${-ar.width - 4}px` : `${ur.width + 4}px`;
    alt.querySelectorAll('[data-alt-i]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); const secimAlt = secenekler[Number(b.dataset.altI)]; kapat(); secildi(kat, secimAlt); };
    });
    alt.querySelector('[data-yeni-alt]').onclick = e => {
      e.stopPropagation();
      const hedefKutu = satirEl ? kutusu(satirEl) : kutusu(dugme);
      kapat();
      yerindeDuzenle(hedefKutu, {
        deger: kat === not.kategori ? not.alt_konu : '',
        yerTutucu: t('masaustu.notlar.alt_konu_yer'),
        etiket: t('masaustu.notlar.alt_konu_yer'),
        azami: 80,
        kaydet: deger => (deger ? secildi(kat, deger) : null),
      });
    };
    return alt;
  }

  menu.querySelectorAll('[data-kat-i]').forEach(b => {
    const kat = kategoriler[Number(b.dataset.katI)];
    b.addEventListener('mouseenter', () => altAc(b, kat));
    b.onclick = () => altAc(b, kat).querySelector('button')?.focus();
  });

  const tus = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); kapat(); return; }
    if (e.key === 'ArrowRight') {
      const a = document.activeElement?.closest?.('[data-kat-i]');
      if (a) { e.preventDefault(); altAc(a, kategoriler[Number(a.dataset.katI)]).querySelector('button')?.focus(); }
      return;
    }
    if (e.key === 'ArrowLeft' && document.activeElement?.closest?.('.od-alt')) {
      e.preventDefault();
      menu.querySelector('[aria-expanded="true"]')?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const kapsayici = document.activeElement?.closest?.('.od-alt') || menu;
    const dugmeler = [...kapsayici.querySelectorAll(':scope > button')];
    const sira = dugmeler.indexOf(document.activeElement);
    dugmeler[(sira + (e.key === 'ArrowDown' ? 1 : dugmeler.length - 1)) % dugmeler.length]?.focus();
  };

  setTimeout(() => document.addEventListener('mousedown', disari, true));
  document.addEventListener('keydown', tus, true);
  window.addEventListener('blur', kapat);
  const ilkKat = Math.max(0, kategoriler.indexOf(not.kategori));
  const ilkDugme = menu.querySelector(`[data-kat-i="${ilkKat}"]`) || menu.querySelector('button');
  if (ilkDugme) { ilkDugme.focus(); altAc(ilkDugme, kategoriler[ilkKat] || kategoriler[0]); }
  return kapat;
}

export async function notlarPenceresiAc(u, { notGoster }) {
  const mevcut = document.querySelector('.onk-arka');
  if (mevcut) { mevcut.querySelector('.onk-ara')?.focus(); return; }

  let veri;
  try { veri = await u.kopru.oturumNotKategoriler(); } catch (e) { hataBildir(e); return; }
  const kategoriler = veri?.kategoriler || [];
  const altKonular = veri?.altKonular || {};
  const notlar = Array.isArray(veri?.notlar) ? veri.notlar : [];
  const notHarita = new Map(notlar.map(n => [n.id, n]));

  let seciliKat = kategoriler.find(k => notlar.some(n => n.kategori === k)) || kategoriler[0] || '';
  let sorgu = '', icerik = new Map(), sinir = ILK_PARCA, aramaSira = 0, aramaZaman = null, elleKatSecildi = false;
  const mac = u.kopru.platform === 'darwin';

  const arka = document.createElement('div');
  arka.className = 'oa-arka onk-arka';
  arka.innerHTML = `<div class="oa-kutu onk-kutu" role="dialog" aria-modal="true" aria-label="${esc(t('masaustu.notlar.etiket'))}">
    <div class="onk-ust">
      <div class="onk-ara-kutu">${simge('ara', 14)}<input type="search" class="onk-ara" placeholder="${esc(t('masaustu.notlar.ara'))}" aria-label="${esc(t('masaustu.notlar.ara'))}" spellcheck="false"></div>
      <button type="button" class="onk-kapat" data-onk-kapat aria-label="${esc(t('ortak.kapat'))}">${simge('kapat', 15)}</button>
    </div>
    <div class="onk-kategoriler" role="tablist"></div>
    <div class="onk-liste"></div>
  </div>`;

  const araEl = arka.querySelector('.onk-ara');
  const katEl = arka.querySelector('.onk-kategoriler');
  const listeEl = arka.querySelector('.onk-liste');

  function kapat() {
    clearTimeout(aramaZaman);
    document.querySelectorAll('.onk-menu').forEach(m => m.remove());
    document.removeEventListener('keydown', tus, false);
    arka.remove();
  }

  function ciz({ kaydirSifirla = false } = {}) {
    const suzulen = notlariSuz(notlar, sorgu, icerik);
    const sayilar = kategoriSayilari(kategoriler, suzulen);
    if (kelimeler(sorgu).length && !elleKatSecildi && (sayilar.get(seciliKat) || 0) === 0) {
      const dolu = kategoriler.find(k => (sayilar.get(k) || 0) > 0);
      if (dolu) seciliKat = dolu;
    }
    katEl.innerHTML = kategoriler.map((k, i) => {
      const adet = sayilar.get(k) || 0, secili = k === seciliKat;
      return `<button type="button" role="tab" class="onk-kat${secili ? ' secili' : ''}" aria-selected="${secili}" data-kat-sec="${i}">
        <span>${esc(kategoriEtiketi(k))}</span><span class="onk-sayi">${esc(sayi(adet))}</span>
      </button>`;
    }).join('');

    if (!notlar.length) {
      listeEl.innerHTML = `<div class="onk-bos">${esc(t('masaustu.notlar.bos'))}</div>`;
      return;
    }
    if (!suzulen.length) {
      listeEl.innerHTML = `<div class="onk-bos">${esc(t('masaustu.notlar.sonuc_yok'))}</div>`;
      return;
    }
    const gruplar = notlariGrupla(suzulen, seciliKat);
    if (!gruplar.length) {
      listeEl.innerHTML = `<div class="onk-bos">${esc(t('masaustu.notlar.kategori_bos'))}</div>`;
      return;
    }
    const dilim = dilimliGruplar(gruplar, sinir);
    const kalan = dilim.toplam - dilim.gosterilen;
    listeEl.innerHTML = `${dilim.gruplar.map(g => `<section class="onk-grup">
      <div class="onk-alt-baslik"><span>${esc(g.alt_konu)}</span><span class="onk-sayi">${esc(sayi(g.toplam))}</span></div>
      <div class="onk-ogeler">${g.notlar.map(n => `<button type="button" class="onk-satir" data-onk-not="${esc(n.id)}">
        <span class="onk-satir-ust"><span class="onk-ad">${vurguluHtml(n.baslik, sorgu)}</span><span class="onk-tarih">${esc(notTarihi(n.guncel))}</span></span>
        ${n.parca ? `<span class="onk-parca">${vurguluHtml(n.parca, sorgu)}</span>` : ''}
      </button>`).join('')}</div>
    </section>`).join('')}
    ${kalan > 0 ? `<button type="button" class="onk-daha" data-onk-daha>${esc(t('masaustu.notlar.daha_fazla', { kalan: sayi(kalan) }))}</button>` : ''}`;
    if (kaydirSifirla) listeEl.scrollTop = 0;
  }

  async function icerikAra() {
    const sira = ++aramaSira, q = sorgu;
    let sonuc = [];
    try { sonuc = await u.kopru.oturumNotKategoriAra(q); } catch {}
    if (sira !== aramaSira) return;
    icerik = new Map((sonuc || []).map(x => [x.oturum, x]));
    ciz();
  }

  araEl.addEventListener('input', () => {
    sorgu = araEl.value;
    sinir = ILK_PARCA;
    elleKatSecildi = false;
    clearTimeout(aramaZaman);
    aramaSira++;
    if (!kelimeler(sorgu).length) { icerik = new Map(); ciz({ kaydirSifirla: true }); return; }
    ciz({ kaydirSifirla: true });
    aramaZaman = setTimeout(icerikAra, ARAMA_BEKLEME_MS);
  });

  katEl.addEventListener('click', e => {
    const b = e.target.closest?.('[data-kat-sec]');
    if (!b) return;
    const yeni = kategoriler[Number(b.dataset.katSec)];
    if (!yeni || yeni === seciliKat) return;
    seciliKat = yeni;
    elleKatSecildi = true;
    sinir = ILK_PARCA;
    ciz({ kaydirSifirla: true });
  });

  listeEl.addEventListener('scroll', () => {
    if (listeEl.scrollTop + listeEl.clientHeight < listeEl.scrollHeight - 160) return;
    if (!listeEl.querySelector('[data-onk-daha]')) return;
    sinir += EK_PARCA;
    ciz();
  });

  listeEl.addEventListener('click', e => {
    if (e.target.closest?.('[data-onk-daha]')) { sinir += EK_PARCA; ciz(); return; }
    const satir = e.target.closest?.('[data-onk-not]');
    if (!satir) return;
    const not = notHarita.get(satir.dataset.onkNot);
    if (not) notGoster(not.id, not.baslik);
  });

  listeEl.addEventListener('contextmenu', e => {
    const satir = e.target.closest?.('[data-onk-not]');
    if (!satir) return;
    const not = notHarita.get(satir.dataset.onkNot);
    if (!not) return;
    e.preventDefault();
    kategoriMenusuAc(e.clientX, e.clientY, {
      not, kategoriler, altKonular, notlar, satirEl: satir,
      secildi: async (kat, alt) => {
        if (kat === not.kategori && alt === not.alt_konu) return;
        try {
          const r = await u.kopru.oturumNotKategoriAta(not.id, { kategori: kat, alt_konu: alt });
          if (!r) return;
          not.kategori = r.kategori;
          not.alt_konu = r.alt_konu;
          bildir(t('masaustu.notlar.kaydedildi'));
          ciz();
        } catch (err) { hataBildir(err); }
      },
    });
  });

  const tus = e => {
    if (document.querySelector('.od-menu, .od-yerinde') || document.querySelector('.oa-arka:not(.onk-arka)')) return;
    if ((mac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault(); araEl.focus(); araEl.select(); return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (araEl.value) { araEl.value = ''; araEl.dispatchEvent(new Event('input')); } else kapat();
    } else if (e.key === 'Enter' && document.activeElement === araEl) {
      e.preventDefault();
      listeEl.querySelector('[data-onk-not]')?.click();
    } else if (e.key === 'ArrowDown' && document.activeElement === araEl) {
      e.preventDefault();
      listeEl.querySelector('[data-onk-not]')?.focus();
    }
  };

  arka.dataset.onkKapatIslev = '1';
  arka.addEventListener('onk-kapat', kapat);
  document.addEventListener('keydown', tus, false);
  arka.addEventListener('mousedown', e => { if (e.target === arka) kapat(); });
  arka.querySelector('[data-onk-kapat]').onclick = kapat;

  ciz();
  document.body.append(arka);
  araEl.focus();
}
