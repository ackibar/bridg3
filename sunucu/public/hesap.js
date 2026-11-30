// Hesap odaklı görünüm (belgeler/cok-kullanici-tasarim.md §7): arayüzde çalışan hesaptır ("Hesap 1", "Ek hesap",
// "Gemini", "Codex"); makine küçük rozettir. Sunucu durumda hesaplar (hesap başına tek kota, açık olduğu makineler) ve yuva → hesap
// eşlemesini verir. Seçimi sunucu yapar (/t/sec, mcp/isci-sec.js sec); telefon sonucu, yani bir yuva adını imzalar.

import { api, esc, once } from './depo.js';
import { tekCubuk, ikiDegerKalan, kotaKalan, kotaRenk } from './kota.js';
import { t, etkinDil, gerekceMetni, kodluMetin } from './dil/dil.js';

const tahmin = ad => (/^mac/i.test(ad) ? 'Mac' : /^win/i.test(ad) ? 'Win' : String(ad || ''));
const hesapListesi = d => d?.hesaplar || [];
// Claude dışı ayrı kotalı işçi hesabı (Gemini, Codex): oturum açamaz, kotası çoğu zaman ölçülemez.
const yedekMi = h => h?.tur === 'gemini' || h?.tur === 'codex';

// Sunucunun verdiği varsayılan ad ("Hesap 1") telefonun dilinde gösterilir; kullanıcının verdiği ad olduğu gibi kalır.
export const hesapAdi = ad => { const m = /^Hesap (\d+)$/.exec(String(ad ?? '')); return m ? t('hesap.varsayilan_ad', { n: m[1] }) : ad; };

// Kısa süre: "5 dk", "3 sa", "2 gün" (etkin dilde).
export function sureKisa(ms) {
  const dk = Math.max(1, Math.round(ms / 60000));
  if (dk < 60) return t('zaman.dk', { n: dk });
  const sa = Math.round(dk / 60);
  return sa < 48 ? t('zaman.sa', { n: sa }) : t('zaman.gun', { n: Math.round(sa / 24) });
}

// Bir yuvanın (cihaz satırı: Mac, Mac-2, Win-GM …) hesabı ve makinesi.
export function yuvaBilgisi(d, yuva) {
  const c = (d?.cihazlar || []).find(x => x.ad === yuva);
  const liste = hesapListesi(d), id = d?.yuvalar?.[yuva] || c?.hesap || `yuva:${yuva}`;
  const h = liste.find(x => x.id === id);
  return { bilinen: !!c, hesap: h ? hesapAdi(h.ad) : yuva, hesapId: h?.id || id, sira: h ? liste.indexOf(h) : Math.max(0, (d?.cihazlar || []).indexOf(c)), makine: c?.makine || tahmin(yuva), cevrimici: c ? c.cevrimici !== false : true };
}

// Hesabın rengi (nokta her yerde budur; durum ayrı hapta): Claude hesapları sırayla mavi, turuncu; Gemini ve Codex açık nötr
// (#EDEDEF, stil.css .renk-g). Gemini için paletten anlamı olmayan tek renk seçildi: mavi ve turuncu Claude hesaplarının
// (ve kişilerin), yeşil ve kırmızı durumun, gri "otomatik" ve çevrimdışının rengi.
export function hesapRengi(d, id) {
  const liste = hesapListesi(d), h = liste.find(x => x.id === id);
  if (yedekMi(h) || yedekMi({ tur: id })) return 'g';
  const claude = liste.filter(x => !yedekMi(x));
  return h ? claude.indexOf(h) % 4 : Math.max(0, (d?.cihazlar || []).findIndex(c => c.ad === String(id).replace(/^yuva:/, ''))) % 4;
}
// Çevrimdışı yuvanın noktası içi boş halka.
export function hesapNoktasi(d, yuva) {
  const b = yuvaBilgisi(d, yuva), kapali = b.bilinen && !b.cevrimici;
  return `<span class="nokta renk-${hesapRengi(d, b.hesapId)}${kapali ? ' cevrimdisi' : ''}"${kapali ? ` title="${esc(t('hesap.cevrimdisi'))}"` : ''}></span>`;
}

// Kart ve başlık rozeti: hesap adı kalın, makine küçük ("Hesap 1 · Mac").
export function yuvaEtiketi(d, yuva) {
  const b = yuvaBilgisi(d, yuva);
  if (!b.bilinen) return `<b class="cihaz-adi">${esc(yuva)}</b>`;
  return `<b class="cihaz-adi">${esc(b.hesap)}</b><span class="makine-rozet" lang="en" title="${esc(t('hesap.makine'))}">${esc(b.makine)}</span>`;
}
// Seçim gerekçesi etkin dilde (kodu varsa; yoksa sunucunun Türkçe metni). haric: gösterilmeyen gerekçe kodları.
export const gerekce = (x, haric = []) => gerekceMetni(x, { ad: hesapAdi, haric });
// Seçilemedi (isci-sec hata, hataKod): kodu varsa telefonun dilinde.
export const secimHatasi = s => kodluMetin(s?.hata, s?.hataKod, { ad: hesapAdi });
export const yuvaMetni = (d, yuva) => { const b = yuvaBilgisi(d, yuva); return b.bilinen ? `${b.hesap} · ${b.makine}` : yuva; };

