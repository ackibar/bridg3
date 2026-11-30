// Ayarlar → "Claude API": anahtar (type=password, kaydedilince yalnız maske görünür), Kaydet, Sil, açık/kapalı, aylık sınır, bu ay harcama.
// Anahtar yalnız ana sürece gider ve orada safeStorage ile saklanır; arayüz geri okuyamaz (yalnız sk-ant-…son4).

import { esc, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { harcamaHtml } from './api-gorunum.js';
import { konumlariVer } from './isci-kart.js';

export async function apiAyari(kok, u) {
  let d;
  try { d = await u.kopru.apiDurum(); } catch (e) { kok.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
  const yeniden = () => apiAyari(kok, u);
  const calistir = async is => { try { await is(); await yeniden(); } catch (e) { hataBildir(e); } };
  kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.api.ipucu'))}</p>
    <div class="ayar-satir"><span>${esc(t('masaustu.api.anahtar'))}<small>${esc(d.var ? t('masaustu.api.anahtar_kayitli', { maske: d.maske }) : t('masaustu.api.anahtar_yok'))}</small></span>
      <span class="satir"><input class="girdi mono" id="apiAnahtar" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…" aria-label="${esc(t('masaustu.api.anahtar'))}">
      <button class="dugme kucuk" type="button" id="apiKaydet">${esc(t('ortak.kaydet'))}</button>${d.var ? `<button class="dugme kucuk" type="button" id="apiSil">${esc(t('masaustu.api.sil'))}</button>` : ''}</span></div>
    <div class="ayar-satir"><span>${esc(t('masaustu.api.isci'))}<small>${esc(t('masaustu.api.isci_alt'))}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.api.isci'))}">${[true, false].map(v =>
      `<button type="button" role="radio" aria-checked="${d.acik === v}" data-api-acik="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`).join('')}</span></div>
    <div class="ayar-satir"><span>${esc(t('masaustu.api.sinir'))}<small>${esc(t('masaustu.api.sinir_alt'))}</small></span>
      <span class="satir"><input class="girdi" id="apiSinir" type="number" min="1" step="1" value="${esc(d.sinir)}" aria-label="${esc(t('masaustu.api.sinir'))}"><button class="dugme kucuk" type="button" id="apiSinirKaydet">${esc(t('ortak.kaydet'))}</button></span></div>
    ${harcamaHtml(d.harcama)}`;
  konumlariVer(kok);
  kok.querySelector('#apiKaydet').onclick = () => calistir(async () => {
    const alan = kok.querySelector('#apiAnahtar');
    const deger = alan.value.trim();
    alan.value = ''; // düz metin ekranda ve bellekte kalmasın
    await u.kopru.apiKaydet(deger);
  });
  kok.querySelector('#apiSil')?.addEventListener('click', () => calistir(() => u.kopru.apiSil()));
  kok.querySelectorAll('[data-api-acik]').forEach(b => b.onclick = () => calistir(() => u.kopru.apiAyarla({ acik: b.dataset.apiAcik === 'true' })));
  kok.querySelector('#apiSinirKaydet').onclick = () => calistir(() => u.kopru.apiAyarla({ sinir: Number(kok.querySelector('#apiSinir').value) }));
}
