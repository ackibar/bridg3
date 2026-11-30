// Açılış koruyucusu: index.html bunu yükler, o da arayüzü (uygulama.js) dinamik içe aktarır. Modül yüklemesi (içe aktarma
// ya da üst düzey await) düşerse ya da 10 sn içinde hiçbir şey çizilmezse siyah ekran yerine kısa hata ve "Yeniden yükle"
// düğmesi gösterilir; kilitliyken gelen "kilitli" hatası kilit ekranına döner. Hata ayrıntısı konsola yazılır (ana süreç
// günlüğüne düşer: ana/acilis-teshis.js). Sözlük yüklenemezse metinsiz düğme simgesi kalır.

import { cizildi, hataOzeti, hataPaneli, reddKarari } from './acilis-mantik.js';

const YAVAS_MS = 10000, BEKCI_SINIR_MS = 120000;
const sozluk = import('/ortak/dil/dil.js').catch(() => null);
const metinler = async () => { const m = await sozluk; return m ? Object.values(m.SOZLUKLER).map(s => s['masaustu.kilit.kilitli']) : []; };

async function paneliCiz(hata) {
  const m = await sozluk;
  let t = null;
  if (m) {
    t = m.t;
    const ayar = await window.kopru?.ayarAl?.().catch(() => null);
    if (ayar?.dil) m.dilAyarla(ayar.dil);
  }
  if (cizildi(document)) return;
  hataPaneli(document, {
    baslik: t?.('masaustu.acilis.baslik'),
    ayrinti: hata ? hataOzeti(hata) : t?.('masaustu.acilis.yavas'),
    dugme: t?.('masaustu.acilis.yeniden') || '↻',
    yenile: () => location.reload(),
  });
}

window.addEventListener('unhandledrejection', async e => {
  const k = await reddKarari({ hata: e.reason, metinler: await metinler(), kopru: window.kopru, doc: document });
  if (k === 'yenile') location.reload();
  else if (k === 'panel') { console.error('[acilis] yakalanmamis hata:', e.reason?.stack || e.reason); paneliCiz(e.reason); }
});
window.addEventListener('error', e => {
  if (!cizildi(document)) { console.error('[acilis] betik hatasi:', e.message); paneliCiz(e.error || e.message); }
});

// Bekçi nabzı (ana/bekci.js): 10 sn'de bir ana sürece "yaşıyorum, çizdim mi" haberi. 30 sn gelmezse sayfa yeniden yüklenir.
const nabizYolla = () => { try { window.kopru?.nabiz?.(cizildi(document)); } catch {} };
nabizYolla();
setInterval(nabizYolla, 10000);

// Hiçbir şey çizilmediyse (IPC yanıtı takıldı vb.) panel gelir; arayüz sonradan çizilirse panel kalkar.
const basla = Date.now();
const bekci = setInterval(() => {
  if (cizildi(document)) { document.querySelector('.acilis-hata')?.remove(); clearInterval(bekci); nabizYolla(); }
  else if (Date.now() - basla > YAVAS_MS && !document.querySelector('.acilis-hata')) paneliCiz(null);
  if (Date.now() - basla > BEKCI_SINIR_MS) clearInterval(bekci);
}, 500);

import('/uygulama.js').catch(h => { console.error('[acilis] arayuz yuklenemedi:', h?.stack || h); paneliCiz(h); });
