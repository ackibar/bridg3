// Kütüphane (#kutuphane): Mac'teki bütün MD dosyaları (yerel/kutuphane-senkron.js) ve telefondan eklenen
// talimatlar. Kategoriler açılır-kapanır klasör ağacıdır; ad "a/b/c" ise a ve b alt klasör olur. Arama
// adda ve kategoride hemen, içerikte sunucuda (GET /t/kutuphane?q=, ilk 50) yapılır. Telefonda eklenen/
// düzenlenen kayıt bu telefonun imza anahtarıyla imzalanır (niyet: tür, kategori, ad, içerik özeti);
// makineler içeriği göreve eklemeden önce imzayı doğrular (mcp/ekip.js). Görev ekranı kutuphaneSecici ile seçer.

import { api, esc, toast, imzala, ozetHex, once } from './depo.js';
import { simge, geriDugmesi } from './simge.js';
import { katla } from './katla.js';
import { t, sayi, tarih } from './dil/dil.js';
import { kapakModeli } from './kapak.js';
import { kapakHtml, kapakStiliEkle } from './kapak-cizim.js';

// Kategori adları veridir (Mac'teki klasör adları, kutuphane-senkron.js): çevrilmez.
const ONERILEN = ['Roller', 'Kurallar', 'Proje', 'Şablonlar'];
const ARAMA_SINIRI = 50; // sunucu en çok bu kadar döner; fazlası gelirse eski sunucu q'yu tanımıyordur
export const GORUNUM = 'kutuphane.gorunum'; // localStorage: 'izgara' | 'liste'
export const DILIM_BOYU = 24;
export const gorunumOku = (depo = globalThis.localStorage) => { try { return depo?.getItem(GORUNUM) === 'liste' ? 'liste' : 'izgara'; } catch { return 'izgara'; } };
export const gorunumYaz = (g, depo = globalThis.localStorage) => { const v = g === 'liste' ? 'liste' : 'izgara'; try { depo?.setItem(GORUNUM, v); } catch {} return v; };

// Büyük dosyalar "Ad (i/n)" adlı parçalar olarak saklanır (Mac'te yerel/kutuphane-senkron.js). Parçalı
// kayıt tek satır olur: kimliği ilk parçanın, gerisini görevi alan makine kendisi ekler.
export const parcaAdi = ad => {
  const m = /^(.*) \((\d+)\/(\d+)\)$/.exec(ad || '');
  return m && +m[3] >= 2 && +m[2] >= 1 && +m[2] <= +m[3] ? { temel: m[1], i: +m[2], n: +m[3] } : null;
};
export function tekSatir(liste) {
  const satirlar = [], gruplar = new Map();
  for (const k of liste) {
    const p = parcaAdi(k.ad);
    if (!p) { satirlar.push(k); continue; }
    const anahtar = JSON.stringify([k.kategori, p.temel, p.n]);
    let s = gruplar.get(anahtar);
    if (!s) gruplar.set(anahtar, s = { kategori: k.kategori, ad: p.temel, n: p.n, boyut: 0, guncel: 0, parcalar: [] }), satirlar.push(s);
    s.boyut += k.boyut || 0;
    s.guncel = Math.max(s.guncel || 0, k.guncel || 0);
    s.parcalar.push({ i: p.i, id: k.id });
  }
  for (const s of gruplar.values()) { s.parcalar.sort((a, b) => a.i - b.i); s.id = s.parcalar[0].id; }
  return satirlar;
}
// Parça kimliği → satır (arama sonucundaki bir parça bütün belgeyi açsın).
export const satirHaritasi = satirlar => new Map(satirlar.flatMap(s => (s.parcalar ? s.parcalar.map(p => [p.id, s]) : [[s.id, s]])));
const sayiYaz = n => sayi(n);

