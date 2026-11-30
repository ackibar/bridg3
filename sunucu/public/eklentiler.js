// Mac'teki VS Code eklentileri: Önbellek Bekçisi (önbellek geri sayımı, bekçi ayarları, sıkıştırma)
// ve Claude Ekip (yönetici/işçi ekipleri). Veriyi Mac servisi gönderir (durum.eklenti).

import { api, esc, once, proje, rozet, toast, imzaliApi } from './depo.js';
import { simge, geriDugmesi } from './simge.js';
import { sureKisa } from './hesap.js';
import { kotaKalan, kotaRenk } from './kota.js';
import { t } from './dil/dil.js';

const eklentiVerisi = u => u.durum?.eklenti || [];

// Oturumun önbellek durumu: kalan dakika ve bağlam boyutu (yalnız Mac'te açık oturumlar).
export function onbellekBilgisi(u, id) {
  for (const e of eklentiVerisi(u)) {
    const o = e.onbellek?.[id];
    if (o) return { cihaz: e.cihaz, baglam: o.baglam, kalan: Math.round(((e.ttl || 60) * 60000 - (Date.now() - o.son)) / 60000) };
  }
  return null;
}

export function onbellekCipi(b) {
  if (!b) return '';
  const k = `${Math.round(b.baglam / 1000)}k`;
  const sinif = b.kalan <= 0 ? 'soguk' : b.kalan <= 10 ? 'yakin' : '';
  return `<span class="onbellek ${sinif}" title="${esc(t('eklenti.onbellek.cip_aciklama'))}">${t('eklenti.onbellek.cip', { durum: b.kalan <= 0 ? t('eklenti.onbellek.soguk') : t('zaman.dk', { n: b.kalan }), k })}</span>`;
}

export async function sikistir(cihaz, oturum) {
  if (!confirm(t('eklenti.sikistir_sor'))) return;
  try { await imzaliApi('/t/eklenti', { islem: 'sikistir', cihaz, oturum }, { tur: 'eklenti', cihaz, islem: { islem: 'sikistir', oturum } }); toast(t('eklenti.sikistir_iletildi')); } catch (e) { toast(e.message); }
}

// Oturum adı: sunucudaki başlık, yoksa Claude'un verdiği sekme adı.
function oturumAdi(u, e, id) {
  const o = (u.durum?.oturumlar || []).find(x => x.id === id);
  const c = e.canli?.find(x => x.id === id);
  return { ad: o ? `${proje(o.cwd)} · ${o.baslik || c?.ad || id.slice(0, 8)}` : c ? `${proje(c.cwd)} · ${c.ad || id.slice(0, 8)}` : id.slice(0, 8), durum: o?.durum || (c ? c.durum : 'kapandi') };
}

// Hesapların kullanım limitleri (5 saatlik ve haftalık). Mac servisi Claude Code'un son çektiği
// değeri gönderir; sıfırlanma anı geçmişse pencere yenilenmiş sayılır.
// Sitenin CSP'si HTML'deki style="" niteliklerini engeller: çubuk genişlikleri çizimden sonra JS ile verilir.
export function cubuklariDoldur(kok) {
  kok.querySelectorAll('.cubuk i[data-y]').forEach(i => { i.style.width = `${i.dataset.y}%`; });
}

