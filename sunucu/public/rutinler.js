// Rutinler (#rutinler) ve rutin formu (#rutin-yeni, düzenleme #rutin/<id>): zamanı gelince kendiliğinden
// görev olan tekrarlayan işler (bkz. src/rutin.js). Her yazma telefonun imzalı niyetiyle yapılır; işçi
// rutin görevini yalnız imzası tutan kayda birebir uyuyorsa onaysız başlatır (mcp/ekip.js).

import { api, esc, toast, imzala, ozetHex, kanonik, yeniNiyetId } from './depo.js';
import { simge, geriDugmesi } from './simge.js';
import { rutinBicimle, rutinAlanlari, zamanMetni, MODELLER, EFORLAR, gunAdi as haftaGunu } from './rutin-alan.js';
import { yuvaMetni } from './hesap.js';
import { t, tarih, saat } from './dil/dil.js';

// Rutin işçisi: "otomatik" (en boş hesap) ya da bir yuva; yuva hesap ve makine adıyla gösterilir ("Hesap 1 · Mac").
// Değer yuva adı kalır: rutin imzası ve işçideki denetim (mcp/ekip.js rutinGorevDenetle) yuvayı karşılaştırır.
let sonDurum = null;

const ZAMANLAR = ['gunluk', 'haftaici', 'haftalik', 'aylik', 'saatlik'];
// Saat dilimleri: adı sözlükte olanlar çevrilir, öbürleri her dilde aynı.
const DILIMLER = [['Europe/Istanbul', 'istanbul'], ['Europe/London', 'londra'], ['Europe/Berlin', 'Berlin'], ['America/New_York', 'New York'], ['America/Los_Angeles', 'Los Angeles'], ['Asia/Dubai', 'Dubai'], ['Asia/Tokyo', 'Tokyo'], ['UTC', 'UTC']];
const dilimler = () => DILIMLER.map(([d, a]) => [d, /^[a-z]+$/.test(a) ? t(`rutin.dilim.${a}`) : a]);
const buyuk = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
const dilimAdi = d => dilimler().find(x => x[0] === d)?.[1] || d.split('/').pop().replace(/_/g, ' ');

// Anahtar: 44 px dokunma alanı içinde 46×28 görünür ray (stil.css .anahtar).
const anahtar = (acik, etiket, veri = '') => `<button class="anahtar" type="button" role="switch" aria-checked="${acik}" aria-label="${esc(etiket)}" ${veri}><i></i></button>`;

const gun = 86400000;
function gunAdi(z, simdi = Date.now()) {
  const bas = x => new Date(new Date(x).toDateString()).getTime();
  const fark = Math.round((bas(simdi) - bas(z)) / gun);
  if (fark === 0) return t('rutin.bugun');
  if (fark === 1) return t('rutin.dun');
  if (fark < 7) return haftaGunu((new Date(z).getDay() + 6) % 7);
  return tarih(z, { day: 'numeric', month: 'short' });
}
function kalan(z, simdi = Date.now()) {
  const dk = Math.max(1, Math.round((z - simdi) / 60000));
  if (dk < 60) return t('rutin.kalan.dk', { n: dk });
  if (dk < 24 * 60) return dk % 60 ? t('rutin.kalan.sa_dk', { sa: Math.floor(dk / 60), dk: dk % 60 }) : t('rutin.kalan.sa', { sa: Math.floor(dk / 60) });
  return t('rutin.kalan.gun', { n: Math.round(dk / 1440) });
}
const saatAdi = r => saat(r.sonraki, { timeZone: r.saat_dilimi, hour: '2-digit', minute: '2-digit' });

// Son çalışmanın tek satırı ve rengi.
function sonSatir(r) {
  if (!r.acik) return [t('rutin.son.kapali'), ''];
  const gun = r.son_calisma ? gunAdi(r.son_calisma) : '';
  switch (r.son_durum) {
    case 'bitti': return [`${t('rutin.son.bitti', { gun })}${r.son_ozet ? ` · ${r.son_ozet}` : ''}`, 'ok'];
    case 'reddedildi': return [`${t('rutin.son.hata', { gun })}${r.son_ozet ? `: ${r.son_ozet}` : ''}`, 'hata'];
    case 'isci_yok': return [t('rutin.son.isci_yok', { gun }), 'hata'];
    case 'iptal': return [t('rutin.son.iptal', { gun }), ''];
    case 'basladi': return [t('rutin.son.basladi'), ''];
    case 'bekliyor': return [r.onay_iste ? t('rutin.son.onay_bekliyor') : t('rutin.son.baslamayi_bekliyor'), ''];
    default: return [t('rutin.son.henuz'), ''];
  }
}
const kimMetni = (r, uzun) => [r.kime === 'otomatik' ? (uzun ? t('rutin.kim.otomatik_uzun') : t('rutin.kim.otomatik')) : yuvaMetni(sonDurum, r.kime), r.model ? buyuk(r.model) : ''].filter(Boolean).join(' · ');

