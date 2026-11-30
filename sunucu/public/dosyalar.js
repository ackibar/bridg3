// Dosyalar (#dosyalar): çevrimiçi bir makinenin izinli klasörlerine göz atma, ad ile arama, dosyayı telefona alıp
// önizleme ve telefondan makineye gönderme. Eşitlik: bilgisayarda klasörde yapılan her şey telefondan da yapılır.
// Kökler yeni oturumdaki klasör listesiyle aynı yerden gelir (/t/klasorler?tumu=1, makinenin yuvalarında birleşik)
// ve ~/Kopru-Gelen. Makine kökü ve kök dışı kaçışı kendisi denetler; .ssh, .env*, *.pem, *.key, .claude*,
// .cihaz-koprusu*, ayar.json listede kilitli görünür, alınamaz. Makineyle konuşma: dosya-is.js.
// Görünümler: kokler → klasor (→ arama) → dosya; gonder (hedef seçimi) → onay (göz atılan klasöre yazmak).
// Kullanıcı (çok kullanıcı §3): dosyalar makinenin başındaki kişinindir; yalnız makinenin yerel kullanıcısı ya da
// yönetici açar (sunucu ve makine ayrıca reddeder). Ön seçili makine kullanıcının yerel olduğu makinedir; telefondan
// gönderilen dosya varsayılan olarak oranın ~/Kopru-Gelen klasörüne gider.
// Metinler sözlükte (dosyalar.*); makinenin ret nedeni kodla gelirse telefonun dilinde (dosya-is.js nedenMetni).

import { api, esc, toast, UYGULAMA } from './depo.js';
import { yuvaBilgisi, bulunma } from './hesap.js';
import { simge, geriDugmesi } from './simge.js';
import { fotoDosyasi } from './ekleme.js';
import { t } from './dil/dil.js';
import { kilitAcik, kilidiAc, isYap, icerikAl, gonder, turBul, onizlenirMi, indir, paylas, paylasilirMi, boyutYaz, tarihYaz, nedenMetni, AZAMI_BOYUT, YAZ_ONAYI } from './dosya-is.js';

