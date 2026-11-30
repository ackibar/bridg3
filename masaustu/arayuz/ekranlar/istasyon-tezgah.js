// Tezgâh istasyonu (ikinci el çevre birimi envanteri, Dolap satışı): ortak istasyon çerçevesinde (bilesen/istasyon-cerceve.js)
// şeritte stok, bu ayın satışı ve hesaba yatan tutar, açık siparişler (kargolanacak, kargoda, ödeme bekleyen).
// Ortada Tezgâh'ın canlı arayüzü (kendi kalıcı oturumunda; giriş tek şifreyle, çerez 180 gün), sağda ~/tezgah'ta açılan
// istasyon sohbeti. Şerit verisi ana süreçten (ana/istasyon-tezgah.js, salt okunur /api/ozet); anahtar arayüze gelmez.

import { esc, simge, once, medyaAdresi } from '../ortak.js';
import { t, sayi } from '/ortak/dil/dil.js';
import { istasyonCercevesi } from '../bilesen/istasyon-cerceve.js';

// Tutarlar kuruşlu: Tezgâh ve Dolap'ta yazanla birebir (50,99 ₺ yuvarlanmaz).
const tl = n => sayi(n, { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const olcu = (etiket, ana, ek = '', sinif = '') => `<div class="ist-olcu ${sinif}"><span class="ist-olcu-ad">${esc(etiket)}</span>${ana}${ek}</div>`;
const b = v => `<b>${esc(v)}</b>`;
const s = v => `<small>${esc(v)}</small>`;
const ayrac = '<small class="ist-ayrac">·</small>';

export function istasyonTezgahEkrani(kok, u) {
  let faturalar = [];
  let urunler = [], seciliKod = '', aktifUrun = null, seciliFotoId = null, gorselSonuc = '', gorselUyari = false, surum = 1;

  const seciliFotoAl = () => (aktifUrun?.fotolar || []).find(f => f.id === seciliFotoId) || aktifUrun?.fotolar?.[0] || null;

  const gorselHtml = () => {
    const sf = seciliFotoAl();
    const fotolar = aktifUrun?.fotolar || [];
    return `<section class="tg-kart" data-tg-kart>
      <header class="tg-ust">
        <div class="tg-baslik">${simge('kamera', 15)}<b>${esc(t('masaustu.tezgah.gorsel.baslik'))}</b></div>
        <div class="tg-urun-cubuk">
          ${urunler.map(p => `<button type="button" class="tg-urun-hap ${aktifUrun?.urun?.kod === p.kod ? 'secili' : ''}" data-tg-urun="${esc(p.kod)}"><b>${esc(p.kod)}</b>${p.ad ? `<small>${esc(p.ad)}</small>` : ''}<small>${esc(t('masaustu.tezgah.gorsel.foto_sayi', { n: p.fotoSayisi }))}</small></button>`).join('')}
        </div>
        <div class="tg-urun-form">
          <input data-tg-kod value="${esc(seciliKod)}" placeholder="${esc(t('masaustu.tezgah.gorsel.urun_kod'))}">
          <input data-tg-ad value="${esc(aktifUrun?.urun?.ad || '')}" placeholder="${esc(t('masaustu.tezgah.gorsel.urun_ad'))}">
          <button type="button" class="dugme kucuk" data-tg-ac>${esc(t('masaustu.tezgah.gorsel.urun_ekle'))}</button>
        </div>
      </header>
      ${aktifUrun ? `<div class="tg-govde">
        <div class="tg-sol">
          <div class="tg-damla" data-tg-damla>
            ${simge('gorsel', 16)}<span>${esc(t('masaustu.tezgah.gorsel.surukle'))}</span>
            <button type="button" class="dugme kucuk" data-tg-foto-sec>${simge('arti', 14)}<span>${esc(t('masaustu.tezgah.gorsel.foto_ekle'))}</span></button>
          </div>
          <div class="tg-izgara">
            ${fotolar.length ? fotolar.map((f, i) => `<article class="tg-foto ${sf?.id === f.id ? 'secili' : ''} ${f.kapakMi ? 'kapak' : ''}" data-tg-foto="${esc(f.id)}">
              <div class="tg-kare" data-tg-foto-secim="${esc(f.id)}">
                <img src="${esc(`${medyaAdresi(f.islendiYolu)}?v=${surum}`)}" alt="${esc(f.ad)}">
                <span class="tg-sira">${i + 1}</span>
                ${f.kapakMi ? `<span class="tg-kapak-rozet">${esc(t('masaustu.tezgah.gorsel.kapak'))}</span>` : ''}
              </div>
              <div class="tg-foto-arac">
                <button type="button" class="dugme simge-d kucuk" data-tg-yon="-1" ${i === 0 ? 'disabled' : ''} title="${esc(t('masaustu.tezgah.gorsel.sola'))}" aria-label="${esc(t('masaustu.tezgah.gorsel.sola'))}">${simge('geri', 13)}</button>
                <button type="button" class="dugme simge-d kucuk" data-tg-yon="1" ${i === fotolar.length - 1 ? 'disabled' : ''} title="${esc(t('masaustu.tezgah.gorsel.saga'))}" aria-label="${esc(t('masaustu.tezgah.gorsel.saga'))}">${simge('ileri', 13)}</button>
                <button type="button" class="dugme kucuk" data-tg-kapak ${f.kapakMi ? 'disabled' : ''}>${esc(f.kapakMi ? t('masaustu.tezgah.gorsel.kapak') : t('masaustu.tezgah.gorsel.kapak_yap'))}</button>
                <button type="button" class="dugme simge-d kucuk" data-tg-sil title="${esc(t('masaustu.tezgah.gorsel.sil'))}" aria-label="${esc(t('masaustu.tezgah.gorsel.sil'))}">${simge('sil', 13)}</button>
              </div>
            </article>`).join('') : `<small class="tg-bos">${esc(t('masaustu.tezgah.gorsel.foto_bos'))}</small>`}
          </div>
        </div>
        ${sf ? `<div class="tg-duzenleyici" data-tg-duzenleyici="${esc(sf.id)}">
          <div class="tg-onizleme"><img src="${esc(`${medyaAdresi(sf.islendiYolu)}?v=${surum}`)}" alt="${esc(sf.ad)}"></div>
          <div class="tg-kontroller">
            <b>${esc(t('masaustu.tezgah.gorsel.kirpma'))}</b>
            <label><span>${esc(t('masaustu.tezgah.gorsel.yakinlik'))}</span><input type="range" min="0.2" max="1" step="0.05" value="${esc(sf.kirpma?.boy ?? 1)}" data-tg-boy></label>
            <label><span>${esc(t('masaustu.tezgah.gorsel.yatay'))}</span><input type="range" min="0" max="1" step="0.05" value="${esc(sf.kirpma?.x ?? 0.5)}" data-tg-x></label>
            <label><span>${esc(t('masaustu.tezgah.gorsel.dikey'))}</span><input type="range" min="0" max="1" step="0.05" value="${esc(sf.kirpma?.y ?? 0.5)}" data-tg-y></label>
            <label><span>${esc(t('masaustu.tezgah.gorsel.parlaklik'))}</span><input type="range" min="-100" max="100" step="5" value="${esc(sf.parlaklik ?? 0)}" data-tg-parlaklik></label>
            <label class="tg-zemin-sec"><input type="checkbox" data-tg-beyaz ${sf.beyazZemin ? 'checked' : ''}><span>${esc(t('masaustu.tezgah.gorsel.beyaz_zemin'))}</span></label>
            <div class="tg-duzen-eylem">
              <button type="button" class="dugme kucuk" data-tg-uygula>${simge('tamam', 14)}<span>${esc(t('masaustu.tezgah.gorsel.uygula'))}</span></button>
              <button type="button" class="dugme kucuk" data-tg-sifirla>${esc(t('masaustu.tezgah.gorsel.sifirla'))}</button>
              <button type="button" class="dugme kucuk tg-ai-dugme" data-tg-ai>${esc(t('masaustu.tezgah.gorsel.ai_dugme'))}<span class="durum-hap">${esc(t('masaustu.tezgah.gorsel.yakinda'))}</span></button>
            </div>
          </div>
        </div>` : ''}
      </div>` : `<small class="tg-bos">${esc(t('masaustu.tezgah.gorsel.urun_yok'))}</small>`}
      <footer class="tg-alt">
        <span data-tg-sonuc class="tg-sonuc ${gorselUyari ? 'tf-uyari' : ''}">${esc(gorselSonuc)}</span>
        <div class="tg-alt-sag">
          <button type="button" class="dugme kucuk" data-tg-finder ${aktifUrun ? '' : 'disabled'}>${simge('klasor', 14)}<span>${esc(t('masaustu.tezgah.gorsel.finder'))}</span></button>
          <button type="button" class="dugme ana kucuk" data-tg-aktar ${fotolar.length ? '' : 'disabled'}>${simge('disari', 14)}<span>${esc(t('masaustu.tezgah.gorsel.disa_aktar'))}</span></button>
        </div>
      </footer>
    </section>`;
  };

  // Finans modülü kapalıysa (Ayarlar > Menü > Ek bölümler) fatura ve fiş kartı çizilmez; alan yoksa açık sayılır.
  const finansAcik = () => u.ayar?.moduller?.finans !== false;
  const fisHtml = () => !finansAcik() ? '' : `<section class="tf-kart"><header><b>${esc(t('masaustu.tezgah.fis_baslik'))}</b><button type="button" class="dugme kucuk" data-fis-yenile>${esc(t('masaustu.tezgah.fis_yenile'))}</button></header>
    <div class="tf-liste">${faturalar.length ? faturalar.map(f => `<article data-fis="${esc(f.ad)}"><div class="tf-ust"><label><input type="checkbox" data-sec><b>${esc(f.ad)}</b></label><small>${esc(new Date(f.tarih).toLocaleString())} · ${esc(String(Math.ceil(f.boyut / 1024)))} KB</small><button class="dugme kucuk" data-fis-uret>${esc(t('masaustu.tezgah.fis_yap'))}</button></div>
    <div class="tf-kargo"><input data-urun placeholder="${esc(t('masaustu.tezgah.fis_urun'))}"><input data-firma placeholder="${esc(t('masaustu.tezgah.fis_firma'))}"><input data-kod placeholder="${esc(t('masaustu.tezgah.fis_kod'))}"></div></article>`).join('') : `<small>${esc(t('masaustu.tezgah.fis_bos'))}</small>`}</div>
    <footer><button type="button" class="dugme" data-birlesik>${esc(t('masaustu.tezgah.fis_birlesik'))}</button><button type="button" class="dugme" data-finder>${esc(t('masaustu.tezgah.fis_finder'))}</button><span data-fis-sonuc></span></footer></section>`;
  function seritCiz(v) {
    const alan = c.$('[data-olculer]');
    if (v.hata) { alan.innerHTML = `<span class="ist-kanal hata" title="${esc(v.hata)}">${simge('uyari', 14)}${esc(v.hata)}</span>`; return; }
    const { stok, buAy, siparis: p } = v;
    const acik = p.kargoBekliyor + p.kargoda + p.teslim + p.odeme + p.iade;
    alan.innerHTML = [
      olcu(t('masaustu.tezgah.stok'), b(sayi(stok.toplam)), `${s(t('masaustu.tezgah.satista', { n: stok.satista }))}${ayrac}${s(t('masaustu.tezgah.tezgahta', { n: stok.tezgahta }))}`),
      olcu(t('masaustu.tezgah.bu_ay'), b(t('masaustu.tezgah.satis', { n: buAy.satis })), `${ayrac}${s(t('masaustu.tezgah.yatan'))}${b(tl(buAy.yatan))}`),
      olcu(t('masaustu.tezgah.siparis'), acik ? '' : s(t('masaustu.tezgah.siparis_yok')), [
        p.kargoBekliyor ? `<span class="ist-olcu-p uyar"><span class="nokta turuncu kucuk"></span>${esc(t('masaustu.tezgah.kargolanacak', { n: p.kargoBekliyor }))}</span>` : '',
        p.kargoda ? `<span class="ist-olcu-p"><span class="nokta mavi kucuk"></span>${esc(t('masaustu.tezgah.kargoda', { n: p.kargoda }))}</span>` : '',
        p.teslim ? `<span class="ist-olcu-p"><span class="nokta kucuk"></span>${esc(t('masaustu.tezgah.teslim', { n: p.teslim }))}</span>` : '',
        p.odeme ? `<span class="ist-olcu-p"><span class="nokta yesil kucuk"></span>${esc(t('masaustu.tezgah.odeme', { n: p.odeme }))}</span>` : '',
        p.iade ? `<span class="ist-olcu-p uyar"><span class="nokta kirmizi kucuk"></span>${esc(t('masaustu.tezgah.iade', { n: p.iade }))}</span>` : '',
      ].join('')),
    ].join('');
    alan.title = `${t('masaustu.tezgah.kdv_haric', { tutar: tl(buAy.kdvHaric) })} · ${t('masaustu.istasyon.guncel', { zaman: once(v.zaman) })}`;
  }

  const c = istasyonCercevesi(kok, u, {
    ad: 'tezgah', dil: 'masaustu.tezgah', simgeAd: 'tezgah', bolum: 'persist:tezgah', ilkYol: '/',
    sol: `<div class="ist-olculer" data-olculer><span class="ipucu">${esc(t('masaustu.tezgah.yukleniyor'))}</span></div>`,
    uyarilar: `${gorselHtml()}${fisHtml()}`,
    seritCiz,
  });

  function gorselCiz() {
    surum++;
    const k = c.$('[data-tg-kart]');
    if (k) { k.outerHTML = gorselHtml(); gorselOlaylariBagla(); }
  }
  function gorselHata(e) {
    gorselUyari = true;
    gorselSonuc = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    gorselCiz();
  }
  async function urunleriYukle(ilkAc = false) {
    if (!u.kopru.tezgahGorselListe) return;
    try {
      urunler = await u.kopru.tezgahGorselListe();
      if (ilkAc && !aktifUrun && urunler.length) await urunuAc(urunler[0].kod);
      else gorselCiz();
    } catch (e) { gorselHata(e); }
  }
  async function urunuAc(kod, ad) {
    try {
      gorselUyari = false; gorselSonuc = '';
      aktifUrun = await u.kopru.tezgahGorselAc(kod, ad);
      seciliKod = aktifUrun.urun.kod;
      if (!aktifUrun.fotolar.some(f => f.id === seciliFotoId)) seciliFotoId = aktifUrun.urun.kapak || aktifUrun.fotolar[0]?.id || null;
      urunler = await u.kopru.tezgahGorselListe();
      gorselCiz();
    } catch (e) { gorselHata(e); }
  }
  function gorselOlaylariBagla() {
    c.$$('[data-tg-urun]').forEach(btn => { btn.onclick = () => urunuAc(btn.dataset.tgUrun); });
    const acBtn = c.$('[data-tg-ac]');
    if (acBtn) acBtn.onclick = () => urunuAc(c.$('[data-tg-kod]')?.value.trim(), c.$('[data-tg-ad]')?.value.trim());
    const damla = c.$('[data-tg-damla]');
    if (damla && aktifUrun) {
      damla.ondragover = e => { e.preventDefault(); damla.classList.add('surukle'); };
      damla.ondragleave = () => damla.classList.remove('surukle');
      damla.ondrop = async e => {
        e.preventDefault(); damla.classList.remove('surukle');
        if (!e.dataTransfer?.files?.length) return;
        try {
          gorselUyari = false; gorselSonuc = '';
          aktifUrun = await u.kopru.tezgahGorselEkle(aktifUrun.urun.kod, e.dataTransfer.files);
          seciliFotoId ||= aktifUrun.urun.kapak;
          urunler = await u.kopru.tezgahGorselListe();
          gorselCiz();
        } catch (err) { gorselHata(err); }
      };
    }
    const secBtn = c.$('[data-tg-foto-sec]');
    if (secBtn && aktifUrun) secBtn.onclick = async () => {
      try {
        const r = await u.kopru.tezgahGorselSec(aktifUrun.urun.kod);
        if (!r) return;
        gorselUyari = false; gorselSonuc = '';
        aktifUrun = r; seciliFotoId ||= aktifUrun.urun.kapak;
        urunler = await u.kopru.tezgahGorselListe();
        gorselCiz();
      } catch (e) { gorselHata(e); }
    };
    c.$$('[data-tg-foto-secim]').forEach(el => { el.onclick = () => { seciliFotoId = el.dataset.tgFotoSecim; gorselCiz(); }; });
    c.$$('[data-tg-yon]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.closest('[data-tg-foto]').dataset.tgFoto, yon = Number(btn.dataset.tgYon);
        const idler = aktifUrun.fotolar.map(f => f.id), idx = idler.indexOf(id), hedef = idx + yon;
        if (idx < 0 || hedef < 0 || hedef >= idler.length) return;
        [idler[idx], idler[hedef]] = [idler[hedef], idler[idx]];
        try { aktifUrun = await u.kopru.tezgahGorselSirala(aktifUrun.urun.kod, idler); gorselCiz(); } catch (e) { gorselHata(e); }
      };
    });
    c.$$('[data-tg-kapak]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.closest('[data-tg-foto]').dataset.tgFoto;
        try { aktifUrun = await u.kopru.tezgahGorselKapak(aktifUrun.urun.kod, id); gorselCiz(); } catch (e) { gorselHata(e); }
      };
    });
    c.$$('[data-tg-sil]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.closest('[data-tg-foto]').dataset.tgFoto;
        try {
          aktifUrun = await u.kopru.tezgahGorselSil(aktifUrun.urun.kod, id);
          if (seciliFotoId === id) seciliFotoId = aktifUrun.urun.kapak || aktifUrun.fotolar[0]?.id || null;
          urunler = await u.kopru.tezgahGorselListe();
          gorselCiz();
        } catch (e) { gorselHata(e); }
      };
    });
    const uygulaBtn = c.$('[data-tg-uygula]');
    if (uygulaBtn && aktifUrun) uygulaBtn.onclick = async () => {
      const sf = seciliFotoAl();
      if (!sf) return;
      try {
        gorselUyari = false; gorselSonuc = '';
        aktifUrun = await u.kopru.tezgahGorselDuzenle(aktifUrun.urun.kod, sf.id, {
          kirpma: { x: Number(c.$('[data-tg-x]').value), y: Number(c.$('[data-tg-y]').value), boy: Number(c.$('[data-tg-boy]').value) },
          parlaklik: Number(c.$('[data-tg-parlaklik]').value),
          beyazZemin: Boolean(c.$('[data-tg-beyaz]').checked),
        });
        gorselCiz();
      } catch (e) { gorselHata(e); }
    };
    const sifirlaBtn = c.$('[data-tg-sifirla]');
    if (sifirlaBtn && aktifUrun) sifirlaBtn.onclick = async () => {
      const sf = seciliFotoAl();
      if (!sf) return;
      try {
        aktifUrun = await u.kopru.tezgahGorselDuzenle(aktifUrun.urun.kod, sf.id, {
          kirpma: { x: 0.5, y: 0.5, boy: 1 }, parlaklik: 0, beyazZemin: false,
        });
        gorselCiz();
      } catch (e) { gorselHata(e); }
    };
    const aiBtn = c.$('[data-tg-ai]');
    if (aiBtn) aiBtn.onclick = async () => {
      const r = u.kopru.tezgahGorselAiUret ? await u.kopru.tezgahGorselAiUret() : { mesaj: t('masaustu.tezgah.gorsel.ai_yakinda') };
      gorselUyari = false; gorselSonuc = r.mesaj; gorselCiz();
    };
    const finderBtn = c.$('[data-tg-finder]');
    if (finderBtn && aktifUrun) finderBtn.onclick = () => u.kopru.tezgahGorselFinder(aktifUrun.urun.kod, 'dolap');
    const aktarBtn = c.$('[data-tg-aktar]');
    if (aktarBtn && aktifUrun) aktarBtn.onclick = async () => {
      try {
        const r = await u.kopru.tezgahGorselDisaAktar(aktifUrun.urun.kod);
        gorselUyari = false;
        gorselSonuc = t('masaustu.tezgah.gorsel.aktarildi', { n: r.dosyalar.length, klasor: r.klasor });
        gorselCiz();
      } catch (e) { gorselHata(e); }
    };
  }

  async function listeYenile() {
    if (!finansAcik()) return;
    try { faturalar = await u.kopru.faturaFisListe(); c.$('.tf-kart').outerHTML = fisHtml(); olaylariBagla(); }
    catch (e) { c.$('[data-fis-sonuc]').textContent = String(e.message || e); }
  }
  const sonuc = r => { const alan = c.$('[data-fis-sonuc]'); alan.className = r.taslak ? 'tf-uyari' : ''; alan.textContent = `${r.taslak ? `${t('masaustu.tezgah.fis_taslak')} ` : ''}${r.cikti || ''}\n${(r.satirlar || []).join('\n')}`; };
  function olaylariBagla() {
    if (!finansAcik()) return;
    c.$('[data-fis-yenile]').onclick = listeYenile;
    c.$$('.tf-liste [data-fis-uret]').forEach(btn => btn.onclick = async () => { try { sonuc(await u.kopru.faturaFisUret(btn.closest('[data-fis]').dataset.fis)); } catch (e) { c.$('[data-fis-sonuc]').textContent = String(e.message || e); } });
    c.$('[data-finder]').onclick = () => u.kopru.faturaFisFinder();
    c.$('[data-birlesik]').onclick = async () => {
      const ogeler = c.$$('.tf-liste article').filter(a => a.querySelector('[data-sec]').checked).map(a => ({ ad: a.dataset.fis, urun: a.querySelector('[data-urun]').value.trim(), firma: a.querySelector('[data-firma]').value.trim(), kod: a.querySelector('[data-kod]').value.trim() }));
      if (!ogeler.length || ogeler.some(o => !o.urun || !o.firma || !o.kod)) { c.$('[data-fis-sonuc]').textContent = t('masaustu.tezgah.fis_alanlar'); return; }
      try { sonuc(await u.kopru.faturaFisBirlesik(ogeler)); } catch (e) { c.$('[data-fis-sonuc]').textContent = String(e.message || e); }
    };
  }
  gorselOlaylariBagla();
  olaylariBagla();
  urunleriYukle(true);
  listeYenile();

  return { goster: () => { c.goster(); urunleriYukle(false); } };
}
