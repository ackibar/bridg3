// Mac ekranının anlık görüntüsü (#ekran): Mac servisinden istenir, gelene kadar beklenir.
// Mac ve Mac-2 aynı bilgisayar olduğundan çevrimiçi ilk cihaza sorulur.

import { api, esc, onayliFetch, toast, imzaliApi } from './depo.js';
import { simge, geriDugmesi } from './simge.js';
import { t, saat, kodluMetin } from './dil/dil.js';

const uyu = ms => new Promise(r => setTimeout(r, ms));

export function ekranEkrani(kok, u) {
  let url = null, iptal = false;
  kok.innerHTML = `
    <div class="ust">${geriDugmesi()}<h1>${t('ekran.baslik')}</h1>
      <button class="dugme simge" id="yenile" type="button" aria-label="${esc(t('ortak.yenile'))}" title="${esc(t('ortak.yenile'))}">${simge('yenile')}</button></div>
    <p class="ipucu">${t('ekran.ipucu')}</p>
    <div id="goruntu" class="goruntu"><p class="bos">${t('ekran.isteniyor')}</p></div>`;
  kok.querySelector('.geri').onclick = () => { iptal = true; u.git(''); };
  const kutu = kok.querySelector('#goruntu');

  async function al() {
    const cihaz = (u.durum?.cihazlar || []).find(c => c.cevrimici)?.ad;
    if (!cihaz) { kutu.innerHTML = `<p class="bos">${t('ekran.mac_yok')}</p>`; return; }
    kutu.innerHTML = `<p class="bos">${t('ekran.mac_ten_isteniyor')}</p>`;
    try {
      const { id } = await imzaliApi('/t/ekran', { cihaz }, { tur: 'ekran', cihaz });
      for (let i = 0; i < 40 && !iptal; i++) {
        await uyu(1500);
        const y = await onayliFetch(`/t/goruntu/${encodeURIComponent(id)}`);
        if ((y.headers.get('content-type') || '').startsWith('image/')) {
          if (url) URL.revokeObjectURL(url);
          url = URL.createObjectURL(await y.blob());
          kutu.innerHTML = `<a href="${url}" target="_blank"><img src="${url}" alt="${esc(t('ekran.baslik'))}"></a>
            <p class="ipucu">${t('ekran.alt', { cihaz: esc(cihaz), saat: saat(Date.now(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })}</p>`;
          return;
        }
        const k = await y.json().catch(() => ({}));
        if (k.durum === 'hata') { kutu.innerHTML = `<p class="serit sari">${esc(kodluMetin(k.sonuc, k.sonucKod) || t('ekran.alinamadi'))}</p>`; return; }
      }
      if (!iptal) kutu.innerHTML = `<p class="bos">${t('ekran.yanit_yok')}</p>`;
    } catch (e) { toast(e.message); kutu.innerHTML = `<p class="bos">${esc(e.message)}</p>`; }
  }
  kok.querySelector('#yenile').onclick = al;
  al();
  return {};
}
