// Ana ekrandan açılan bölümler: Uzak erişim (#uzak), Acil çıkış (#acil, #acil/at/<makine>), Rutinler (rutinler.js)
// ve Dosyalar (dosyalar.js). Terminal: terminal.js.

import { api, esc, toast, imzaliApi } from './depo.js';
import { parmakIziIste } from './kilit.js';
import { erisimSeritleri, erisimSatirlari, erisimBagla } from './erisim.js';
import { simge, geriDugmesi } from './simge.js';
import { t, tarihSaat, etkinDil } from './dil/dil.js';

// --- Uzak erişim: Mac'in RustDesk / SSH durumu, aç-kapat ve bekleyen istekler ---

export function uzakEkrani(kok, u) {
  let imza = '';
  function ciz() {
    const d = u.durum;
    const govde = !d ? `<p class="bos">${t('ortak.yukleniyor')}</p>` : `
      ${erisimSeritleri(d)}
      ${erisimSatirlari(d) || `<p class="bos">${t('uzak.yonetici_yok')}</p>`}
      <p class="ipucu">${t('uzak.ipucu')}</p>`;
    // Canlı güncellemede yalnız içerik değiştiyse yeniden çizilir (seçilen süre kaybolmasın).
    if (govde === imza) return;
    imza = govde;
    kok.innerHTML = `<div class="ust">${geriDugmesi()}<h1>${t('uzak.baslik')}</h1></div>${govde}`;
    kok.querySelector('.geri').onclick = () => u.git('');
    if (d) erisimBagla(kok, u);
  }
  ciz();
  return { durumGeldi: ciz };
}

// --- Acil çıkış (tasarim/Telefon-Acil) ---
// Cihazı at: parmak izi → "… bütün anahtarları iptal edilecek. Emin misin?" → "Evet, at" → sonuç (Tailscale tarifi).
// Tam kilit: parmak izi → uyarı ("Geri açmak için Mac'in başında olman gerekecek") → 3 saniye basılı tutma.
// İkisi de tek basışta çalışmaz. Acil durdurma (yalnız durdurur, SSH'ye dokunmaz) altta ayrıca durur.
// secim: bildirimden gelinince seçili makine (#acil/at/<makine>).

const TAILSCALE_PANELI = 'https://login.tailscale.com/admin/machines';
const TUTMA_MS = 3000;
const SILAH_MS = 60 * 1000; // parmak izinden sonra basılı tutma için süre

