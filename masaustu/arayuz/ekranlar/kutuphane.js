// Kütüphane (GET /kutuphane): solda arama ve kategoriler, sağda belgeler kapak ızgarası ya da liste olarak.
// Kapaklar koddan üretilir (/ortak/kapak.js modeli, /ortak/kapak-cizim.js çizimi; yön KAPAK_YONU): aynı belge hep
// aynı kapağı alır, yeni belge kendiliğinden. Izgara/liste seçimi localStorage'da kalır; ~1300 belge sanal
// kaydırmayla çizilir (bilesen/sanal-izgara.js). "Ad (i/n)" parçalı kayıtlar tek kapak olur; açılınca bütün parçalar
// sırayla birleşik gösterilir. Yalnız okunur. Arama adda ve kategoride hemen, içerikte sunucuda (GET /kutuphane?q=,
// ilk 50) yapılır. Kütüphane haberinde (arayuz/canli.js) liste yeniden okunur (görünmüyorsa açılınca); açık kayıt
// değiştiyse içeriği de.

import { esc, simge, boyut, once, hataBildir, bildir } from '../ortak.js';
import { t, tarih } from '/ortak/dil/dil.js';
import { katla } from '/ortak/katla.js'; // telefonla aynı Türkçe katlama (ı/İ→i, ş→s…)
import { kapakModeli } from '/ortak/kapak.js';
import { kapakHtml, kapakStiliEkle } from '/ortak/kapak-cizim.js';
import { sanalIzgara } from '../bilesen/sanal-izgara.js';

const GORUNUM = 'kutuphane.gorunum'; // localStorage: 'izgara' | 'liste'
const gorunumOku = () => { try { return localStorage.getItem(GORUNUM) === 'liste' ? 'liste' : 'izgara'; } catch { return 'izgara'; } };

