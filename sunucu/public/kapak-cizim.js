// Kapak çizimi: kapak.js modelinden DOM/CSS (resim, tuval, dosya yok). Ölçüler kartın genişliğine oranlıdır (cqw):
// kart hangi boyda çizilirse çizilsin aynı görünür. Renkler light-dark() ile açık ve koyu temaya uyar.
// Üç yön (kapak.js KAPAK_YONU): dergi (renkli zemin, altta büyük başlık, üstte doku), kitap (kâğıt zemin, renkli
// sırt, üstte başlık), blok (üst yarı 3×2 geometrik modül, alt yarı başlık). Mini kapak (liste satırı) yazısızdır.
// Metinler (tür, tarih, boyut) çağıran tarafından biçimlenip verilir: bu dosya sözlük kullanmaz.

import { AILELER, KADEMELER, KAPAK_YONU, aileRenkleri } from './kapak.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Doku: model.desen'den CSS arka planı (yalnız gradyan; her kart kendi satır içi stilini taşır).
export function dokuArkaplani(d) {
  const r = `${d.aralik}px`, c = 'var(--k-doku)';
  switch (d.tip) {
    case 'nokta': return `radial-gradient(circle, ${c} 0 .55px, transparent 1.1px) 0 0 / ${r} ${r}`;
    case 'cizgi': return `repeating-linear-gradient(${d.aci}deg, ${c} 0 1px, transparent 1px ${r})`;
    case 'izgara': return `linear-gradient(${c} 1px, transparent 1px) 0 0 / ${r} ${r}, linear-gradient(90deg, ${c} 1px, transparent 1px) 0 0 / ${r} ${r}`;
    default: return `repeating-radial-gradient(circle at ${d.konum[0]}% ${d.konum[1] / 2}%, transparent 0 calc(${r} - 1px), ${c} calc(${r} - 1px) ${r})`; // yay
  }
}

// Blok yönünün modülü (0–5): çeyrek daire (iki yön), yarım daire, tam daire, köşegen yarım, boş.
const MODUL = [
  'background: radial-gradient(circle at 0 100%, var(--k-m1) 0 99.5%, transparent 100%)',
  'background: radial-gradient(circle at 100% 0, var(--k-m2) 0 99.5%, transparent 100%)',
  'background: radial-gradient(circle at 50% 100%, var(--k-m1) 0 49.5%, transparent 50%)',
  'background: radial-gradient(circle, var(--k-m2) 0 34%, transparent 34.6%)',
  'background: linear-gradient(135deg, var(--k-m1) 0 49.6%, transparent 50%)',
  '',
];

export function kapakHtml(m, { yon = KAPAK_YONU, tur = '', tarih = '', boyut = '', mini = false } = {}) {
  const doku = `<div class="k-doku" style="background:${dokuArkaplani(m.desen)}"></div>`;
  if (mini) return `<div class="kapak k-mini k-${m.aile}" aria-hidden="true">${doku}<b>${esc([...m.baslik][0] || '')}</b></div>`;
  const ek = yon === 'kitap'
    ? `<div class="k-sirt"><i style="top:${8 + Math.round(m.desen.sirt[0] * 10)}%"></i><i style="bottom:${8 + Math.round(m.desen.sirt[1] * 10)}%"></i></div>`
    : yon === 'blok' ? `<div class="k-moduller">${m.desen.bloklar.map(b => `<i style="${MODUL[b]}"></i>`).join('')}</div>` : '';
  const alt = [tur, tarih, boyut].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
  return `<div class="kapak k-${yon} k-${m.aile}" data-boy="${m.boy}" title="${esc(`${m.kategori} · ${m.ust ? `${m.ust} / ` : ''}${m.baslik}`)}">
${yon === 'blok' ? '' : doku}${ek}<div class="k-ust"><span class="k-kat">${esc(m.etiket)}</span>${m.etiket.length > 16 ? '' : `<span class="k-no">No. ${m.no}</span>`}</div>
<div class="k-govde">${m.ust ? `<div class="k-yol">${esc(m.ust)}</div>` : ''}<div class="k-baslik">${m.satirlar.map(s => `<span>${esc(s)}</span>`).join('')}</div>${m.ek ? `<div class="k-ek">${esc(m.ek)}</div>` : ''}</div>
<div class="k-alt">${alt}</div></div>`;
}

