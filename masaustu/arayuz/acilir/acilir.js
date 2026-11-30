// Açılır bildirim penceresinin arayüzü (ana/acilir.js). Ana süreç yığının görünen kartlarını gönderir; burası çizer,
// yeni kartı aşağıdan kaydırarak sokar, içeriğin yüksekliğini bildirir (pencere ona göre büyür), sesi çalar.
// Metinler (kaynak, başlık, özet, "+N") ana süreçten etkin dilde gelir.
import { simge, LOGO } from '/ortak/simge.js';

const a = window.acilir;
const yigin = document.getElementById('yigin');
const sessizDugme = document.createElement('button');
sessizDugme.type = 'button'; sessizDugme.className = 'sessiz';
yigin.append(sessizDugme);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const turSinifi = t => `t-${String(t || 'ara').replace(/[^a-z-]/g, '')}`;

// Ses bir kez çözülür (WebAudio: medya CSP'si gerekmez, odaksız pencerede de çalar).
let sesTampon = null, ctx = null;
async function sesCal() {
  try {
    ctx ??= new AudioContext();
    sesTampon ??= await ctx.decodeAudioData(await (await fetch('/acilir/bildirim.m4a')).arrayBuffer());
    if (ctx.state === 'suspended') await ctx.resume();
    const k = ctx.createBufferSource();
    k.buffer = sesTampon;
    k.connect(ctx.destination);
    k.start();
  } catch {}
}

// Kartın düğmeleri (ana/acilir-olay.js eylem): izin → İzin ver / Reddet; onay (görev başlatma) → Başlat / Reddet; basit soru → şıklar; öbür soru → Bridg3'te cevapla.
function eylemHtml(b, d) {
  const e = b.eylem;
  if (!e) return '';
  if (e.tur === 'izin') return `<div class="eylemler"><button type="button" class="d ana" data-cevap="izin">${esc(d.izinVer)}</button><button type="button" class="d" data-cevap="red">${esc(d.reddet)}</button></div>`;
  if (e.tur === 'onay') return `<div class="eylemler"><button type="button" class="d ana" data-cevap="izin">${esc(d.baslat)}</button><button type="button" class="d" data-cevap="red">${esc(d.reddet)}</button></div>`;
  if (e.tur === 'secenek') return `<div class="eylemler secenekler">${e.secenekler.map((s, i) => `<button type="button" class="d" data-secenek="${i}" title="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
  if (e.tur === 'bridg3') return `<div class="eylemler"><button type="button" class="d ana" data-bridg3>${esc(d.bridg3te)}</button></div>`;
  return '';
}

function kartHtml(b, kapatMetni, dugme = {}) {
  const h = b.kaynak?.hesap;
  return `<div class="logo-k" aria-hidden="true">${LOGO}</div>
    <div class="kaynak">${simge(b.kaynak?.simge || 'sohbet', 13)}<span class="ad">${esc(b.kaynak?.ad || 'Bridg3')}</span>${h ? `<span class="hesap-rozet h${esc(h.no)}">${esc(h.ad)}</span>` : ''}</div>
    <div class="baslik"><span class="nokta" aria-hidden="true"></span><span>${esc(b.baslik)}</span></div>
    <div class="ozet">${esc(b.ozet)}</div>
    ${eylemHtml(b, dugme)}
    <button class="kapat" type="button" aria-label="${esc(kapatMetni)}" title="${esc(kapatMetni)}">${simge('kapat', 14)}</button>`;
}

const boyBildir = () => requestAnimationFrame(() => a.boy(yigin.childElementCount ? yigin.getBoundingClientRect().height : 0));

a.onDurum(d => {
  sessizDugme.textContent = d.sessizMetni || '';
  sessizDugme.hidden = !d.sessizMetni || !d.ogeler.length;
  const varOlan = new Map([...yigin.querySelectorAll('.kart')].map(k => [k.dataset.kimlik, k]));
  const gelen = new Set(d.ogeler.map(b => b.kimlik));
  // Kapanan kartlar sağa kayarak çıkar, sonra yükseklik yeniden bildirilir.
  for (const [k, el] of varOlan) if (!gelen.has(k)) { el.classList.add('cikiyor'); setTimeout(() => { el.remove(); boyBildir(); }, 220); varOlan.delete(k); }
  let fazla = yigin.querySelector('.fazla');
  if (d.fazlaMetni) { if (!fazla) { fazla = document.createElement('button'); fazla.type = 'button'; fazla.className = 'fazla'; yigin.prepend(fazla); } fazla.textContent = d.fazlaMetni; }
  else fazla?.remove();
  for (const b of d.ogeler) {
    let el = varOlan.get(b.kimlik);
    const imza = JSON.stringify([b.baslik, b.ozet, b.kaynak, b.tur, b.eylem, b.sonuc]);
    if (!el) {
      el = document.createElement('div');
      el.dataset.kimlik = b.kimlik;
      el.setAttribute('role', b.kalici ? 'alert' : 'status');
    } else if (el.dataset.imza !== imza) { el.classList.remove('guncel'); void el.offsetWidth; el.classList.add('guncel'); }
    const sonuc = b.sonuc && b.sonuc !== 'bekliyor' ? ` sonuc s-${b.sonuc}` : b.sonuc ? ' bekliyor' : '';
    el.className = `kart ${turSinifi(b.tur)}${b.kalici ? ' kalici' : ''}${sonuc}${el.classList.contains('guncel') ? ' guncel' : ''}`;
    if (el.dataset.imza !== imza) { el.innerHTML = kartHtml(b, d.kapatMetni, d.dugme); el.dataset.imza = imza; }
    yigin.append(el); // sıra: eski üstte, yeni altta
  }
  if (d.ses) sesCal();
  boyBildir();
});

yigin.addEventListener('click', e => {
  if (e.target.closest('.sessiz')) { a.sessiziDegistir(); return; }
  if (e.target.closest('.fazla')) { a.fazla(); return; }
  const k = e.target.closest('.kart');
  if (!k || k.classList.contains('cikiyor')) return;
  const d = e.target.closest('[data-cevap], [data-secenek], [data-bridg3]');
  if (d) {
    if (d.dataset.bridg3 !== undefined) { a.tikla(k.dataset.kimlik); return; }
    if (k.classList.contains('bekliyor') || k.classList.contains('sonuc')) return;
    k.classList.add('bekliyor');
    a.cevap(k.dataset.kimlik, d.dataset.cevap ? { karar: d.dataset.cevap } : { secenek: Number(d.dataset.secenek) });
    return;
  }
  if (k.classList.contains('sonuc')) return;
  if (e.target.closest('.kapat')) a.kapat(k.dataset.kimlik); else a.tikla(k.dataset.kimlik);
});
yigin.addEventListener('mouseenter', () => a.fare(true));
yigin.addEventListener('mouseleave', () => a.fare(false));
new ResizeObserver(boyBildir).observe(yigin);
