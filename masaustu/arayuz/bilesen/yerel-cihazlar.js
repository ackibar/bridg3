// Ayarlar → "Cihazlar" (yalnız kendi sunucun modunda, ayar-al sunucuModu 'yerel'): bağlı bilgisayarlar ve telefonlar,
// bekleyen istekler (İzin ver / Reddet), "Cihaz ekle" paneli (QR + 6 rakam, 10 dk, tek kullanım). Ana süreç: ana/yerel-sunucu.js.
// Altında "Dışarıdan erişim" (tünel, ana/tunel.js): hızlı adres (varsayılan), "Kalıcı adres kur" (Cloudflare anahtarı),
// "Diğer yollar" altında Tailscale. Tünel bölümü ayrı kapta çizilir: liste yenilenirken yazılan anahtar silinmesin.

import { esc, once, bildir, hataBildir } from '../ortak.js';
import { t, anahtarVarMi } from '/ortak/dil/dil.js';

export const kodBicim = kod => `${String(kod).slice(0, 3)} ${String(kod).slice(3)}`;
export const kalanDakika = (bitis, simdi = Date.now()) => Math.max(0, Math.ceil((bitis - simdi) / 60000));

// Tünel durum satırının alt yazısı (durum: kapali | indiriliyor | aciliyor | acik | yeniden | hata).
export function tunelDurumMetni(d) {
  const durum = d?.durum || 'kapali';
  if (durum === 'acik' && d.adres) return t('masaustu.tunel.durum.acik', { adres: d.adres });
  if (durum === 'hata') {
    const k = `masaustu.tunel.neden.${d.neden}`;
    const neden = d.neden && anahtarVarMi(k) ? t(k) : t('masaustu.tunel.neden.bilinmiyor');
    return t('masaustu.tunel.durum.hata', { neden });
  }
  if (['indiriliyor', 'aciliyor', 'yeniden'].includes(durum)) return t(`masaustu.tunel.durum.${durum}`);
  return t('masaustu.tunel.durum.kapali');
}

// Eşleşme kodu görünümü (QR + 6 rakam + kalan süre). Ayarlar > Cihazlar ve ilk kurulum sihirbazının telefon adımı kullanır.
// kod: yerel-kod yanıtı ({ kod, qr_svg, bitis, adresler, port }); ek: altına eklenen hazır HTML (düğmeler).
export function kodKutusu(kod, ek = '') {
  const dk = kalanDakika(kod.bitis);
  const adres = (kod.adresler || []).map(a => `${a}:${kod.port}`).join(', ');
  return `<div class="yerel-ekle" style="display:flex;gap:18px;align-items:center;padding:12px 0">
      <div style="width:168px;height:168px;flex:none;border-radius:8px;overflow:hidden">${kod.qr_svg}</div>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0">
        <b class="mono" style="font-size:28px;letter-spacing:2px">${esc(kodBicim(kod.kod))}</b>
        <small>${esc(dk > 0 ? t('masaustu.yerel.kod_sure', { dk }) : t('masaustu.yerel.kod_bitti'))}</small>
        <small>${esc(t('masaustu.yerel.kod_ipucu'))}</small>
        ${adres ? `<small class="mono">${esc(t('masaustu.yerel.adres', { adres }))}</small>` : ''}
        ${ek}
      </div></div>`;
}

