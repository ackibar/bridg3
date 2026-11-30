// Sohbet durum göstergesi, "Adım çizgisi": son 3 adım alt alta (biten yeşil tikli, süren mavi halkalı, izin beklerken turuncu).
// Durum (saf, testli) ile görünüm (HTML dizesi) ayrıdır. sohbet.js yalnız `ds.olay(g, e)` ve `ds.ciz(g)` çağırır;
// ayar "sade" iken ciz false döner ve sohbet.js eski üç noktalı göstergeyi çizer. Metinler t ile sözlükten (masaustu.sohbet.adim_*).

import { modelEtiket } from './model-etiket.js';
import { degisinceYaz } from './cizim-zamanlama.mjs';

export const EN_COK = 3;
export const kac = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const yeniDurum = () => ({ adimlar: [], bos: null });

const yumusakKapat = (d, simdi) => { for (const a of d.adimlar) if (a.yumusak && a.durum === 'suren') { a.durum = 'bitti'; a.bit = simdi; } };
const yumusakAc = (d, anahtar, simdi) => {
  const son = d.adimlar[d.adimlar.length - 1];
  if (son?.yumusak === anahtar && son.durum === 'suren') return;
  yumusakKapat(d, simdi);
  d.adimlar.push({ id: `~${anahtar}`, yumusak: anahtar, durum: 'suren', bas: simdi });
};
const bul = (d, id) => d.adimlar.find(a => a.id === id);
const bitir = (a, simdi, durum = 'bitti') => { if (a && a.durum === 'suren') { a.durum = durum; a.bit = simdi; } };

// Alt ajan / havuz adımının işçi bilgisi: yalnız olayda gerçekten olan alanlar. hesap: alt ajan oturumun hesabında çalışır.
export function iscidenAlan(e, hesap = '') {
  if (e.alt) return clean({ kim: e.alt.tip, is: e.alt.aciklama, model: e.alt.model, hesap });
  return e.isci ? clean({ kim: e.isci.kim, is: e.isci.is, model: e.isci.model, hesap: e.isci.hesap }) : null;
}
const clean = o => { const k = {}; for (const [a, v] of Object.entries(o)) if (v) k[a] = v; return Object.keys(k).length ? k : null; };

// Bir sohbet olayını durum nesnesine uygular. opt.hesap: oturumun hesap adı (alt ajan satırında gösterilir).
export function olayUygula(d, e, simdi = Date.now(), opt = {}) {
  switch (e.tur) {
    case 'parca': yumusakAc(d, 'yaziyor', simdi); break;
    case 'dusunuyor': if (d.adimlar[d.adimlar.length - 1]?.yumusak !== 'yaziyor') yumusakAc(d, 'dusunuyor', simdi); break;
    case 'metin': yumusakKapat(d, simdi); break;
    case 'arac': {
      yumusakKapat(d, simdi);
      d.adimlar.push({ id: e.id, durum: 'suren', bas: simdi, ozet: e.ozet || e.ad || '', isci: iscidenAlan(e, opt.hesap) });
      break;
    }
    case 'arac-sonuc': { const a = bul(d, e.id); if (a) bitir(a, simdi, e.hata ? 'hata' : 'bitti'); break; }
    case 'alt-bitti': bitir(bul(d, e.id), simdi, e.durum === 'hata' ? 'hata' : 'bitti'); break;
    case 'izin': yumusakKapat(d, simdi); d.adimlar.push({ id: `?${e.id}`, onay: true, durum: 'suren', bas: simdi, ozet: e.arac || '', izinId: e.id }); break;
    case 'izin-iptal': case 'izin-karar': { const a = bul(d, `?${e.id}`); if (a) { a.durum = 'bitti'; a.bit = simdi; a.onay = false; a.gizli = true; } break; }
    case 'bitti': case 'kapandi': d.adimlar = []; d.bos = null; break;
  }
  if (d.adimlar.length > 12) d.adimlar = d.adimlar.filter((a, i, l) => a.durum === 'suren' || i >= l.length - 8);
  return d;
}

// Süre yazısı (canli: süren adım, ondalıksız): 0,8 sn · 12 sn · 1 dk 12 sn. ondalik: tr için ","; "." diğer.
export function sureYazi(ms, t, ondalik = ',', canli = false) {
  const sn = Math.max(0, ms) / 1000;
  if (sn < 10 && !canli) return t('masaustu.sohbet.adim_sn', { n: sn.toFixed(1).replace('.', ondalik) });
  if (sn < 60) return t('masaustu.sohbet.adim_sn', { n: Math.floor(sn) });
  return t('masaustu.sohbet.adim_dk_sn', { n: Math.floor(sn / 60), s: Math.floor(sn % 60) });
}

// Görünecek satırlar: görünür (gizli olmayan) son EN_COK adım + üstte kalan, hâlâ süren işçi sayısı.
export function gorunenler(d) {
  const l = d.adimlar.filter(a => !a.gizli);
  const gorunen = l.slice(-EN_COK);
  const gizliIsci = l.slice(0, Math.max(0, l.length - EN_COK)).filter(a => a.isci && a.durum === 'suren').length;
  return { gorunen, gizliIsci };
}

const SOFT = { dusunuyor: ['adim_dusunuyor', 'adim_dusundu'], yaziyor: ['adim_yaziyor', 'adim_yazdi'] };

