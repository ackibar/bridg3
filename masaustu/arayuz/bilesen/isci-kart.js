// İşçiler panelinin kart çizimi (isci-mantik.js'in kartlarından HTML). Veri hazırlama isci-mantik.js'te; ekran isciler.js.
// Çubuk genişliği ve "olması gereken" çizgisinin yeri CSP'ye takılmamak için çizimden sonra konumlariVer ile verilir.

import { esc, sure, once, hesapAdi } from '../ortak.js';
import { t, tarih, saat, etkinDil } from '/ortak/dil/dil.js';
import { saatEki, EN_COK_OTURUM, HEDEF_YUZDE, HAVUZ_ISCILER, havuzDurumu, opencodeModelBilgisi } from './isci-mantik.js';
import { kotaKalan, kotaRenk } from './kota-renk.js';
import { tokenBicimlendir } from './baglam-cipi-mantik.js';
import { havuzFormHtml, havuzIsSatirHtml, havuzListeHtml, kademeSecenekleriHtml, hataMesaji } from './havuz-bolumu.js';

export { havuzFormHtml, havuzIsSatirHtml, havuzListeHtml, kademeSecenekleriHtml, hataMesaji };

const DURUMLAR = ['calisiyor', 'bosta', 'cevrimdisi', 'dolu'];
const VITES_DOLULUK = { dur: 0, dusuk: 1, normal: 2, yuksek: 3 };

// Sıfırlanma anı: bugün içindeyse saat ("18:50'de"), değilse gün ("24 Eki").
export function sifirlanmaMetni(an, simdi = Date.now()) {
  const d = new Date(an);
  if (new Date(simdi).toDateString() === d.toDateString()) {
    const s = saat(an); // Türkçede bulunma eki saate eklenir: 18:50'de
    return t('masaustu.isciler.kota.sifirlanma_saat', { saat: etkinDil() === 'tr' ? `${s}'${saatEki(d.getHours(), d.getMinutes())}` : s });
  }
  return t('masaustu.isciler.kota.sifirlanma_gun', { tarih: tarih(an) });
}

const pencereAdi = p => t(p === '5s' ? 'masaustu.isciler.kota.bes' : p === 'gun' ? 'masaustu.isciler.kota.gun' : p === 'ay' ? 'masaustu.isciler.kota.ay' : 'masaustu.isciler.kota.hafta');

function cubukHtml(c, simdi) {
  const ad = pencereAdi(c.pencere);
  if (c.durum === 'okunamadi') {
    return `<div class="is-cubuk okunamadi"><div class="is-cubuk-ust"><span class="is-cubuk-ad">${esc(ad)}</span><span class="is-deger">${esc(t('masaustu.isciler.kota.okunamadi'))}</span></div><div class="is-iz"></div><div class="is-cubuk-alt"></div></div>`;
  }
  const etiket = c.kapsam ? `${ad} · ${c.kapsam}` : ad;
  const kalan = kotaKalan(c.yuzde);
  const renk = kotaRenk(kalan);
  const hedefKalan = c.olmasiGereken == null ? null : kotaKalan(c.olmasiGereken);
  const hedef = hedefKalan == null ? '' : `<i class="is-hedef" data-sol="${hedefKalan}" title="${esc(t('masaustu.isciler.kota.olmasi_gereken', { n: hedefKalan, hedef: 100 - HEDEF_YUZDE }))}"></i>`;
  const alt = [c.tahmini ? `<span class="is-tahmini">${esc(t('masaustu.isciler.kota.tahmini'))}</span>` : '', c.sifirlanma ? `<span>${esc(sifirlanmaMetni(c.sifirlanma, simdi))}</span>` : ''].filter(Boolean).join('');
  return `<div class="is-cubuk${c.tahmini ? ' tahmini' : ''}"><div class="is-cubuk-ust"><span class="is-cubuk-ad">${esc(etiket)}</span><span class="is-deger ${renk}${c.yuzde >= 100 && !c.tahmini ? ' dolu' : ''}">${esc(t('masaustu.kullanim.kalan', { n: kalan }))}</span></div>
    <div class="is-iz"><i class="is-dolgu ${renk}" data-y="${kalan}"></i>${hedef}</div><div class="is-cubuk-alt">${alt}</div></div>`;
}