// "Cihazı at" seçenekleri: fiziksel makineler (anahtarı olan) ve bu telefon dışındaki telefonlar.
function atilabilirler(d) {
  const makineler = (d?.makineler || []).filter(m => m.anahtarli !== false)
    .map(m => ({ tur: 'makine', id: `m:${m.ad}`, ad: m.ad, alt: m.cihazlar.join(' · '), m }));
  // Bridg3 masaüstü kaydı (uzak terminal, Windows Hello) da telefon gibi atılır; etiketi "Masaüstü".
  const telefonlar = (d?.telefonlar || []).filter(x => !x.ben).map(x => ({ tur: 'telefon', id: `t:${x.id}`, ad: x.ad, alt: t(x.tur === 'masaustu' ? 'acil.at.masaustu' : 'acil.at.telefon'), t: x }));
  return [...makineler, ...telefonlar];
}
// Tamlayan eki (yalnız Türkçe): "PC1'in", "Win'in"; harfle bitmeyen adda "… cihazının". Öbür dillerde ad olduğu gibi.
function tamlayan(ad) {
  if (etkinDil() !== 'tr') return ad;
  const k = ad.toLocaleLowerCase('tr-TR'), sesliler = 'aeıioöuü', son = k.slice(-1);
  const sesli = [...k].reverse().find(c => sesliler.includes(c));
  if (!sesli || !/\p{L}/u.test(son)) return `${ad} cihazının`;
  const ek = { a: 'ın', ı: 'ın', e: 'in', i: 'in', o: 'un', u: 'un', ö: 'ün', ü: 'ün' }[sesli];
  return `${ad}'${sesliler.includes(son) ? 'n' : ''}${ek}`;
}
const evSahibi = d => d?.cihazlar?.find(c => c.erisim)?.ad || null;
const saatTarih = z => tarihSaat(z, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function acilEkrani(kok, u, secim = null) {
  let secili = secim ? `m:${secim}` : null;
  let adim = 'liste'; // liste | at-onay | at-sonuc | kilit-sonuc
  let sonuc = null, silahli = 0, mesgul = false;
  const sec = () => {
    const l = atilabilirler(u.durum);
    return l.find(x => x.id === secili) || l[0] || null;
  };
  const tamKilitAcik = () => !!(u.durum?.tamKilit || u.durum?.cihazlar?.some(c => c.erisim?.ssh_kilitli));

  function listeCiz() {
    const d = u.durum, l = atilabilirler(d), s = sec();
    const kilitli = tamKilitAcik(), hazir = !kilitli && Date.now() - silahli < SILAH_MS;
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('acil.geri_ana'))}</div>
      <h1 class="buyuk-baslik">${t('acil.baslik')}</h1>
      <p class="alt-yazi">${t('acil.alt_yazi')}</p>

      <div class="kart acil-kart">
        <h3>${t('acil.at.baslik')}</h3>
        <p>${t('acil.at.aciklama')}</p>
        <div class="cihaz-listesi" role="radiogroup" aria-label="${esc(t('acil.at.liste_aria'))}">
          ${l.length ? l.map(x => `<button type="button" class="cihaz-sec" role="radio" aria-checked="${x.id === s?.id}" data-sec="${esc(x.id)}">
            <span class="daire ${x.id === s?.id ? 'sec' : ''}"></span><b>${esc(x.ad)}</b><span>${esc(x.alt)}</span></button>`).join('')
            : `<p class="bos">${t('acil.at.bos')}</p>`}
        </div>
        <button class="dugme buyuk turuncu" id="at" type="button" ${s ? '' : 'disabled'}>${s ? t('acil.at.dugme', { ad: esc(s.ad) }) : t('acil.at.baslik')}</button>
      </div>

      <div class="kart tehlike-kart">
        <h3>${t('acil.tam_kilit.baslik')}</h3>
        <p>${t('acil.tam_kilit.aciklama')}</p>
        ${kilitli
          ? `<div class="uyari-kutu">${simge('kilit', 18)}<span>${t('acil.tam_kilit.devrede', { zaman: d?.tamKilit?.zaman ? ` (${esc(saatTarih(d.tamKilit.zaman))})` : '' })}</span></div>`
          : `<div class="uyari-kutu ${hazir ? 'vurgulu' : ''}">${simge('uyari', 18)}<span>${t('acil.tam_kilit.uyari')}</span></div>
        ${hazir
          ? `<button class="dugme buyuk basili-tut" id="tut" type="button"><i></i><b>${t('acil.tam_kilit.basili_tut')}</b></button>
             <p class="ipucu">${t('acil.tam_kilit.dogrulandi')}</p>`
          : `<button class="dugme buyuk basili-tut" id="kilitBasla" type="button"><b>${simge('parmak', 20)}${t('acil.tam_kilit.basla')}</b></button>`}`}
      </div>

      <div class="kart dikey">
        <h3>${t('acil.durdur.baslik')}</h3>
        <p>${t('acil.durdur.aciklama')}</p>
        <button class="dugme tehlike buyuk" id="acil" type="button" ${d?.acil ? 'disabled' : ''}>${d?.acil ? t('acil.durdur.acik') : t('acil.durdur.dugme')}</button>
      </div>`;
    kok.querySelector('.geri').onclick = () => u.git('');
    kok.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => { secili = b.dataset.sec; ciz(); });
    kok.querySelector('#at')?.addEventListener('click', async () => {
      const x = sec();
      if (!x) return;
      try { await parmakIziIste(t('acil.at.dugme', { ad: x.ad })); secili = x.id; adim = 'at-onay'; ciz(); }
      catch (e) { toast(hataMetni(e)); }
    });
    kok.querySelector('#kilitBasla')?.addEventListener('click', async () => {
      try { await parmakIziIste(t('acil.tam_kilit.baslik')); silahli = Date.now(); ciz(); setTimeout(() => { if (adim === 'liste') ciz(); }, SILAH_MS + 100); }
      catch (e) { toast(hataMetni(e)); }
    });
    const tut = kok.querySelector('#tut');
    if (tut) basiliTut(tut, tamKilitGonder);
    kok.querySelector('#acil').onclick = async () => {
      if (!confirm(t('acil.durdur.onay'))) return;
      try { await api('POST', '/t/acil'); toast(t('acil.durdur.acildi')); u.git(''); } catch (e) { toast(e.message); }
    };
  }

  // 3 saniye basılı tutulunca iş çalışır; erken bırakmak ya da parmağı kaydırmak iptal eder.
  function basiliTut(b, is) {
    let zaman = null;
    const iptal = () => { clearTimeout(zaman); zaman = null; b.classList.remove('tutuluyor'); };
    const basla = e => {
      if (zaman || mesgul) return;
      e.preventDefault();
      b.classList.add('tutuluyor');
      zaman = setTimeout(() => { zaman = null; b.classList.remove('tutuluyor'); b.classList.add('doldu'); is(); }, TUTMA_MS);
    };
    b.addEventListener('pointerdown', basla);
    for (const o of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(o, iptal);
    b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) basla(e); });
    b.addEventListener('keyup', iptal);
    b.addEventListener('contextmenu', e => e.preventDefault());
  }

  async function tamKilitGonder() {
    mesgul = true;
    try {
      await imzaliApi('/t/acil', { tam: true }, { tur: 'tam_kilit' });
      adim = 'kilit-sonuc'; silahli = 0;
    } catch (e) { toast(hataMetni(e)); }
    mesgul = false;
    ciz();
  }

  function atOnayCiz() {
    const x = sec();
    if (!x) { adim = 'liste'; return listeCiz(); }
    const makine = x.tur === 'makine';
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('ortak.vazgec'))}</div>
      <div class="buyuk-simge turuncu-ton">${simge('uyari', 30)}</div>
      <h1 class="buyuk-baslik">${t('acil.at_onay.baslik', { ad: esc(tamlayan(x.ad)) })}</h1>
      <div class="bilgi-tablo">
        ${makine ? `<div><span>${t('acil.at_onay.kimlikler')}</span>${esc(x.m.cihazlar.join(', '))}</div>
        <div><span>${t('acil.at_onay.ssh')}</span>${t('acil.at_onay.ssh_cikar', { ev: esc(evSahibi(u.durum) || 'Mac') })}</div>
        <div><span>RustDesk</span>${t('acil.at_onay.kapanir')}</div>` : `<div><span>${t('acil.at_onay.telefon')}</span>${esc(x.ad)}</div><div><span>${t('acil.at_onay.anahtari')}</span>${t('acil.at_onay.iptal_edilir')}</div>`}
        <div><span>${t('acil.at_onay.geri_donus')}</span>${t('acil.at_onay.yeniden')}</div>
      </div>
      <p class="ipucu">${t('acil.at_onay.obur')}</p>
      <div class="alt-sabit"><button class="dugme turuncu buyuk" id="evet" type="button">${t('acil.at_onay.evet')}</button>
        <button class="dugme buyuk ikinci" id="vazgec" type="button">${t('ortak.vazgec')}</button></div>`;
    const geri = () => { adim = 'liste'; ciz(); };
    kok.querySelector('.geri').onclick = geri;
    kok.querySelector('#vazgec').onclick = geri;
    kok.querySelector('#evet').onclick = async e => {
      e.currentTarget.disabled = true; mesgul = true;
      try {
        const ev = evSahibi(u.durum);
        const alan = makine ? { tur: 'cihaz_at', makine: x.m.ad, cihazlar: x.m.cihazlar, ...(ev && { cihaz: ev }) } : { tur: 'cihaz_at', hedef_telefon: x.t.id };
        const { tur: _t, ...govde } = alan;
        sonuc = { ...(await imzaliApi('/t/cihaz-at', govde, alan)), ad: x.ad };
        adim = 'at-sonuc';
      } catch (h) { toast(hataMetni(h)); }
      mesgul = false;
      ciz();
    };
  }

  function atSonucCiz() {
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('acil.geri_ana'))}</div>
      <div class="buyuk-simge mavi-ton">${simge('kalkan', 30)}</div>
      <h1 class="buyuk-baslik">${t('acil.at_sonuc.baslik', { ad: esc(sonuc.ad) })}</h1>
      <p class="alt-yazi">${sonuc.tur === 'makine'
        ? `${t('acil.at_sonuc.makine', { cihazlar: esc(sonuc.cihazlar.join(', ')) })}${sonuc.komut ? t('acil.at_sonuc.komut', { ev: esc(sonuc.ev) }) : ''}`
        : t('acil.at_sonuc.telefon')} ${t('acil.at_sonuc.geri_donus')}</p>
      <div class="kart dikey"><p>${t('acil.at_sonuc.tailscale', { ad: esc(tamlayan(sonuc.ad)) })}</p>
        <a class="dugme buyuk" href="${TAILSCALE_PANELI}" target="_blank" rel="noopener">${simge('ileri', 18)}${t('acil.at_sonuc.panel')}</a></div>
      <div class="alt-sabit"><button class="dugme ana buyuk" id="tamam" type="button">${t('ortak.tamam')}</button></div>`;
    const bitir = () => { adim = 'liste'; sonuc = null; u.git(''); };
    kok.querySelector('.geri').onclick = bitir;
    kok.querySelector('#tamam').onclick = bitir;
  }

  function kilitSonucCiz() {
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('acil.geri_ana'))}</div>
      <div class="buyuk-simge kirmizi-ton">${simge('kilit', 30)}</div>
      <h1 class="buyuk-baslik">${t('acil.kilit_sonuc.baslik')}</h1>
      <p class="alt-yazi">${t('acil.kilit_sonuc.aciklama')}</p>
      <div class="uyari-kutu">${simge('uyari', 18)}<span>${t('acil.kilit_sonuc.uyari')}</span></div>
      <div class="alt-sabit"><button class="dugme buyuk" id="tamam" type="button">${t('acil.kilit_sonuc.ana')}</button></div>`;
    const bitir = () => { adim = 'liste'; u.git(''); };
    kok.querySelector('.geri').onclick = bitir;
    kok.querySelector('#tamam').onclick = bitir;
  }

  function ciz() {
    if (adim === 'at-onay') return atOnayCiz();
    if (adim === 'at-sonuc') return atSonucCiz();
    if (adim === 'kilit-sonuc') return kilitSonucCiz();
    listeCiz();
  }
  ciz();
  // Canlı güncellemede yalnız liste adımında ve iş sürmüyorken, değişen bir şey varsa yeniden çizilir.
  let imza = '';
  const imzaAl = () => JSON.stringify([u.durum?.acil, u.durum?.tamKilit, atilabilirler(u.durum).map(x => x.id + x.alt), u.durum?.cihazlar?.map(c => c.erisim?.ssh_kilitli)]);
  imza = imzaAl();
  return { durumGeldi: () => { const y = imzaAl(); if (y !== imza && adim === 'liste' && !mesgul) { imza = y; ciz(); } } };
}

const hataMetni = e => (e?.name === 'NotAllowedError' ? t('acil.parmak_izi_iptal') : e?.message || String(e));

// --- Rutinler: rutinler.js ---

export { rutinlerEkrani, rutinYeniEkrani } from './rutinler.js';

// --- Dosyalar: dosyalar.js ---

export { dosyalarEkrani } from './dosyalar.js';
