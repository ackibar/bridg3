// Ortak pano ayari ve gecmisi (Ayarlar -> "Ortak pano"):
// - Pano esitleme acik/kapali (varsayilan acik: panoAcik !== false)
// - Telefona da ilet acik/kapali (varsayilan kapali: panoTelefon === true)
// - Son 20 pano ogesi (metin ve <= 5 MB gorsel), tikla-kopyala ve temizle.

import { esc, bildir, hataBildir, once } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

export function boyutMetni(bayt) {
  const n = Number(bayt) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function panoAyari(kok, u) {
  if (!kok) return () => {};
  let ogeler = [];
  let yukleniyor = true;

  function listeHtml() {
    if (yukleniyor) return `<p class="ipucu">${esc(t('ortak.yukleniyor'))}</p>`;
    if (!ogeler.length) return `<p class="ipucu" data-pano-bos="1">${esc(t('masaustu.ayarlar.pano.bos'))}</p>`;
    return `<div class="pano-gecmis-liste">${ogeler.slice(0, 20).map(o => {
      const gorselMi = o.tur === 'gorsel';
      const baslik = gorselMi
        ? esc(t('masaustu.ayarlar.pano.gorsel'))
        : esc(String(o.onizleme || o.metin || '').replace(/\s+/g, ' ').trim().slice(0, 140) || '—');
      const alt = `${esc(o.cihaz || '?')} · ${esc(once(o.zaman))} · ${esc(boyutMetni(o.boyut))}`;
      const onizleme = gorselMi && o.veriUrl
        ? `<img src="${esc(o.veriUrl)}" alt="" style="width:36px;height:36px;object-fit:cover;border-radius:4px;flex-shrink:0">`
        : '';
      return `<div class="ayar-satir pano-satir" data-pano-id="${esc(o.id)}" role="button" tabindex="0" title="${esc(t('masaustu.ayarlar.pano.tikla_kopyala'))}" style="cursor:pointer">
        <span class="satir" style="min-width:0;flex:1;gap:10px">${onizleme}<span style="min-width:0;overflow:hidden;text-overflow:ellipsis"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${baslik}</span><small>${alt}</small></span></span>
        <button class="dugme kucuk" type="button" data-pano-kopyala="${esc(o.id)}">${esc(t('ortak.kopyala'))}</button>
      </div>`;
    }).join('')}</div>`;
  }

  function ciz() {
    if (!kok.isConnected && kok.innerHTML !== undefined) {
      // Kok hala sayfadaysa cizmeye devam et.
    }
    const panoAcik = u.ayar?.panoAcik !== false;
    const panoTelefon = u.ayar?.panoTelefon === true;
    kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.ayarlar.pano.ipucu'))}</p>
      <div class="ayar-satir">
        <span>${esc(t('masaustu.ayarlar.pano.esitle'))}<small>${esc(t('masaustu.ayarlar.pano.esitle_alt'))}</small></span>
        <span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ayarlar.pano.esitle'))}">${[true, false].map(v =>
          `<button type="button" role="radio" aria-checked="${panoAcik === v}" data-pano-acik="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`
        ).join('')}</span>
      </div>
      <div class="ayar-satir">
        <span>${esc(t('masaustu.ayarlar.pano.telefon'))}<small>${esc(t('masaustu.ayarlar.pano.telefon_alt'))}</small></span>
        <span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ayarlar.pano.telefon'))}">${[true, false].map(v =>
          `<button type="button" role="radio" aria-checked="${panoTelefon === v}" data-pano-telefon="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`
        ).join('')}</span>
      </div>
      <div class="ayar-satir" style="border-top:1px solid var(--cizgi, rgba(255,255,255,0.08));padding-top:10px;margin-top:4px">
        <span><b>${esc(t('masaustu.ayarlar.pano.gecmis'))}</b><small>${esc(t('masaustu.ayarlar.pano.tikla_kopyala'))}</small></span>
        <span class="satir">
          <button class="dugme kucuk" type="button" data-pano-yenile="1">${esc(t('ortak.yenile'))}</button>
          ${ogeler.length ? `<button class="dugme kucuk" type="button" data-pano-temizle="1">${esc(t('masaustu.ayarlar.pano.temizle'))}</button>` : ''}
        </span>
      </div>
      <div data-pano-liste-kutu="1">${listeHtml()}</div>`;

    kok.querySelectorAll('[data-pano-acik]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      try {
        u.ayar = await u.kopru.ayarYaz({ panoAcik: b.dataset.panoAcik === 'true' });
        ciz();
      } catch (e) { hataBildir(e); }
    });

    kok.querySelectorAll('[data-pano-telefon]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      try {
        u.ayar = await u.kopru.ayarYaz({ panoTelefon: b.dataset.panoTelefon === 'true' });
        ciz();
      } catch (e) { hataBildir(e); }
    });

    const yenileDugme = kok.querySelector('[data-pano-yenile]');
    if (yenileDugme) yenileDugme.onclick = () => yenile(true);

    const temizleDugme = kok.querySelector('[data-pano-temizle]');
    if (temizleDugme) temizleDugme.onclick = async () => {
      try {
        await u.kopru.panoTemizle?.();
        ogeler = [];
        bildir(t('masaustu.ayarlar.pano.temizlendi'));
        ciz();
      } catch (e) { hataBildir(e); }
    };

    const kopyalaIslem = async id => {
      try {
        const r = await u.kopru.panoKopyala?.(id);
        if (r?.ok) bildir(t('masaustu.ayarlar.pano.kopyalandi'));
      } catch (e) { hataBildir(e); }
    };

    kok.querySelectorAll('[data-pano-kopyala]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      kopyalaIslem(b.dataset.panoKopyala);
    });
    kok.querySelectorAll('[data-pano-id]').forEach(satir => {
      satir.onclick = () => kopyalaIslem(satir.dataset.panoId);
      satir.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          kopyalaIslem(satir.dataset.panoId);
        }
      };
    });
  }

  async function yenile(uzaktan = false) {
    try {
      const l = uzaktan && u.kopru.panoYenile ? await u.kopru.panoYenile() : await (u.kopru.panoListe?.() || []);
      ogeler = Array.isArray(l) ? l : [];
    } catch {
      ogeler = [];
    }
    yukleniyor = false;
    ciz();
  }

  ciz();
  yenile(false);
  const abonelik = u.kopru.onPano?.(l => {
    ogeler = Array.isArray(l) ? l : [];
    yukleniyor = false;
    ciz();
  });
  return () => { if (typeof abonelik === 'function') abonelik(); };
}