// OpenCode model etiketi arayüz dilinde: isci-mantik.js etiketi Türkçe kurar ("DeepSeek Flash (ücretsiz)"), burada sözlükten yazılır.
// Ham model kimliği (openrouter/...:free) olduğu gibi kalır.
const OC_ETIKET = /(\((\u00fccretsiz|free)\)|\u00b7\s*(\u00fccretli|paid))\s*$/i;
export function ocModelMetni(model) {
  if (typeof model === 'string' && !OC_ETIKET.test(model)) return model;
  const b = model && typeof model === 'object' ? model : opencodeModelBilgisi(model);
  if (!b) return '';
  return t(b.ucretli ? 'masaustu.isciler.oc_model_ucretli' : 'masaustu.isciler.oc_model_ucretsiz', { ad: b.ad });
}

function oturumHtml(o) {
  const modelMetin = o.ocModel ? ocModelMetni(o.ocModel) : o.model;
  return `<li class="is-oturum"><span class="is-baslik" title="${esc(o.baslik)}">${esc(o.baslik)}</span>
    <span class="is-meta">${o.makine ? `<span class="is-makine" data-oturum-makine="${esc(o.makine)}">${esc(o.makine)}</span>` : ''}${o.takili ? `<em class="is-takili">${esc(t('masaustu.isciler.takili'))}</em>` : ''}${modelMetin ? `<span class="is-model">${esc(modelMetin)}</span>` : ''}${o.sureMs == null ? '' : `<span class="is-sure">${esc(t('masaustu.isciler.suredir', { sure: sure(o.sureMs) }))}</span>`}</span></li>`;
}

function vitesHtml(v) {
  if (!v) return '';
  const dolu = VITES_DOLULUK[v.seviye];
  return `<span class="is-vites v-${v.seviye}" title="${esc(v.gerekce || t(`masaustu.isciler.vites.${v.seviye}`))}"><span class="is-vites-cubuk" aria-hidden="true">${[0, 1, 2].map(i => `<i class="${i < dolu ? 'dolu' : ''}"></i>`).join('')}</span>${esc(t('masaustu.isciler.vites.etiket'))}: ${esc(t(`masaustu.isciler.vites.${v.seviye}`))}</span>`;
}

function opencodeBilgiHtml(k) {
  if (k.tur !== 'opencode' || k.id === 'Mac-Yerel' || k.kota?.uzun?.durum === 'okunamadi') return '';
  const sag = k.saglayicilar && typeof k.saglayicilar === 'object' ? k.saglayicilar : { openrouter: k.gunlukIstek || 0 };
  const ozet = Object.entries(sag).map(([ad, n]) => (ad === 'openrouter' && k.gunlukSinir ? `${ad}: ${n}/${k.gunlukSinir}` : `${ad}: ${n}`)).join(' · ');
  return `<div class="is-oc-bilgi">${k.model ? `<span class="is-model is-oc-model">${esc(ocModelMetni(k.model))}</span>` : ''}<span class="is-oc-sayac">${esc(t('masaustu.isciler.kota.gunluk_istek', { ozet }))}</span></div>`;
}

function opencodeKrediHtml(k) {
  if (k.tur !== 'opencode' || k.id === 'Mac-Yerel') return '';
  const kr = k.kredi;
  const ucretli = Math.max(0, Number(k.ucretliIstek ?? kr?.ucretliIstek) || 0);
  if (!kr || kr.durum === 'okunamadi' || !Number.isFinite(Number(kr.kalan))) {
    const metin = ucretli > 0
      ? t('masaustu.isciler.kota.kredi_okunamadi_ucretli', { ucretli })
      : t('masaustu.isciler.kota.kredi_okunamadi');
    return `<div class="is-oc-kredi okunamadi" data-oc-kredi="${esc(k.id)}">${esc(metin)}</div>`;
  }
  const kalan = Number(kr.kalan).toFixed(2);
  const harcanan = Number(kr.bugunHarcanan || 0).toFixed(2);
  const uyari = Boolean(kr.uyari);
  const metin = t('masaustu.isciler.kota.kredi_satir', { kalan, harcanan, ucretli });
  return `<div class="is-oc-kredi${uyari ? ' uyari' : ''}" data-oc-kredi="${esc(k.id)}">${esc(metin)}</div>`;
}