export function kullanimOzeti(u, benim) {
  const simdi = Date.now();
  const sure = sureKisa;
  const satir = (ad, w) => {
    if (!w) return `<div class="limit"><span>${ad}</span><span class="ipucu">${t('eklenti.kullanim.bilgi_yok')}</span></div>`;
    const yenilendi = w.sifirlanma && w.sifirlanma <= simdi;
    const y = yenilendi ? 0 : Math.round(Number(w.yuzde)) || 0;
    const kalan = kotaKalan(y);
    const sinif = kotaRenk(kalan);
    return `<div class="limit"><span>${ad}</span>
      <span class="cubuk ${sinif}"><i data-y="${kalan}"></i></span>
      <b class="${sinif}">${yenilendi ? t('eklenti.kullanim.sifirlandi') : t('masaustu.kullanim.kalan', { n: kalan })}</b>
      <small>${yenilendi ? t('eklenti.kullanim.sifirlandi_aciklama', { sure: sure(simdi - w.sifirlanma) }) : w.sifirlanma ? t('hesap.kota.sifirlanir_kisa', { sure: sure(w.sifirlanma - simdi) }) : ''}</small></div>`;
  };
  const kartlar = eklentiVerisi(u).filter(e => benim(e.cihaz) && e.kullanim).map(e => `
    <div class="kart kullanim"><div class="bas"><span>${esc(e.cihaz)}</span><span class="alt">${e.kullanim.zaman ? esc(t('hesap.kota.olculdu', { zaman: once(e.kullanim.zaman, simdi) })) : t('eklenti.kullanim.olcum_yok')}</span></div>
      ${e.kullanim.dolu?.sifirlanma > simdi ? `<div class="limit"><span>${t('hesap.kota.oturum_siniri')}</span><b>${t('hesap.kota.dolu')}</b><small>${t('hesap.kota.acilir', { sure: sure(e.kullanim.dolu.sifirlanma - simdi) })}</small></div>` : ''}
      ${satir(t('hesap.kota.bes_saatlik'), e.kullanim.bes)}${satir(t('hesap.kota.haftalik'), e.kullanim.yedi)}</div>`);
  return kartlar.length ? `<h2>${t('hesap.kota.baslik')}</h2>${kartlar.join('')}` : '';
}

// Ana ekrandaki ekip özeti.
export function ekiplerOzeti(u, benim) {
  const satirlar = eklentiVerisi(u).filter(e => benim(e.cihaz) && e.ekipler?.length).flatMap(e => e.ekipler.map(ekip => {
    const kisi = [ekip.yonetici && { id: ekip.yonetici, rol: t('eklenti.ekip.yonetici'), yildiz: true }, ...ekip.uyeler.map(x => ({ id: x.id, rol: x.rol }))].filter(Boolean);
    return `<div class="kart ekip"><div class="bas"><span>${simge('ekip', 16)}${esc(ekip.ad)}</span><span class="alt">${esc(e.cihaz)} · ${t('eklenti.ekip.kisi', { n: kisi.length })}</span></div>
      ${kisi.map(k => { const o = oturumAdi(u, e, k.id); return `<div class="uye tik" data-oturum="${esc(k.id)}"><span>${k.yildiz ? `${simge('yildiz', 14)}<b>${t('eklenti.ekip.yonetici')}</b> · ` : '• '}${k.rol && !k.yildiz ? `<b>${esc(k.rol)}</b> · ` : ''}${esc(o.ad)}</span>${rozet(o.durum)}</div>`; }).join('') || `<p class="ipucu">${t('eklenti.ekip.bos')}</p>`}
    </div>`;
  }));
  return satirlar.length ? `<h2>${t('eklenti.ekip.ozet_baslik')}</h2>${satirlar.join('')}` : '';
}

// Bekçi ayarı → sözlük anahtarı (eklenti.bekci.<ad> ve <ad>_aciklama).
const BEKCI = [['yazmaBekcisi', 'yazma'], ['gorselBekcisi', 'gorsel'], ['sessizBekcisi', 'sessiz'], ['durakSikistir', 'durak'], ['limitUyari', 'limit']];