// Bütün kapak CSS'i: font, aile renkleri, üç yön, mini kapak. Sayfaya bir kez eklenir (kapakStiliEkle).
export function kapakCss() {
  const aileler = Object.keys(AILELER).map(a => {
    const r = aileRenkleri(a);
    return `.k-${a}{${Object.entries(r).map(([k, v]) => `--k-${k}:${v}`).join(';')}}`;
  }).join('\n');
  // Kitap yönünde yazı sütunu %84 değil %76: başlık aynı oranda küçülür ki satır kırma tahmini geçerli kalsın.
  const boylar = KADEMELER.map(k => `.kapak[data-boy="${k.boy}"] .k-baslik{font-size:${k.cqw}cqw} .k-kitap[data-boy="${k.boy}"] .k-baslik{font-size:${+(k.cqw * 76 / 84).toFixed(2)}cqw}`).join('\n');
  return `
@font-face { font-family: 'Geologica'; font-weight: 100 900; font-display: swap; src: url(/yazi/geologica-latin.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
@font-face { font-family: 'Geologica'; font-weight: 100 900; font-display: swap; src: url(/yazi/geologica-latin-ext.woff2) format('woff2');
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF; }
${aileler}
.kapak { --k-doku: light-dark(color-mix(in oklch, var(--k-murekkep) 17%, transparent), color-mix(in oklch, var(--k-murekkep) 12%, transparent)); --k-m1: color-mix(in oklch, var(--k-vurgu) 55%, var(--k-zemin));
  --k-m2: color-mix(in oklch, var(--k-murekkep) 22%, var(--k-zemin));
  position: relative; container-type: inline-size; aspect-ratio: 3 / 4; overflow: hidden; border-radius: 3px; background: var(--k-zemin);
  color: var(--k-murekkep); font-family: 'Geologica', var(--yazi, system-ui), sans-serif; font-variation-settings: "CRSV" 1, "SHRP" 0;
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--k-murekkep) 12%, transparent); text-align: left; line-height: 1.2; }
.kapak .k-doku { position: absolute; inset: 0; pointer-events: none; }
.kapak .k-ust { position: absolute; left: 8cqw; right: 8cqw; top: 7.5cqw; display: flex; justify-content: space-between; align-items: baseline; gap: 4cqw;
  font-size: 4.6cqw; font-weight: 600; letter-spacing: .13em; }
.kapak .k-kat { color: var(--k-vurgu); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.kapak .k-no { color: var(--k-soluk); font-weight: 400; letter-spacing: .04em; flex: none; font-variant-numeric: tabular-nums; }
.kapak .k-govde { position: absolute; left: 8cqw; right: 8cqw; }
.kapak .k-yol, .kapak .k-ek { font-size: 4.4cqw; color: var(--k-soluk); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kapak .k-yol { margin-bottom: 2.6cqw; } .kapak .k-ek { margin-top: 2.6cqw; }
.kapak .k-baslik { font-weight: 640; line-height: 1.02; letter-spacing: -.028em; word-spacing: .06em; }
.kapak .k-baslik span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-bottom: .06em; }
${boylar}
.kapak .k-alt { position: absolute; left: 8cqw; right: 8cqw; bottom: 6.5cqw; display: flex; gap: 2.4cqw; padding-top: 3.4cqw; min-width: 0;
  border-top: 1px solid color-mix(in oklch, var(--k-murekkep) 20%, transparent); font-size: 4.4cqw; color: var(--k-soluk); font-variant-numeric: tabular-nums; white-space: nowrap; }
.kapak .k-alt span { flex: none; } /* tarih ve boyut tam görünür; sığmazsa tür kısalır */
.kapak .k-alt span:first-child { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.kapak .k-alt span:first-child { color: var(--k-murekkep); font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
.kapak .k-alt span:last-child:not(:first-child) { margin-left: auto; }

/* Dergi: renkli zemin, doku üstte söner, başlık altta. */
.k-dergi .k-doku { -webkit-mask-image: linear-gradient(to bottom, #000 0 30%, transparent 72%); mask-image: linear-gradient(to bottom, #000 0 22%, transparent 58%); }
.k-dergi .k-govde { bottom: 21cqw; }

/* Kitap: kâğıt zemin, renkli sırt (desenli), başlık üstte. */
.k-kitap { background: var(--k-kagit); --k-doku: color-mix(in oklch, var(--k-murekkep) 16%, transparent); }
.k-kitap .k-doku { left: 16cqw; -webkit-mask-image: linear-gradient(to bottom, transparent 52%, #000 64%, #000 70%, transparent 78%); mask-image: linear-gradient(to bottom, transparent 52%, #000 64%, #000 70%, transparent 78%); }
.k-kitap .k-sirt { position: absolute; left: 0; top: 0; bottom: 0; width: 9cqw; background: var(--k-zemin); }
.k-kitap .k-sirt i { position: absolute; left: 0; right: 0; height: .8cqw; background: var(--k-vurgu); opacity: .8; }
.k-kitap .k-ust, .k-kitap .k-govde, .k-kitap .k-alt { left: 16cqw; }
.k-kitap .k-govde { top: 21cqw; }
.k-kitap .k-baslik { color: var(--k-murekkep); }
.k-kitap .k-ust::after { content: ''; position: absolute; left: 0; right: 0; top: 7cqw; height: 1.2cqw; background: var(--k-vurgu); }

/* Blok: üst yarı 3×2 geometrik modül, alt yarı kâğıt zemin üzerinde başlık. */
.k-blok { background: var(--k-kagit); }
.k-blok .k-moduller { position: absolute; left: 0; right: 0; top: 0; height: 58cqw; display: grid; grid-template-columns: repeat(3, 1fr); background: var(--k-zemin); }
.k-blok .k-moduller i { display: block; }
.k-blok .k-ust { top: 63cqw; }
.k-blok .k-no { display: none; }
.k-blok .k-govde { top: 71.5cqw; }
.k-blok .k-yol { display: none; }

/* Küçük çizimde (okuma ekranı) küçük yazılar okunmaz: yalnız başlık ve renk kalır. */
@container (max-width: 130px) { .kapak .k-ust, .kapak .k-alt, .kapak .k-yol, .kapak .k-ek { display: none; } .k-dergi .k-govde { bottom: 9cqw; } }

/* Mini kapak (liste satırı): renk + baş harf (doku bu boyda gürültü olur). */
.kapak.k-mini { border-radius: 3px; }
.k-mini .k-doku { display: none; }
.k-mini b { position: absolute; left: 12cqw; bottom: 6cqw; font-size: 56cqw; font-weight: 640; line-height: 1; letter-spacing: -.03em; }
`;
}

export function kapakStiliEkle(belge = document) {
  if (belge.getElementById('kapak-stil')) return;
  const s = belge.createElement('style');
  s.id = 'kapak-stil';
  s.textContent = kapakCss();
  belge.head.appendChild(s);
}