function isciHavuzHtml(k) {
  if (!k.havuz || k.yonetici) return '';
  const { bekliyor = 0, gonderildi = 0, bitti = 0, hata = 0 } = k.havuz;
  return `<div class="is-kart-havuz" data-yuva-havuz="${esc(k.id)}"><span class="is-kart-havuz-etiket">${esc(t('masaustu.isciler.havuz.kart_etiket'))}</span><span>${esc(t('masaustu.isciler.havuz.kart_sayac', { bekliyor, gonderildi, bitti, hata }))}</span></div>`;
}

function isciBugunTokenHtml(k) {
  const ham = k?.bugunToken ?? k?.havuz?.bugunToken;
  if (ham == null || !Number.isFinite(Number(ham))) return '';
  return `<div class="is-kart-token" data-yuva-token="${esc(k.id)}">${esc(t('masaustu.isciler.havuz.bugun_token', { toplam: tokenBicimlendir(Number(ham)) }))}</div>`;
}

export function havuzSatirHtml(havuz, secenek = {}) {
  const h = havuzDurumu(havuz);
  if (!h) return '';
  const { durumlar: d, enEskiBekleyen: eski, vurgu, isler } = h;
  const durumHtml = ['bekliyor', 'gonderildi', 'bitti', 'hata']
    .map(k => `<span class="is-havuz-durum" data-havuz-durum="${k}">${esc(t(`masaustu.isciler.havuz.${k}`))} <b>${d[k]}</b></span>`)
    .join('');
  const eskiHtml = eski
    ? `<span class="is-havuz-eski${vurgu ? ' sari vurgu' : ''}">${esc(t('masaustu.isciler.havuz.en_eski', { baslik: eski.baslik, dk: eski.bekleyenDakika }))}</span>`
    : '';
  const commitHtml = h.commitBekleyen ? `<span class="is-havuz-commit">${esc(t('masaustu.isciler.havuz.commit_bekliyor', { n: h.commitBekleyen }))}</span>` : '';
  const ekleDugme = `<button type="button" class="dugme kucuk is-havuz-ekle-d" data-havuz-ekle-ac>${esc(t('masaustu.isciler.havuz.is_ekle'))}</button>`;
  const listeHtml = isler?.length ? havuzListeHtml(isler, secenek) : '';
  return `<div class="is-havuz${vurgu ? ' sari uyari' : ''}"><span class="is-havuz-baslik">${esc(t('masaustu.isciler.havuz.baslik'))}</span><div class="is-havuz-sayaclar">${durumHtml}</div>${commitHtml}${eskiHtml}${ekleDugme}</div>${listeHtml}`;
}

// Durum hapı: çalışırken oturum sayısı ("Çalışıyor · 2/3").
function durumMetni(k) {
  const ad = t(`masaustu.isciler.durum.${DURUMLAR.includes(k.durum) ? k.durum : 'bosta'}`);
  return (k.durum === 'calisiyor' || k.durum === 'dolu') && k.oturumlar.length ? `${ad} · ${k.oturumlar.length}/${k.enCok || EN_COK_OTURUM}` : ad;
}