const TIK_SVG = '<svg class="simge" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
function satirHtml(a, simdi, t, ondalik) {
  const bitti = a.durum !== 'suren';
  const sinif = a.onay ? 'onay' : bitti ? (a.durum === 'hata' ? 'hata' : 'bitti') : 'simdi';
  const ikon = bitti ? (a.durum === 'hata' ? '!' : TIK_SVG) : '';
  let ne;
  if (a.yumusak) ne = `<span class="ne">${kac(t(`masaustu.sohbet.${SOFT[a.yumusak][bitti ? 1 : 0]}`))}</span>`;
  else if (a.onay) ne = `<span class="ne">${kac(t('masaustu.sohbet.adim_onay', { arac: a.ozet }))}</span><a class="git" href="#" data-izin-git="${kac(a.izinId)}">${kac(t('masaustu.sohbet.adim_goster'))}</a>`;
  else if (a.isci) {
    const i = a.isci;
    ne = `<span class="kim">${i.kim ? `<span class="isci-ad">${kac(i.kim)}</span>` : ''}${i.is ? `<span class="ne">${i.kim ? '· ' : ''}${kac(i.is)}</span>` : ''}`
      + `${i.model ? `<span class="rozet" title="${kac(i.model)}">${kac(modelEtiket(i.model))}</span>` : ''}${i.hesap ? `<span class="rozet ${hesapSinifi(i.hesap)}">${kac(i.hesap)}</span>` : ''}</span>`;
  } else ne = `<span class="ne">${kac(a.ozet)}</span>`;
  const sure = bitti ? sureYazi((a.bit || simdi) - a.bas, t, ondalik) : sureYazi(simdi - a.bas, t, ondalik, true);
  return `<div class="adim ${sinif}"><i>${ikon}</i>${ne}<span class="s"${bitti ? '' : ` data-bas="${a.bas}"`}>${kac(sure)}</span></div>`;
}
// Hesap rozetinin renk sınıfı: Claude Max mavi (h1), Claude Teams mor (h2), Hesap N aynı sıra renkleri; Codex/Gemini/OpenCode sakin renkler.
export const hesapSinifi = h => (/gemini/i.test(h) ? 'gm' : /opencode/i.test(h) ? 'oc' : /codex/i.test(h) ? 'cx'
  : /claude\s*max/i.test(h) ? 'h1' : /claude\s*teams/i.test(h) ? 'h2' : /(\d+)/.test(h) ? `h${/(\d+)/.exec(h)[1]}` : '');

// Gösterge içeriği. bos: durum olayı yokken (uzakta çalışıyor, görev bekliyor…) tek süren satır olarak gösterilecek yazı.
export function gorunum(d, { t, simdi = Date.now(), ondalik = ',', yazi = '' } = {}) {
  let { gorunen, gizliIsci } = gorunenler(d);
  if (!gorunen.length) {
    d.bos ??= simdi;
    return `<div class="adimlar"><div class="adim simdi"><i></i><span class="ne">${yazi || kac(t('masaustu.sohbet.adim_dusunuyor'))}</span><span class="s" data-bas="${d.bos}">${kac(sureYazi(simdi - d.bos, t, ondalik, true))}</span></div></div>`;
  }
  const satirlar = gorunen.map(a => satirHtml(a, simdi, t, ondalik)).join('');
  const dahaFazla = gizliIsci ? `<div class="alt-satir">${kac(t('masaustu.sohbet.adim_isci_daha', { n: gizliIsci }))}</div>` : '';
  return `<div class="adimlar">${satirlar}${dahaFazla}</div>`;
}

// sohbet.js'e bağlanan ince katman. ayar: () => 'adimlar' | 'sade'; hesapAdi: g => oturumun hesap etiketi ('' olabilir).
export function durumAdimlari({ t, ayar, dil = () => 'tr', hesapAdi = () => '', simdi = () => Date.now() }) {
  const ondalik = () => (dil() === 'en' ? '.' : ',');
  const tikSil = g => { if (g.adimTik) { clearInterval(g.adimTik); g.adimTik = null; } };
  return {
    olay(g, e) { olayUygula(g.adim ??= yeniDurum(), e, simdi(), { hesap: hesapAdi(g) }); },
    // true: yeni görünüm çizildi. false: sade ayar; çağıran eski göstergeyi çizer.
    ciz(g) {
      if (ayar() === 'sade' || !g.gosterge) { tikSil(g); g.adimYapi = null; return false; }
      g.gosterge.className = 'durum-adimlar';
      const html = gorunum(g.adim ??= yeniDurum(), { t, simdi: simdi(), ondalik: ondalik(), yazi: g.durumYazi });
      // Saatin textContent güncellemesi innerHTML karşılaştırmasını bozmasın.
      const yapi = html.replace(/(<span class="s" data-bas="[^"]*">)[^<]*/g, '$1');
      if (g.adimYapi !== yapi || g.adimEl !== g.gosterge) {
        g.gosterge.innerHTML = html; g.adimYapi = yapi; g.adimEl = g.gosterge;
      }
      g.gosterge.onclick = ev => {
        const a = ev.target.closest?.('[data-izin-git]');
        if (!a) return;
        ev.preventDefault();
        g.el.querySelector(`[data-izin-id="${CSS.escape(a.dataset.izinGit)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      };
      if (!g.adimTik && g.gosterge.isConnected && !globalThis.document?.hidden && !g.el.closest?.('[hidden]')) g.adimTik = setInterval(() => {
        if (!g.gosterge?.isConnected) return tikSil(g);
        if (globalThis.document?.hidden || g.el.closest?.('[hidden]')) return;
        const aktifler = g.gosterge.querySelectorAll('.s[data-bas]');
        if (!aktifler.length) return tikSil(g);
        for (const s of aktifler) degisinceYaz(s, 'textContent', sureYazi(simdi() - Number(s.dataset.bas), t, ondalik(), true));
      }, 1000);
      return true;
    },
    duraklat: tikSil,
    kaldir(g) { tikSil(g); g.adim = null; g.adimYapi = null; g.adimEl = null; },
  };
}
