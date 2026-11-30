// Ayarlar → "Dağıtım ve sınırlar": otomatik dağıtım, genel vites kipi, telefondan terminal; kendi kipinde ek olarak rutinler,
// abonelik işçisi eşzamanlı iş (1 ya da 2) ve kota bilinmeyende saatlik iş sınırı (kural E). Hepsi varsayılan kapalı / en dar.
// Yazım ana süreçte doğrulanır (ana/dagitim-ayar.js); burada yalnız seçim gönderilir.

import { esc, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const KIPLER = ['otomatik', 'sakin', 'tam'];

const secim = (ad, etiket, secenekler, secili) => `<span class="secim" role="radiogroup" aria-label="${esc(etiket)}">${secenekler.map(([deger, yazi]) =>
  `<button type="button" role="radio" aria-checked="${secili === deger}" data-dagitim="${esc(ad)}" data-deger="${esc(JSON.stringify(deger))}">${esc(yazi)}</button>`).join('')}</span>`;
const acikKapali = (ad, etiket, secili) => secim(ad, etiket, [[true, t('masaustu.ayarlar.acik')], [false, t('masaustu.ayarlar.kapali')]], secili);
const satir = (baslik, alt, icerik) => `<div class="ayar-satir"><span>${esc(baslik)}<small>${esc(alt)}</small></span>${icerik}</div>`;

export function dagitimHtml(d) {
  let h = `<p class="ipucu" style="margin:0">${esc(t('masaustu.dagitim.ipucu'))}</p>`;
  h += satir(t('masaustu.dagitim.otomatik'), t('masaustu.dagitim.otomatik_alt'), acikKapali('havuzOtomatik', t('masaustu.dagitim.otomatik'), d.havuzOtomatik));
  h += satir(t('masaustu.dagitim.vites'), t('masaustu.dagitim.vites_alt'), secim('vitesKip', t('masaustu.dagitim.vites'), KIPLER.map(k => [k, t(`masaustu.isciler.kip.${k}`)]), d.vitesKip));
  if (d.kendi) {
    h += satir(t('masaustu.dagitim.rutinler'), t('masaustu.dagitim.rutinler_alt'), acikKapali('rutinlerAcik', t('masaustu.dagitim.rutinler'), d.rutinlerAcik));
    h += satir(t('masaustu.dagitim.eszamanli'), t('masaustu.dagitim.eszamanli_alt'), secim('aboneEszamanli', t('masaustu.dagitim.eszamanli'), [[1, '1'], [2, '2']], d.aboneEszamanli));
    h += satir(t('masaustu.dagitim.saatlik'), t('masaustu.dagitim.saatlik_alt'),
      `<span class="satir"><input class="girdi" id="dagitimSaatlik" type="number" min="1" max="1000" step="1" value="${esc(d.saatlikSinir)}" aria-label="${esc(t('masaustu.dagitim.saatlik'))}"><button class="dugme kucuk" type="button" id="dagitimSaatlikKaydet">${esc(t('ortak.kaydet'))}</button></span>`);
  }
  h += satir(t('masaustu.dagitim.terminal'), t('masaustu.dagitim.terminal_alt'), acikKapali('terminalTelefon', t('masaustu.dagitim.terminal'), d.terminalTelefon));
  return h;
}

export async function dagitimAyari(kok, u) {
  if (!kok) return;
  let d;
  try { d = await u.kopru.dagitimDurum(); } catch (e) { kok.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
  const yeniden = () => dagitimAyari(kok, u);
  const calistir = async is => { try { await is(); await yeniden(); } catch (e) { hataBildir(e); } };
  kok.innerHTML = dagitimHtml(d);
  kok.querySelectorAll('[data-dagitim]').forEach(b => b.onclick = () => calistir(() => u.kopru.dagitimAyarla({ [b.dataset.dagitim]: JSON.parse(b.dataset.deger) })));
  kok.querySelector('#dagitimSaatlikKaydet')?.addEventListener('click', () => calistir(() => u.kopru.dagitimAyarla({ saatlikSinir: Number(kok.querySelector('#dagitimSaatlik').value) })));
}