// Ağaç: kategori → alt klasörler ("/" ile) → belgeler. Aynı klasörde "A" varken "A · B" adlı belge A'nın
// eki olur (skill'in references/ dosyaları): A satırında "+n ek" görünür.
export function agacKur(satirlar) {
  const kok = new Map();
  const dugum = (ust, ad, yol) => {
    if (!ust.has(ad)) ust.set(ad, { ad, yol, klasorler: new Map(), ogeler: [], sayi: 0 });
    return ust.get(ad);
  };
  for (const s of satirlar) {
    const yol = s.ad.split('/');
    let d = dugum(kok, s.kategori, s.kategori);
    d.sayi++;
    for (const [i, p] of yol.slice(0, -1).entries()) { d = dugum(d.klasorler, p, `${s.kategori}\n${yol.slice(0, i + 1).join('/')}`); d.sayi++; }
    d.ogeler.push({ ...s, gorunen: yol.at(-1) || s.ad });
  }
  const duzenle = (d, kategori) => {
    // Tek alt klasörden ibaret klasör birleşir (Hafıza'da her şey "ev/" altında: boş bir tıklama olmasın).
    while (!d.ogeler.length && d.klasorler.size === 1) {
      const [c] = d.klasorler.values();
      Object.assign(d, { klasorler: c.klasorler, ogeler: c.ogeler }, kategori ? {} : { ad: `${d.ad}/${c.ad}`, yol: c.yol });
    }
    const adlar = new Map(d.ogeler.map(o => [o.gorunen, o]));
    d.ogeler = d.ogeler.filter(o => {
      const m = /^(.+?) · /.exec(o.gorunen), ana = m && adlar.get(m[1]);
      if (!ana || ana === o) return true;
      (ana.ekler ||= []).push(o);
      return false;
    });
    d.ogeler.sort((a, b) => a.gorunen.localeCompare(b.gorunen, 'tr'));
    for (const k of d.klasorler.values()) duzenle(k);
  };
  for (const d of kok.values()) duzenle(d, true);
  return [...kok.values()].sort(kategoriSirasi);
}
// Claude'un kendi kategorileri başta, ev klasörleri ortada, gizli klasörler (".claude" gibi) sonda.
const ONCELIK = ["Skill'ler", 'Hafıza', 'Planlar', 'Kurallar', 'Roller', 'Şablonlar', "Skill'ler (ikinci hesap)", 'Hafıza (ikinci hesap)', "Skill'ler (diğer araçlar)"];
const sira = ad => { const i = ONCELIK.indexOf(ad); return i >= 0 ? i : ad.startsWith('.') ? 200 : 100; };
export const kategoriSirasi = (a, b) => sira(a.ad ?? a) - sira(b.ad ?? b) || String(a.ad ?? a).localeCompare(String(b.ad ?? b), 'tr');

// Kapak ızgarası için kategori sayımı, sıralama, tembel çizim dilimlemesi ve kart HTML'i.
export function kategorileriSay(satirlar) {
  const sayac = new Map();
  for (const s of satirlar) sayac.set(s.kategori, (sayac.get(s.kategori) || 0) + 1);
  return [...sayac].sort((a, b) => kategoriSirasi(a[0], b[0]));
}
export const izgaraSirala = (satirlar, kategori = null) => (kategori ? satirlar.filter(s => s.kategori === kategori) : [...satirlar])
  .sort((a, b) => kategoriSirasi(a.kategori, b.kategori) || String(a.ad).localeCompare(String(b.ad), 'tr'));
export function dilimle(liste, boy = DILIM_BOYU) {
  const n = Math.max(1, boy), dilimler = [];
  for (let i = 0; i < liste.length; i += n) dilimler.push(liste.slice(i, i + n));
  return dilimler;
}

