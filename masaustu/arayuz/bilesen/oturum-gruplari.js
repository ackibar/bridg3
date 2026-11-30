// Oturum listesinin kullanıcı grupları ve yerinde düzenleme (oturum-listesi-arayuz.js kullanır):
// grup başlığının sağ tık menüsü (yeniden adlandır, sil), başlığı sürükleyerek sıralama, satırı gruba
// sürükleme, "+ Yeni grup" satırı; sağ tık menüsündeki "Gruba taşı ›" alt menüsü; satır ve grup adını yerinde düzenleyen
// girdi. Girdi listenin üstünde sabit konumda durur: liste yeniden çizilse de (canlı olaylar) yazılan kaybolmaz.
// Kayıt: ana/oturum-duzen.js (grup-ekle, grup-adi, grup-sil, grup-tasi, grup-sira).

import { esc, simge } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { grubu, siraTasi } from './oturum-listesi-duzen.js';

// Yerinde düzenleme. kutu: { left, top, width, height } (ekran konumu; satırın başlık alanı). Enter ya da odak
// kaybı kaydeder, Esc vazgeçer; değer değişmediyse kaydet çağrılmaz. Liste kayarsa ya da pencere küçülürse kaydedip kapanır.
export function yerindeDuzenle(kutu, { deger = '', yerTutucu = '', etiket = '', azami = 120, kaydet, bitti = () => {} }) {
  document.querySelector('.od-yerinde')?.blur();
  const g = document.createElement('input');
  g.className = 'od-yerinde';
  g.value = deger; g.placeholder = yerTutucu; g.maxLength = azami; g.spellcheck = false;
  g.setAttribute('aria-label', etiket);
  Object.assign(g.style, { left: `${kutu.left}px`, top: `${kutu.top}px`, width: `${Math.max(120, kutu.width)}px`, height: `${kutu.height}px` });
  document.body.append(g);
  let kapandi = false;
  const kapat = async kayit => {
    if (kapandi) return;
    kapandi = true;
    const v = g.value.trim();
    g.remove();
    window.removeEventListener('resize', kaydetKapat);
    document.removeEventListener('scroll', kaydirma, true);
    try { if (kayit && v !== String(deger).trim()) await kaydet(v); } finally { bitti(); }
  };
  const kaydetKapat = () => kapat(true);
  const kaydirma = e => { if (e.target !== g) kapat(true); };
  g.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); kapat(true); } else if (e.key === 'Escape') { e.preventDefault(); kapat(false); }
  });
  g.addEventListener('blur', kaydetKapat);
  window.addEventListener('resize', kaydetKapat);
  document.addEventListener('scroll', kaydirma, true);
  g.focus(); g.select();
  g.scrollLeft = 0; // uzun adın başı görünsün (seçim tüm metin)
  return kapat;
}

// Öğenin ekrandaki kutusu; daralt: { sol } soldan bırakılacak piksel (renk noktaları gibi).
export function kutusu(el, { sol = 0, sag = 0 } = {}) {
  const r = el.getBoundingClientRect();
  return { left: r.left + sol, top: r.top, width: r.width - sol - sag, height: r.height };
}

