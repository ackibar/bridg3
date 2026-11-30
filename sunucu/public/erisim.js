// Uzak erişim (RustDesk): Uzak erişim ekranında ev sahibi Mac'in satırı (durum, Aç/Kapat), ana
// ekranda laptoptan gelen bekleyen istekler için kırmızı şerit, açıkken tek dokunuşla "Kapat" ve onay ekranı
// (#erisim/<istek>, tasarim/Telefon-Onay). Açmak her seferinde parmak izi ister (telefonun kilidi açık olsa
// bile) ve imzalı "erisim" niyetiyle olur; kapatmak tek dokunuştur (imzalı, parmak izi yok). Süre: Ben
// kapatana kadar (varsayılan), 1, 4 ya da 12 saat. SSH ve SMB Tailscale üzerinden hep açıktır, köprü kapatmaz.
// Mac imzayı kendisi doğrular (yerel/erisim.js, yerel/servis.js).

import { api, esc, toast, imzaliApi } from './depo.js';
import { parmakIziIste } from './kilit.js';
import { simge, geriDugmesi } from './simge.js';
import { t, saat as saatBicimi } from './dil/dil.js';

const HIZMETLER = ['rustdesk'];
const HIZMET_AD = { ssh: 'SSH', rustdesk: 'RustDesk' };
const NE = ['ekran', 'dosya'];
const neAdi = ne => (NE.includes(ne) ? t(`erisim.ne.${ne}`) : ne);
// Onay ekranının başlığı: "<kim>, <hedef> ekranına bağlanmak istiyor".
const istekBasligi = (kim, ne, hedef) => t(`erisim.istek_baslik.${ne === 'ekran' ? ne : 'diger'}`, { kim, hedef });
const SURELER = [null, 1, 4, 12]; // saat; null: Ben kapatana kadar
const SURE_AD = (sa, kucuk) => (sa === null ? t(kucuk ? 'erisim.sure.kapatana_kucuk' : 'erisim.sure.kapatana') : t('erisim.sure.saat', { n: sa }));
const secili = new Map(); // cihaz ya da istek → seçilen süre (saat | null); yenilemede kaybolmasın
const seciliSure = anahtar => (secili.has(anahtar) ? secili.get(anahtar) : null);
const PLATFORM_AD = { win32: 'Windows', darwin: 'Mac', linux: 'Linux' };

const sureMetni = dk => (dk < 60 ? t('zaman.dk', { n: dk }) : `${t('zaman.sa', { n: Math.floor(dk / 60) })}${dk % 60 ? ` ${t('zaman.dk', { n: dk % 60 })}` : ''}`);
const kalan = (bitis, simdi) => (bitis === null ? t('erisim.kalan.sen_kapatana') : t('erisim.kalan.sure', { sure: sureMetni(Math.max(1, Math.round((bitis - simdi) / 60000))) }));
const saat = z => saatBicimi(z, { hour: '2-digit', minute: '2-digit' });
// İsteyen cihazın fiziksel makinesi (PC1 = Win, Win-2, Win-GM); yoksa cihaz adı.
const makinesi = (d, ad) => (d.makineler || []).find(m => m.cihazlar.includes(ad));
const kimAdi = (d, ad) => makinesi(d, ad)?.ad || ad;
const kimTam = (d, ad) => {
  const m = makinesi(d, ad), p = PLATFORM_AD[m?.platform || d.cihazlar.find(c => c.ad === ad)?.platform];
  return `${m?.ad || ad}${p ? ` (${p})` : ''}`;
};

function sureSecimi(anahtar) {
  const s = seciliSure(anahtar);
  return `<div class="secenekler sure-secimi" role="radiogroup" aria-label="${esc(t('erisim.sure.etiket'))}">${SURELER.map(sa =>
    `<button type="button" class="cip ${s === sa ? 'secili' : ''}" role="radio" aria-checked="${s === sa}" data-erisim-sure="${sa ?? ''}" data-anahtar="${esc(anahtar)}">${SURE_AD(sa)}</button>`).join('')}</div>`;
}

// Ana ekrandaki "Uzak erişim" kutusunun kısa durumu.
export function erisimOzeti(d) {
  const bekleyen = (d.erisimIstekleri || []).filter(r => r.durum === 'bekliyor').length;
  const yoneten = d.cihazlar.filter(c => c.erisim);
  const acik = yoneten.find(c => c.erisim.acik);
  if (bekleyen) return { acik: true, metin: t('erisim.ozet.bekliyor', { n: bekleyen }) };
  if (acik) return { acik: true, metin: t('erisim.ozet.acik', { kalan: kalan(acik.erisim.bitis, d.simdi) }) };
  return { acik: false, metin: t(yoneten.length ? 'erisim.ozet.kapali' : 'erisim.ozet.kurulu_degil') };
}

