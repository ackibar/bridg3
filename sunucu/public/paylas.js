// Telefondan bilgisayara dosya (#paylas): Android paylaş menüsünden ("Bridg3" seçilince) gelen dosyalar ve ana ekrandaki
// kamera düğmesiyle çekilenler tek sayfada toplanır: hedef cihaz (çevrimiçi makineler, varsayılan Mac), isteğe bağlı not,
// Gönder. Gönderim mevcut dosya yolundan gider (dosya-is.js gonder: ≤100 MB, R2, parmak izi her dosyada, makinede
// ~/Kopru-Gelen). 100 MB üstü dosya gönderilmez, Drive ortak klasörü önerilir (otomatik yükleme yok).
// Android köprüsü: window.bridg3Yerel.paylasimBekleyen / paylasimDinle / paylasimTemizle / cek (android/yerel/paylas.js).
// Mantık (hedef, boyut, sıra): paylas-mantik.js. Metinler sözlükte (paylas.*).

import { esc, toast, UYGULAMA } from './depo.js';
import { simge, geriDugmesi } from './simge.js';
import { t } from './dil/dil.js';
import { makineler, bicemYukle } from './dosyalar.js';
import { gonder, boyutYaz, nedenMetni } from './dosya-is.js';
import { hedefSec, boyutAyir, kuyrukKur, sirayaGonder } from './paylas-mantik.js';

const yerel = () => window.bridg3Yerel;
export const kameraVarMi = () => UYGULAMA && !!yerel()?.cek;

// Bekleyen paylaşım ekran değişse de durur: { ogeler: [{ ad, tur, boyut, buyuk, ac }], not, hedef, durum, sonuc: Map(öğe → hata metni) }.
let oturum = null;
const yeniOturum = ogeler => { oturum = { ogeler, not: '', hedef: null, durum: null, sonuc: new Map() }; };

// Android: paylaşım var mı bakılır (açılışta ve uygulama açıkken yeni paylaşım gelince); varsa #paylas açılır.
export async function paylasimKontrol(git) {
  if (!UYGULAMA || !yerel()?.paylasimBekleyen) return;
  try {
    const ogeler = await yerel().paylasimBekleyen();
    if (!ogeler.length) return;
    yeniOturum(ogeler);
    git('#paylas');
  } catch { /* eklenti yoksa (eski APK) sessiz */ }
}
let dinleniyor = false;
export function paylasimDinle(git) {
  if (dinleniyor || !UYGULAMA || !yerel()?.paylasimDinle) return;
  dinleniyor = true;
  yerel().paylasimDinle(() => paylasimKontrol(git));
}

// Ana ekran: "Fotoğraf çek / Video çek" (sistem kamerası; uygulamada kamera izni yok). Çekilince #paylas açılır.
export const kameraSeridi = () => (kameraVarMi() ? (bicemYukle(), `<div class="kart paylas-kamera"><b>${t('paylas.kamera_baslik')}</b>
  <div class="satir"><button class="dugme" type="button" data-cek="foto">${simge('kamera', 18)}${t('paylas.kamera_foto')}</button>
  <button class="dugme" type="button" data-cek="video">${simge('kamera', 18)}${t('paylas.kamera_video')}</button></div>
  <span class="ipucu">${t('paylas.kamera_ipucu')}</span></div>`) : '');
export function kameraBagla(kok, git) {
  for (const b of kok.querySelectorAll('[data-cek]')) b.onclick = async () => {
    b.disabled = true;
    try {
      const oge = await yerel().cek(b.dataset.cek);
      if (oge) { yeniOturum([oge]); git('#paylas'); }
    } catch (e) { toast(/kamera_yok/.test(e?.message || e?.code || '') ? t('paylas.kamera_yok') : t('paylas.kamera_hata')); }
    b.disabled = false;
  };
}

