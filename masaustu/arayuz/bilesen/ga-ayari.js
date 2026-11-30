// Ayarlar → "Gemini API": anahtar (type=password, kaydedilince yalnız maske görünür), Kaydet, Sil, açık/kapalı,
// aylık sınır (varsayılan 40 $), Flash/Pro model adları ve bu ay harcama.
// Anahtar yalnız ana sürece gider ve orada safeStorage ile saklanır; arayüz geri okuyamaz (yalnız AIza…son4).

import { esc, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { harcamaHtml } from './api-gorunum.js';
import { konumlariVer } from './isci-kart.js';

export async function gaAyari(kok, u) {
  let d;
  try { d = await u.kopru.gaDurum(); } catch (e) { kok.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
  const yeniden = () => gaAyari(kok, u);
  const calistir = async is => { try { await is(); await yeniden(); } catch (e) { hataBildir(e); } };
  kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.ga.ipucu'))}</p>
    <div class="ayar-satir"><span>${esc(t('masaustu.ga.anahtar'))}<small>${esc(d.var ? t('masaustu.ga.anahtar_kayitli', { maske: d.maske }) : t('masaustu.ga.anahtar_yok'))}</small></span>
      <span class="satir"><input class="girdi mono" id="gaAnahtar" type="password" autocomplete="off" spellcheck="false" placeholder="AQ.… / AIza…" aria-label="${esc(t('masaustu.ga.anahtar'))}">
      <button class="dugme kucuk" type="button" id="gaKaydet">${esc(t('ortak.kaydet'))}</button>${d.var ? `<button class="dugme kucuk" type="button" id="gaSil">${esc(t('masaustu.ga.sil'))}</button>` : ''}</span></div>
    <div class="ayar-satir"><span>${esc(t('masaustu.ga.isci'))}<small>${esc(t('masaustu.ga.isci_alt'))}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ga.isci'))}">${[true, false].map(v =>
      `<button type="button" role="radio" aria-checked="${d.acik === v}" data-ga-acik="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`).join('')}</span></div>
    <div class="ayar-satir"><span>${esc(t('masaustu.ga.sinir'))}<small>${esc(t('masaustu.ga.sinir_alt'))}</small></span>
      <span class="satir"><input class="girdi" id="gaSinir" type="number" min="1" step="1" value="${esc(d.sinir)}" aria-label="${esc(t('masaustu.ga.sinir'))}"><button class="dugme kucuk" type="button" id="gaSinirKaydet">${esc(t('ortak.kaydet'))}</button></span></div>
    <div class="ayar-satir"><span>${esc(t('masaustu.ga.modeller'))}<small>${esc(t('masaustu.ga.modeller_alt'))}</small></span>
      <span class="satir"><input class="girdi mono" id="gaModel" value="${esc(d.model || '')}" placeholder="gemini-2.5-flash" aria-label="${esc(t('masaustu.ga.model_varsayilan'))}"><input class="girdi mono" id="gaModelGuclu" value="${esc(d.modelGuclu || '')}" placeholder="gemini-2.5-pro" aria-label="${esc(t('masaustu.ga.model_guclu'))}"><button class="dugme kucuk" type="button" id="gaModelKaydet">${esc(t('ortak.kaydet'))}</button></span></div>
    ${harcamaHtml(d.harcama)}`;
  konumlariVer(kok);
  kok.querySelector('#gaKaydet').onclick = () => calistir(async () => {
    const alan = kok.querySelector('#gaAnahtar');
    // Kopyalarken karışan boşluk/satır sonu/görünmez karakter/tırnak ve "GEMINI_API_KEY=" öneki atılır.
    const deger = alan.value.replace(/^\s*(?:export\s+)?GEMINI_API_KEY\s*=\s*/i, '').replace(/[\s\u200B-\u200D\u2060\uFEFF"'`]/g, '');
    await u.kopru.gaKaydet(deger);
    alan.value = ''; // kaydolunca düz metin ekranda kalmasın (hatada kalır, düzeltilebilsin)
  });
  kok.querySelector('#gaSil')?.addEventListener('click', () => calistir(() => u.kopru.gaSil()));
  kok.querySelectorAll('[data-ga-acik]').forEach(b => b.onclick = () => calistir(() => u.kopru.gaAyarla({ acik: b.dataset.gaAcik === 'true' })));
  kok.querySelector('#gaSinirKaydet').onclick = () => calistir(() => u.kopru.gaAyarla({ sinir: Number(kok.querySelector('#gaSinir').value) }));
  kok.querySelector('#gaModelKaydet').onclick = () => calistir(() => u.kopru.gaAyarla({
    model: kok.querySelector('#gaModel').value.trim(),
    modelGuclu: kok.querySelector('#gaModelGuclu').value.trim(),
  }));
}