// Yönetim ekranı (#eklentiler).
export function eklentilerEkrani(kok, u) {
  function ciz() {
    const veri = eklentiVerisi(u);
    kok.innerHTML = `
      <div class="ust">${geriDugmesi()}<h1>${t('eklenti.baslik')}</h1></div>
      <fieldset class="duz">${veri.length ? veri.map(e => cihazBolumu(u, e)).join('') : `<p class="bos">${t('eklenti.veri_yok')}</p>`}</fieldset>`;
    kok.querySelector('.geri').onclick = () => u.git('#ayarlar');
    bagla();
  }

  async function islem(govde, mesaj) {
    const { cihaz, ...islemAlanlari } = govde;
    try { await imzaliApi('/t/eklenti', govde, { tur: 'eklenti', cihaz, islem: islemAlanlari }); toast(mesaj || t('eklenti.iletildi')); } catch (e) { toast(e.message); }
  }

  function bagla() {
    kok.querySelectorAll('[data-bekci]').forEach(c => c.onchange = () => {
      const [cihaz, anahtar] = c.dataset.bekci.split('|');
      islem({ islem: 'bekci', cihaz, anahtar, deger: c.type === 'checkbox' ? c.checked : Number(c.value) }, t('ortak.kaydedildi'));
    });
    kok.querySelectorAll('[data-sikistir]').forEach(b => b.onclick = () => { const [c, o] = b.dataset.sikistir.split('|'); sikistir(c, o); });
    kok.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => u.git(`#o/${encodeURIComponent(b.dataset.ac)}`));
    kok.querySelectorAll('[data-yeni-ekip]').forEach(b => b.onclick = () => {
      const ad = prompt(t('eklenti.ekip.ad_sor'));
      if (ad) islem({ islem: 'ekip', alt: 'yeni', cihaz: b.dataset.yeniEkip, ad });
    });
    kok.querySelectorAll('[data-ekip-islem]').forEach(b => b.onclick = () => {
      const [cihaz, ekip, alt, oturum] = b.dataset.ekipIslem.split('|');
      const g = { islem: 'ekip', cihaz, ekip, alt, oturum: oturum || undefined };
      if (alt === 'ad' && !(g.ad = prompt(t('eklenti.ekip.yeni_ad_sor')))) return;
      if (alt === 'rol' && (g.rol = prompt(t('eklenti.ekip.rol_sor'), b.dataset.rol || '')) === null) return;
      if (alt === 'sil' && !confirm(t('eklenti.ekip.kaldir_sor'))) return;
      islem(g);
    });
    kok.querySelectorAll('[data-ekle]').forEach(s => s.onchange = () => {
      if (!s.value) return;
      const [cihaz, ekip, alt] = s.dataset.ekle.split('|');
      const rol = alt === 'ekle' ? prompt(t('eklenti.ekip.rol_ekle_sor')) : '';
      if (rol === null) { s.value = ''; return; }
      islem({ islem: 'ekip', alt, cihaz, ekip, oturum: s.value, rol: rol || undefined });
    });
  }

  // Canlı güncellemede yalnız veri değiştiyse ve kullanıcı bir seçim yapmıyorsa yeniden çizilir.
  let imza = '';
  function tazele() {
    const yeni = JSON.stringify(eklentiVerisi(u).map(e => ({ ...e, guncel: 0 })));
    if (yeni === imza || /SELECT|INPUT/.test(document.activeElement?.tagName || '')) return;
    imza = yeni;
    ciz();
  }
  tazele();
  return { durumGeldi: tazele };
}