const GELEN = '~/Kopru-Gelen';
const DIGER_SAYI = 8;
const ARAMA_MS = 450;
const METIN_SINIRI = 256 * 1024;
const kisaYol = y => String(y || '').replace(/^\/(Users|home)\/[^/]+/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~');
const sonParca = y => String(y || '').split(/[\\/]/).filter(Boolean).pop() || y;
const altYol = (...p) => p.filter(Boolean).join('/');
const SIMGE_EK = {
  klasor: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  indir: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  paylas: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/>',
};
const ekSimge = (ad, boy = 20) => `<svg class="simge" width="${boy}" height="${boy}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SIMGE_EK[ad]}</svg>`;

// Ekranın biçemi ayrı dosyada (stil.css'e dokunmadan); bir kez eklenir.
export function bicemYukle() {
  if (document.getElementById('dosyalarBicem')) return;
  const l = Object.assign(document.createElement('link'), { id: 'dosyalarBicem', rel: 'stylesheet', href: '/dosyalar.css' });
  document.head.appendChild(l);
}

// Son konum ekran değişse de durur (geri gelince kaldığı yerden).
const s = { makine: null, kok: null, yol: '', gorunum: 'kokler', liste: null, arama: '', sonuclar: null, dosya: null, gonderilen: null, hedef: 'gelen', kokSuz: '', digerAcik: false };
let blobUrl = null;
const blobBirak = () => { if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = null; };

// Makineler: yuvalar (cihaz satırları) makineye göre gruplanır; dosya işi o makinenin çevrimiçi bir yuvasına gider.
export function makineler(d) {
  const m = new Map();
  for (const c of d?.cihazlar || []) {
    const ad = yuvaBilgisi(d, c.ad).makine;
    const g = m.get(ad) || { ad, yuvalar: [], cevrimici: false };
    g.yuvalar.push(c.ad);
    if (c.cevrimici) g.cevrimici = true;
    m.set(ad, g);
  }
  for (const g of m.values()) {
    const acik = (d.cihazlar || []).filter(c => c.cevrimici && g.yuvalar.includes(c.ad)).map(c => c.ad);
    g.yuva = acik.find(a => a === g.ad) || acik.sort()[0] || null;
  }
  return [...m.values()].sort((a, b) => b.cevrimici - a.cevrimici || a.ad.localeCompare(b.ad, 'tr'));
}

// Seçili makine çevrimiçi değilse ilk çevrimiçi makine (makineler çevrimiçi olana ve ada göre sıralı).
export function makineSec(d, secili) {
  const l = makineler(d);
  if (l.some(m => m.ad === secili && m.cevrimici)) return secili;
  return l.find(m => m.cevrimici)?.ad || secili;
}

export function dosyalarEkrani(kok, u) {
  bicemYukle();
  const $ = q => kok.querySelector(q);
  // Seçili makine çevrimdışıysa ilk çevrimiçi makine seçilir (makineSec).
  const makine = () => {
    s.makine = makineSec(u.durum, s.makine);
    return makineler(u.durum).find(m => m.ad === s.makine && m.cevrimici) || null;
  };
  const makineAdi = () => makine()?.ad || t('dosyalar.makine');
  let kokler = { bilinen: [], diger: [], makine: null }, aramaZaman = null, aramaNo = 0, isNo = 0;

  // Makineye imzalı iş: ekranda bekleme durumu gösterilir; hata metni döner.
  async function makineIsi(alanlar, bekleme) {
    const m = makine();
    if (!m) throw new Error(t('dosyalar.makine_cevrimdisi'));
    return isYap({ cihaz: m.yuva, ...alanlar }, d => { if (bekleme && d === 'bekliyor') bekleme(t('dosyalar.bekleniyor', { ad: m.ad })); if (bekleme && d === 'alindi') bekleme(t('dosyalar.hazirliyor', { ad: m.ad })); });
  }

  // Gönder ve onay adımlarında alt menü gizlenir (Acil'deki gibi: düğme altta, menüyle çakışmasın).
  function menuGoster(goster) {
    const m = document.getElementById('altMenu');
    if (!m || location.hash !== '#dosyalar') return;
    m.hidden = !goster;
    document.body.classList.toggle('menulu', goster);
  }

  function ciz() {
    menuGoster(!(kilitAcik() && ['gonder', 'onay'].includes(s.gorunum)));
    if (!kilitAcik()) return kilitCiz();
    ({ kokler: koklerCiz, klasor: klasorCiz, arama: klasorCiz, dosya: dosyaCiz, gonder: gonderCiz, onay: onayCiz }[s.gorunum] || koklerCiz)();
  }

  function kilitCiz() {
    kok.innerHTML = `<div class="ust">${geriDugmesi()}<h1>${t('dosyalar.baslik')}</h1></div>
      <div class="kart dosya-kilit">${simge('parmak', 32)}<b>${t('dosyalar.kilitli')}</b>
        <span>${t('dosyalar.kilit_aciklama')}</span>
        <button class="dugme ana" type="button" id="kilitAc">${simge('parmak', 18)}${t('terminal.kilidi_ac')}</button><span class="ipucu" id="kilitHata"></span></div>`;
    $('.geri').onclick = () => u.git('');
    $('#kilitAc').onclick = ac;
  }
  async function ac() {
    try { await kilidiAc(); ciz(); } catch (e) {
      const h = $('#kilitHata');
      if (h) h.textContent = e.kilitYok ? e.message : e?.name === 'NotAllowedError' ? t('terminal.parmak_iptal') : t('terminal.dogrulanamadi', { mesaj: e?.message || e });
    }
  }

  // --- Kökler: makine seçimi, gelen dosyalar, son kullanılan ve diğer klasörler ---
  function makineCipleri() {
    const l = makineler(u.durum);
    return `<div class="dosya-makineler" role="radiogroup" aria-label="${esc(t('dosyalar.makine'))}">${l.length ? l.map(m => `<button type="button" class="cip ${m.ad === s.makine ? 'secili' : ''}" role="radio" aria-checked="${m.ad === s.makine}" data-makine="${esc(m.ad)}"${m.cevrimici ? '' : ' disabled'}>
      <span class="nokta${m.cevrimici ? ' acik' : ''}"></span>${esc(m.ad)}</button>`).join('') : `<span class="bos">${u.durum ? t('dosyalar.makine_yok') : t('ortak.yukleniyor')}</span>`}</div>`;
  }
  const kokSatiri = (yol, ad = sonParca(yol), alt = kisaYol(yol)) => `
    <button type="button" class="dosya-satir" data-kok="${esc(yol)}"><span class="dosya-simge klasor">${ekSimge('klasor')}</span>
      <span class="dosya-ad"><b>${esc(ad)}</b><small class="mono">${esc(alt)}</small></span>${simge('ileri', 18)}</button>`;

  function koklerCiz() {
    const m = makine();
    const suz = s.kokSuz.trim().toLocaleLowerCase('tr');
    const uyan = l => l.filter(k => !suz || k.toLocaleLowerCase('tr').includes(suz));
    const bilinen = uyan(kokler.bilinen), diger = uyan(kokler.diger);
    const digerGoster = s.digerAcik || suz ? diger : diger.slice(0, DIGER_SAYI);
    kok.innerHTML = `
      <div class="ust">${geriDugmesi()}<h1>${t('dosyalar.baslik')}</h1>
        ${m ? `<button class="dugme simge" type="button" id="fotoDugme" title="${esc(t('dosyalar.foto_cek'))}" aria-label="${esc(t('dosyalar.foto_cek'))}">${simge('kamera')}</button>
          <button class="dugme simge" type="button" id="gonderDugme" aria-label="${esc(t('dosyalar.gelene_gonder'))}">${ekSimge('paylas')}</button>` : ''}</div>
      ${makineCipleri()}
      ${!m ? `<p class="bos">${t('dosyalar.cevrimici_yok')}</p>` : `
      <label class="ara-kutu">${simge('ara', 18)}<input type="search" id="kokAra" placeholder="${esc(t('dosyalar.kok_ara_yer'))}" autocomplete="off" aria-label="${esc(t('dosyalar.kok_ara_aria'))}" value="${esc(s.kokSuz)}"></label>
      <div class="dosya-liste">${kokSatiri(GELEN, t('dosyalar.gelen'))}</div>
      ${kokler.makine !== m.ad ? `<p class="bos">${t('dosyalar.klasorler_aliniyor')}</p>` : `
      ${bilinen.length ? `<h2>${t('dosyalar.son_kullanilan')}</h2><div class="dosya-liste">${bilinen.map(k => kokSatiri(k)).join('')}</div>` : ''}
      ${diger.length ? `<h2>${t('dosyalar.diger')}</h2><div class="dosya-liste">${digerGoster.map(k => kokSatiri(k)).join('')}</div>
        ${digerGoster.length < diger.length ? `<button class="dugme kucuk dosya-daha" type="button" id="digerAc">${t('dosyalar.daha', { n: diger.length - digerGoster.length })}</button>` : ''}` : ''}
      ${!bilinen.length && !diger.length ? `<p class="bos">${t(suz ? 'dosyalar.eslesen_klasor_yok' : 'dosyalar.proje_yok')}</p>` : ''}`}
      <p class="ipucu">${t('dosyalar.kok_ipucu')}</p>`}`;
    $('.geri').onclick = () => u.git('');
    for (const b of kok.querySelectorAll('[data-makine]')) b.onclick = () => { s.makine = b.dataset.makine; koklerAl(); ciz(); };
    for (const b of kok.querySelectorAll('[data-kok]')) b.onclick = () => klasorAc(b.dataset.kok, '');
    const ara = $('#kokAra');
    if (ara) ara.oninput = () => { s.kokSuz = ara.value; const k = ara.selectionStart; koklerCiz(); const y = $('#kokAra'); y.focus(); y.setSelectionRange(k, k); };
    if ($('#digerAc')) $('#digerAc').onclick = () => { s.digerAcik = true; koklerCiz(); };
    if ($('#fotoDugme')) $('#fotoDugme').onclick = () => dosyaSec('gelen', true);
    if ($('#gonderDugme')) $('#gonderDugme').onclick = () => dosyaSec('gelen');
  }

  // Yeni oturumdaki gibi: makinenin bütün yuvalarında bilinen klasörler birleşir.
  async function koklerAl() {
    const m = makine();
    if (!m || kokler.makine === m.ad) return;
    const yuvalar = m.yuvalar;
    const l = await Promise.all(yuvalar.map(y => api('GET', `/t/klasorler?tumu=1&cihaz=${encodeURIComponent(y)}`).catch(() => ({ bilinen: [], diger: [] }))));
    if (makine()?.ad !== m.ad) return;
    const bilinen = [...new Set(l.flatMap(x => x.bilinen || []))];
    kokler = { makine: m.ad, bilinen, diger: [...new Set(l.flatMap(x => x.diger || []))].filter(k => !bilinen.includes(k)).sort((a, b) => a.localeCompare(b, 'tr')) };
    if (s.gorunum === 'kokler') ciz();
  }

  // --- Klasör ve arama ---
  async function klasorAc(kokYol, yol) {
    Object.assign(s, { kok: kokYol, yol, gorunum: 'klasor', liste: null, arama: '', sonuclar: null, hata: null });
    ciz();
    const no = ++isNo;
    try {
      const is = await makineIsi({ tur: 'dosya_liste', kok: kokYol, yol }, metin => { if (no === isNo) bekleCiz(metin); });
      if (no !== isNo) return;
      if (is.durum === 'hata') s.hata = nedenMetni(is); else s.liste = is.sonuc;
    } catch (e) { if (no === isNo) s.hata = e.message; }
    if (no === isNo && s.gorunum === 'klasor') ciz();
  }
  const bekleCiz = metin => { const b = $('#bekle'); if (b) b.textContent = metin; };

  // Açık klasörün sessizce yeniden listelenmesi (canlı haberle): liste silinmez, yalnız içerik değiştiyse çizilir.
  // Kullanıcının başlattığı iş (isNo) sürerken ya da başka görünüme geçildiyse sonuç bırakılır.
  let tazeleniyor = false;
  async function klasorTazele() {
    if (tazeleniyor || s.gorunum !== 'klasor' || !s.liste || !kilitAcik() || !makine()) return;
    const { kok: k, yol } = s, no = isNo;
    tazeleniyor = true;
    try {
      const is = await makineIsi({ tur: 'dosya_liste', kok: k, yol });
      if (no !== isNo || s.gorunum !== 'klasor' || s.kok !== k || s.yol !== yol || is.durum !== 'bitti') return;
      if (JSON.stringify(is.sonuc) === JSON.stringify(s.liste)) return;
      s.liste = is.sonuc;
      if (document.activeElement?.id !== 'dAra') ciz();
    } catch {} finally { tazeleniyor = false; }
  }

  const satir = (o, i, alt) => {
    const kilit = o.kilitli, klasor = o.tip === 'klasor';
    // Arama sonucunda yol (mono) ve boyut; listede boyut, tarih ve uyarılar.
    const meta = alt != null ? `<span class="mono">${esc(alt)}</span>${klasor ? '' : ` · ${esc(boyutYaz(o.boyut))}`}`
      : esc([klasor ? '' : boyutYaz(o.boyut), tarihYaz(o.degisme), o.disari ? t('dosyalar.kok_disi') : '', o.boyut > AZAMI_BOYUT ? t('dosyalar.buyuk_rozet') : ''].filter(Boolean).join(' · '));
    return `<button type="button" class="dosya-satir${kilit ? ' kilitli' : ''}${o.gizli ? ' gizli' : ''}" data-i="${i}" ${kilit ? 'aria-disabled="true"' : ''}>
      <span class="dosya-simge${klasor ? ' klasor' : ''}">${kilit ? simge('kilit') : klasor ? ekSimge('klasor') : simge('belge')}</span>
      <span class="dosya-ad"><b>${esc(o.ad)}</b><small>${meta}</small></span>
      ${kilit ? `<em>${t('dosyalar.kilitli_rozet')}</em>` : klasor ? simge('ileri', 18) : ''}</button>`;
  };

  function klasorCiz() {
    const yolMetni = altYol(kisaYol(s.kok), s.yol);
    const baslik = s.yol ? sonParca(s.yol) : s.kok === GELEN ? t('dosyalar.gelen') : sonParca(s.kok);
    const aramada = s.gorunum === 'arama';
    let govde;
    if (aramada) {
      govde = s.sonuclar === null ? `<p class="bos" id="bekle">${t('dosyalar.araniyor')}</p>`
        : s.sonuclar.hata ? `<p class="bos hata-metni">${esc(s.sonuclar.hata)}</p>`
        : s.sonuclar.sonuclar.length ? `<div class="dosya-liste">${s.sonuclar.sonuclar.map((o, i) => satir(o, i, altYol(kisaYol(s.kok), o.yol.split('/').slice(0, -1).join('/')))).join('')}</div>
          <p class="ipucu">${t('dosyalar.sonuc', { n: s.sonuclar.sonuclar.length })}${s.sonuclar.eksik ? t('dosyalar.sonuc_sinir') : ''}</p>`
        : `<p class="bos">${t('dosyalar.eslesen_dosya_yok')}</p>`;
    } else {
      govde = s.hata ? `<div class="uyari-kutu">${simge('uyari', 18)}<span>${esc(s.hata)}</span></div>`
        : !s.liste ? `<p class="bos" id="bekle">${esc(t('dosyalar.bekleniyor', { ad: makineAdi() }))}</p>`
        : s.liste.ogeler.length ? `<div class="dosya-liste">${s.liste.ogeler.map((o, i) => satir(o, i)).join('')}</div>
          <p class="ipucu">${t('dosyalar.oge', { n: s.liste.toplam })}${s.liste.kesildi ? t('dosyalar.ilk', { n: s.liste.ogeler.length }) : ''}</p>`
        : `<p class="bos">${t('dosyalar.klasor_bos')}</p>`;
    }
    kok.innerHTML = `
      <div class="ust">${geriDugmesi()}<div class="genis"><h1>${esc(baslik)}</h1><div class="dosya-yol mono">${esc(makine()?.ad || '')} · ${esc(yolMetni)}</div></div>
        <button class="dugme simge" type="button" id="fotoDugme" title="${esc(t('dosyalar.foto_cek'))}" aria-label="${esc(t('dosyalar.foto_cek'))}">${simge('kamera')}</button>
        <button class="dugme simge" type="button" id="gonderDugme" aria-label="${esc(t('dosyalar.klasore_gonder'))}">${ekSimge('paylas')}</button></div>
      <label class="ara-kutu">${simge('ara', 18)}<input type="search" id="dAra" placeholder="${esc(t('dosyalar.ara_yer'))}" autocomplete="off" aria-label="${esc(t('dosyalar.ara_aria'))}" value="${esc(s.arama)}"></label>
      ${govde}`;
    $('.geri').onclick = geri;
    $('#fotoDugme').onclick = () => dosyaSec(s.kok === GELEN && !s.yol ? 'gelen' : 'klasor', true);
    $('#gonderDugme').onclick = () => dosyaSec('gelen');
    $('#dAra').oninput = e => aramaYaz(e.target.value);
    const kaynak = aramada ? s.sonuclar?.sonuclar : s.liste?.ogeler;
    for (const b of kok.querySelectorAll('[data-i]')) b.onclick = () => ogeAc(kaynak[Number(b.dataset.i)], aramada);
  }

  function aramaYaz(q) {
    s.arama = q;
    clearTimeout(aramaZaman);
    if (q.trim().length < 2) {
      if (s.gorunum === 'arama') { s.gorunum = 'klasor'; s.sonuclar = null; klasorCizOdakli(); }
      return;
    }
    aramaZaman = setTimeout(async () => {
      const no = ++aramaNo;
      Object.assign(s, { gorunum: 'arama', sonuclar: null });
      klasorCizOdakli();
      try {
        const is = await makineIsi({ tur: 'dosya_liste', kok: s.kok, yol: s.yol, ara: q.trim() }, bekleCiz);
        if (no === aramaNo) s.sonuclar = is.durum === 'hata' ? { hata: nedenMetni(is) } : is.sonuc;
      } catch (e) { if (no === aramaNo) s.sonuclar = { hata: e.message }; }
      if (no === aramaNo && s.gorunum === 'arama') klasorCizOdakli();
    }, ARAMA_MS);
  }
  function klasorCizOdakli() {
    const g = $('#dAra'), odak = document.activeElement === g, k = g?.selectionStart;
    klasorCiz();
    if (odak) { const y = $('#dAra'); y.focus(); y.setSelectionRange(k, k); }
  }

  function ogeAc(o, aramadan) {
    if (!o) return;
    if (o.kilitli) return toast(t(o.disari ? 'dosyalar.baglanti_kok_disi' : 'dosyalar.korunuyor'));
    const yol = aramadan ? o.yol : altYol(s.yol, o.ad);
    if (o.tip === 'klasor') return klasorAc(s.kok, yol);
    blobBirak();
    s.dosya = { ...o, yol, durum: 'hazir', blob: null, hata: null, donus: aramadan ? 'arama' : 'klasor' };
    s.gorunum = 'dosya';
    ciz();
    if (o.boyut <= AZAMI_BOYUT && onizlenirMi(o.ad)) dosyaAl();
  }

  function geri() {
    if (s.gorunum === 'arama') { s.arama = ''; s.sonuclar = null; s.gorunum = 'klasor'; return ciz(); }
    if (!s.yol) { s.gorunum = 'kokler'; return ciz(); }
    klasorAc(s.kok, s.yol.split('/').slice(0, -1).join('/'));
  }

  // --- Dosya: alma ve önizleme ---
  async function dosyaAl() {
    const d = s.dosya;
    d.durum = 'aliniyor'; d.hata = null; ciz();
    try {
      const is = await makineIsi({ tur: 'dosya_al', kok: s.kok, yol: d.yol }, metin => { if (s.dosya === d) bekleCiz(metin); });
      if (is.durum === 'hata') throw Object.assign(new Error(nedenMetni(is)), { buyuk: is.sonuc?.buyuk });
      d.blob = await icerikAl(is.id, d.ad);
      d.durum = 'alindi';
    } catch (e) { d.durum = 'hata'; d.hata = e.message; }
    if (s.dosya === d && s.gorunum === 'dosya') ciz();
  }

  async function onizleme(d) {
    const tur = turBul(d.ad);
    blobBirak();
    blobUrl = URL.createObjectURL(d.blob);
    if (tur === 'gorsel') return `<img src="${blobUrl}" alt="${esc(d.ad)}">`;
    if (tur === 'video') return `<video src="${blobUrl}" controls playsinline preload="metadata"></video>`;
    if (tur === 'ses') return `<audio src="${blobUrl}" controls preload="metadata"></audio>`;
    if (tur === 'pdf' && (UYGULAMA || /Android/i.test(navigator.userAgent))) return `<div class="dosya-bos">${simge('belge', 32)}<span>${t('dosyalar.pdf_alindi')}</span></div>`;
    if (tur === 'pdf') return `<iframe src="${blobUrl}" title="${esc(d.ad)}"></iframe>`;
    if (tur === 'metin') {
      const metin = await d.blob.slice(0, METIN_SINIRI).text();
      return `<pre class="mono">${esc(metin)}</pre>${d.blob.size > METIN_SINIRI ? `<p class="ipucu">${t('dosyalar.ilk_kisim', { boyut: esc(boyutYaz(METIN_SINIRI)) })}</p>` : ''}`;
    }
    return `<div class="dosya-bos">${simge('belge', 32)}<span>${t('dosyalar.onizlenmiyor_tur')}</span></div>`;
  }

  async function dosyaCiz() {
    const d = s.dosya, buyuk = d.boyut > AZAMI_BOYUT;
    let ust = '';
    if (buyuk) ust = `<div class="kart dosya-buyuk"><b>${t('dosyalar.buyuk_baslik')}</b>
        <span>${t('dosyalar.buyuk_aciklama')}</span>
        <button class="dugme" type="button" disabled>${t('dosyalar.drive')}</button><span class="yakinda">${t('dosyalar.yakinda')}</span></div>`;
    else if (d.durum === 'aliniyor') ust = `<div class="dosya-onizleme bekliyor"><p class="bos" id="bekle">${esc(t('dosyalar.bekleniyor', { ad: makineAdi() }))}</p></div>`;
    else if (d.durum === 'hata') ust = `<div class="uyari-kutu">${simge('uyari', 18)}<span>${esc(d.hata)}</span></div>`;
    else if (d.durum === 'alindi') ust = `<div class="dosya-onizleme tur-${turBul(d.ad)}">${await onizleme(d)}</div>`;
    else ust = `<div class="dosya-onizleme"><div class="dosya-bos">${simge('belge', 32)}<span>${t('dosyalar.onizlenmiyor')}</span></div></div>`;
    if (s.dosya !== d || s.gorunum !== 'dosya') return;
    const paylasilir = d.blob && paylasilirMi(d.blob);
    kok.innerHTML = `
      <div class="ust">${geriDugmesi()}<div class="genis"><h1>${esc(d.ad)}</h1><div class="dosya-yol mono">${esc(altYol(kisaYol(s.kok), d.yol))}</div></div></div>
      ${ust}
      <div class="bilgi-tablo dosya-bilgi"><div><span>${t('dosyalar.boyut')}</span>${esc(boyutYaz(d.boyut))}</div><div><span>${t('dosyalar.son_degisiklik')}</span>${esc(tarihYaz(d.degisme))}</div><div><span>${t('dosyalar.makine')}</span>${esc(makine()?.ad || s.makine || '')}</div></div>
      ${buyuk ? '' : `<div class="satir dosya-eylem">
        ${d.blob ? `<button class="dugme" type="button" id="indir">${ekSimge('indir', 18)}${t('dosyalar.indir')}</button>
          ${paylasilir ? `<button class="dugme ana" type="button" id="paylas">${ekSimge('paylas', 18)}${t('dosyalar.paylas')}</button>` : ''}`
        : d.durum !== 'aliniyor' ? `<button class="dugme ana" type="button" id="al">${ekSimge('indir', 18)}${t(d.durum === 'hata' ? 'ortak.yeniden_dene' : 'dosyalar.telefona_al')}</button>` : ''}</div>`}`;
    $('.geri').onclick = () => { blobBirak(); s.dosya = null; s.gorunum = d.donus; ciz(); };
    if ($('#al')) $('#al').onclick = dosyaAl;
    if ($('#indir')) $('#indir').onclick = () => indir(d.blob, d.ad);
    if ($('#paylas')) $('#paylas').onclick = () => paylas(d.blob, d.ad).catch(e => { if (e?.name !== 'AbortError') toast(e.message); });
  }

  // --- Gönderme: dosya seçimi → hedef → (göz atılan klasörse) onay → parmak izi → yükleme ---
  function dosyaSec(varsayilan, kamera = false) {
    const g = Object.assign(document.createElement('input'), { type: 'file', ...(kamera ? { accept: 'image/*', capture: 'environment' } : {}) });
    if (kamera) g.setAttribute('capture', 'environment');
    g.onchange = () => {
      const ham = g.files?.[0];
      if (!ham) return;
      const f = kamera || ham.type.startsWith('image/') || !ham.name ? fotoDosyasi(ham) : ham;
      if (f.size > AZAMI_BOYUT) return toast(t('dosyalar.buyuk_gonderilemez'));
      s.gonderilen = { dosya: f, donus: s.gorunum, durum: null };
      s.hedef = varsayilan;
      s.gorunum = 'gonder';
      ciz();
    };
    g.click();
  }

  function gonderCiz() {
    const gnd = s.gonderilen, klasorVar = !!s.kok && gnd.donus !== 'kokler';
    const hedefYol = altYol(kisaYol(s.kok), s.yol);
    const secenek = (deger, baslik, alt) => `<button type="button" class="dosya-hedef${s.hedef === deger ? ' secili' : ''}" role="radio" aria-checked="${s.hedef === deger}" data-hedef="${deger}">
      <span class="dosya-radyo"></span><span class="dosya-ad"><b>${esc(baslik)}</b><small class="mono">${esc(alt)}</small></span></button>`;
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('ortak.vazgec'))}<h1>${t('ortak.gonder')}</h1></div>
      <div class="kart dosya-gonderilen">${simge('belge', 22)}<span class="dosya-ad"><b>${esc(gnd.dosya.name)}</b><small>${esc(t('dosyalar.hedef_makine', { boyut: boyutYaz(gnd.dosya.size), makine: makine()?.ad || '' }))}</small></span></div>
      <h2>${t('dosyalar.nereye')}</h2>
      <div class="dosya-hedefler" role="radiogroup" aria-label="${esc(t('dosyalar.hedef_aria'))}">
        ${secenek('gelen', t('dosyalar.gelen'), `${GELEN}/`)}
        ${klasorVar ? secenek('klasor', t('dosyalar.gozatilan'), `${hedefYol}/`) : ''}</div>
      <p class="ipucu">${s.hedef === 'klasor' ? t('dosyalar.klasor_ipucu', { yer: esc(bulunma(makine()?.ad || t('dosyalar.makine'))) }) : t('dosyalar.gelen_ipucu')} ${t('dosyalar.ayni_ad_ipucu')}</p>
      <div class="alt-sabit"><button class="dugme ana buyuk" type="button" id="ileri"${gnd.durum ? ' disabled' : ''}>${esc(ilerlemeMetni(gnd) || t(s.hedef === 'klasor' ? 'dosyalar.devam' : 'ortak.gonder'))}</button></div>`;
    $('.geri').onclick = () => { if (!gnd.durum) { s.gorunum = gnd.donus; s.gonderilen = null; ciz(); } };
    for (const b of kok.querySelectorAll('[data-hedef]')) b.onclick = () => { if (!gnd.durum) { s.hedef = b.dataset.hedef; gonderCiz(); } };
    $('#ileri').onclick = () => (s.hedef === 'klasor' ? (s.gorunum = 'onay', ciz()) : gonderBaslat());
  }

  // Göz atılan klasöre yazmak: Acil ekranındaki gibi ayrı onay adımı; "Evet" imzalı niyete onay olarak girer.
  function onayCiz() {
    const gnd = s.gonderilen, hedefYol = altYol(kisaYol(s.kok), s.yol);
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('ortak.vazgec'))}</div>
      <div class="buyuk-simge turuncu-ton">${simge('uyari', 30)}</div>
      <h1 class="buyuk-baslik">${t('dosyalar.onay_baslik')}</h1>
      <div class="bilgi-tablo">
        <div><span>${t('dosyalar.dosya')}</span>${esc(gnd.dosya.name)} · ${esc(boyutYaz(gnd.dosya.size))}</div>
        <div><span>${t('dosyalar.makine')}</span>${esc(makine()?.ad || '')}</div>
        <div><span>${t('dosyalar.klasor')}</span><code class="mono">${esc(hedefYol)}/</code></div>
        <div><span>${t('dosyalar.ayni_ad')}</span>${t('dosyalar.ayni_ad_deger')}</div>
      </div>
      <p class="ipucu">${t('dosyalar.onay_ipucu', { yer: esc(bulunma(makine()?.ad || t('dosyalar.makine'))) })}</p>
      <div class="alt-sabit"><button class="dugme turuncu buyuk" type="button" id="evet"${gnd.durum ? ' disabled' : ''}>${esc(ilerlemeMetni(gnd) || t('dosyalar.evet_yaz'))}</button>
        ${gnd.durum ? '' : `<button class="dugme buyuk" type="button" id="gelene">${t('dosyalar.gelene_gonder')}</button>`}</div>`;
    $('.geri').onclick = () => { if (!gnd.durum) { s.gorunum = 'gonder'; ciz(); } };
    $('#evet').onclick = () => gonderBaslat();
    if ($('#gelene')) $('#gelene').onclick = () => { s.hedef = 'gelen'; s.gorunum = 'gonder'; ciz(); gonderBaslat(); };
  }
  const ilerlemeMetni = gnd => ({ parmak: t('dosyalar.parmak_bekleniyor'), yukleniyor: t('ortak.yukleniyor'), bekliyor: t('dosyalar.bekleniyor', { ad: makineAdi() }), alindi: t('dosyalar.yaziliyor') }[gnd.durum] || '');

  async function gonderBaslat() {
    const gnd = s.gonderilen, m = makine();
    if (!m) return toast(t('dosyalar.makine_cevrimdisi'));
    const hedef = s.hedef === 'klasor' ? { hedef: 'klasor', kok: s.kok, yol: s.yol, onay: YAZ_ONAYI } : { hedef: 'gelen' };
    // İlerleme bulunulan adımın (hedef seçimi ya da onay) düğmesinde görünür.
    const goster = d => { gnd.durum = d; if (s.gonderilen === gnd && ['gonder', 'onay'].includes(s.gorunum)) ciz(); };
    try {
      const is = await gonder(m.yuva, gnd.dosya, hedef, goster);
      if (is.durum === 'hata') throw new Error(nedenMetni(is));
      toast(t('dosyalar.gonderildi', { ad: is.sonuc.ad, hedef: is.sonuc.hedef === 'gelen' ? GELEN : altYol(kisaYol(s.kok), is.sonuc.yol) }));
      s.gonderilen = null;
      if (gnd.donus === 'kokler') { s.gorunum = 'kokler'; ciz(); } else klasorAc(s.kok, s.yol);
    } catch (e) {
      gnd.durum = null;
      toast(e?.name === 'NotAllowedError' ? t('ortak.parmak_izi_iptal') : e.message);
      if (s.gonderilen === gnd) { s.gorunum = 'gonder'; ciz(); }
    }
  }

  // Arka plandan dönünce kilit yeniden istenir; süre dolunca da (15 saniyede bir bakılır).
  let acik = true;
  const kapat = () => { if (location.hash !== '#dosyalar') { acik = false; blobBirak(); window.removeEventListener('hashchange', kapat); } };
  window.addEventListener('hashchange', kapat);
  const bekci = setInterval(() => { if (!acik) return clearInterval(bekci); if (!kilitAcik() && !$('.dosya-kilit') && !s.gonderilen?.durum) ciz(); }, 15000);

  ciz();
  koklerAl();
  if (s.gorunum === 'klasor' && s.kok && !s.liste) klasorAc(s.kok, s.yol);
  if (!kilitAcik()) ac();
  // Canlı güncelleme: kökler görünümü makine çevrimiçi/dışı olunca yeniden çizilir. Açık klasör makine yeniden
  // çevrimiçi olunca, gelen klasörü de bir makineye dosya gelince ({kaynak: 'dosya'}) sessizce yeniden listelenir.
  let cevrimici = !!makine()?.cevrimici;
  return {
    durumGeldi: () => {
      if (s.gorunum === 'kokler' && kilitAcik() && document.activeElement?.id !== 'kokAra') { koklerAl(); koklerCiz(); }
      const simdi = !!makine()?.cevrimici;
      if (simdi && !cevrimici) klasorTazele();
      cevrimici = simdi;
    },
    olay: o => { if (o?.kaynak === 'dosya' && s.kok === GELEN) klasorTazele(); },
  };
}