// Bekleyen istekler: ana ekranın üstünde, bekleyen telefon onayı gibi kırmızı şerit.
export function erisimSeritleri(d) {
  return (d.erisimIstekleri || []).filter(r => r.durum === 'bekliyor').map(r => `<div class="serit kirmizi">
    <b>${esc(t('erisim.serit.istek', { kim: kimAdi(d, r.kimden), hedef: r.hedef, ne: neAdi(r.ne) }))}</b> ${esc(t('erisim.serit.duser', { sure: sureMetni(Math.max(1, Math.round((r.bitis - d.simdi) / 60000))) }))}
    <div class="satir bosluk"><button class="dugme kucuk" data-erisim-red="${esc(r.id)}">${t('ortak.reddet')}</button><button class="dugme kucuk ana" data-erisim-git="${esc(r.id)}">${t('erisim.serit.onaya_git')}</button></div></div>`).join('');
}

// Açıkken ana ekranda tek dokunuşla kapatma şeridi.
export function erisimAcikSeridi(d) {
  return (d.cihazlar || []).filter(c => c.erisim?.acik).map(c => `<div class="serit mavi satir">
    <span><b>${esc(t('erisim.serit.acik', { cihaz: c.ad, hizmetler: c.erisim.hangileri.map(h => HIZMET_AD[h] || h).join(', ') }))}</b> · ${esc(kalan(c.erisim.bitis, d.simdi))}</span>
    <button class="dugme kucuk tehlike" data-erisim-kapat="${esc(c.ad)}">${t('erisim.kapat')}</button></div>`).join('');
}

// SSH ve dosya paylaşımı köprünün yönetiminde değil: Tailscale üzerinden hep açık (yalnız anahtarla).

// Açıkken "Mac ekranına bağlan": telefondaki RustDesk'i Tailscale IP'siyle doğrudan açar (rustdesk:// bağlantısı).
const TAILSCALE_IP = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;
const baglanLinki = c => (TAILSCALE_IP.test(c.tailscale || '')
  ? `<a class="dugme ana" href="rustdesk://connection/new/${c.tailscale}">${simge('ekran', 18)}${t('erisim.ekrana_baglan')}</a>` : '');

// Erişimi yöneten her cihaz (bugün yalnız Mac) için bir satır.
export function erisimSatirlari(d, benim = () => true) {
  return d.cihazlar.filter(c => c.erisim && benim(c.ad)).map(c => {
    const e = c.erisim, bekleyen = e.bekleyen_kapat || [];
    const kapatDugmesi = `<button class="dugme tehlike" data-erisim-kapat="${esc(c.ad)}">${t(e.acik ? 'erisim.kapat' : 'erisim.yeniden_kapat')}</button>`;
    return `<div class="kart"><div class="bas"><span>${esc(c.ad)}</span>
      <span class="rozet ${e.acik ? 'calisiyor' : bekleyen.length ? 'hata' : ''}">${t(e.acik ? 'erisim.rozet.acik' : bekleyen.length ? 'erisim.rozet.kapatilamadi' : 'erisim.rozet.kapali')}</span></div>
      <div class="alt">${e.acik ? `${esc(e.hangileri.map(h => HIZMET_AD[h] || h).join(', '))} · ${esc(kalan(e.bitis, d.simdi))}` : t('erisim.hepsi_kapali')}</div>
      ${bekleyen.length ? `<div class="alt uyari-metin">${simge('uyari', 14)} ${esc(t('erisim.kapatilamadi', { liste: bekleyen.map(h => HIZMET_AD[h] || h).join(', ') }))}</div>` : ''}
      <div class="alt">${e.ssh_kilitli ? `${simge('kilit', 14)} ${esc(t('erisim.tam_kilit'))}` : esc(t('erisim.ssh_hep_acik'))}</div>
      ${e.acik
        ? `<div class="satir bosluk genis-satir">${kapatDugmesi}${baglanLinki(c)}</div>`
        : `<p class="etiket-baslik">${t('erisim.sure.etiket')}</p>${sureSecimi(c.ad)}<div class="satir bosluk genis-satir">${bekleyen.length ? kapatDugmesi : ''}<button class="dugme ana" data-erisim-ac="${esc(c.ad)}" ${d.acil ? 'disabled' : ''}>${simge('parmak', 18)}${t('erisim.parmakla_ac')}</button></div>`}
    </div>`;
  }).join('');
}

const gonder = (cihaz, alanlar) => imzaliApi('/t/erisim', { cihaz, ...alanlar }, { tur: 'erisim', cihaz, ...alanlar });
// Açmak: önce parmak izi (her seferinde), sonra imzalı istek. sa null: süresiz.
async function ac(cihaz, sa, ek = {}) {
  await parmakIziIste(t('erisim.parmak_neden', { cihaz }));
  await gonder(cihaz, { ac: true, sure_dk: sa === null ? null : sa * 60, ...ek });
}
const hataMetni = e => (e?.name === 'NotAllowedError' ? t('ortak.parmak_izi_iptal') : e?.message || String(e));

