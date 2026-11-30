// Yanıt metnini (Markdown'ın küçük bir alt kümesi) güvenli HTML'e çevirir: başlık, liste, tablo,
// kalın/eğik, satır içi kod ve kod blokları. Her şey önce kaçırılır; ham HTML geçmez.
// Kod bloklarında "Terminalde çalıştır" (kabuk dilleri) ve "Kopyala" düğmeleri olur.

import { esc, simge } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const KABUK = new Set(['', 'sh', 'bash', 'zsh', 'shell', 'console', 'terminal', 'powershell', 'ps', 'ps1', 'pwsh', 'cmd', 'bat', 'bsh']);

function satirIci(s) {
  let h = esc(s);
  h = h.replace(/`([^`\n]+)`/g, (_, k) => `<code>${k}</code>`);
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,;:!?])/g, '$1<i>$2</i>');
  h = h.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, ad, url) => `<a title="${url}">${ad}</a>`);
  return h;
}

function tablo(satirlar) {
  const hucre = s => s.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(x => x.trim());
  const [bas, , ...govde] = satirlar;
  return `<table><thead><tr>${hucre(bas).map(h => `<th>${satirIci(h)}</th>`).join('')}</tr></thead><tbody>${govde.map(r => `<tr>${hucre(r).map(h => `<td>${satirIci(h)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function blokCiz(metin) {
  const satirlar = metin.split('\n'), cikti = [];
  let i = 0;
  while (i < satirlar.length) {
    const s = satirlar[i];
    if (!s.trim()) { i++; continue; }
    const baslik = /^(#{1,4})\s+(.*)$/.exec(s);
    if (baslik) { cikti.push(`<h${baslik[1].length > 2 ? 4 : 3}>${satirIci(baslik[2])}</h${baslik[1].length > 2 ? 4 : 3}>`); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(s) && /^\s*\|?\s*:?-{2,}/.test(satirlar[i + 1] || '')) {
      const t = [];
      while (i < satirlar.length && /^\s*\|.*\|\s*$/.test(satirlar[i])) t.push(satirlar[i++]);
      cikti.push(tablo(t)); continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(s)) {
      const sirali = /^\s*\d+[.)]/.test(s), ogeler = [];
      while (i < satirlar.length && /^\s*([-*•]|\d+[.)])\s+/.test(satirlar[i])) ogeler.push(satirlar[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      cikti.push(`<${sirali ? 'ol' : 'ul'}>${ogeler.map(o => `<li>${satirIci(o)}</li>`).join('')}</${sirali ? 'ol' : 'ul'}>`); continue;
    }
    const p = [];
    while (i < satirlar.length && satirlar[i].trim() && !/^(#{1,4})\s|^\s*([-*•]|\d+[.)])\s+/.test(satirlar[i])) p.push(satirlar[i++]);
    if (!p.length) { p.push(satirlar[i++]); }
    cikti.push(`<p>${p.map(satirIci).join('<br>')}</p>`);
  }
  return cikti.join('');
}

export function metinCiz(metin) {
  const parcalar = String(metin || '').split(/^```/m);
  // Çift parçalar düz metin, tekler kod bloğu ("dil\nkod"). Kapanmamış blok (akış sürerken) da koddur.
  return parcalar.map((p, i) => {
    if (i % 2 === 0) return blokCiz(p);
    const nl = p.indexOf('\n');
    const dil = (nl < 0 ? p : p.slice(0, nl)).trim().toLowerCase();
    const kod = (nl < 0 ? '' : p.slice(nl + 1)).replace(/\n$/, '');
    return `<div class="kod"><div class="kod-bas"><span>${esc(dil || t('masaustu.mesaj.kod'))}</span><span class="bosluk"></span>
      ${KABUK.has(dil) ? `<button type="button" data-calistir>${simge('terminal', 14)}${t('masaustu.diyalog.calistir.baslik')}</button>` : ''}
      <button type="button" data-kopyala>${simge('belge', 14)}${t('ortak.kopyala')}</button></div><pre><code>${esc(kod)}</code></pre></div>`;
  }).join('');
}