export function kutuphaneEkrani(kok, u) {
  let kayitlar = [], arama = '', secili = null, uzak = null, zamanlayici, aramaNo = 0, bayat = false;
  let kategori = null, gorunum = gorunumOku(), sonGruplar = '';
  const modeller = new Map(); // "kategori\nad" → kapak modeli (aynı belge için bir kez hesaplanır)
  const model = k => { const a = `${k.kategori}\n${k.ad}`; let m = modeller.get(a); if (!m) modeller.set(a, m = kapakModeli(k)); return m; };
  kapakStiliEkle();

  kok.innerHTML = `<div class="kutuphane">
    <aside class="agac"><div class="serit"></div>
      <div class="bas-o" style="padding:0 20px 12px"><h1 style="font-size:20px">${t('masaustu.bolum.kutuphane')}</h1></div>
      <label class="ara">${simge('ara', 18)}<input id="ara" type="search" placeholder="${esc(t('masaustu.kutuphane.ara'))}" aria-label="${esc(t('masaustu.kutuphane.ara_etiket'))}"></label>
      <div class="agac-liste" id="agac"><p class="bos" style="padding:0 12px">${t('ortak.yukleniyor')}</p></div></aside>
    <main class="kayit-ic" id="kayit"><div class="serit"></div>
      <section class="koleksiyon" id="koleksiyon">
        <div class="kol-bas"><div class="kol-ad"><h2 id="kol-baslik"></h2><span class="ipucu" id="kol-sayi"></span></div>
          <div class="gorunum-sec" role="group" aria-label="${esc(t('masaustu.kutuphane.gorunum'))}">
            <button type="button" data-gorunum="izgara" title="${esc(t('masaustu.kutuphane.izgara'))}" aria-label="${esc(t('masaustu.kutuphane.izgara'))}">${simge('izgara', 16)}</button>
            <button type="button" data-gorunum="liste" title="${esc(t('masaustu.kutuphane.liste'))}" aria-label="${esc(t('masaustu.kutuphane.liste'))}">${simge('liste', 16)}</button></div></div>
        <div class="kol-govde" id="kol-govde"></div></section>
      <section class="okuma" id="okuma" hidden></section></main></div>`;
  const agac = kok.querySelector('#agac'), koleksiyon = kok.querySelector('#koleksiyon'), okuma = kok.querySelector('#okuma');
  const sanal = sanalIzgara(kok.querySelector('#kol-govde'), {
    baslik: s => `<h3 class="kol-grup">${esc(s.baslik)} <span class="ipucu">${s.n}</span></h3>`,
    oge: (k, mod) => mod === 'liste' ? satirHtml(k) : kartHtml(k),
  });
  sanal.mod(gorunum);

  async function yukle() {
    try { kayitlar = await u.kopru.kutuphane(); ciz(); }
    catch (e) { agac.innerHTML = `<p class="hata-satir" style="padding:0 12px">${esc(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</p>`; }
  }

  // Kapak altındaki bilgiler: tür, tarih, boyut (parçalıysa "· n parça").
  const tarihYaz = z => (z ? tarih(z, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const boyutYaz = k => `${boyut(k.boyut)}${k.parca ? ` · ${t('masaustu.kutuphane.parca', { n: k.parca })}` : ''}`;
  const eslesmeHtml = k => (k.eslesme ? `<em class="eslesme">…${esc(String(k.eslesme).replace(/\s+/g, ' '))}…</em>` : '');
  const kapak = (k, mini) => { const m = model(k); return kapakHtml(m, { mini, tur: t(`kutuphane.tur.${m.tur}`), tarih: tarihYaz(k.guncel), boyut: boyutYaz(k) }); };
  function kartHtml(k) {
    return `<button type="button" class="kart${secili === k.id ? ' secili' : ''}" data-id="${esc(k.id)}">${kapak(k)}${eslesmeHtml(k)}</button>`;
  }
  function satirHtml(k) {
    const m = model(k);
    return `<button type="button" class="satir-k${secili === k.id ? ' secili' : ''}" data-id="${esc(k.id)}">${kapak(k, true)}
      <span class="satir-ad"><b>${esc(m.baslik)}</b><small>${esc([m.ust, m.ek].filter(Boolean).join(' · ') || k.ad)}</small>${eslesmeHtml(k)}</span>
      <span class="satir-kat">${esc(k.kategori)}</span><span class="satir-tur">${esc(t(`kutuphane.tur.${m.tur}`))}</span>
      <span class="satir-tarih">${esc(tarihYaz(k.guncel))}</span><span class="satir-boyut">${esc(boyutYaz(k))}</span></button>`;
  }

  function ciz({ basaDon = false } = {}) {
    const a = katla(arama);
    // Yerel ad/kategori eşleşmesi + sunucunun içerik sonuçları (eşleşen parçayla).
    const uygun = kayitlar.filter(k => !a || katla(`${k.kategori} ${k.ad}`).includes(a)).map(k => ({ ...k }));
    if (a && uzak) for (const x of uzak) { const v = uygun.find(k => k.id === x.id); if (v) v.eslesme ||= x.eslesme; else uygun.push(x); }
    const gruplar = new Map();
    for (const k of uygun) { if (!gruplar.has(k.kategori)) gruplar.set(k.kategori, []); gruplar.get(k.kategori).push(k); }
    if (kategori && !gruplar.has(kategori) && !a) kategori = null; // kategori silindiyse
    const bosMetin = a ? (uzak ? t('masaustu.kutuphane.eslesen_yok') : t('masaustu.kutuphane.araniyor')) : t('masaustu.kutuphane.bos');
    agac.innerHTML = kayitlar.length || a ? `<button type="button" class="kat-sec${kategori ? '' : ' secili'}" data-kat="">${t('masaustu.kutuphane.tumu')} <span class="ipucu">${uygun.length}</span></button>
      ${[...gruplar].map(([kat, l]) => `<button type="button" class="kat-sec${kategori === kat ? ' secili' : ''}" data-kat="${esc(kat)}"><span>${esc(kat)}</span> <span class="ipucu">${l.length}</span></button>`).join('')}`
      : `<p class="bos" style="padding:0 12px">${bosMetin}</p>`;
    agac.querySelectorAll('[data-kat]').forEach(b => b.onclick = () => { kategori = b.dataset.kat || null; kapat(); ciz({ basaDon: true }); });
    // Sağ taraf: seçili kategori tek grup (başlıksız), "Tümü" kategori başlıklarıyla gruplu.
    const gosterilen = kategori ? [{ baslik: null, ogeler: gruplar.get(kategori) || [] }] : [...gruplar].map(([kat, l]) => ({ baslik: kat, ogeler: l }));
    const n = gosterilen.reduce((t, g) => t + g.ogeler.length, 0);
    koleksiyon.classList.toggle('tek-kategori', !!kategori);
    koleksiyon.querySelector('#kol-baslik').textContent = kategori || t('masaustu.kutuphane.tumu');
    koleksiyon.querySelector('#kol-sayi').textContent = n ? t('kutuphane.belge', { n }) : bosMetin;
    const imza = gosterilen.map(g => `${g.baslik}:${g.ogeler.map(k => `${k.id}${k.eslesme ? '+' : ''}`).join(',')}`).join('|');
    if (imza !== sonGruplar || basaDon) { sonGruplar = imza; sanal.veri(gosterilen, { eslesmeli: !!a && gosterilen.some(g => g.ogeler.some(k => k.eslesme)), basaDon }); }
    else sanal.yenile();
  }

  function kapat() { secili = null; okuma.hidden = true; okuma.innerHTML = ''; koleksiyon.hidden = false; sanal.yenile(); }

  async function ac(k) {
    if (!k) return;
    secili = k.id;
    koleksiyon.hidden = true; okuma.hidden = false;
    okuma.innerHTML = `<div class="bas-k"><button class="dugme kucuk hayalet" id="geri" type="button">${simge('geri', 14)}${esc(kategori || t('masaustu.kutuphane.tumu'))}</button></div>
      <div class="bas-k okuma-bas"><div class="okuma-kapak">${kapak(k)}</div><div style="flex:1;min-width:0"><div class="ipucu">${esc(k.kategori)}</div><h1 style="font-size:22px">${esc(k.ad)}</h1>
      <div class="ipucu">${esc(boyut(k.boyut))}${k.parca ? ` · ${t('masaustu.kutuphane.parca', { n: k.parca })}` : ''}${k.guncel ? ` · ${t('masaustu.kutuphane.guncellendi', { zaman: esc(once(k.guncel)) })}` : ''}</div></div>
      <button class="dugme kucuk" id="kopyala" type="button">${simge('belge', 14)}${t('ortak.kopyala')}</button></div><pre>${t('ortak.yukleniyor')}</pre>`;
    okuma.querySelector('#geri').onclick = kapat;
    try {
      const r = await u.kopru.kutuphaneKaydi(k.idler?.length ? k.idler : [k.id]);
      if (secili !== k.id) return;
      okuma.querySelector('pre').textContent = r.icerik;
      okuma.querySelector('#kopyala').onclick = async () => { await u.kopru.kopyala(r.icerik); bildir(t('ortak.kopyalandi')); };
    } catch (e) { hataBildir(e); if (secili === k.id) okuma.querySelector('pre').textContent = ''; }
  }

  // Kart ve satır tıklaması (sanal liste her kaydırmada yeniden yazar: olay devri).
  kok.querySelector('#kol-govde').addEventListener('click', e => {
    const b = e.target.closest('[data-id]');
    if (b) ac(kayitlar.find(k => k.id === b.dataset.id) || uzak?.find(k => k.id === b.dataset.id));
  });
  const gorunumIsle = () => koleksiyon.querySelectorAll('[data-gorunum]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gorunum === gorunum)));
  koleksiyon.querySelectorAll('[data-gorunum]').forEach(b => b.onclick = () => {
    gorunum = b.dataset.gorunum; try { localStorage.setItem(GORUNUM, gorunum); } catch {}
    gorunumIsle(); sanal.mod(gorunum);
  });
  gorunumIsle();
  kok.addEventListener('keydown', e => { if (e.key === 'Escape' && !okuma.hidden) kapat(); });

  kok.querySelector('#ara').addEventListener('input', e => {
    arama = e.target.value.trim(); uzak = null; ciz();
    clearTimeout(zamanlayici);
    if (!arama || !u.kopru.kutuphaneAra) return;
    const q = arama, no = ++aramaNo;
    zamanlayici = setTimeout(() => u.kopru.kutuphaneAra(q).then(r => { if (no === aramaNo) { uzak = r; ciz(); } }).catch(() => { if (no === aramaNo) { uzak = []; ciz(); } }), 250);
  });
  return {
    goster() { if (!kayitlar.length || bayat) { bayat = false; yukle(); } },
    async canli(o) {
      if (kok.hidden) { bayat = true; return; }
      await yukle();
      const k = secili && kayitlar.find(x => x.id === secili);
      if (k && o?.id && (k.idler?.length ? k.idler : [k.id]).includes(o.id)) ac(k);
    },
  };
}