export function yerelCihazlar(kok, u) {
  if (!kok || u.ayar?.sunucuModu !== 'yerel' || !u.kopru.yerelCihazlar) return () => {};
  let liste = null, bekleyen = [], kod = null, sayac = null, yoklama = null;
  let tunelD = null, kaliciAcik = false;
  kok.innerHTML = '<div data-yerel-liste></div><div data-yerel-tunel></div>';
  const listeKok = kok.querySelector('[data-yerel-liste]');
  const tunelKok = kok.querySelector('[data-yerel-tunel]');

  const satir = (ad, alt, sag) => `<div class="ayar-satir"><span>${esc(ad)}${alt ? `<small>${esc(alt)}</small>` : ''}</span><span class="satir">${sag}</span></div>`;
  const dugme = (veri, metin) => `<button class="dugme kucuk" type="button" ${veri}>${esc(metin)}</button>`;
  const altYazi = c => [c.ip, c.son ? t('masaustu.yerel.son_gorulme', { once: once(c.son) }) : null].filter(Boolean).join(' · ');

  function kodPaneli() {
    if (!kod) return '';
    return kodKutusu(kod, `<span class="satir">${dugme('data-yerel-yeni', t('masaustu.yerel.yeni_kod'))}${dugme('data-yerel-kapat', t('ortak.kapat'))}</span>`);
  }

  function ciz() {
    const l = liste || { bilgisayarlar: [], telefonlar: [] };
    const bek = bekleyen.map(b => satir(t('masaustu.yerel.istek', { ad: b.ad }), b.ip, dugme(`data-yerel-karar="${esc(b.id)}" data-izin="false"`, t('masaustu.yerel.reddet')) + dugme(`data-yerel-karar="${esc(b.id)}" data-izin="true"`, t('masaustu.yerel.izin_ver')))).join('');
    const grup = (baslik, ogeler, tur) => `<h3 class="kart-baslik">${esc(baslik)}</h3>${ogeler.length ? ogeler.map(c => satir(c.ad, c.bu ? t('masaustu.yerel.bu_bilgisayar') : altYazi(c), c.bu ? '' : dugme(`data-yerel-kaldir="${esc(c.id)}" data-tur="${tur}"`, t('masaustu.yerel.cikar')))).join('') : `<p class="ipucu">${esc(t('masaustu.yerel.bos'))}</p>`}`;
    listeKok.innerHTML = `${bek}
      ${grup(t('masaustu.yerel.bilgisayarlar'), l.bilgisayarlar, 'bilgisayar')}
      ${grup(t('masaustu.yerel.telefonlar'), l.telefonlar, 'telefon')}
      ${kod ? kodPaneli() : `<div class="ayar-satir"><span>${esc(t('masaustu.yerel.ekle'))}<small>${esc(t('masaustu.yerel.ekle_alt'))}</small></span>${dugme('data-yerel-ekle', t('masaustu.yerel.ekle'))}</div>`}`;
    listeKok.querySelectorAll('[data-yerel-ekle], [data-yerel-yeni]').forEach(b => b.onclick = kodAl);
    listeKok.querySelector('[data-yerel-kapat]')?.addEventListener('click', () => { kod = null; ciz(); });
    listeKok.querySelectorAll('[data-yerel-karar]').forEach(b => b.onclick = async () => {
      try { await u.kopru.yerelKarar(b.dataset.yerelKarar, b.dataset.izin === 'true'); son = ''; await yenile(); } catch (e) { hataBildir(e); }
    });
    listeKok.querySelectorAll('[data-yerel-kaldir]').forEach(b => b.onclick = async () => {
      try { await u.kopru.yerelKaldir(b.dataset.tur, b.dataset.yerelKaldir); bildir(t('masaustu.yerel.cikarildi')); son = ''; await yenile(); } catch (e) { hataBildir(e); }
    });
  }

  // --- Dışarıdan erişim ---
  const SIMGE_DIS = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  const disDugme = (ad, metin) => `<button class="dugme kucuk" type="button" data-tunel-dis="${ad}">${esc(metin)} ${SIMGE_DIS}</button>`;

  function tunelCiz() {
    if (!u.kopru.yerelTunel) { tunelKok.innerHTML = ''; return; }
    const d = tunelD || { tur: 'hizli', durum: 'kapali' };
    // Yazılan değerler yeniden çizimde korunur.
    const eskiAdres = tunelKok.querySelector('[data-tunel-adres]')?.value;
    const eskiToken = tunelKok.querySelector('[data-tunel-token]')?.value;
    const tur = d.tur || 'kapali';
    const acDugme = tur === 'kapali' ? dugme('data-tunel-tur="hizli"', t('masaustu.tunel.ac')) : dugme('data-tunel-tur="kapali"', t('masaustu.tunel.kapat'));
    const turAd = tur === 'kapali' ? '' : `${t(`masaustu.tunel.tur.${tur}`)} · `;
    const kalici = tur === 'kalici' && d.kalici_adres
      ? satir(t('masaustu.tunel.kalici_kullaniliyor', { adres: d.kalici_adres }), '', dugme('data-tunel-kalici-ac', t('masaustu.tunel.kalici_kur')) + dugme('data-tunel-tur="hizli"', t('masaustu.tunel.hizliya_don')))
      : satir(t('masaustu.tunel.kalici_kur'), t('masaustu.tunel.kalici_alt'), dugme('data-tunel-kalici-ac', t('masaustu.tunel.kalici_kur')));
    const panel = !kaliciAcik ? '' : `<div class="yerel-tunel-kalici" style="display:flex;flex-direction:column;gap:8px;padding:12px 0">
        <small>${esc(t('masaustu.tunel.adim1'))}</small>
        <small>${esc(t('masaustu.tunel.adim2'))}</small>
        <small>${esc(t('masaustu.tunel.adim3', { port: d.port || '' }))}</small>
        <small>${esc(t('masaustu.tunel.adim4'))}</small>
        <span class="satir">${disDugme('cloudflare', t('masaustu.tunel.cloudflare_ac'))}</span>
        <label style="display:flex;flex-direction:column;gap:4px"><small>${esc(t('masaustu.tunel.token'))}</small>
          <textarea data-tunel-token rows="3" spellcheck="false" autocomplete="off" class="mono" placeholder="${esc(d.tokenVar ? t('masaustu.tunel.token_kayitli') : 'eyJ...')}"></textarea></label>
        <small>${esc(t('masaustu.tunel.token_not'))}</small>
        <label style="display:flex;flex-direction:column;gap:4px"><small>${esc(t('masaustu.tunel.adres'))}</small>
          <input data-tunel-adres type="url" spellcheck="false" autocomplete="off" placeholder="${esc(t('masaustu.tunel.adres_ornek'))}" value="${esc(d.kalici_adres || '')}"></label>
        <span class="satir">${dugme('data-tunel-kaydet', t('masaustu.tunel.kaydet'))}${dugme('data-tunel-vazgec', t('masaustu.tunel.vazgec'))}</span>
      </div>`;
    const tsYok = tur === 'tailscale' && d.durum === 'hata' && d.neden === 'tailscale_yok';
    const tsSag = (tur === 'tailscale' ? '' : dugme('data-tunel-tur="tailscale"', t('masaustu.tunel.tailscale_kullan'))) + (tsYok || tur !== 'tailscale' ? disDugme('tailscale', t('masaustu.tunel.tailscale_indir')) : '');
    tunelKok.innerHTML = `<h3 class="kart-baslik">${esc(t('masaustu.tunel.baslik'))}</h3>
      ${satir(t('masaustu.tunel.satir'), turAd + tunelDurumMetni(d), acDugme)}
      ${tur === 'hizli' || tur === 'kapali' ? `<p class="ipucu">${esc(t('masaustu.tunel.hizli_not'))}</p>` : ''}
      ${kalici}${panel}
      <details ${tur === 'tailscale' ? 'open' : ''}><summary><small>${esc(t('masaustu.tunel.diger'))}</small></summary>
        ${satir(t('masaustu.tunel.tur.tailscale'), t('masaustu.tunel.tailscale_alt'), tsSag)}
      </details>`;
    const ta = tunelKok.querySelector('[data-tunel-adres]'); if (ta && eskiAdres !== undefined) ta.value = eskiAdres;
    const tt = tunelKok.querySelector('[data-tunel-token]'); if (tt && eskiToken !== undefined) tt.value = eskiToken;
    tunelKok.querySelectorAll('[data-tunel-tur]').forEach(b => b.onclick = () => tunelAyarla({ tur: b.dataset.tunelTur }));
    tunelKok.querySelectorAll('[data-tunel-dis]').forEach(b => b.onclick = () => u.kopru.yerelTunelAc(b.dataset.tunelDis));
    tunelKok.querySelector('[data-tunel-kalici-ac]')?.addEventListener('click', () => { kaliciAcik = true; tunelCiz(); });
    tunelKok.querySelector('[data-tunel-vazgec]')?.addEventListener('click', () => { kaliciAcik = false; tunelKok.innerHTML = ''; tunelCiz(); });
    tunelKok.querySelector('[data-tunel-kaydet]')?.addEventListener('click', () => {
      const token = tunelKok.querySelector('[data-tunel-token]').value.trim();
      const adres = tunelKok.querySelector('[data-tunel-adres]').value.trim();
      // Anahtar boşsa ve önceden kayıtlıysa eskisi kalır (yalnız adres değişir).
      tunelAyarla({ tur: 'kalici', adres, ...(token ? { token } : {}) }, true);
    });
  }

  async function tunelAyarla(yama, kalici = false) {
    try {
      await u.kopru.yerelTunelAyar(yama);
      if (kalici) { kaliciAcik = false; tunelKok.innerHTML = ''; bildir(t('masaustu.tunel.kaydedildi')); }
      await tunelYenile();
    } catch (e) { hataBildir(e); }
  }
  async function tunelYenile() {
    try { tunelD = await u.kopru.yerelTunel?.(); } catch {}
    tunelCiz();
  }

  async function kodAl() {
    try { kod = await u.kopru.yerelKod(); ciz(); } catch (e) { hataBildir(e); }
  }
  let son = '';
  async function yenile() {
    try { [liste, bekleyen] = await Promise.all([u.kopru.yerelCihazlar(), u.kopru.yerelBekleyen()]); } catch {}
    const imza = JSON.stringify([liste, bekleyen]);
    // Değişmediyse yeniden çizilmez (QR paneli ve tıklamalar yerinde kalsın).
    if (imza !== son || !listeKok.firstElementChild?.matches?.('.ayar-satir, h3')) { son = imza; ciz(); }
  }

  listeKok.innerHTML = `<p class="ipucu">${esc(t('ortak.yukleniyor'))}</p>`;
  yenile();
  tunelYenile();
  // Kalan süre dakikada bir; liste ve bekleyenler 3 sn'de bir (yalnız ekran görünürken).
  const gorunur = () => kok.isConnected && !document.hidden && !kok.closest?.('[hidden]');
  sayac = setInterval(() => { if (kod && gorunur()) ciz(); }, 30e3);
  yoklama = setInterval(() => { if (gorunur()) yenile(); }, 3e3);
  const birak = u.kopru.onYerelBekleyen?.(() => yenile());
  // Tünel durumu değişince (adres geldi, koptu, indiriliyor) ana süreç haber verir.
  const birakTunel = u.kopru.onYerelTunel?.(d => { tunelD = { ...(tunelD || {}), ...d }; tunelCiz(); });
  return () => { clearInterval(sayac); clearInterval(yoklama); birak?.(); birakTunel?.(); };
}
