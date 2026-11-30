// Geçmiş oturumlar, ayarlar (telefona yönlendirme, bildirim tercihleri, güvenlik), canlı bağlantı
// (WebSocket) ve tam ekran.

import { kilitVarMi, kilitKur, kilitKaldir, kilitDestekli, kilitDogrula } from './kilit.js';
import { api, UYGULAMA, esc, proje, once, toast, tokenAl, baglantiAl, sablonlariAl, sablonlariYaz, idbOku, idbYaz, imzaAnahtari, guvenlikKodu } from './depo.js';
import { simge, geriDugmesi } from './simge.js';
import { hesapRengi, hesapAdi } from './hesap.js';
import { saatOnayAcikMi, saatOnayAyarla } from './saat-onay.js';
import { t } from './dil/dil.js';

// --- Canlı bağlantı: sunucudaki her değişiklikte haber gelir, uygulama hemen yeniler ---
// haberVer(o): çözülmüş haber ({ tur, yol, kaynak?, id?, ... }; sunucu/src/yayin.js). Kopunca en geç 4 sn'de yeniden bağlanır.

export function canliBaglan(haberVer, durumDegisti) {
  let ws, nabiz, bekleme = 1000, kapali = false;
  function ac() {
    const token = tokenAl();
    if (!token || kapali) return;
    try {
      // Uygulamada kapı anahtarı alt protokol olarak gider (tarayıcı WebSocket'e başlık ekleyemez).
      const b = baglantiAl();
      ws = new WebSocket(`${(b?.taban || location.origin).replace(/^http/, 'ws')}/canli`, ['kopru', token, ...(b?.kapiId ? [`kapi.${b.kapiId}.${b.kapi}`] : [])]);
    } catch { return setTimeout(ac, bekleme); }
    ws.onopen = () => {
      bekleme = 1000;
      durumDegisti(true);
      nabiz = setInterval(() => { try { ws.send('ping'); } catch {} }, 25000);
    };
    ws.onmessage = e => {
      if (e.data === 'pong') return;
      let o = {};
      try { o = JSON.parse(e.data) || {}; } catch {}
      haberVer(o);
    };
    ws.onclose = () => {
      clearInterval(nabiz);
      durumDegisti(false);
      if (!kapali) setTimeout(ac, bekleme = Math.min(bekleme * 2, 4000));
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  // Telefon uyuyup uyanınca bağlantı ölü kalabilir: görünür olunca tazelenir.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState > 1)) { bekleme = 1000; ac(); }
  });
  ac();
  return { kapat() { kapali = true; try { ws?.close(); } catch {} } };
}

// --- Tam ekran ---

export function tamEkranDugmesi() {
  if (!document.fullscreenEnabled) return '';
  return `<button class="satir-dugme" type="button" id="tamEkran">${simge(document.fullscreenElement ? 'kucult' : 'tamEkran')}<span><b>${t('ayarlar.tam_ekran.baslik')}</b><small>${t('ayarlar.tam_ekran.aciklama')}</small></span></button>`;
}

export function tamEkranBagla(kok) {
  kok.querySelector('#tamEkran')?.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (e) { toast(t('ayarlar.tam_ekran.hata', { mesaj: e.message })); }
  });
}

// --- Geçmiş ---