function cihazBolumu(u, e) {
  const c = esc(e.cihaz);
  const canli = (e.canli || []).map(x => ({ ...x, o: onbellekBilgisi(u, x.id) }));
  // Ekibe eklenebilecek oturumlar: Mac'te açık olanlar ve bu cihazın açık oturumları.
  const adaylar = [...new Set([...canli.map(x => x.id), ...(u.durum?.oturumlar || []).filter(o => o.cihaz === e.cihaz && o.durum !== 'kapandi').map(o => o.id)])];
  const secenekler = adaylar.map(id => `<option value="${esc(id)}">${esc(oturumAdi(u, e, id).ad)}</option>`).join('');
  return `<h2>${c}</h2>
    <h3>${t('eklenti.onbellek.baslik')}</h3>
    <p class="ipucu">${t('eklenti.onbellek.ipucu')}</p>
    ${canli.length ? canli.map(x => `<div class="kart"><div class="bas"><span>${esc(oturumAdi(u, e, x.id).ad)}</span>${onbellekCipi(x.o)}</div>
      <div class="satir bosluk"><button class="dugme kucuk" data-ac="${esc(x.id)}">${t('ortak.ac')}</button>
      <button class="dugme kucuk" data-sikistir="${c}|${esc(x.id)}">${t('eklenti.sikistir')}</button></div></div>`).join('') : `<p class="ipucu">${t('eklenti.onbellek.oturum_yok')}</p>`}
    ${e.bekci ? `<h3>${t('eklenti.bekci.baslik')}</h3>
      ${BEKCI.map(([k, a]) => `<label class="secim anahtarli"><input type="checkbox" data-bekci="${c}|${k}" ${e.bekci[k] ? 'checked' : ''}><span><b>${t(`eklenti.bekci.${a}`)}</b><small>${t(`eklenti.bekci.${a}_aciklama`)}</small></span></label>`).join('')}
      <label>${t('eklenti.bekci.durak_esigi')}</label>
      <select data-bekci="${c}|durakBaglam">${[150000, 200000, 250000, 300000, 400000].map(n => `<option value="${n}" ${e.bekci.durakBaglam === n ? 'selected' : ''}>${n / 1000}k</option>`).join('')}</select>` : ''}
    ${e.ekipler ? `<h3>${t('eklenti.ekip.baslik')}</h3>
      ${e.ekipler.map(ekip => {
        const k = `${c}|${esc(ekip.id)}`;
        const uye = (id, rol, yonetici) => `<div class="uye"><span>${yonetici ? `${simge('yildiz', 14)}<b>${t('eklenti.ekip.yonetici')}</b> · ` : '• '}${rol ? `<b>${esc(rol)}</b> · ` : ''}${esc(oturumAdi(u, e, id).ad)}</span>
          <span class="satir">${yonetici ? '' : `<button class="dugme simge" data-ekip-islem="${k}|yonetici|${esc(id)}" title="${esc(t('eklenti.ekip.yonetici_yap'))}" aria-label="${esc(t('eklenti.ekip.yonetici_yap'))}">${simge('yildiz', 18)}</button><button class="dugme simge" data-ekip-islem="${k}|rol|${esc(id)}" data-rol="${esc(rol || '')}" title="${esc(t('eklenti.ekip.gorev'))}" aria-label="${esc(t('eklenti.ekip.gorev_degistir'))}">${simge('kalem', 18)}</button>`}
          <button class="dugme simge" data-ekip-islem="${k}|cikar|${esc(id)}" title="${esc(t('eklenti.ekip.cikar'))}" aria-label="${esc(t('eklenti.ekip.cikar'))}">${simge('kapat', 18)}</button></span></div>`;
        return `<div class="kart ekip"><div class="bas"><span>${esc(ekip.ad)}</span><span class="satir">
            <button class="dugme simge" data-ekip-islem="${k}|ad" title="${esc(t('eklenti.ekip.yeniden_adlandir'))}" aria-label="${esc(t('eklenti.ekip.yeniden_adlandir'))}">${simge('kalem', 18)}</button>
            <button class="dugme simge tehlike" data-ekip-islem="${k}|sil" title="${esc(t('eklenti.ekip.kaldir'))}" aria-label="${esc(t('eklenti.ekip.kaldir'))}">${simge('sil', 18)}</button></span></div>
          ${ekip.yonetici ? uye(ekip.yonetici, null, true) : `<p class="ipucu">${t('eklenti.ekip.yonetici_yok')}</p>`}
          ${ekip.uyeler.map(x => uye(x.id, x.rol)).join('')}
          ${secenekler ? `<div class="satir bosluk">
            <select data-ekle="${k}|ekle"><option value="">${t('eklenti.ekip.isci_ekle')}</option>${secenekler}</select>
            <select data-ekle="${k}|yonetici"><option value="">${t('eklenti.ekip.yonetici_sec')}</option>${secenekler}</select></div>` : ''}
        </div>`;
      }).join('') || `<p class="ipucu">${t('eklenti.ekip.yok')}</p>`}
      <div class="satir bosluk"><button class="dugme kucuk" data-yeni-ekip="${c}">${t('eklenti.ekip.yeni')}</button></div>` : ''}`;
}