// İmzalı yazmalar: niyet { tur: 'rutin', islem, rutin, ozet? } (src/rutin.js imzaAl denetler).
async function imzaliNiyet(islem, id, r = null) {
  const alanlar = { tur: 'rutin', islem, rutin: id };
  if (r) alanlar.ozet = await ozetHex(kanonik(rutinAlanlari(r)));
  const imzali = await imzala(alanlar);
  if (!imzali) throw new Error(t('rutin.imza_yok'));
  return imzali;
}
async function rutinYaz(r) { return api('POST', '/t/rutin', { ...r, imzali: await imzaliNiyet('yaz', r.id, r) }); }
async function acKapat(kayit) {
  const r = { ...rutinBicimle(kayit), acik: !kayit.acik };
  return api('POST', `/t/rutin/${encodeURIComponent(r.id)}/acik`, { acik: r.acik, imzali: await imzaliNiyet('yaz', r.id, r) });
}
const calistir = async id => api('POST', `/t/rutin/${encodeURIComponent(id)}/calistir`, { imzali: await imzaliNiyet('calistir', id) });
const sil = async id => api('POST', `/t/rutin/${encodeURIComponent(id)}/sil`, { imzali: await imzaliNiyet('sil', id) });

// --- Liste ---

export function rutinlerEkrani(kok, u) {
  let liste = null, hataMetni = '', son = 0;
  function ciz() {
    const acik = (liste || []).filter(r => r.acik);
    const siradaki = acik.filter(r => r.sonraki).sort((a, b) => a.sonraki - b.sonraki)[0];
    const govde = hataMetni ? `<p class="bos">${esc(hataMetni)}</p>`
      : !liste ? `<p class="bos">${t('ortak.yukleniyor')}</p>`
      : !liste.length ? `<div class="kart yer-tutucu">${simge('rutin', 28)}<b>${t('rutin.bos.baslik')}</b><span>${t('rutin.bos.aciklama')}</span>
          <button class="dugme ana" type="button" data-yeni>${simge('arti', 16)}${t('rutin.yeni')}</button></div>`
      : `<p class="rutin-say">${t('rutin.say', { n: liste.length, acik: acik.length })}</p>
        ${siradaki ? `<button class="rutin-siradaki" type="button" data-id="${esc(siradaki.id)}"><small>${esc(t('rutin.siradaki', { kalan: kalan(siradaki.sonraki) }))}</small>
          <b>${esc(siradaki.ad)}</b><span>${esc([saatAdi(siradaki), kimMetni(siradaki, true)].join(' · '))}</span></button>` : ''}
        <div class="rutin-liste">${liste.map(r => { const [s, renk] = sonSatir(r); return `
          <div class="rutin-satir${r.acik ? '' : ' kapali'}">
            <button class="rutin-ac" type="button" data-id="${esc(r.id)}"><b>${esc(r.ad)}</b><span>${esc(`${zamanMetni(r.zaman)} · ${kimMetni(r)}`)}</span><span class="son ${renk}">${esc(s)}</span></button>
            ${anahtar(r.acik, `${r.ad} ${r.acik ? t('ortak.acik') : t('ortak.kapali')}`, `data-anahtar="${esc(r.id)}"`)}
          </div>`; }).join('')}</div>`;
    kok.innerHTML = `<div class="ust">${geriDugmesi()}<h1>${t('rutin.baslik')}</h1>
      <button class="dugme ana hap" type="button" data-yeni>${simge('arti', 16)}${t('rutin.yeni_kisa')}</button></div>${govde}`;
    kok.querySelector('.geri').onclick = () => u.git('');
    kok.querySelectorAll('[data-yeni]').forEach(b => { b.onclick = () => u.git('#rutin-yeni'); });
    kok.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => u.git(`#rutin/${encodeURIComponent(b.dataset.id)}`); });
    kok.querySelectorAll('[data-anahtar]').forEach(b => {
      b.onclick = async () => {
        const r = liste.find(x => x.id === b.dataset.anahtar);
        b.disabled = true;
        try { await acKapat(r); toast(t(r.acik ? 'rutin.kapatildi' : 'rutin.acildi', { ad: r.ad })); await yukle(true); } catch (e) { toast(e.message); b.disabled = false; }
      };
    });
  }
  async function yukle(zorla) {
    if (!zorla && Date.now() - son < 3000) return;
    son = Date.now();
    try { liste = await api('GET', '/t/rutin'); hataMetni = ''; } catch (e) { hataMetni = e.message; }
    ciz();
  }
  ciz();
  yukle(true);
  return { yenile: () => yukle(false) };
}