export function gecmisEkrani(kok, u) {
  let liste = [], arama = '', yukleniyor = false, bitti = false, zamanlayici;
  kok.innerHTML = `
    <div class="ust">${geriDugmesi()}<h1>${t('gecmis.baslik')}</h1></div>
    <input type="search" id="ara" placeholder="${esc(t('gecmis.ara_yer'))}" autocomplete="off">
    <div id="liste"></div>
    <div class="satir bosluk"><button class="dugme kucuk" id="dahaFazla" hidden>${t('gecmis.daha')}</button></div>`;
  kok.querySelector('.geri').onclick = () => u.git('#sohbet');
  const kutu = kok.querySelector('#liste'), daha = kok.querySelector('#dahaFazla');

  // Eşleşen kelime parçada vurgulanır.
  const vurgula = m => {
    const s = esc(String(m).replace(/\*\*|__|`|^#+\s*/gm, '').replace(/\s+/g, ' '));
    if (!arama) return s;
    const a = esc(arama).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return s.replace(new RegExp(a, 'gi'), x => `<mark>${x}</mark>`);
  };
  function ciz() {
    kutu.innerHTML = liste.length ? liste.map(o => `
      <div class="kart tik" data-oturum="${esc(o.id)}">
        <div class="bas"><span>${esc(proje(o.cwd))}${o.baslik ? ' · ' + esc(o.baslik) : ''}</span><span class="alt">${esc(once(o.guncel))}</span></div>
        <div class="alt">${esc(o.cihaz)}</div>
        ${o.eslesme ? `<div class="ozet">…${vurgula(o.eslesme)}…</div>` : o.son_mesaj ? `<div class="ozet">${vurgula(o.son_mesaj)}</div>` : ''}
      </div>`).join('') : `<p class="bos">${yukleniyor ? t('ortak.yukleniyor') : t('gecmis.bos')}</p>`;
    kutu.querySelectorAll('[data-oturum]').forEach(k => k.onclick = () => u.git(`#o/${encodeURIComponent(k.dataset.oturum)}`));
    daha.hidden = bitti || !liste.length;
  }

  async function yukle(ekle) {
    yukleniyor = true;
    if (!ekle) ciz();
    try {
      const once = ekle && liste.length ? liste.at(-1).guncel : '';
      const yeni = await api('GET', `/t/gecmis?q=${encodeURIComponent(arama)}&once=${once}`);
      liste = ekle ? liste.concat(yeni) : yeni;
      bitti = yeni.length < 40;
    } catch (e) { toast(e.message); }
    yukleniyor = false;
    ciz();
  }

  kok.querySelector('#ara').oninput = e => {
    clearTimeout(zamanlayici);
    zamanlayici = setTimeout(() => { arama = e.target.value.trim(); yukle(false); }, 300);
  };
  daha.onclick = () => yukle(true);
  yukle(false);
  return {};
}

// --- Telefona yönlendirme ("Dışarıdayım" kipi) ---

// Etkin durum: "Otomatik"te Mac 2 dakikadır dokunulmamışsa dışarıda sayılır (servis bildirir).
const BOSTA_ESIK = 120;
export const uzaktaMi = d => d.uzaktaKip === '1' || (d.uzaktaKip === 'oto' && d.cihazlar.some(c => c.cevrimici && (c.bosta || 0) >= BOSTA_ESIK));

function uzaktaAciklama(d) {
  if (d.uzaktaKip === '1') return t('ayarlar.uzakta.hep_aciklama');
  if (d.uzaktaKip === '0') return t('ayarlar.uzakta.hic_aciklama');
  const mac = d.cihazlar.filter(c => c.cevrimici).sort((a, b) => (a.bosta || 0) - (b.bosta || 0))[0];
  if (!mac) return t('ayarlar.uzakta.oto_cevrimdisi');
  const dk = Math.floor((mac.bosta || 0) / 60);
  return (mac.bosta || 0) >= BOSTA_ESIK ? t('ayarlar.uzakta.oto_bosta', { dk }) : t('ayarlar.uzakta.oto_basinda');
}

function uzaktaHtml(d) {
  if (!d) return `<p class="bos">${t('ortak.yukleniyor')}</p>`;
  const kapali = d.acil;
  return `<div class="uzakta ${uzaktaMi(d) ? 'acik' : ''}">
      <p>${esc(uzaktaAciklama(d))}</p>
      <div class="kip" role="radiogroup" aria-label="${esc(t('ayarlar.uzakta.baslik'))}">
        ${[['oto', t('ayarlar.uzakta.oto')], ['1', t('ayarlar.uzakta.hep')], ['0', t('ayarlar.uzakta.hic')]].map(([k, ad]) => `<button type="button" role="radio" aria-checked="${d.uzaktaKip === k}" data-kip="${k}" ${kapali ? 'disabled' : ''}>${ad}</button>`).join('')}
      </div>
    </div>`;
}

// --- Bildirim tercihleri ---

// Tür ve açıklaması olup olmadığı; metinler sözlükte (ayarlar.bildirim.<tür>.ad / .aciklama).
const BILDIRIMLER = [['izin', 1], ['yanit', 1], ['bitti', 1], ['yazi', 1], ['hata', 1], ['basladi', 0], ['kapandi', 0],
  ['komut', 1], ['onbellek', 1], ['bekci', 1], ['erisim', 1], ['gorev', 1], ['limit', 1], ['ozet', 1], ['istasyon', 1], ['yayin', 1]];

// Bildirim seviyesi (sunucu/src/bildirim-kural.js): Yalnız önemli (varsayılan) / Hepsi / Kapalı (yalnız güvenlik). Sunucuya
// (gereksizi hiç göndermesin) ve telefona (IndexedDB: service worker sesi buna göre verir) yazılır.
const SEVIYELER = ['onemli', 'hepsi', 'kapali'];
const seviyeAl = s => (SEVIYELER.includes(s) ? s : 'onemli');
const seviyeHtml = s => `<div class="kip" role="radiogroup" aria-label="${esc(t('ayarlar.bildirim.seviye.baslik'))}">
      ${SEVIYELER.map(k => `<button type="button" role="radio" aria-checked="${seviyeAl(s) === k}" data-seviye="${k}">${t(`ayarlar.bildirim.seviye.${k}`)}</button>`).join('')}
    </div>
    <p class="ipucu" id="seviyeIpucu">${t(`ayarlar.bildirim.seviye.${seviyeAl(s)}_ipucu`)}</p>`;

// Hesaplar (ad, açık olduğu makineler) ve makineler (üzerindeki hesaplar); yöneticide dokununca ad değişir, öbürlerinde
// salt okunur (adlar ortak ayardır).
// Bildirimler hangi cihazdan gelsin: Mac / Windows / İkisi (varsayılan). Sunucu telefon başına saklar ve süzer
// (sunucu/src/bildirim-kural.js cihazaGider); acil durdurma ve arıza bildirimleri seçimden bağımsız gider.
export const CIHAZ_SECIMLERI = ['mac', 'win', 'ikisi'];
const cihazAl = s => (CIHAZ_SECIMLERI.includes(s) ? s : 'ikisi');
const cihazHtml = s => `<div class="kip" role="radiogroup" aria-label="${esc(t('ayarlar.bildirim.cihaz.baslik'))}">
      ${CIHAZ_SECIMLERI.map(k => `<button type="button" role="radio" aria-checked="${cihazAl(s) === k}" data-cihaz-sec="${k}">${t(`ayarlar.bildirim.cihaz.${k}`)}</button>`).join('')}
    </div>
    <p class="ipucu">${t('ayarlar.bildirim.cihaz.ipucu')}</p>`;

function hesapMakineHtml(d, yonetici = true) {
  const hesaplar = (d?.hesaplar || []).filter(h => h.tur !== 'bilinmiyor');
  const makineler = new Map();
  for (const c of d?.cihazlar || []) {
    const m = c.makine || c.ad, h = hesaplar.find(x => x.id === d.yuvalar?.[c.ad]);
    const g = makineler.get(m) || { hesaplar: [], acik: false };
    if (h && !g.hesaplar.includes(hesapAdi(h.ad))) g.hesaplar.push(hesapAdi(h.ad));
    g.acik ||= c.cevrimici;
    makineler.set(m, g);
  }
  const kalem = yonetici ? `<span class="kalem-d" aria-hidden="true">${simge('kalem', 18)}</span>` : '';
  const satir = (veri, ic) => (yonetici ? `<button class="satir-dugme" type="button" ${veri}>${ic}${kalem}</button>` : `<div class="satir-dugme salt">${ic}</div>`);
  return `<div class="kart-baslik">${t('ayarlar.hesap.hesaplar')}</div>
    <div class="liste-kutu">${hesaplar.map(h => satir(`data-hesap-ad="${esc(h.id)}" data-eski="${esc(h.ad)}" aria-label="${esc(t('ayarlar.hesap.ad_degistir', { ad: hesapAdi(h.ad) }))}"`, `<span class="nokta renk-${hesapRengi(d, h.id)}"></span>
      <span><b>${esc(hesapAdi(h.ad))}</b><small>${h.acik.length ? esc(t('hesap.acik', { liste: h.acik.join(', ') })) : t('hesap.hic_acik_degil')}${h.tur === 'gemini' ? ' · Gemini CLI' : h.tur === 'codex' ? ' · Codex CLI' : ''}</small></span>`)).join('') || `<p class="ipucu">${t('ayarlar.hesap.bilgi_yok')}</p>`}</div>
    <div class="kart-baslik">${t('ayarlar.hesap.makineler')}</div>
    <div class="liste-kutu">${[...makineler].map(([m, g]) => satir(`data-makine-ad="${esc(m)}" data-eski="${esc(m)}" aria-label="${esc(t('ayarlar.hesap.ad_degistir', { ad: m }))}"`, `${simge('ekran')}
      <span><b>${esc(m)}</b><small>${esc(g.hesaplar.join(', ') || t('ayarlar.hesap.hesap_yok'))} · ${g.acik ? t('ayarlar.hesap.cevrimici') : t('ayarlar.hesap.cevrimdisi')}</small></span>`)).join('')}</div>`;
}

const secim = (id, ad, aciklama, ek = '') => `<label class="secim anahtarli"><input type="checkbox" ${id}${ek}><span><b>${ad}</b>${aciklama ? `<small>${aciklama}</small>` : ''}</span></label>`;

// Dil / Language: Otomatik (telefonun dili) / Türkçe / English. Seçim kalıcıdır, sunucuya da bildirilir (uygulama.js dilSec).
function dilHtml(u) {
  const tc = u.dil?.tercih || 'oto';
  return `<div class="kip" role="radiogroup" aria-label="${esc(t('dil.baslik'))}">
      ${['oto', 'tr', 'en'].map(k => `<button type="button" role="radio" aria-checked="${tc === k}" data-dil="${k}"${k === 'oto' ? '' : ` lang="${k}"`}>${t(`dil.${k}`)}</button>`).join('')}
    </div>
    <p class="ipucu">${t('dil.oto_ipucu')}</p>`;
}

export function ayarlarEkrani(kok, u, bildirimAc) {
  const tercih = { ...(u.ben?.bildirim || {}) };
  const izin = 'Notification' in window ? Notification.permission : 'yok';
  kok.innerHTML = `
    <div class="ust"><h1>${t('ayarlar.baslik')}</h1></div>
    <h2>${t('ayarlar.uzakta.baslik')}</h2>
    <p class="ipucu">${t('ayarlar.uzakta.ipucu')}</p>
    <div id="uzaktaKutu">${uzaktaHtml(u.durum)}</div>
    <h2>${t('ayarlar.bildirim.baslik')}</h2>
    ${(UYGULAMA ? !u.bildirimAcik : izin !== 'granted') ? `<div class="serit sari satir"><span>${t('ayarlar.bildirim.izin_yok')}</span><button class="dugme kucuk" id="bildirimAc">${t('ayarlar.bildirim.ac')}</button></div>` : ''}
    ${seviyeHtml(tercih.seviye)}
    ${cihazHtml(tercih.cihaz)}
    <div class="liste-kutu${seviyeAl(tercih.seviye) === 'kapali' ? ' soluk' : ''}" id="turListesi">
    ${BILDIRIMLER.map(([k, aciklamali]) => secim(`data-tur="${k}"`, t(`ayarlar.bildirim.${k}.ad`), aciklamali ? t(`ayarlar.bildirim.${k}.aciklama`) : '', tercih[k] !== false ? ' checked' : '')).join('')}
    </div>
    <div class="satir bosluk"><button class="dugme kucuk" id="test">${t('ayarlar.bildirim.test')}</button><button class="dugme kucuk" id="ozetGonder">${t('ayarlar.bildirim.ozet_gonder')}</button></div>
    <h2>${t('ayarlar.gorev.baslik')}</h2>
    <div class="liste-kutu">
    ${secim('id="otomatik"', t('ayarlar.gorev.otomatik'), t('ayarlar.gorev.otomatik_aciklama'), (u.durum?.otomatik !== false ? ' checked' : ''))}
    </div>
    <h2>${t('ayarlar.hesap.baslik')}</h2>
    <p class="ipucu">${t('ayarlar.hesap.ipucu')}</p>
    <div id="hesapMakine">${hesapMakineHtml(u.durum)}</div>
    <h2>${t('ayarlar.sablon.baslik')}</h2>
    <p class="ipucu">${t('ayarlar.sablon.ipucu')}</p>
    <div id="sablonlar" class="liste-kutu"></div>
    <div class="satir ekle-satir"><input id="yeniSablon" placeholder="${esc(t('ayarlar.sablon.yeni'))}" maxlength="200"><button class="dugme" id="sablonEkle">${t('ortak.ekle')}</button></div>
    <h2>${t('dil.baslik')}</h2>
    <div id="dilKutu">${dilHtml(u)}</div>
    <h2>${t('ayarlar.telefon.baslik')}</h2>
    <div class="liste-kutu">
      <div class="bilgi-satir"><span>${t('ayarlar.telefon.ad')}</span><b>${esc(u.ben?.ad || '')}</b></div>
      <div class="bilgi-satir"><span>${t('ayarlar.telefon.guvenlik_kodu')}</span><b id="guvenlikKodu" class="mono">…</b></div>
    </div>
    <p class="ipucu">${t('ayarlar.telefon.imza_ipucu')}</p>
    <div class="liste-kutu">
    ${secim('id="saatOnay"', t('ayarlar.telefon.saat_onay'), t('ayarlar.telefon.saat_onay_aciklama'), ' checked')}
    ${secim('id="gizliBildirim"', t('ayarlar.telefon.gizli'), t('ayarlar.telefon.gizli_aciklama'))}
    ${secim('id="kilit"', t('ayarlar.telefon.kilit'), t('ayarlar.telefon.kilit_aciklama'))}
    </div>
    <h2>${t('ayarlar.diger.baslik')}</h2>
    <div class="liste-kutu">
      <button class="satir-dugme" type="button" id="eklentiler">${simge('ekip')}<span><b>${t('ayarlar.diger.eklentiler')}</b><small>${t('ayarlar.diger.eklentiler_aciklama')}</small></span>${simge('ileri', 18)}</button>
      ${tamEkranDugmesi()}
      <button class="satir-dugme" type="button" id="acilGit">${simge('kalkan')}<span><b>${t('ayarlar.diger.acil')}</b><small>${t('ayarlar.diger.acil_aciklama')}</small></span>${simge('ileri', 18)}</button>
      <button class="satir-dugme tehlike" type="button" id="cikis">${simge('kapat')}<span><b>${t('ayarlar.diger.cikis')}</b><small>${t('ayarlar.diger.cikis_aciklama')}</small></span></button>
    </div>`;
  kok.querySelector('#bildirimAc')?.addEventListener('click', bildirimAc);
  const hesapBagla = () => kok.querySelectorAll('[data-hesap-ad], [data-makine-ad]').forEach(b => b.onclick = async () => {
    const hesap = b.dataset.hesapAd, eski = b.dataset.makineAd ?? b.dataset.eski;
    const ad = prompt(t(hesap ? 'ayarlar.hesap.yeni_ad' : 'ayarlar.hesap.makine_yeni_ad'), b.dataset.eski)?.trim();
    if (!ad || ad === b.dataset.eski) return;
    try {
      await api('POST', hesap ? `/t/hesap/${encodeURIComponent(hesap)}/ad` : '/t/makine/ad', hesap ? { ad } : { eski, ad });
      toast(t('ayarlar.hesap.ad_degisti')); u.yenile();
    } catch (e) { toast(e.message); }
  });
  hesapBagla();
  kok.querySelector('#eklentiler').onclick = () => u.git('#eklentiler');
  kok.querySelector('#acilGit').onclick = () => u.git('#acil');
  tamEkranBagla(kok);
  // Dil seçimi: uygulama.js kalıcı yazar, sunucuya bildirir ve ekranı yeniden çizer.
  kok.querySelectorAll('[data-dil]').forEach(b => b.onclick = async () => {
    if (b.getAttribute('aria-checked') === 'true') return;
    try { await u.dilSec(b.dataset.dil); } catch (e) { toast(e.message); }
  });

  // Telefona yönlendirme canlı güncellenir (Mac'in boşta süresi değiştikçe açıklama da değişir).
  const uzaktaBagla = () => kok.querySelectorAll('[data-kip]').forEach(b => b.onclick = async () => {
    try { await api('POST', '/t/uzakta', { kip: b.dataset.kip }); } catch (x) { toast(x.message); }
    u.yenile();
  });
  uzaktaBagla();
  let uzaktaImza = '';
  const uzaktaTazele = () => {
    const html = uzaktaHtml(u.durum);
    if (html === uzaktaImza) return;
    uzaktaImza = html;
    kok.querySelector('#uzaktaKutu').innerHTML = html;
    uzaktaBagla();
  };

  const otomatik = kok.querySelector('#otomatik');
  otomatik.onchange = async () => {
    try { await api('POST', '/t/otomatik', { acik: otomatik.checked }); if (u.durum) u.durum.otomatik = otomatik.checked; toast(t(otomatik.checked ? 'ayarlar.gorev.onaysiz' : 'ayarlar.gorev.onayli')); }
    catch (e) { otomatik.checked = !otomatik.checked; toast(e.message); }
  };
  // Canlı: hesaplar, makineler (ad, çevrimiçi) ve onaysız görev ayarı değişince ilgili kutu
  // yeniden çizilir; yalnız içeriği değişen kutuya dokunulur (odak ve kaydırma korunur).
  const kutuTazele = (sec, html, onceki, bagla) => {
    if (html === onceki) return onceki;
    kok.querySelector(sec).innerHTML = html;
    bagla();
    return html;
  };
  let hesapImza = hesapMakineHtml(u.durum);
  const durumGeldi = () => {
    uzaktaTazele();
    hesapImza = kutuTazele('#hesapMakine', hesapMakineHtml(u.durum), hesapImza, hesapBagla);
    if (u.durum && document.activeElement !== otomatik) otomatik.checked = u.durum.otomatik !== false;
  };
  kok.querySelectorAll('[data-tur]').forEach(c => c.onchange = async () => {
    tercih[c.dataset.tur] = c.checked;
    try {
      await api('POST', '/t/bildirim', { tercih });
      if (u.ben) u.ben.bildirim = { ...tercih };
    } catch (e) { toast(e.message); c.checked = !c.checked; }
  });
  if (tercih.seviye) idbYaz('bildirimSeviye', seviyeAl(tercih.seviye)).catch(() => {}); // başka kurulumda seçildiyse
  kok.querySelectorAll('[data-seviye]').forEach(b => b.onclick = async () => {
    const onceki = tercih.seviye, yeni = b.dataset.seviye;
    if (seviyeAl(onceki) === yeni) return;
    tercih.seviye = yeni;
    try {
      await api('POST', '/t/bildirim', { tercih });
      await idbYaz('bildirimSeviye', yeni);
      if (u.ben) u.ben.bildirim = { ...tercih };
      kok.querySelectorAll('[data-seviye]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
      kok.querySelector('#seviyeIpucu').textContent = t(`ayarlar.bildirim.seviye.${yeni}_ipucu`);
      kok.querySelector('#turListesi').classList.toggle('soluk', yeni === 'kapali'); // Kapalı'da tür seçimi işlemez
    } catch (e) { tercih.seviye = onceki; toast(e.message); }
  });
  kok.querySelectorAll('[data-cihaz-sec]').forEach(b => b.onclick = async () => {
    const onceki = tercih.cihaz, yeni = b.dataset.cihazSec;
    if (cihazAl(onceki) === yeni) return;
    tercih.cihaz = yeni;
    try {
      await api('POST', '/t/bildirim', { tercih });
      if (u.ben) u.ben.bildirim = { ...tercih };
      kok.querySelectorAll('[data-cihaz-sec]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
    } catch (e) { tercih.cihaz = onceki; toast(e.message); }
  });
  // Hazır mesajlar: sırala (yukarı ok en üste alır), sil, ekle.
  let sablonlar = [];
  const sablonCiz = () => {
    kok.querySelector('#sablonlar').innerHTML = sablonlar.map((s, i) => `<div class="sablon-satir"><span>${esc(s)}${i === 0 ? ` <em class="etiket">${t('ayarlar.sablon.bildirimde')}</em>` : ''}</span>
      <span class="satir">${i ? `<button class="dugme simge" data-ust="${i}" aria-label="${esc(t('ayarlar.sablon.uste_al'))}" title="${esc(t('ayarlar.sablon.uste_al'))}">${simge('yukari', 18)}</button>` : ''}<button class="dugme simge" data-sil="${i}" aria-label="${esc(t('ortak.sil'))}" title="${esc(t('ortak.sil'))}">${simge('kapat', 18)}</button></span></div>`).join('')
      || `<p class="bos">${t('ayarlar.sablon.yok')}</p>`;
    kok.querySelectorAll('[data-ust]').forEach(b => b.onclick = () => { const [s] = sablonlar.splice(Number(b.dataset.ust), 1); sablonlar.unshift(s); kaydet(); });
    kok.querySelectorAll('[data-sil]').forEach(b => b.onclick = () => { sablonlar.splice(Number(b.dataset.sil), 1); kaydet(); });
  };
  const kaydet = async () => { await sablonlariYaz(sablonlar); sablonlar = await sablonlariAl(); sablonCiz(); };
  sablonlariAl().then(l => { sablonlar = l; sablonCiz(); });
  kok.querySelector('#sablonEkle').onclick = () => {
    const g = kok.querySelector('#yeniSablon'), s = g.value.trim();
    if (!s) return;
    sablonlar.push(s); g.value = ''; kaydet();
  };
  kok.querySelector('#ozetGonder').onclick = async () => {
    try { await api('POST', '/t/ozet'); toast(t('ayarlar.bildirim.ozet_gonderildi')); } catch (e) { toast(e.message); }
  };
  imzaAnahtari().then(guvenlikKodu).then(k => { kok.querySelector('#guvenlikKodu').textContent = k; }).catch(() => {});
  const saatOnayKutu = kok.querySelector('#saatOnay');
  saatOnayAcikMi().then(v => { saatOnayKutu.checked = v; });
  saatOnayKutu.onchange = async () => {
    try {
      await saatOnayAyarla(saatOnayKutu.checked, u);
      toast(t(saatOnayKutu.checked ? 'ayarlar.telefon.saat_onay_acik' : 'ayarlar.telefon.saat_onay_kapali'));
    } catch { saatOnayKutu.checked = !saatOnayKutu.checked; }
  };
  const gizliKutu = kok.querySelector('#gizliBildirim');
  idbOku('gizliBildirim').then(v => { gizliKutu.checked = !!v; });
  gizliKutu.onchange = async () => {
    try {
      if (!gizliKutu.checked && await kilitVarMi()) await kilitDogrula();
      await idbYaz('gizliBildirim', gizliKutu.checked); toast(t(gizliKutu.checked ? 'ayarlar.telefon.gizli_acik' : 'ayarlar.telefon.gizli_kapali'));
    } catch { gizliKutu.checked = !gizliKutu.checked; }
  };
  const kilitKutu = kok.querySelector('#kilit');
  if (!kilitDestekli()) { kilitKutu.disabled = true; kilitKutu.closest('label').querySelector('small').textContent = t('ayarlar.telefon.kilit_desteksiz'); }
  kilitVarMi().then(v => { kilitKutu.checked = v; });
  kilitKutu.onchange = async () => {
    try {
      if (kilitKutu.checked) { await kilitKur(); toast(t('ayarlar.telefon.kilit_acildi')); } else { await kilitDogrula(); await kilitKaldir(); toast(t('ayarlar.telefon.kilit_kapandi')); }
    } catch (e) { kilitKutu.checked = !kilitKutu.checked; toast(t('ayarlar.telefon.kurulamadi', { mesaj: e.message })); }
  };
  kok.querySelector('#test').onclick = async () => {
    try { await api('POST', '/t/test'); toast(t('ortak.gonderildi')); } catch (e) { toast(e.message); }
  };
  kok.querySelector('#cikis').onclick = async () => {
    if (!confirm(t('ayarlar.diger.cikis_sor'))) return;
    try { await api('POST', '/t/cikis'); } catch {}
    u.cikis();
  };
  return { durumGeldi };
}