function sureBagla(kok) {
  kok.querySelectorAll('[data-erisim-sure]').forEach(b => b.onclick = () => {
    secili.set(b.dataset.anahtar, b.dataset.erisimSure === '' ? null : Number(b.dataset.erisimSure));
    kok.querySelectorAll(`[data-erisim-sure][data-anahtar="${CSS.escape(b.dataset.anahtar)}"]`).forEach(x => {
      const evet = x === b;
      x.classList.toggle('secili', evet);
      x.setAttribute('aria-checked', String(evet));
    });
  });
}

export function erisimBagla(kok, u) {
  sureBagla(kok);
  kok.querySelectorAll('[data-erisim-ac]').forEach(b => b.onclick = async () => {
    const cihaz = b.dataset.erisimAc, sa = seciliSure(cihaz);
    b.disabled = true;
    try { await ac(cihaz, sa, { hangileri: HIZMETLER }); toast(t('erisim.aciliyor', { cihaz, sure: SURE_AD(sa, true) })); }
    catch (e) { toast(hataMetni(e)); b.disabled = false; }
    u.yenile();
  });
  // Kapatmak tek dokunuş: parmak izi ve onay sorulmaz.
  kok.querySelectorAll('[data-erisim-kapat]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await gonder(b.dataset.erisimKapat, { ac: false }); toast(t('erisim.kapatiliyor')); }
    catch (e) { toast(e.message); b.disabled = false; }
    u.yenile();
  });
  kok.querySelectorAll('[data-erisim-red]').forEach(b => b.onclick = async () => {
    try { await api('POST', `/t/erisim/${encodeURIComponent(b.dataset.erisimRed)}/red`); toast(t('ortak.reddedildi')); } catch (e) { toast(e.message); }
    u.yenile();
  });
  kok.querySelectorAll('[data-erisim-git]').forEach(b => b.onclick = () => u.git(`#erisim/${encodeURIComponent(b.dataset.erisimGit)}`));
}

// Bildirime dokununca açılan onay ekranı (tasarim/Telefon-Onay). Düğmeler ekranın altına sabit.
export function erisimEkrani(kok, u, id) {
  let mesgul = false;
  const DURUM = ['onaylandi', 'reddedildi', 'dustu'];
  function ciz() {
    if (mesgul) return;
    const d = u.durum;
    const r = d?.erisimIstekleri?.find(x => x.id === id);
    const hizmet = r && (HIZMET_AD[r.hizmet] || r.hizmet);
    const govde = !d ? `<p class="bos">${t('ortak.yukleniyor')}</p>`
      : !r ? `<p class="bos">${t('erisim.onay.bulunamadi')}</p>`
      : r.durum !== 'bekliyor' ? `<p class="bos">${esc(DURUM.includes(r.durum) ? t(`erisim.onay.${r.durum}`) : r.durum)}</p>`
      : `<div class="buyuk-simge mavi-ton">${simge('ekran', 30)}</div>
        <h1 class="buyuk-baslik">${esc(istekBasligi(kimAdi(d, r.kimden), r.ne, r.hedef))}</h1>
        <p class="alt-yazi">${esc(t('erisim.onay.aciklama', { hizmet, hedef: r.hedef, kim: kimAdi(d, r.kimden) }))}</p>
        <div class="bilgi-tablo">
          <div><span>${t('erisim.onay.cihaz')}</span>${esc(kimTam(d, r.kimden))}</div>
          <div><span>${t('erisim.onay.baglanti')}</span>${esc(hizmet)} · Tailscale</div>
          <div><span>${t('erisim.onay.istek')}</span>${esc(t('erisim.onay.istek_zaman', { saat: saat(r.olusma), sure: sureMetni(Math.max(1, Math.round((r.bitis - d.simdi) / 60000))) }))}</div>
        </div>
        <h2>${t('erisim.sure.etiket')}</h2>${sureSecimi(id)}
        <p class="ipucu">${t('erisim.onay.ipucu')}</p>
        <div class="alt-sabit"><button class="dugme ana buyuk" id="onayla" type="button">${simge('parmak', 22)}${t('erisim.parmakla_ac')}</button>
          <button class="dugme buyuk ikinci" id="reddet" type="button">${t('ortak.reddet')}</button></div>`;
    kok.innerHTML = `<div class="ust">${geriDugmesi(t('erisim.onay.geri'))}</div>${govde}`;
    kok.querySelector('.geri').onclick = () => u.git('');
    sureBagla(kok);
    kok.querySelector('#reddet')?.addEventListener('click', async () => {
      try { await api('POST', `/t/erisim/${encodeURIComponent(id)}/red`); toast(t('ortak.reddedildi')); u.git(''); } catch (e) { toast(e.message); }
    });
    kok.querySelector('#onayla')?.addEventListener('click', async e => {
      mesgul = true; e.currentTarget.disabled = true;
      const sa = seciliSure(id);
      try {
        await ac(r.hedef, sa, { hangileri: [r.hizmet], istek: id });
        toast(t('erisim.onay.onaylandi_sure', { sure: SURE_AD(sa, true) }));
        mesgul = false; u.git('');
      } catch (x) { mesgul = false; toast(hataMetni(x)); ciz(); }
    });
  }
  ciz();
  return { yenile: async () => ciz() };
}