// "Mac'te", "PC1'de": bulunma eki (mcp/isci-sec.js bulunma ile aynı).
// Türkçe dışında ek yerine edat: "on Mac".
export function bulunma(ad) {
  const s = String(ad || '');
  if (etkinDil() !== 'tr') return t('hesap.bulunma', { ad: s });
  if (/mac$/i.test(s)) return `${s}'te`;
  const unlu = (s.toLocaleLowerCase('tr').match(/[aıoueiöü](?=[^aıoueiöü]*$)/) || ['e'])[0];
  return `${s}'${/[çfhkpsşt]$/i.test(s) ? 't' : 'd'}${'aıou'.includes(unlu) ? 'a' : 'e'}`;
}

// Hesap seçici: Otomatik / Hesap 1 / Ek hesap / Gemini / Codex, altında isteğe bağlı makine sabitleme ve seçimin gerekçesi.
// tur 'oturum': yalnız Claude hesapları, klasör o makinede olmalı. baglam(): { cwd, proje, gerekenler } (seçime girer).
// degisti(): hesap ya da makine değişince (klasör listesi yeniden yüklensin diye). sonuc(): son seçimin yanıtı.
export function hesapSecici(kutu, u, { tur = 'gorev', baglam = () => ({}), degisti = () => {} } = {}) {
  const uygun = () => hesapListesi(u.durum).filter(h => h.tur === 'claude' || (tur !== 'oturum' && yedekMi(h)));
  let hesap = 'otomatik', makine = '', son = null, sayac = 0, bekleyen = null;
  try { const k = sessionStorage.getItem('hesapSecim'); if (uygun().some(h => h.id === k)) hesap = k; } catch {}
  const simdi = () => u.durum?.simdi || Date.now();
  const not = h => (!h.acik.length ? t('hesap.not.kapali') : h.sinir > simdi() ? t('hesap.not.sinirda') : h.doluluk != null ? t('masaustu.kullanim.kalan', { n: kotaKalan(h.doluluk) }) : h.tur === 'gemini' ? t('hesap.not.olculemiyor') : h.tur === 'codex' ? t('hesap.not.bilinmiyor') : '');
  const makineler = () => {
    const h = uygun().find(x => x.id === hesap);
    return h ? h.acik : [...new Set(uygun().flatMap(x => x.acik))];
  };

  function ciz() {
    const m = makineler();
    if (makine && !m.includes(makine)) makine = '';
    kutu.innerHTML = `
      <div class="hesap-sec" role="radiogroup" aria-label="${esc(t('hesap.secici.etiket'))}">
        <button type="button" class="cip ${hesap === 'otomatik' ? 'secili' : ''}" role="radio" aria-checked="${hesap === 'otomatik'}" data-hesap="otomatik">${t('hesap.secici.otomatik')}</button>
        ${uygun().map((h, i) => `<button type="button" class="cip ${hesap === h.id ? 'secili' : ''}" role="radio" aria-checked="${hesap === h.id}" data-hesap="${esc(h.id)}"${h.acik.length ? '' : ' disabled'}>
          <span class="nokta renk-${hesapRengi(u.durum, h.id)}"></span>${esc(hesapAdi(h.ad))}${not(h) ? `<small>${esc(not(h))}</small>` : ''}</button>`).join('')}
      </div>
      <label for="makineSec">${t('hesap.makine')}</label>
      <div class="makine-sec"><select id="makineSec" class="cip-secim"><option value="">${t('hesap.secici.makine_oto')}</option>${m.map(x => `<option value="${esc(x)}" ${x === makine ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <p class="secim-neden" id="secimNeden" aria-live="polite">${t('hesap.secici.seciliyor')}</p>`;
    kutu.querySelectorAll('[data-hesap]').forEach(b => b.onclick = () => {
      hesap = b.dataset.hesap;
      try { sessionStorage.setItem('hesapSecim', hesap); } catch {}
      ciz(); degisti(); yenile();
    });
    kutu.querySelector('#makineSec').onchange = e => { makine = e.target.value; degisti(); yenile(); };
  }

  function yenile() {
    const n = ++sayac, b = baglam();
    const q = new URLSearchParams({ hesap, ...(makine ? { makine, sabit: '1' } : {}), ...(tur === 'oturum' ? { tur } : {}) });
    if (b.cwd) q.set('cwd', b.cwd);
    if (b.proje) q.set('proje', b.proje);
    if (b.gerekenler?.length) q.set('gerekenler', b.gerekenler.join(','));
    const neden = kutu.querySelector('#secimNeden');
    bekleyen = api('GET', `/t/sec?${q}`).catch(e => ({ hata: e.message })).then(s => {
      if (n !== sayac) return son;
      son = s;
      neden.classList.toggle('hata', !!s.hata);
      // Hesap ve makine rozet biçiminde; makine elle seçildiyse "sabit" rozeti.
      neden.innerHTML = s.hata ? esc(secimHatasi(s)) : `<span class="rozetler"><span class="nokta renk-${hesapRengi(u.durum, s.hesap)}"></span><b>${esc(hesapAdi(s.hesapAd))}</b><span class="makine-rozet" lang="en">${esc(s.makine)}</span>${s.sabit ? `<span class="makine-rozet sabit">${t('hesap.secici.sabit')}</span>` : ''}</span><span>${esc(s.nedenler?.length ? gerekce(s, ['secim.neden.sabit']) : String(s.neden || '').split(' · ').filter(x => x !== 'makine sabit').join(' · '))}</span>`;
      return s;
    });
    return bekleyen;
  }

  ciz(); yenile();
  return {
    yenile,
    // Canlı yenilemede (makine çevrimiçi/dışı, hesap adı): düğmeler yeniden çizilir, seçim korunur ve yeniden sorulur.
    tazele: () => { ciz(); yenile(); },
    hesap: () => hesap, makine: () => makine,
    // Gönderirken: süren seçim varsa onu bekler.
    sonuc: async () => (bekleyen ? bekleyen : yenile()),
    // Klasör listesi için: seçili hesabın (otomatikte bütün uygun hesapların) çevrimiçi yuvaları, makine sabitse orada olanlar.
    yuvalar: () => (u.durum?.cihazlar || []).filter(c => c.cevrimici !== false
      && (hesap === 'otomatik' ? uygun().some(h => h.id === u.durum?.yuvalar?.[c.ad]) : u.durum?.yuvalar?.[c.ad] === hesap)
      && (!makine || (c.makine || tahmin(c.ad)) === makine)).map(c => c.ad),
  };
}

// Hesap başına tek kota kartı (aynı hesaptaki yuvalar birleşik): tek çubuk, 5 saatlik ve haftalıktan hangisi daha doluysa
// o (kota.js tekCubuk); iki değer altta küçük yazıyla. Çok kullanıcıda kişi başı pay bu çubuğun içinde ayrı renkle.
export function hesapKotalari(u) {
  const simdi = Date.now();
  const sure = sureKisa;
  const cubuk = (h, c) => {
    const kalan = kotaKalan(c.y);
    const sinif = kotaRenk(kalan);
    const sifir = c.sifirlanma ? t('hesap.kota.sifirlanir', { ad: c.ad, sure: sure(c.sifirlanma - simdi) }) : '';
    return `<div class="limit"><span>${esc(c.ad)}</span>
      <span class="cubuk ${sinif}"><i data-y="${kalan}"></i></span>
      <b class="${sinif}">${t('masaustu.kullanim.kalan', { n: kalan })}</b>
      <small>${esc([ikiDegerKalan(c), sifir].filter(Boolean).join(' · '))}</small></div>`;
  };
  const liste = hesapListesi(u.durum).filter(h => h.tur !== 'bilinmiyor');
  const kartlar = liste.map(h => {
    const yer = h.acik.length ? t('hesap.acik', { liste: h.acik.join(', ') }) : h.makineler.length ? t('hesap.cevrimdisi_liste', { liste: h.makineler.join(', ') }) : t('hesap.hic_acik_degil');
    const c = tekCubuk(h, simdi);
    return `<div class="kart kullanim"><div class="bas"><span><span class="nokta renk-${hesapRengi(u.durum, h.id)}"></span>${esc(hesapAdi(h.ad))}</span><span class="alt">${esc(yer)}</span></div>
      ${h.dolu?.sifirlanma > simdi ? `<div class="limit"><span>${t('hesap.kota.oturum_siniri')}</span><b>${t('hesap.kota.dolu')}</b><small>${t('hesap.kota.acilir', { sure: sure(h.dolu.sifirlanma - simdi) })}</small></div>` : ''}
      ${c ? `${cubuk(h, c)}<p class="olcum">${h.zaman ? esc(t('hesap.kota.olculdu', { zaman: once(h.zaman, simdi) })) : t('hesap.kota.olcum_zamani_yok')}</p>`
        : `<p class="ipucu">${t(h.tur === 'gemini' ? 'hesap.kota.gemini_olculemiyor' : h.tur === 'codex' ? 'hesap.kota.codex_bilinmiyor' : 'hesap.kota.olculmedi')}</p>`}</div>`;
  });
  return kartlar.length ? `<h2>${t('hesap.kota.baslik')}</h2>${kartlar.join('')}` : '';
}