export function kartHtml(k, simdi = Date.now()) {
  const kipler = ['genel', 'otomatik', 'sakin', 'tam'];
  const kipMenu = !k.yonetici ? `<label class="is-kip-menu"><span>${esc(t('masaustu.isciler.kip.etiket'))}</span><select data-hesap-kip="${esc(k.id)}" aria-label="${esc(t('masaustu.isciler.kip.hesap', { hesap: hesapAdi(k.ad) }))}">${kipler.map(kip => `<option value="${kip}"${k.vitesKip === kip ? ' selected' : ''}>${esc(t(`masaustu.isciler.kip.${kip}`))}</option>`).join('')}</select></label>` : '';
  const havuzIscisi = k.havuzIscisi !== undefined ? Boolean(k.havuzIscisi) : (!k.yonetici && HAVUZ_ISCILER.includes(k.id));
  const havuzKapali = Boolean(k.havuzKapali);
  const havuzAnahtar = (havuzIscisi || havuzKapali)
    ? `<button type="button" class="is-havuz-anahtar${havuzKapali ? ' kapali' : ' acik'}" role="switch" aria-checked="${havuzKapali ? 'false' : 'true'}" data-isci-havuz="${esc(k.id)}" data-havuz-acik="${havuzKapali ? 'false' : 'true'}"><i class="is-havuz-iz" aria-hidden="true"></i><span>${esc(t(havuzKapali ? 'masaustu.isciler.havuz.anahtar_kapali' : 'masaustu.isciler.havuz.anahtar_acik'))}</span></button>`
    : '';
  const havuzKapaliUyari = havuzKapali
    ? `<p class="is-havuz-kapali-uyari" data-havuz-kapali-uyari="${esc(k.id)}">${esc(t('masaustu.isciler.havuz.kapali_uyari'))}</p>`
    : '';
  const pips = `<span class="is-pips" role="img" aria-label="${esc(t('masaustu.isciler.oturum_sayaci', { n: k.oturumlar.length, en: k.enCok }))}">${Array.from({ length: k.enCok }, (_, i) => `<i class="${i < k.oturumlar.length ? 'dolu' : ''}"></i>`).join('')}</span>`;
  const govde = k.durum === 'cevrimdisi'
    ? `<p class="is-bos">${k.gorulme ? esc(t('masaustu.isciler.son_gorulme', { zaman: once(k.gorulme, simdi) })) : esc(t('masaustu.isciler.durum.cevrimdisi'))}</p>`
    : k.oturumlar.length ? `<ul class="is-oturumlar">${k.oturumlar.map(oturumHtml).join('')}</ul>` : `<p class="is-bos">${esc(t('masaustu.isciler.oturum_yok'))}</p>`;
  const vites = vitesHtml(k.vites);
  const ocBilgi = opencodeBilgiHtml(k);
  const ocKredi = opencodeKrediHtml(k);
  const krediUyari = k.tur === 'opencode' && Boolean(k.kredi?.uyari);
  const havuzSayac = isciHavuzHtml(k);
  const bugunToken = isciBugunTokenHtml(k);
  const kotaHtml = k.tur === 'opencode' && k.kota.bes?.durum === 'okunamadi'
    ? cubukHtml(k.kota.uzun, simdi)
    : `${cubukHtml(k.kota.bes, simdi)}${cubukHtml(k.kota.uzun, simdi)}`;
  const makineMetni = k.makineMetni !== undefined
    ? k.makineMetni
    : Array.isArray(k.acikMakineler) ? k.acikMakineler.join(' · ') : '';
  const yuvalarAttr = Array.isArray(k.yuvalar) && k.yuvalar.length ? k.yuvalar.join(' ') : k.id;
  return `<article class="is-kart d-${k.durum}${k.yonetici ? ' yonetici' : ''}${havuzKapali ? ' havuz-kapali soluk' : ''}${krediUyari ? ' kredi-uyari' : ''}" data-yuva="${esc(k.id)}" data-yuvalar="${esc(yuvalarAttr)}">
    <header class="is-bas"><span class="is-nokta" aria-hidden="true"></span>
      <div class="is-ad"><b>${esc(hesapAdi(k.ad))}</b>${makineMetni ? `<span class="is-yuva is-makineler" data-acik-makineler>${esc(makineMetni)}</span>` : ''}${k.yonetici ? `<span class="is-etiket">${esc(t('masaustu.isciler.yonetici_etiket'))}</span>` : ''}</div>
      ${havuzAnahtar}${kipMenu}${k.durum === 'cevrimdisi' ? '' : pips}<span class="is-durum">${esc(durumMetni(k))}</span></header>
    ${vites ? `<div class="is-vites-satir">${vites}</div>` : ''}
    ${ocBilgi}
    ${ocKredi}
    ${havuzKapaliUyari}
    ${havuzSayac}
    ${bugunToken}
    ${govde}
    <div class="is-kota">${kotaHtml}</div>
  </article>`;
}

// Çizimden sonra: dolgu genişlikleri (data-y) ve "olması gereken" çizgisinin soldan yeri (data-sol), yüzde olarak.
export function konumlariVer(kok) {
  const sinir = v => Math.max(0, Math.min(100, Number(v) || 0));
  kok.querySelectorAll('[data-y]').forEach(i => { i.style.width = `${sinir(i.dataset.y)}%`; });
  kok.querySelectorAll('[data-sol]').forEach(i => { i.style.left = `${sinir(i.dataset.sol)}%`; });
}
