// Devir ayırıcısı: aynı sohbet sayfasında eski bölüm ile yeni bölüm arasındaki ince satır (saf; test/saglayici-kilit.test.js).
// "Burada devredildi · not" (sağlayıcı değiştiyse "Claude → Gemini"); tıklayınca devir notu açılır (yerel <details>).
import { esc } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

// e: { not, onceki, yeni } (onceki/yeni sağlayıcı adı; ikisi de varsa ve farklıysa gösterilir).
export function devirAyiriciHtml(e = {}) {
  const gecis = e.onceki && e.yeni && e.onceki !== e.yeni ? ` · <span class="devir-gecis">${esc(e.onceki)} → ${esc(e.yeni)}</span>` : '';
  const not = String(e.not || '').trim();
  return `<details class="devir-ayirici"><summary>${esc(t('masaustu.sohbet.devir_ayirici'))}${gecis}</summary>${not ? `<pre class="devir-not">${esc(not)}</pre>` : ''}</details>`;
}