// --- Yeni rutin / düzenleme ---

export function rutinYeniEkrani(kok, u, id = null) {
  const cihazlar = (u.durum?.cihazlar || []).map(c => c.ad);
  sonDurum = u.durum;
  let r = { id: yeniNiyetId(), ad: '', metin: '', zaman: { tur: 'gunluk', saat: '09:00' }, saat_dilimi: 'Europe/Istanbul', kime: 'otomatik', model: null, efor: null, kutuphane: [], bildir: true, onay_iste: false, acik: true };
  let kutup = null, kutupAcik = false;
  const secenek = (liste, secili) => liste.map(([d, a]) => `<option value="${esc(d)}" ${d === secili ? 'selected' : ''}>${esc(a)}</option>`).join('');

  function ciz() {
    const z = r.zaman;
    const kutupAdlari = r.kutuphane.map(k => kutup?.find(x => x.id === k)?.ad || t('rutin.form.kayit'));
    const dl = dilimler(), liste = dl.some(x => x[0] === r.saat_dilimi) ? dl : [...dl, [r.saat_dilimi, dilimAdi(r.saat_dilimi)]];
    kok.innerHTML = `
      <div class="ust"><button class="geri" type="button" aria-label="${esc(t('ortak.kapat'))}">${simge('kapat', 22)}</button><h1>${id ? t('rutin.duzenle') : t('rutin.yeni')}</h1></div>
      <form class="rutin-form" novalidate>
        <label for="rAd">${t('rutin.form.ad')}</label>
        <input id="rAd" maxlength="80" placeholder="${esc(t('rutin.form.ad_ornek'))}" value="${esc(r.ad)}" autocomplete="off">
        <label for="rMetin">${t('rutin.form.metin')}</label>
        <textarea id="rMetin" rows="3" placeholder="${esc(t('rutin.form.metin_ornek'))}">${esc(r.metin)}</textarea>
        <label>${t('rutin.form.ne_zaman')}</label>
        <div class="secenekler" role="radiogroup" aria-label="${esc(t('rutin.form.ne_zaman'))}">${ZAMANLAR.map(tur => `<button type="button" class="cip ${z.tur === tur ? 'secili' : ''}" role="radio" aria-checked="${z.tur === tur}" data-tur="${tur}">${t(`rutin.zaman_tur.${tur}`)}</button>`).join('')}</div>
        ${z.tur === 'haftalik' ? `<div class="secenekler rutin-gunler" role="radiogroup" aria-label="${esc(t('rutin.form.gun'))}">${[0, 1, 2, 3, 4, 5, 6].map(i => `<button type="button" class="cip ${z.gun === i + 1 ? 'secili' : ''}" role="radio" aria-checked="${z.gun === i + 1}" aria-label="${esc(haftaGunu(i))}" data-gun="${i + 1}">${esc(haftaGunu(i, 'short'))}</button>`).join('')}</div>` : ''}
        <div class="iki-sutun rutin-zaman">
          ${z.tur === 'aylik' ? `<label class="secim-kutu"><select id="rGun" aria-label="${esc(t('rutin.form.ayin_gunu'))}">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${z.gun === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select><small>${t('rutin.form.ayin_gunu_kucuk')}</small></label>` : ''}
          ${z.tur === 'saatlik'
            ? `<label class="secim-kutu"><select id="rDakika" aria-label="${esc(t('rutin.form.dakika'))}">${Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')).map(d => `<option value="${d}" ${z.saat.slice(3) === d ? 'selected' : ''}>:${d}</option>`).join('')}</select><small>${t('rutin.form.her_saatin')}</small></label>`
            : `<label class="secim-kutu"><input id="rSaat" type="time" value="${esc(z.saat)}" aria-label="${esc(t('rutin.form.saat'))}"><small>${t('rutin.form.saat_kucuk')}</small></label>`}
          <label class="secim-kutu"><select id="rDilim" aria-label="${esc(t('rutin.form.dilim'))}">${secenek(liste, r.saat_dilimi)}</select><small>${t('rutin.form.dilim_kucuk')}</small></label>
        </div>
        <label>${t('rutin.form.kim')}</label>
        <div class="iki-sutun">
          <label class="secim-kutu"><select id="rKime" aria-label="${esc(t('rutin.form.kim'))}">${secenek([['otomatik', t('rutin.form.otomatik')], ...[...new Set([...cihazlar, ...(r.kime !== 'otomatik' ? [r.kime] : [])])].map(c => [c, yuvaMetni(u.durum, c)])], r.kime)}</select><small>${r.kime === 'otomatik' ? t('rutin.form.en_bos_hesap') : t('rutin.form.sabit')}</small></label>
          <label class="secim-kutu"><select id="rModel" aria-label="Model">${secenek([['', t('rutin.form.varsayilan')], ...MODELLER.map(m => [m, buyuk(m)])], r.model || '')}</select><small>${t('rutin.form.model')}</small></label>
        </div>
        <label>${t('rutin.form.secenekler')}</label>
        <div class="liste-kutu">
          <label class="rutin-secenek"><span>${t('rutin.form.efor')}</span><select id="rEfor" aria-label="${esc(t('rutin.form.efor'))}">${secenek([['', t('rutin.form.varsayilan')], ...EFORLAR.map(e => [e, t(`rutin.efor.${e}`)])], r.efor || '')}</select></label>
          <button class="rutin-secenek" type="button" id="rKutup" aria-expanded="${kutupAcik}"><span>${t('rutin.form.kutuphane')}</span><small>${esc(kutupAdlari.length ? kutupAdlari.join(', ') : t('ortak.yok'))}</small>${simge(kutupAcik ? 'asagi' : 'ileri', 16)}</button>
          ${kutupAcik ? `<div class="rutin-kutup">${!kutup ? `<p class="ipucu">${t('kutuphane.yukleniyor')}</p>` : !kutup.length ? `<p class="ipucu">${t('kutuphane.bos_kisa')}</p>`
            : kutup.map(k => `<label class="secim"><input type="checkbox" value="${esc(k.id)}" ${r.kutuphane.includes(k.id) ? 'checked' : ''}><span><b>${esc(k.ad)}</b><small>${esc(k.kategori)}</small></span></label>`).join('')}</div>` : ''}
          <label class="secim anahtarli"><input type="checkbox" id="rBildir" ${r.bildir ? 'checked' : ''}><span><b>${t('rutin.form.bildir')}</b></span></label>
          <label class="secim anahtarli"><input type="checkbox" id="rOnay" ${r.onay_iste ? 'checked' : ''}><span><b>${t('rutin.form.onay')}</b></span></label>
          ${id ? `<label class="secim anahtarli"><input type="checkbox" id="rAcik" ${r.acik ? 'checked' : ''}><span><b>${t('rutin.form.acik')}</b></span></label>` : ''}
        </div>
        ${id ? `<div class="liste-kutu rutin-islem">
          <button class="satir-dugme" type="button" id="rCalistir">${simge('ok', 18)}<span><b>${t('rutin.form.calistir')}</b><small>${t('rutin.form.calistir_alt')}</small></span></button>
          <button class="satir-dugme tehlike" type="button" id="rSil">${simge('sil', 18)}<span><b>${t('rutin.form.sil')}</b></span></button>
        </div>` : ''}
        <p class="ipucu">${t('rutin.form.ipucu')}</p>
        <button class="dugme ana buyuk genis-dugme" type="submit" id="rKaydet">${t('rutin.form.kaydet')}</button>
      </form>`;
    bagla();
  }

  // Formdaki değerler r'ye alınır (yeniden çizimde kaybolmasın).
  function oku() {
    const q = s => kok.querySelector(s);
    r.ad = q('#rAd').value; r.metin = q('#rMetin').value;
    if (q('#rSaat')) r.zaman.saat = q('#rSaat').value || r.zaman.saat;
    if (q('#rDakika')) r.zaman.saat = `00:${q('#rDakika').value}`;
    if (q('#rGun')) r.zaman.gun = Number(q('#rGun').value);
    r.saat_dilimi = q('#rDilim').value; r.kime = q('#rKime').value; r.model = q('#rModel').value || null; r.efor = q('#rEfor').value || null;
    r.bildir = q('#rBildir').checked; r.onay_iste = q('#rOnay').checked;
    if (q('#rAcik')) r.acik = q('#rAcik').checked;
    if (kutupAcik && kutup) r.kutuphane = [...kok.querySelectorAll('.rutin-kutup input:checked')].map(i => i.value);
  }

  function bagla() {
    kok.querySelector('.geri').onclick = () => u.git('#rutinler');
    kok.querySelectorAll('[data-tur]').forEach(b => {
      b.onclick = () => {
        oku();
        const tur = b.dataset.tur, z = r.zaman;
        r.zaman = { tur, saat: tur === 'saatlik' ? `00:${String(Math.round(Number(z.saat.slice(3)) / 5) * 5 % 60).padStart(2, '0')}` : z.tur === 'saatlik' ? '09:00' : z.saat };
        if (tur === 'haftalik') r.zaman.gun = z.tur === 'haftalik' ? z.gun : 1;
        if (tur === 'aylik') r.zaman.gun = z.tur === 'aylik' ? z.gun : 1;
        ciz();
      };
    });
    kok.querySelectorAll('[data-gun]').forEach(b => { b.onclick = () => { oku(); r.zaman.gun = Number(b.dataset.gun); ciz(); }; });
    kok.querySelector('#rKime').onchange = e => { e.target.nextElementSibling.textContent = e.target.value === 'otomatik' ? t('rutin.form.en_bos') : t('rutin.form.cihaz'); };
    kok.querySelector('#rKutup').onclick = () => {
      oku();
      kutupAcik = !kutupAcik;
      if (kutupAcik && !kutup) kutupYukle();
      ciz();
    };
    kok.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      oku();
      const kayit = rutinBicimle(r);
      if (!kayit.ad) return toast(t('rutin.form.ad_yok'));
      if (!kayit.metin) return toast(t('rutin.form.metin_yok'));
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(kayit.zaman.saat)) return toast(t('rutin.form.saat_bicim'));
      const d = kok.querySelector('#rKaydet');
      d.disabled = true;
      try { await rutinYaz(kayit); toast(t(id ? 'rutin.form.guncellendi' : 'rutin.form.kaydedildi')); u.git('#rutinler'); } catch (h) { toast(h.message); d.disabled = false; }
    };
    if (!id) return;
    kok.querySelector('#rCalistir').onclick = async e => {
      e.currentTarget.disabled = true;
      try { const g = await calistir(id); toast(t('rutin.form.gorev_olustu', { kime: g.kime })); u.git('#rutinler'); } catch (h) { toast(h.message); e.currentTarget.disabled = false; }
    };
    kok.querySelector('#rSil').onclick = async () => {
      if (!confirm(t('rutin.form.sil_onay', { ad: r.ad }))) return;
      try { await sil(id); toast(t('rutin.form.silindi')); u.git('#rutinler'); } catch (h) { toast(h.message); }
    };
  }

  async function kutupYukle() {
    try { kutup = (await api('GET', '/t/kutuphane')).filter(k => !/ \((?!1\/)\d+\/\d+\)$/.test(k.ad)); } catch (e) { kutup = []; toast(e.message); }
    if (kok.isConnected) { oku(); ciz(); }
  }

  if (id) {
    kok.innerHTML = `<div class="ust">${geriDugmesi()}<h1>${t('rutin.duzenle')}</h1></div><p class="bos">${t('ortak.yukleniyor')}</p>`;
    kok.querySelector('.geri').onclick = () => u.git('#rutinler');
    api('GET', `/t/rutin/${encodeURIComponent(id)}`).then(k => {
      r = { ...k, zaman: { ...k.zaman }, kutuphane: k.kutuphane || [] };
      if (r.kutuphane.length) kutupYukle();
      ciz();
    }, e => { kok.querySelector('.bos').textContent = e.message; });
  } else ciz();
  return {};
}
