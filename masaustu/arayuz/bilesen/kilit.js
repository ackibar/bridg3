// Kilit ekranı (ana/kilit.js): "Kilitle"de ve isteğe bağlı boşta / uyku kilidinde (ve kilitli kapanmış uygulamanın
// açılışında). Touch ID (Mac) ya da Windows Hello, "Touch ID / Hello ile aç" anahtarı açıksa sorulur, değilse (ya da
// kişi isterse) PIN. PIN yoksa ve biyometriyle de açılamıyorsa (ilk kurulum) burada PIN oluşturulur. Açılınca arayüz baştan
// yüklenir. Ayrıca Ayarlar'daki "Kilit ve PIN" bölümü.

import { esc, simge, LOGO, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const BIYOMETRI_AD = { touchid: 'Touch ID', hello: 'Windows Hello' };

// Kilit hatası kodu ({ hata: 'pin_yanlis' | 'pin_bekle' | ... }) → metin.
const hataMetni = r => t(`masaustu.kilit.hata.${r.hata}`, { saniye: r.saniye || 0 });

// kok: tam pencere; kopru: window.kopru; d: kilitDurum() (düz: { biyometri, pin, bio, pinOlustur }). Açılınca location.reload().
export function kilitEkrani(kok, kopru, d) {
  const AD = 'Bridg3';
  let pinKip = false;
  kok.innerHTML = `<div class="kilit serit-ust"></div><div class="kilit-ic" role="dialog" aria-modal="true" aria-labelledby="kilitBaslik">
    <div class="kilit-logo">${LOGO}</div>
    <h1 id="kilitBaslik">${t('masaustu.kilit.kilitli')}</h1>
    <div class="kilit-dogrula" id="kilitDogrula"></div></div>`;
  const alan = kok.querySelector('#kilitDogrula');

  const acildi = r => { if (r?.hata) { hataGoster(hataMetni(r)); return false; } location.reload(); return true; };
  function hataGoster(m) { const h = alan.querySelector('.kilit-hata'); if (h) { h.textContent = m; h.hidden = !m; } }

  async function biyometriIle() {
    hataGoster('');
    try { acildi(await kopru.kilitAc()); }
    catch { hataGoster(t('masaustu.kilit.biyometri_gecmedi', { ad: BIYOMETRI_AD[d.biyometri] })); }
  }

  function ciz() {
    // Biyometri yalnız anahtar açıksa (kapalıyken kayıtlı her parmak geçerdi).
    const kBio = !!d.biyometri && d.bio;
    const bio = kBio && !pinKip;
    const pinVar = d.pin, olustur = d.pinOlustur;
    alan.innerHTML = bio
      ? `<button type="button" class="dugme ana genis" id="kilitBio">${simge(d.biyometri === 'touchid' ? 'parmak' : 'kilit', 18)}${t('masaustu.kilit.biyometri_ac', { yontem: BIYOMETRI_AD[d.biyometri] })}</button>
         ${pinVar ? `<button type="button" class="dugme-metin" id="kilitPinKip">${t('masaustu.kilit.pin_kullan')}</button>` : ''}`
      : olustur
        ? `<p class="ipucu">${t('masaustu.kilit.pin_olustur_ipucu', { ad: AD })}</p>
           <input class="girdi pin" id="pin1" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="${esc(t('masaustu.kilit.pin_yeni'))}" aria-label="${esc(t('masaustu.kilit.pin_yeni'))}">
           <input class="girdi pin" id="pin2" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="${esc(t('masaustu.kilit.pin_tekrar'))}" aria-label="${esc(t('masaustu.kilit.pin_tekrar'))}">
           <button type="button" class="dugme ana genis" id="kilitOlustur">${t('masaustu.kilit.pin_olustur')}</button>`
        : pinVar
          ? `<input class="girdi pin" id="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="${esc(t('masaustu.kilit.pin'))}" aria-label="${esc(t('masaustu.kilit.pin_etiket', { ad: AD }))}">
             <button type="button" class="dugme ana genis" id="kilitPin">${t('masaustu.kilit.ac')}</button>
             ${kBio ? `<button type="button" class="dugme-metin" id="kilitBioKip">${t('masaustu.kilit.biyometri_kullan', { yontem: BIYOMETRI_AD[d.biyometri] })}</button>` : ''}`
          : `<p class="ipucu">${t('masaustu.kilit.yontem_yok', { ad: AD })}</p>`;
    alan.insertAdjacentHTML('beforeend', '<p class="kilit-hata" role="alert" hidden></p>');
    const q = s => alan.querySelector(s);
    if (q('#kilitBio')) q('#kilitBio').onclick = biyometriIle;
    if (q('#kilitPinKip')) q('#kilitPinKip').onclick = () => { pinKip = true; ciz(); };
    if (q('#kilitBioKip')) q('#kilitBioKip').onclick = () => { pinKip = false; ciz(); };
    const pin = q('#pin');
    if (pin) {
      const gonder = async () => {
        if (!pin.value) return;
        q('#kilitPin').disabled = true;
        try { if (!acildi(await kopru.kilitAc({ pin: pin.value }))) { pin.value = ''; pin.focus(); } } catch (e) { hataGoster(String(e.message || e)); }
        q('#kilitPin').disabled = false;
      };
      q('#kilitPin').onclick = gonder;
      pin.onkeydown = e => { if (e.key === 'Enter') gonder(); };
      pin.focus();
    }
    if (q('#kilitOlustur')) {
      const p1 = q('#pin1'), p2 = q('#pin2');
      const gonder = async () => {
        if (!/^\d{4,12}$/.test(p1.value)) return hataGoster(t('masaustu.kilit.hata.pin_bicim'));
        if (p1.value !== p2.value) return hataGoster(t('masaustu.kilit.pin_eslesmiyor'));
        try { acildi(await kopru.kilitAc({ yeniPin: p1.value })); } catch (e) { hataGoster(String(e.message || e)); }
      };
      q('#kilitOlustur').onclick = gonder;
      p2.onkeydown = e => { if (e.key === 'Enter') gonder(); };
      p1.focus();
    }
  }

  // Biyometri açıksa kendiliğinden sorulmaz (kilit ekranı görünsün); düğmeyle istenir.
  ciz();
}

// Ayarlar → Kilit ve PIN: PIN belirle / değiştir, "Touch ID / Hello ile aç" anahtarı, boşta kilit süresi
// (varsayılan kapalı), ekran kilidi / uykuda kilit (varsayılan kapalı). el: kart; u: uygulama durumu.
export async function kilitAyari(el, u) {
  let d;
  try { d = await u.kopru.kilitDurum(); } catch { el.innerHTML = ''; return; }
  const ben = { ad: 'Bridg3', pin: d.pin, biyometri: d.bio };
  const sure = u.ayar.kilitSure || 0, uyku = u.ayar.kilitUyku === true;
  const bio = d.biyometri ? BIYOMETRI_AD[d.biyometri] : null;
  const ikili = (veri, acik, ad) => `<span class="secim" role="radiogroup" aria-label="${esc(ad)}">${[true, false].map(v => `<button type="button" role="radio" aria-checked="${acik === v}" ${veri}="${v}">${t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali')}</button>`).join('')}</span>`;
  el.innerHTML = `<p class="ipucu" style="margin:0">${bio ? t('masaustu.kilit.ayar_ipucu_bio', { yontem: bio }) : t('masaustu.kilit.ayar_ipucu_pin')}</p>
    <div class="ayar-satir"><span>${t('masaustu.kilit.ayar_pin', { ad: esc(ben.ad) })}<small>${ben.pin ? t('masaustu.kilit.ayar_pin_var') : t('masaustu.kilit.ayar_pin_yok')}</small></span>
      <button class="dugme kucuk" type="button" id="pinAc">${ben.pin ? t('masaustu.kilit.pin_degistir') : t('masaustu.kilit.pin_belirle')}</button></div>
    <div class="satir pin-form" id="pinForm" hidden>
      ${ben.pin ? `<input class="girdi pin" id="pinEski" type="password" inputmode="numeric" maxlength="12" placeholder="${esc(t('masaustu.kilit.pin_eski'))}" aria-label="${esc(t('masaustu.kilit.pin_eski'))}">` : ''}
      <input class="girdi pin" id="pinYeni" type="password" inputmode="numeric" maxlength="12" placeholder="${esc(t('masaustu.kilit.pin_yeni'))}" aria-label="${esc(t('masaustu.kilit.pin_yeni'))}">
      <input class="girdi pin" id="pinTekrar" type="password" inputmode="numeric" maxlength="12" placeholder="${esc(t('masaustu.kilit.pin_tekrar'))}" aria-label="${esc(t('masaustu.kilit.pin_tekrar'))}">
      <button class="dugme kucuk ana" type="button" id="pinKaydet">${t('ortak.kaydet')}</button></div>
    ${bio ? `<div class="ayar-satir"><span>${t('masaustu.kilit.ayar_bio', { yontem: bio, ad: esc(ben.ad) })}<small>${t('masaustu.kilit.ayar_bio_alt', { yontem: bio })}</small></span>${ikili('data-kilit-bio', ben.biyometri, t('masaustu.kilit.ayar_bio', { yontem: bio, ad: ben.ad }))}</div>` : ''}
    <div class="ayar-satir"><span>${t('masaustu.kilit.ayar_bosta')}<small>${t('masaustu.kilit.ayar_bosta_alt')}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.kilit.ayar_bosta'))}">${[0, 5, 15, 30, 60].map(dk => `<button type="button" role="radio" aria-checked="${sure === dk}" data-kilit-sure="${dk}">${dk ? t('masaustu.kilit.dakika', { n: dk }) : t('masaustu.ayarlar.kapali')}</button>`).join('')}</span></div>
    <div class="ayar-satir"><span>${t('masaustu.kilit.ayar_uyku')}<small>${t('masaustu.kilit.ayar_uyku_alt')}</small></span>${ikili('data-kilit-uyku', uyku, t('masaustu.kilit.ayar_uyku'))}</div>`;
  el.querySelector('#pinAc').onclick = () => { const f = el.querySelector('#pinForm'); f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input').focus(); };
  el.querySelector('#pinKaydet').onclick = async () => {
    const yeni = el.querySelector('#pinYeni').value, tekrar = el.querySelector('#pinTekrar').value, eski = el.querySelector('#pinEski')?.value;
    if (!/^\d{4,12}$/.test(yeni)) return hataBildir(t('masaustu.kilit.hata.pin_bicim'));
    if (yeni !== tekrar) return hataBildir(t('masaustu.kilit.pin_eslesmiyor'));
    try {
      const r = await u.kopru.pinDegistir({ ...(eski !== undefined ? { eski } : {}), yeni });
      if (r?.hata) return hataBildir(hataMetni(r));
      bildir(t('masaustu.kilit.pin_kaydedildi'));
      kilitAyari(el, u);
    } catch (e) { hataBildir(e); }
  };
  el.querySelectorAll('[data-kilit-sure]').forEach(b => b.onclick = async () => {
    try { u.ayar = await u.kopru.ayarYaz({ kilitSure: Number(b.dataset.kilitSure) }); kilitAyari(el, u); } catch (e) { hataBildir(e); }
  });
  el.querySelectorAll('[data-kilit-uyku]').forEach(b => b.onclick = async () => {
    try { u.ayar = await u.kopru.ayarYaz({ kilitUyku: b.dataset.kilitUyku === 'true' }); kilitAyari(el, u); } catch (e) { hataBildir(e); }
  });
  el.querySelectorAll('[data-kilit-bio]').forEach(b => b.onclick = async () => {
    if (b.getAttribute('aria-checked') === 'true') return;
    try {
      const r = await u.kopru.biyometriAyarla(b.dataset.kilitBio === 'true');
      if (r?.hata) return hataBildir(hataMetni(r));
      kilitAyari(el, u);
    } catch (e) { hataBildir(e); }
  });
}
