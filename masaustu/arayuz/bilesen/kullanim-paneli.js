// Sol simge menüsünde kalan kullanım simgesi: üstüne gelince (ya da odaklanınca / tıklayınca) küçük panel açılır; Hesap 1,
// Ek hesap ve Gemini için 5 saatlik ve haftalık kalan yüzde ile sıfırlanma saati. Ölçüm eskiyse "bilinmiyor". OpenCode en altta, API bakiyesiyle. Fare
// simgeden ve panelden çekilince kapanır. Veri: kopru.kullanimOzet (ana/kullanim.js; cihazlar bilgisi, 30 sn önbellek).

import { esc, hesapAdi, hesapRengi, once, genislikleriVer } from '../ortak.js';
import { t, saat, tarihSaat } from '/ortak/dil/dil.js';
import { kotaKalan, kotaRenk } from './kota-renk.js';

const ACMA_MS = 120, KAPAMA_MS = 220;

// Sıfırlanma anı: bugün içindeyse yalnız saat, değilse gün ve saat.
function sifirAn(an, simdi = Date.now()) {
  const gun = new Date(simdi).toDateString() === new Date(an).toDateString();
  return gun ? saat(an) : tarihSaat(an, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

export function pencereHtml(ad, w, simdi) {
  if (w?.yuzde == null) return `<div class="kp-pencere bilinmiyor"><span class="kp-ad">${esc(ad)}</span><span class="kp-deger">${t('masaustu.kullanim.bilinmiyor')}</span></div>`;
  const kalan = kotaKalan(w.yuzde);
  const renk = kotaRenk(kalan);
  return `<div class="kp-pencere"><span class="kp-ad">${esc(ad)}</span><span class="kp-deger ${renk}">${t('masaustu.kullanim.kalan', { n: kalan })}</span>
    <div class="kp-cubuk ${renk}"><i data-y="${kalan}"></i></div>
    ${w.sifirlanma ? `<span class="kp-sifir">${esc(t('masaustu.kullanim.sifirlanir', { saat: sifirAn(w.sifirlanma, simdi) }))}</span>` : ''}</div>`;
}

// OpenCode: yüzde yerine OpenRouter kalan bakiyesi (dolar).
export function apiBakiyeHtml(b) {
  const ad = `<span class="kp-ad">${t('masaustu.kullanim.api_bakiyesi')}</span>`;
  if (!Number.isFinite(b?.kalan)) return `<div class="kp-pencere bilinmiyor">${ad}<span class="kp-deger">${t('masaustu.kullanim.bilinmiyor')}</span></div>`;
  return `<div class="kp-pencere">${ad}<span class="kp-deger ${b.uyari ? 'kirmizi' : 'acik-yesil'}">$${b.kalan.toFixed(2)}</span></div>`;
}

// OpenRouter ücretsiz modellerin günlük çağrı sınırı (1000): kalan çağrı ve gece yarısı sıfırlanma.
export function gunlukCagriHtml(g) {
  const ad = t('masaustu.kullanim.gunluk_cagri');
  if (!Number.isFinite(g?.istek) || !(g?.sinir > 0)) return pencereHtml(ad, null);
  const kalan = Math.max(0, g.sinir - g.istek), oran = Math.round((kalan / g.sinir) * 100), renk = kotaRenk(oran);
  return `<div class="kp-pencere"><span class="kp-ad">${esc(ad)}</span><span class="kp-deger ${renk}">${esc(t('masaustu.kullanim.cagri_kaldi', { n: kalan, sinir: g.sinir }))}</span>
    <div class="kp-cubuk ${renk}"><i data-y="${oran}"></i></div></div>`;
}

export function kullanimPaneli(u, menu) {
  const d = document.createElement('button');
  d.type = 'button';
  d.className = 'kp-dugme alt';
  d.setAttribute('aria-label', t('masaustu.kullanim.baslik'));
  d.setAttribute('aria-haspopup', 'dialog');
  d.setAttribute('aria-expanded', 'false');
  d.innerHTML = SIMGE;
  menu.append(d);
  const pano = document.createElement('div');
  pano.className = 'kp-pano';
  pano.setAttribute('role', 'dialog');
  pano.setAttribute('aria-label', t('masaustu.kullanim.baslik'));
  pano.hidden = true;
  document.body.append(pano);

  let zaman = null, istek = 0;
  async function doldur() {
    const n = ++istek;
    if (!pano.innerHTML) pano.innerHTML = `<div class="kp-bas">${t('masaustu.kullanim.baslik')}</div><p class="ipucu">${t('masaustu.kullanim.yukleniyor')}</p>`;
    let v;
    try { v = await u.kopru.kullanimOzet(); }
    catch (e) { if (n === istek) pano.innerHTML = `<div class="kp-bas">${t('masaustu.kullanim.baslik')}</div><p class="ipucu">${esc(t('masaustu.kullanim.alinamadi', { hata: String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))}</p>`; return; }
    if (n !== istek) return;
    const simdi = v.simdi || Date.now(), liste = (v.hesaplar || []).map(h => ({ ...h, ad: hesapAdi(h.ad) }));
    pano.innerHTML = `<div class="kp-bas">${t('masaustu.kullanim.baslik')}</div>
      ${liste.map(h => `<section class="kp-hesap"><div class="kp-hesap-bas"><span class="nokta kucuk ${hesapRengi(liste, h.id)}"></span><b>${esc(h.ad)}</b>
        ${h.zaman ? `<span class="kp-olcum" title="${esc(tarihSaat(h.zaman))}">${esc(t('masaustu.kullanim.olculdu', { zaman: once(h.zaman, simdi) }))}</span>` : ''}</div>
        ${h.dolu ? `<div class="kp-dolu">${esc(t('masaustu.kullanim.dolu', { saat: sifirAn(h.dolu, simdi) }))}</div>` : ''}
        ${h.tur === 'opencode' ? apiBakiyeHtml(h.bakiye) + gunlukCagriHtml(h.gunluk) : pencereHtml(t('masaustu.kullanim.bes_saat'), h.bes, simdi) + pencereHtml(t('masaustu.kullanim.haftalik'), h.yedi, simdi)}</section>`).join('')
        || `<p class="ipucu">${t('masaustu.kota.kullanim_yok')}</p>`}
      <div class="kp-tahmin" id="kpTahmin"></div><button type="button" class="dugme kucuk" id="kpMaliyet">${t('masaustu.kullanim.maliyet')}</button><div id="kpMaliyetIcerik"></div>`;
    try {
      const tahmin = await u.kopru.kullanimTahmin();
      if (n === istek) pano.querySelector('#kpTahmin').innerHTML = tahmin.filter(x => x.tahmin).map(x => `<p>${esc(t('masaustu.kullanim.hesap', { n: x.hesap }))}: ${esc(t('masaustu.kullanim.tahmini_kalan', { yuzde: x.yuzde, n: x.kalan.toLocaleString() }))}</p>`).join('');
    } catch {}
    pano.querySelector('#kpMaliyet').onclick = async () => {
      const el = pano.querySelector('#kpMaliyetIcerik');
      if (el.dataset.yuklendi) { el.hidden = !el.hidden; return; }
      el.dataset.yuklendi = '1'; el.innerHTML = `<p class="ipucu">${t('masaustu.kullanim.yukleniyor')}</p>`;
      try {
        const rapor = await u.kopru.tokenMaliyet();
        el.innerHTML = `<h4>${t('masaustu.kullanim.haftalik_dagilim')}</h4>${rapor.haftalik.map(g => `<p>${esc(g.gun)} · ${esc(t('masaustu.kullanim.token', { n: g.token.toLocaleString() }))}</p>`).join('')}
          <h4>${t('masaustu.kullanim.oturumlar')}</h4>${rapor.oturumlar.slice(0, 10).map(o => `<p>${esc(t('masaustu.kullanim.oturum_hesap', { id: o.id, hesap: o.hesap }))} · ${esc(t('masaustu.kullanim.token', { n: (o.girdi + o.cikti + o.onbellek).toLocaleString() }))}${o.isci ? ` · ${esc(t('masaustu.kullanim.isci', { n: o.isci.toLocaleString() }))}` : ''}</p>`).join('') || `<p>${t('masaustu.kullanim.veri_yok')}</p>`}`;
      } catch { el.innerHTML = `<p>${t('masaustu.kullanim.veri_yok')}</p>`; }
    };
    genislikleriVer(pano);
  }
  function goster(acik) {
    clearTimeout(zaman);
    if (acik === !pano.hidden) return;
    pano.hidden = !acik;
    d.setAttribute('aria-expanded', String(acik));
    if (!acik) return;
    const r = d.getBoundingClientRect();
    pano.style.left = `${r.right + 8}px`;
    pano.style.bottom = `${Math.max(8, innerHeight - r.bottom)}px`;
    doldur();
  }
  const ac = () => { clearTimeout(zaman); zaman = setTimeout(() => goster(true), ACMA_MS); };
  const kapat = () => { clearTimeout(zaman); zaman = setTimeout(() => goster(false), KAPAMA_MS); };
  for (const el of [d, pano]) { el.addEventListener('mouseenter', ac); el.addEventListener('mouseleave', kapat); }
  d.addEventListener('focus', () => goster(true));
  d.addEventListener('blur', kapat);
  d.addEventListener('click', () => goster(pano.hidden));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pano.hidden) goster(false); });
  return { goster };
}

const SIMGE = '<svg class="simge" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 13l3.5-4"/><circle cx="12" cy="13" r="1.2"/></svg>';