// Basit açılır menü (grup başlığı): ogeler [{ ad, yap, tehlike? }]. Esc ya da dışarı tıklama kapatır.
export function basitMenu(x, y, ogeler, etiket) {
  const el = document.createElement('div');
  el.className = 'od-menu';
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-label', etiket);
  el.innerHTML = ogeler.map((o, i) => `<button type="button" role="menuitem" data-i="${i}"${o.tehlike ? ' class="od-tehlike"' : ''}><span class="od-bos-simge"></span><span>${esc(o.ad)}</span></button>`).join('');
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  const kapat = () => { document.removeEventListener('mousedown', disari, true); document.removeEventListener('keydown', tus, true); window.removeEventListener('blur', kapat); el.remove(); };
  const disari = e => { if (!el.contains(e.target)) kapat(); };
  const tus = e => {
    if (e.key === 'Escape') { e.preventDefault(); kapat(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const d = [...el.querySelectorAll('button')], i = d.indexOf(document.activeElement);
    d[(i + (e.key === 'ArrowDown' ? 1 : d.length - 1)) % d.length]?.focus();
  };
  el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { kapat(); ogeler[Number(b.dataset.i)].yap(); });
  setTimeout(() => document.addEventListener('mousedown', disari, true));
  document.addEventListener('keydown', tus, true);
  window.addEventListener('blur', kapat);
  el.querySelector('button')?.focus();
  return kapat;
}

// Gruplar denetimi. duzen(): güncel düzen; degistir(islem) → Promise<düzen>; liste: #liste.
export function grupDenetimi({ duzen, degistir, liste }) {
  let tasinanGrup = null;
  const izSil = () => liste.querySelectorAll('.od-birak-grup, .od-birak-ust, .od-birak-alt').forEach(x => x.classList.remove('od-birak-grup', 'od-birak-ust', 'od-birak-alt'));

  const yeniGrup = (kutu, oturum = null) => yerindeDuzenle(kutu, {
    yerTutucu: t('masaustu.sohbet.duzen.grup_adi'), etiket: t('masaustu.sohbet.duzen.grup_adi'), azami: 40,
    kaydet: ad => (ad ? degistir({ tur: 'grup-ekle', ad, ...(oturum ? { oturum } : {}) }) : null),
  });
  const adlandir = (baslik, id) => {
    const ad = (duzen().gruplar || []).find(g => g.id === id)?.ad || '';
    yerindeDuzenle(kutusu(baslik.querySelector('.od-ad'), { sol: -4 }), { deger: ad, etiket: t('masaustu.sohbet.duzen.grup_adi'), azami: 40,
      kaydet: v => (v ? degistir({ tur: 'grup-adi', grup: id, ad: v }) : null) }); // boş ad kabul edilmez: eski ad kalır
  };

  // Grup bölümü kurulurken: başlığa sağ tık menüsü ve sürükleme, bölüme bırakma. Başlıksız düz bölüm (deger boş):
  // yalnız bırakma (bırakılan satır gruptan çıkar).
  function bolumBagla(s, g) {
    const baslik = s.querySelector('.od-baslik');
    s.addEventListener('dragover', e => {
      if (!e.dataTransfer.types.includes('application/x-od-oturum')) return;
      e.preventDefault();
      if (!s.classList.contains('od-birak-grup')) { izSil(); s.classList.add('od-birak-grup'); }
    });
    s.addEventListener('dragleave', e => { if (!s.contains(e.relatedTarget)) s.classList.remove('od-birak-grup'); });
    s.addEventListener('drop', e => {
      const oturum = e.dataTransfer.getData('application/x-od-oturum');
      if (!oturum) return;
      e.preventDefault(); e.stopPropagation();
      izSil();
      if ((grubu(duzen(), oturum) || '') !== g.deger) degistir({ tur: 'grup-tasi', oturum, grup: g.deger || null });
    });
    if (!g.deger) return; // düz bölüm: başlığı, menüsü ve sırası yok
    baslik.addEventListener('contextmenu', e => {
      e.preventDefault(); e.stopPropagation();
      basitMenu(e.clientX, e.clientY, [
        { ad: t('masaustu.sohbet.duzen.yeniden_adlandir'), yap: () => adlandir(baslik, g.deger) },
        { ad: t('masaustu.sohbet.duzen.grubu_sil'), tehlike: true, yap: () => degistir({ tur: 'grup-sil', grup: g.deger }) },
        { ad: t('masaustu.arsiv.deneme_baslik'), yap: () => liste.dispatchEvent(new CustomEvent('oa-deneme-temizle')) }, // oturum-arsiv-arayuz.js dinler
      ], t('masaustu.sohbet.duzen.grup_menu'));
    });
    // Başlığı sürükleyerek grup sırası.
    baslik.draggable = true;
    baslik.addEventListener('dragstart', e => { tasinanGrup = g.deger; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-od-grup', g.deger); s.classList.add('od-tasiniyor'); });
    baslik.addEventListener('dragend', () => { tasinanGrup = null; s.classList.remove('od-tasiniyor'); izSil(); });
    baslik.addEventListener('dragover', e => {
      if (!tasinanGrup || tasinanGrup === g.deger) return;
      e.preventDefault(); e.stopPropagation();
      const r = baslik.getBoundingClientRect();
      izSil();
      baslik.classList.add(e.clientY > r.top + r.height / 2 ? 'od-birak-alt' : 'od-birak-ust');
    });
    baslik.addEventListener('drop', e => {
      if (!tasinanGrup || tasinanGrup === g.deger) return;
      e.preventDefault(); e.stopPropagation();
      const sonra = baslik.classList.contains('od-birak-alt');
      izSil();
      degistir({ tur: 'grup-sira', sira: siraTasi((duzen().gruplar || []).map(x => x.id), tasinanGrup, g.deger, sonra) });
    });
  }

  // Her satır gruba sürüklenebilir; sabitlenenlerin kendi sıralaması ayrıca sürer.
  function satirSurukle(el, oturum) {
    if (!oturum || el.dataset.odSurukle) return;
    el.dataset.odSurukle = '1';
    el.draggable = true;
    el.addEventListener('dragstart', e => { e.dataTransfer.setData('application/x-od-oturum', oturum); e.dataTransfer.effectAllowed = 'move'; });
    el.addEventListener('dragend', izSil);
  }

  // Kullanıcı gruplarının altında, gruba girmemiş oturumların üstünde "+ Yeni grup".
  function yeniGrupSatiri() {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'od-yeni-grup';
    b.textContent = `+ ${t('masaustu.sohbet.duzen.yeni_grup')}`;
    b.onclick = () => yeniGrup(kutusu(b));
    return b;
  }

  // Sağ tık menüsünün "Gruba taşı ›" alt menüsü (menü öğesinin yanında). kaynak: menü öğesi; kapat(): tüm menü;
  // satirKutusu(): "Yeni grup…" için adın yazılacağı yer (satır görünmüyorsa menü öğesinin yeri).
  function altMenu(kaynak, oturum, { kapat, satirKutusu }) {
    const ust = kaynak.parentElement;
    ust.querySelector('.od-alt')?.remove();
    const d = duzen(), simdiki = grubu(d, oturum);
    const el = document.createElement('div');
    el.className = 'od-menu od-alt';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', t('masaustu.sohbet.duzen.gruba_tasi'));
    el.innerHTML = `${(d.gruplar || []).map(g => `<button type="button" role="menuitemradio" aria-checked="${g.id === simdiki}" data-od-grup="${esc(g.id)}"><span class="od-bos-simge"></span><span>${esc(g.ad)}</span><span class="od-tik">${g.id === simdiki ? simge('tamam', 12) : ''}</span></button>`).join('')}
      ${(d.gruplar || []).length ? '<div class="od-ayrac" role="separator"></div>' : ''}
      <button type="button" role="menuitem" data-od-yeni-grup><span class="od-bos-simge"></span><span>${esc(t('masaustu.sohbet.duzen.yeni_grup_menu'))}</span></button>
      ${simdiki ? `<button type="button" role="menuitem" data-od-gruptan-cikar><span class="od-bos-simge"></span><span>${esc(t('masaustu.sohbet.duzen.gruptan_cikar'))}</span></button>` : ''}`;
    ust.append(el);
    // Menünün sağına; sığmazsa soluna. Öğenin hizasında başlar.
    const ur = ust.getBoundingClientRect(), kr = kaynak.getBoundingClientRect(), r = el.getBoundingClientRect();
    el.style.top = `${Math.max(8 - ur.top, Math.min(kr.top - ur.top - 7, innerHeight - r.height - 8 - ur.top))}px`;
    el.style.left = ur.right + r.width + 4 > innerWidth ? `${-r.width - 4}px` : `${ur.width + 4}px`;
    kaynak.setAttribute('aria-expanded', 'true');
    el.querySelectorAll('[data-od-grup]').forEach(b => b.onclick = () => { kapat(); if (b.dataset.odGrup !== simdiki) degistir({ tur: 'grup-tasi', oturum, grup: b.dataset.odGrup }); });
    el.querySelector('[data-od-yeni-grup]').onclick = () => { const k = satirKutusu() || kutusu(kaynak); kapat(); yeniGrup(k, oturum); };
    const c = el.querySelector('[data-od-gruptan-cikar]');
    if (c) c.onclick = () => { kapat(); degistir({ tur: 'grup-tasi', oturum, grup: null }); };
    return el;
  }

  return { bolumBagla, satirSurukle, yeniGrupSatiri, altMenu };
}