// "5 dk önce eşitlendi"; damga yoksa son değişiklik.
function esitlemeYazisi(ozet, liste) {
  const zaman = ozet?.esitlendi || 0, son = zaman || Math.max(0, ...liste.map(k => k.guncel || 0));
  if (!son) return '';
  // once(): 45 sn–1 gün arası süre ("5 dk"), yoksa "şimdi", "dün", "18 Eki".
  const o = once(son), fark = (Date.now() - son) / 1000, sureli = fark >= 45 && fark < 86400;
  if (zaman) return t(sureli ? 'kutuphane.esitlendi_once' : 'kutuphane.esitlendi', { zaman: o });
  return t(sureli ? 'kutuphane.son_degisiklik_once' : 'kutuphane.son_degisiklik', { zaman: o });
}

// İçerikte bulunan yerden parça; aranan kelime vurgulanır.
// Eşleşme katlanmış metinde aranır ("kapanis" → "Kapanış"); katlama uzunluğu koruduğundan konum asıl metindedir.
export function vurgula(metin, arama) {
  const s = String(metin).replace(/\*\*|__|`|^#+\s*/gm, '').replace(/\s+/g, ' ').trim();
  const a = katla(arama || '');
  if (!a) return esc(s);
  const k = katla(s);
  let cikti = '', i = 0;
  for (let j = k.indexOf(a); j >= 0; j = k.indexOf(a, i)) { cikti += `${esc(s.slice(i, j))}<mark>${esc(s.slice(j, j + a.length))}</mark>`; i = j + a.length; }
  return cikti + esc(s.slice(i));
}

export function kapakKartiHtml(s, { durum, eslesme = '', arama = '', modelAl = kapakModeli } = {}) {
  const m = modelAl(s);
  const rozetler = s.n ? `<em class="kutup-parca">${esc(t('kutuphane.parca', { n: s.n }))}</em>` : '';
  return `<button type="button" class="kutup-kart" data-id="${esc(s.id)}">${kapakHtml(m, { tur: t(`kutuphane.tur.${m.tur}`), tarih: s.guncel ? tarih(s.guncel) : '' })}${rozetler ? `<span class="kutup-isaretler">${rozetler}</span>` : ''}${eslesme ? `<span class="kutup-eslesme">…${vurgula(eslesme, arama)}…</span>` : ''}</button>`;
}

// Arama: önce yerelde ad/kategori (hemen), sonra sunucuda içerik. Döner: [{ satir, eslesme }].
// Ad/kategori süzgeci de sunucuyla aynı katlamayı kullanır (katla.js).
async function ara(q, satirlar, harita) {
  const a = katla(q), sonuc = new Map();
  for (const s of satirlar) if (katla(`${s.kategori}/${s.ad}`).includes(a)) sonuc.set(s, { satir: s });
  const uzak = await api('GET', `/t/kutuphane?q=${encodeURIComponent(q)}`);
  if (Array.isArray(uzak) && uzak.length <= ARAMA_SINIRI) {
    for (const k of uzak) {
      const s = harita.get(k.id);
      if (s && (!sonuc.has(s) || (k.eslesme && !sonuc.get(s).eslesme))) sonuc.set(s, { satir: s, eslesme: k.eslesme });
    }
  }
  return [...sonuc.values()];
}

// Ekranlar arasında açık klasörler hatırlanır.
const acikKlasorler = new Set();

export function kutuphaneEkrani(kok, u) {
  let liste = [], satirlar = [], harita = new Map(), ozet = null, arama = '', sonuclar = null, zamanlayici, aramaNo = 0;
  let gorunum = gorunumOku(), seciliKat = null, gozlemci = null;
  const modeller = new Map();
  const modelAl = k => { const a = `${k.kategori}\n${k.ad}`; let m = modeller.get(a); if (!m) modeller.set(a, m = kapakModeli(k)); return m; };
  kapakStiliEkle();

  const satirCiz = (o, d) => `
    <div class="agac-oge" style="--d:${d}">
      <button type="button" data-id="${esc(o.id)}"><span>${esc(o.gorunen)}</span></button>
      ${o.n ? `<em>${t('kutuphane.parca', { n: o.n })}</em>` : ''}
      ${o.ekler ? `<button type="button" class="ek-sayi" data-ekler="${esc(o.id)}" aria-expanded="${acikKlasorler.has(`ek:${o.id}`)}"><span>${t('kutuphane.ek', { n: o.ekler.length })}</span></button>` : ''}
    </div>
    ${o.ekler && acikKlasorler.has(`ek:${o.id}`) ? o.ekler.map(e => satirCiz({ ...e, gorunen: e.gorunen.replace(/^.+? · /, '') }, d + 1)).join('') : ''}`;
  const klasorCiz = (k, d) => {
    const acik = acikKlasorler.has(k.yol);
    return `
      <button type="button" class="agac-kat${d ? ' alt' : ''}${acik ? ' acik' : ''}" style="--d:${d}" data-yol="${esc(k.yol)}" aria-expanded="${acik}">
        ${simge(acik ? 'asagi' : 'ileri', 16)}<span>${esc(k.ad)}</span><small>${sayiYaz(k.sayi)}</small></button>
      ${acik ? [...k.klasorler.values()].sort((a, b) => a.ad.localeCompare(b.ad, 'tr')).map(x => klasorCiz(x, d + 1)).join('') + k.ogeler.map(o => satirCiz(o, d + 1)).join('') : ''}`;
  };

  function izgaraCiz(kutu, ogeler, ustHtml = '') {
    const dilimler = dilimle(ogeler, DILIM_BOYU);
    const cizDilim = d => d.map(x => kapakKartiHtml(x.satir, { durum: u.durum, eslesme: x.eslesme, arama, modelAl })).join('');
    kutu.innerHTML = ustHtml + dilimler.map((d, i) => i === 0 ? `<div class="kutup-izgara">${cizDilim(d)}</div>`
      : `<div class="kutup-izgara kutup-dilim" data-dilim="${i}" style="min-height:${Math.ceil(d.length / 2) * 230}px"></div>`).join('');
    const doldur = el => {
      const i = +el.dataset.dilim;
      if (!Number.isInteger(i) || !dilimler[i]) return;
      el.removeAttribute('data-dilim'); el.classList.remove('kutup-dilim'); el.style.minHeight = ''; el.innerHTML = cizDilim(dilimler[i]);
    };
    if (dilimler.length > 1) {
      if (typeof IntersectionObserver !== 'undefined') {
        gozlemci = new IntersectionObserver(gs => { for (const g of gs) if (g.isIntersecting) { gozlemci.unobserve(g.target); doldur(g.target); } }, { rootMargin: '600px 0px' });
        kutu.querySelectorAll('[data-dilim]').forEach(el => gozlemci.observe(el));
      } else kutu.querySelectorAll('[data-dilim]').forEach(doldur);
    }
  }

  function listeCiz() {
    gozlemci?.disconnect(); gozlemci = null;
    const kutu = kok.querySelector('#kListe');
    if (!kutu) return;
    kutu.className = gorunum === 'izgara' ? 'kutup-koleksiyon' : 'agac';
    if (gorunum === 'izgara') {
      if (arama) {
        if (sonuclar === null) kutu.innerHTML = `<p class="bos">${t('kutuphane.araniyor')}</p>`;
        else if (!sonuclar.length) kutu.innerHTML = `<p class="bos">${t('kutuphane.eslesen_yok')}</p>`;
        else izgaraCiz(kutu, sonuclar);
      } else if (!satirlar.length) kutu.innerHTML = `<p class="bos">${t('kutuphane.kayit_yok')}</p>`;
      else {
        const katlar = kategorileriSay(satirlar);
        if (seciliKat && !katlar.some(([k]) => k === seciliKat)) seciliKat = null;
        const cipler = katlar.length > 1 ? `<div class="cihazlar kutup-kategoriler"><button type="button" class="cip${seciliKat ? '' : ' secili'}" data-kat="">${esc(t('ortak.tumu'))} <small>${sayiYaz(satirlar.length)}</small></button>${katlar.map(([kat, n]) => `<button type="button" class="cip${seciliKat === kat ? ' secili' : ''}" data-kat="${esc(kat)}"><span>${esc(kat)}</span> <small>${sayiYaz(n)}</small></button>`).join('')}</div>` : '';
        izgaraCiz(kutu, izgaraSirala(satirlar, seciliKat).map(satir => ({ satir })), cipler);
      }
      return;
    }
    if (arama) {
      kutu.innerHTML = sonuclar === null ? `<p class="bos">${t('kutuphane.araniyor')}</p>`
        : sonuclar.length ? sonuclar.map(({ satir: s, eslesme }) => `
          <button type="button" class="kutup-sonuc" data-id="${esc(s.id)}">
            <b>${vurgula(s.ad, arama)}</b><small>${esc(s.kategori)}${s.n ? ` · ${t('kutuphane.parca', { n: s.n })}` : ''}</small>
            ${eslesme ? `<span>…${vurgula(eslesme, arama)}…</span>` : ''}</button>`).join('')
          : `<p class="bos">${t('kutuphane.eslesen_yok')}</p>`;
    } else kutu.innerHTML = satirlar.length ? agacKur(satirlar).map(k => klasorCiz(k, 0)).join('') : `<p class="bos">${t('kutuphane.kayit_yok')}</p>`;
  }

  function ciz() {
    const say = [t('kutuphane.belge', { n: sayiYaz(satirlar.length) }), esitlemeYazisi(ozet, liste)].filter(Boolean).join(' · ');
    kok.innerHTML = `
      <div class="ust kutup-ust"><div class="genis"><h1>${t('kutuphane.baslik')}</h1><div class="kutup-say">${esc(say)}</div></div>
        <div class="gorunum-sec" role="group" aria-label="${esc(t('kutuphane.gorunum'))}">
          <button type="button" data-gorunum="izgara" title="${esc(t('kutuphane.izgara'))}" aria-label="${esc(t('kutuphane.izgara'))}" aria-pressed="${gorunum === 'izgara'}">${simge('izgara', 18)}</button>
          <button type="button" data-gorunum="liste" title="${esc(t('kutuphane.liste'))}" aria-label="${esc(t('kutuphane.liste'))}" aria-pressed="${gorunum === 'liste'}">${simge('liste', 18)}</button></div>
        <button class="dugme simge" id="yeniKayit" type="button" aria-label="${esc(t('kutuphane.yeni_kayit'))}">${simge('arti')}</button></div>
      <label class="ara-kutu">${simge('ara', 18)}<input type="search" id="kAra" placeholder="${esc(t('kutuphane.ara_yer'))}" autocomplete="off" aria-label="${esc(t('kutuphane.ara_aria'))}" value="${esc(arama)}"></label>
      <div class="${gorunum === 'izgara' ? 'kutup-koleksiyon' : 'agac'}" id="kListe"></div>`;
    kok.querySelector('#yeniKayit').onclick = () => duzenle(null);
    kok.querySelectorAll('[data-gorunum]').forEach(b => b.onclick = () => {
      gorunum = gorunumYaz(b.dataset.gorunum);
      kok.querySelectorAll('[data-gorunum]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.gorunum === gorunum)));
      listeCiz();
    });
    kok.querySelector('#kListe').onclick = e => {
      const kat = e.target.closest('[data-kat]');
      if (kat) { seciliKat = kat.dataset.kat || null; return listeCiz(); }
      const yol = e.target.closest('[data-yol]');
      if (yol) { const y = yol.dataset.yol; acikKlasorler.has(y) ? acikKlasorler.delete(y) : acikKlasorler.add(y); return listeCiz(); }
      const ek = e.target.closest('[data-ekler]');
      if (ek) { const y = `ek:${ek.dataset.ekler}`; acikKlasorler.has(y) ? acikKlasorler.delete(y) : acikKlasorler.add(y); return listeCiz(); }
      const oge = e.target.closest('[data-id]');
      if (oge) { const s = harita.get(oge.dataset.id); if (s) s.n ? parcaliGoster(s) : duzenle(s.id); }
    };
    kok.querySelector('#kAra').oninput = e => {
      clearTimeout(zamanlayici);
      const q = e.target.value.trim();
      if (!q) { arama = ''; sonuclar = null; return listeCiz(); }
      zamanlayici = setTimeout(async () => {
        const no = ++aramaNo;
        arama = q; sonuclar = null; listeCiz();
        try { const r = await ara(q, satirlar, harita); if (no === aramaNo && arama === q) { sonuclar = r; listeCiz(); } }
        catch (h) { if (no === aramaNo) { sonuclar = []; listeCiz(); toast(h.message); } }
      }, 250);
    };
    listeCiz();
  }

  // Parçalı kayıt yalnız okunur: parçalar art arda tek metin olarak gösterilir.
  async function parcaliGoster(s) {
    kok.innerHTML = `<p class="bos">${t('ortak.yukleniyor')}</p>`;
    let kayitlar;
    try { kayitlar = await Promise.all(s.parcalar.map(p => api('GET', `/t/kutuphane/${encodeURIComponent(p.id)}`))); }
    catch (e) { toast(e.message); return ciz(); }
    const eksik = s.n - s.parcalar.length;
    kok.innerHTML = `
      <div class="ust">${geriDugmesi()}<h1>${esc(s.ad)}</h1></div>
      <p class="ipucu">${esc(s.kategori)} · ${t('kutuphane.parca', { n: s.n })}${eksik ? ` · ${t('kutuphane.eksik', { n: eksik })}` : ''}. ${t('kutuphane.mac_dosyasi')}</p>
      <textarea rows="18" readonly>${esc(kayitlar.map(k => k.icerik).join(''))}</textarea>
      <div class="satir bosluk"><button class="dugme tehlike" id="kSil">${t('ortak.sil')}</button></div>`;
    kok.querySelector('.geri').onclick = ciz;
    if (kok.querySelector('#kSil')) kok.querySelector('#kSil').onclick = async () => {
      if (!confirm(t('kutuphane.parcali_sil_onay', { ad: s.ad, n: s.parcalar.length }))) return;
      try {
        for (const p of s.parcalar) await api('POST', `/t/kutuphane/${encodeURIComponent(p.id)}/sil`);
        toast(t('kutuphane.silindi')); yukle();
      } catch (e) { toast(e.message); yukle(); }
    };
  }
  async function duzenle(id) {
    let k;
    try { k = id ? await api('GET', `/t/kutuphane/${encodeURIComponent(id)}`) : { kategori: ONERILEN[0], ad: '', icerik: '' }; }
    catch (e) { return toast(e.message); }
    const kategoriler = [...new Set([...ONERILEN, ...liste.map(x => x.kategori)])];
    kok.innerHTML = `
      <div class="ust">${geriDugmesi()}<h1>${id ? esc(k.ad) : t('kutuphane.yeni_kayit')}</h1></div>
      <label for="kKat">${t('kutuphane.kategori')}</label>
      <input id="kKat" list="kKatlar" maxlength="40" value="${esc(k.kategori)}">
      <datalist id="kKatlar">${kategoriler.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <label for="kAd">${t('kutuphane.ad')}</label><input id="kAd" maxlength="80" value="${esc(k.ad)}" placeholder="${esc(t('kutuphane.ad_ornek'))}">
      <label for="kIcerik">${t('kutuphane.icerik')}</label>
      <textarea id="kIcerik" rows="14" placeholder="${t('kutuphane.icerik_ornek')}">${esc(k.icerik)}</textarea>
      ${id && k.kaynak ? `<p class="ipucu">${t('kutuphane.son_duzenleyen')} ${esc(k.kaynak)}${String(k.kaynak).startsWith('makine:') ? t('kutuphane.mac_yeniden') : ''}</p>` : ''}
      <div class="satir bosluk"><button class="dugme ana" id="kKaydet">${t('ortak.kaydet')}</button>
        ${id ? `<button class="dugme tehlike" id="kSil">${t('ortak.sil')}</button>` : ''}</div>`;
    kok.querySelector('.geri').onclick = ciz;
    kok.querySelector('#kKaydet').onclick = async () => {
      const kategori = kok.querySelector('#kKat').value.trim(), ad = kok.querySelector('#kAd').value.trim(), icerik = kok.querySelector('#kIcerik').value;
      if (!kategori || !ad || !icerik.trim()) return toast(t('kutuphane.eksik_alan'));
      try {
        const imzali = await imzala({ tur: 'kutuphane', kategori, ad, ozet: await ozetHex(icerik) });
        if (!imzali) return toast(t('kutuphane.imza_yok'));
        await api('POST', '/t/kutuphane', { id: id || undefined, kategori, ad, icerik, imza: { tur: 'telefon', ...imzali } });
        toast(t('ortak.kaydedildi')); yukle();
      } catch (e) { toast(e.message); }
    };
    kok.querySelector('#kSil')?.addEventListener('click', async () => {
      if (!confirm(t('kutuphane.sil_onay', { ad: k.ad }))) return;
      try { await api('POST', `/t/kutuphane/${encodeURIComponent(id)}/sil`); toast(t('kutuphane.silindi')); yukle(); } catch (e) { toast(e.message); }
    });
  }
  async function yukle() {
    try {
      [liste, ozet] = await Promise.all([api('GET', '/t/kutuphane'), api('GET', '/t/kutuphane/ozet').catch(() => null)]);
      satirlar = tekSatir(liste); harita = satirHaritasi(satirlar);
      if (arama) sonuclar = await ara(arama, satirlar, harita).catch(() => []);
      ciz();
    } catch (e) { kok.innerHTML = `<p class="bos">${esc(e.message)}</p>`; }
  }
  kok.innerHTML = `<p class="bos">${t('ortak.yukleniyor')}</p>`;
  yukle();
  // Canlı: Mac'teki senkron turu bitince (tek haber) ya da başka telefon bir kayıt yazınca liste yenilenir.
  // Kayıt düzenlenirken dokunulmaz (yazılan kaybolmasın); dönünce zaten yeniden yüklenir.
  let zaman;
  return { olay: o => {
    if (o?.kaynak !== 'kutuphane') return;
    clearTimeout(zaman);
    zaman = setTimeout(() => { if (location.hash === '#kutuphane' && !kok.querySelector('#kKaydet') && document.activeElement?.type !== 'search') yukle(); }, 300);
  } };
}

// Görev ve yeni oturum ekranı için: aranabilir, kategorili onay kutuları; secili() seçilen kimlikleri döner
// (parçalı kayıtta yalnız ilk parça; sunucu görev başına 10 kimlik alır). Seçim aramadan bağımsız korunur.
export function kutuphaneSecici(kutu) {
  const SINIR = 10;
  const secilen = new Map(); // id → satır
  const acikKat = new Set();
  let satirlar = [], harita = new Map(), arama = '', sonuclar = null, zamanlayici, aramaNo = 0;
  kutu.innerHTML = `<p class="ipucu">${t('kutuphane.yukleniyor')}</p>`;

  const kutucuk = s => `<label class="secim"><input type="checkbox" value="${esc(s.id)}"${secilen.has(s.id) ? ' checked' : ''}><span><b>${esc(s.ad)}</b>${s.n ? `<small>${t('kutuphane.parca', { n: s.n })}</small>` : ''}</span></label>`;
  const sayacCiz = () => { kutu.querySelector('.secilen-say').textContent = secilen.size ? `${t('kutuphane.secili', { n: secilen.size })}${secilen.size >= SINIR ? t('kutuphane.en_cok', { n: SINIR }) : ''}: ${[...secilen.values()].map(s => s.ad).join(', ')}` : ''; };
  function listeCiz() {
    const l = kutu.querySelector('.secici-liste');
    sayacCiz();
    if (arama) {
      l.innerHTML = sonuclar === null ? `<p class="ipucu">${t('kutuphane.araniyor')}</p>`
        : sonuclar.length ? sonuclar.map(({ satir: s }) => kutucuk({ ...s, ad: `${s.kategori} / ${s.ad}` })).join('') : `<p class="ipucu">${t('kutuphane.eslesen_yok')}</p>`;
    } else {
      const g = new Map();
      for (const s of satirlar) (g.get(s.kategori) || g.set(s.kategori, []).get(s.kategori)).push(s);
      l.innerHTML = [...g].sort((a, b) => kategoriSirasi(a[0], b[0])).map(([kat, kl]) => `
        <details class="secici-kat" data-kat="${esc(kat)}"${acikKat.has(kat) ? ' open' : ''}><summary><span>${esc(kat)}</span><small>${sayiYaz(kl.length)}</small></summary><div></div></details>`).join('');
      // Kategori açılınca çizilir (1300 satır birden çizilmesin); açık kategoriler aramadan dönünce açık kalır.
      const doldur = d => { const ic = d.querySelector('div'); if (d.open && !ic.childElementCount) ic.innerHTML = g.get(d.dataset.kat).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')).map(kutucuk).join(''); };
      l.querySelectorAll('details').forEach(d => { doldur(d); d.ontoggle = () => { d.open ? acikKat.add(d.dataset.kat) : acikKat.delete(d.dataset.kat); doldur(d); }; });
    }
  }
  kutu.addEventListener('change', e => {
    const i = e.target.closest('input[type=checkbox]');
    if (!i) return;
    if (i.checked && secilen.size >= SINIR) { i.checked = false; return toast(t('kutuphane.sinir', { n: SINIR })); }
    i.checked ? secilen.set(i.value, harita.get(i.value)) : secilen.delete(i.value);
    sayacCiz(); // liste yeniden çizilmez: açık kategori ve kaydırma yeri korunur
  });
  api('GET', '/t/kutuphane').then(l => {
    satirlar = tekSatir(l); harita = satirHaritasi(satirlar);
    if (!satirlar.length) { kutu.innerHTML = `<p class="ipucu">${t('kutuphane.bos_ekle')}</p>`; return; }
    kutu.innerHTML = `<label class="ara-kutu">${simge('ara', 18)}<input type="search" placeholder="${esc(t('kutuphane.ara_aria'))}" autocomplete="off" aria-label="${esc(t('kutuphane.ara_aria'))}"></label>
      <p class="ipucu secilen-say"></p><div class="secici-liste"></div>`;
    kutu.querySelector('input[type=search]').oninput = e => {
      clearTimeout(zamanlayici);
      const q = e.target.value.trim();
      if (!q) { arama = ''; sonuclar = null; return listeCiz(); }
      zamanlayici = setTimeout(async () => {
        const no = ++aramaNo;
        arama = q; sonuclar = null; listeCiz();
        try { const r = await ara(q, satirlar, harita); if (no === aramaNo) { sonuclar = r; listeCiz(); } }
        catch (h) { if (no === aramaNo) { sonuclar = []; listeCiz(); toast(h.message); } }
      }, 250);
    };
    listeCiz();
  }).catch(e => { kutu.innerHTML = `<p class="ipucu">${esc(e.message)}</p>`; });
  return { secili: () => [...secilen.keys()] };
}