export function paylasEkrani(kok, u) {
  bicemYukle();
  const $ = q => kok.querySelector(q);
  if (!oturum?.ogeler.length) { u.git('#sohbet'); return {}; }
  const o = oturum;

  // Gönderilebilir makineler (çevrimiçi); seçili olan hâlâ uygunsa o, değilse Mac.
  const adaylar = () => makineler(u.durum).map(m => ({ ad: m.ad, cevrimici: m.cevrimici, yuva: m.yuva }));
  const hedef = () => { const l = adaylar(); o.hedef = hedefSec(l, o.hedef); return l.find(m => m.ad === o.hedef) || null; };
  const secenek = m => `<button type="button" class="dosya-hedef${o.hedef === m.ad ? ' secili' : ''}" role="radio" aria-checked="${o.hedef === m.ad}" data-makine="${esc(m.ad)}"${o.durum ? ' disabled' : ''}>
    <span class="dosya-radyo"></span><span class="dosya-ad"><b>${esc(m.ad)}</b></span></button>`;

  function satir(oge, i) {
    const hata = o.sonuc.get(oge);
    return `<div class="kart dosya-gonderilen paylas-oge">${simge('belge', 22)}<span class="dosya-ad"><b>${hata === undefined ? '' : `${simge('kapat', 14)} `}${esc(oge.ad)}</b>
      <small>${esc(boyutYaz(oge.boyut))}${oge.buyuk ? ` · ${t('dosyalar.buyuk_rozet')}` : ''}${hata ? ` · ${esc(hata)}` : ''}</small></span>
      ${o.durum ? '' : `<button class="dugme simge" type="button" data-kaldir="${i}" aria-label="${esc(t('paylas.kaldir'))}" title="${esc(t('paylas.kaldir'))}">${simge('kapat', 18)}</button>`}</div>`;
  }

  function ciz() {
    const { gonderilecek, buyuk } = boyutAyir(o.ogeler);
    const m = hedef(), l = adaylar().filter(x => x.cevrimici);
    const toplam = gonderilecek.length + (o.not.trim() && gonderilecek.length ? 1 : 0);
    const dugme = o.durum ? t('paylas.gonderiliyor', { sira: o.durum.sira, n: o.durum.n }) + (o.durum.metin ? ` · ${o.durum.metin}` : '')
      : t(gonderilecek.length > 1 ? 'paylas.gonder_sayi' : 'paylas.gonder', { makine: m?.ad || '', n: gonderilecek.length });
    kok.innerHTML = `
      <div class="ust">${geriDugmesi(t('ortak.vazgec'))}<h1>${t('paylas.baslik')}</h1></div>
      <h2>${t('paylas.dosyalar')}</h2>
      ${o.ogeler.map(satir).join('')}
      ${buyuk.length ? `<div class="serit kirmizi"><b>${t('paylas.buyuk_baslik')}</b><br>${t('paylas.buyuk_aciklama')}</div>` : ''}
      <h2>${t('paylas.nereye')}</h2>
      ${l.length ? `<div class="dosya-hedefler" role="radiogroup" aria-label="${esc(t('paylas.nereye'))}">${l.map(secenek).join('')}</div>
        <p class="ipucu">${t('paylas.gelen_yer')}</p>` : `<p class="bos">${t('paylas.makine_yok')}</p>`}
      <h2>${t('paylas.not')}</h2>
      <textarea id="paylasNot" rows="2" maxlength="500" placeholder="${esc(t('paylas.not_yer'))}"${o.durum ? ' disabled' : ''}>${esc(o.not)}</textarea>
      <p class="ipucu">${t('paylas.not_ipucu')}${toplam > 1 ? ` ${t('paylas.parmak_ipucu', { n: toplam })}` : ''}</p>
      <div class="alt-sabit"><button class="dugme ana buyuk" type="button" id="paylasGonder"${o.durum || !m || !gonderilecek.length ? ' disabled' : ''}>${esc(gonderilecek.length || o.durum ? dugme : t('paylas.gonderilecek_yok'))}</button></div>`;
    $('.geri').onclick = () => { if (!o.durum) vazgec(); };
    for (const b of kok.querySelectorAll('[data-makine]')) b.onclick = () => { o.hedef = b.dataset.makine; ciz(); };
    for (const b of kok.querySelectorAll('[data-kaldir]')) b.onclick = () => { o.ogeler.splice(Number(b.dataset.kaldir), 1); if (o.ogeler.length) ciz(); else vazgec(); };
    $('#paylasNot').oninput = e => { o.not = e.target.value; };
    $('#paylasGonder').onclick = baslat;
  }

  function vazgec() {
    oturum = null;
    yerel()?.paylasimTemizle?.().catch(() => {});
    u.git('#sohbet');
  }

  async function baslat() {
    const m = hedef();
    if (!m || o.durum) return;
    const { gonderilecek } = boyutAyir(o.ogeler);
    const kuyruk = kuyrukKur(gonderilecek, o.not);
    o.sonuc = new Map();
    o.durum = { sira: 1, n: kuyruk.length, metin: '' };
    ciz();
    const ilerleme = (i, d) => { if (d === 'basliyor') { o.durum.sira = i + 1; o.durum.metin = ''; ciz(); } };
    const sonuclar = await sirayaGonder(kuyruk, (oge) => gonderTek(m, oge), ilerleme, e => e?.name === 'NotAllowedError');
    o.durum = null;
    bitir(kuyruk, sonuclar, m);
  }

  // Tek öğe: dosya önbellekten okunur (ya da not metin dosyası olur) ve mevcut gönderme yoluyla gider.
  async function gonderTek(m, oge) {
    const dosya = oge.tur === 'not' ? new File([oge.metin], oge.ad, { type: 'text/plain' }) : await oge.dosya.ac().catch(() => { throw new Error(t('paylas.okunamadi', { ad: oge.dosya.ad })); });
    const is = await gonder(m.yuva, dosya, { hedef: 'gelen' }, d => {
      o.durum.metin = { parmak: t('dosyalar.parmak_bekleniyor'), yukleniyor: t('ortak.yukleniyor'), bekliyor: t('dosyalar.bekleniyor', { ad: m.ad }), alindi: t('dosyalar.yaziliyor') }[d] || '';
      ciz();
    });
    if (is.durum === 'hata') throw new Error(nedenMetni(is));
    return is;
  }

  // Sonuç: gidenler listeden düşer; hata varsa kalanlar yeniden denenebilir; hepsi gittiyse önbellek silinip ana ekrana dönülür.
  function bitir(kuyruk, sonuclar, m) {
    const tamam = sonuclar.filter(s => s.tamam).length, hata = sonuclar.length - tamam;
    const gidenler = new Set(kuyruk.filter((_, i) => sonuclar[i]?.tamam && kuyruk[i].tur === 'dosya').map(k => k.dosya));
    const iptal = sonuclar.some(s => s.atlandi);
    o.sonuc = new Map();
    kuyruk.forEach((k, i) => {
      if (k.tur !== 'dosya' || !sonuclar[i] || sonuclar[i].tamam) return;
      o.sonuc.set(k.dosya, sonuclar[i].atlandi ? '' : sonuclar[i].hata?.name === 'NotAllowedError' ? t('ortak.parmak_izi_iptal') : sonuclar[i].hata?.message || '');
    });
    o.ogeler = o.ogeler.filter(g => !gidenler.has(g));
    // Not gönderildiyse tekrar gönderilmesin.
    if (kuyruk.some((k, i) => k.tur === 'not' && sonuclar[i]?.tamam)) o.not = '';
    if (!hata) toast(t('paylas.tamam', { n: tamam, makine: m.ad }));
    else toast(iptal ? t('paylas.iptal') : t('paylas.kismi', { tamam, hata }));
    // Hepsi gittiyse çıkılır; 100 MB üstü dosya kaldıysa uyarı görünsün diye sayfa açık kalır.
    if (o.ogeler.length) ciz(); else vazgec();
  }

  ciz();
  // Canlı durum gelince (makine çevrimiçi/dışı) yeniden çizilir; gönderim sürerken sayfa kendi çizer.
  return { ciz: () => { if (!o.durum) ciz(); } };
}
