// Ayarlar > Roller: iki katman. Ust: rol (yonetici, isci yuvalari, guc, gerekenler, izinler/yasaklar, once ucretsiz, bildirim).
// Alt: rolu kim doldurur (saglayici, model, hesap, cihaz; sirali). roller.json yoksa gomulu duzen yalniz okunur gosterilir,
// "Hazir duzenden basla" ile taslak acilir. Kaydet once dogrular (ana/roller-ayar.js), hata satirina yazilir.
// Degisiklik yeniden baslatinca gecerli olur; bu ekran hicbir seyi yeniden baslatmaz.

import { esc, simge, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import * as M from './roller-mantik.js';

const SABLON_ANAHTAR = { 'tek-claude': 'tek_claude', 'claude-ucretsiz': 'claude_ucretsiz' };
const UCRETSIZ_MODEL = { opencode: ['ucretsiz-zincir'], openrouter: ['ucretsiz-zincir'] };

export async function rollerAyari(kok, u) {
  let d;
  try { d = await u.kopru.rollerDurum(); } catch (e) { kok.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
  const s = {
    taslak: M.tabanPaketleriniKoru(M.kopya(d.ayar)),
    saltOkunur: d.saltOkunur, degisti: false, acik: new Set(), hatalar: M.hatalariDagit(d.hatalar), dosyaHatasi: d.kaynak !== 'kullanici' && d.hatalar.length > 0,
    yeniden: d.yenidenGerekli,
  };
  const degis = fn => { if (fn() !== false) { s.degisti = true; ciz(); } };

  const secim = (ad, secenekler, secili, veri) => `<span class="secim" role="radiogroup" aria-label="${esc(ad)}">${secenekler.map(([v, metin]) =>
    `<button type="button" role="radio" aria-checked="${v === secili}" ${veri}="${esc(v)}">${esc(metin)}</button>`).join('')}</span>`;
  const acKapa = (ad, acik, veri) => secim(ad, [['1', t('masaustu.ayarlar.acik')], ['0', t('masaustu.ayarlar.kapali')]], acik ? '1' : '0', veri);
  const kademeAdi = k => t(`masaustu.roller.kademe_${k}`);
  const satirHata = id => (s.hatalar.rol[id] || []).map(m => `<p class="hata-satir">${esc(m)}</p>`).join('');

  function dolduranHtml(r) {
    const l = M.dolduranlar(s.taslak, r.id);
    const ro = s.saltOkunur;
    const satirlar = l.map((b, i) => `<li class="rol-dolduran" data-b="${esc(b.id)}">
      <span class="rol-sira">${i + 1}</span>
      <span class="rol-dolduran-ad"><b>${esc([b.saglayici, b.model].filter(Boolean).join(' '))}</b><small>${esc([b.hesap_etiketi, b.cihaz === 'bu' ? t('masaustu.roller.cihaz_bu') : b.cihaz].filter(Boolean).join(' · '))}</small></span>
      ${M.ucretliMi(b, d.ucretliSaglayicilar) ? `<span class="etiket">${esc(t('masaustu.roller.hep_ucretli'))}</span>` : ''}
      ${ro ? '' : `<span class="satir rol-dugmeler">
        <button class="dugme kucuk simge-d" type="button" data-tasi="-1" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('masaustu.roller.yukari'))}" title="${esc(t('masaustu.roller.yukari'))}">${simge('yukari', 16)}</button>
        <button class="dugme kucuk simge-d" type="button" data-tasi="1" ${i === l.length - 1 ? 'disabled' : ''} aria-label="${esc(t('masaustu.roller.asagi'))}" title="${esc(t('masaustu.roller.asagi'))}">${simge('asagi', 16)}</button>
        <button class="dugme kucuk simge-d" type="button" data-cikar aria-label="${esc(t('masaustu.roller.cikar'))}" title="${esc(t('masaustu.roller.cikar'))}">${simge('sil', 16)}</button></span>`}
    </li>`).join('');
    const ekleForm = ro ? '' : `<div class="rol-ekle-form satir" data-ekle-form>
      <select class="girdi" data-alan="saglayici" aria-label="${esc(t('masaustu.roller.saglayici'))}">${d.saglayicilar.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select>
      <input class="girdi" data-alan="model" list="rolModel-${esc(r.id)}" placeholder="${esc(t('masaustu.roller.model'))}" aria-label="${esc(t('masaustu.roller.model'))}">
      <datalist id="rolModel-${esc(r.id)}">${d.claudeModelleri.map(m => `<option value="${esc(m)}">`).join('')}</datalist>
      <input class="girdi" data-alan="hesap_etiketi" list="rolHesap" placeholder="${esc(t('masaustu.roller.hesap'))}" aria-label="${esc(t('masaustu.roller.hesap'))}">
      <input class="girdi" data-alan="cihaz" placeholder="${esc(t('masaustu.roller.cihaz_bu'))}" aria-label="${esc(t('masaustu.roller.cihaz'))}">
      <button class="dugme kucuk" type="button" data-dolduran-ekle>${simge('arti', 16)}${esc(t('masaustu.roller.ekle'))}</button></div>`;
    return `<ol class="rol-dolduranlar">${satirlar || `<li class="ipucu">${esc(t('masaustu.roller.bos_rol'))}</li>`}</ol>${ekleForm}`;
  }

  function yasakHtml(r) {
    const ro = s.saltOkunur;
    const kilitli = ['silme', 'guvenlik'].map(p => `<li class="rol-yasak kilitli" title="${esc(d.taban[p].join(', '))}">${simge('kilit', 14)}<span>${esc(t(`masaustu.roller.yasak_${p}`, { sayi: d.taban[p].length }))}</span></li>`).join('');
    const ek = (r.yasaklar || []).map(y => `<li class="rol-yasak" data-yasak="${esc(y)}"><span class="mono">${esc(y)}</span>${ro ? '' : `<button class="dugme kucuk simge-d" type="button" data-yasak-sil aria-label="${esc(t('masaustu.roller.cikar'))}">${simge('kapat', 14)}</button>`}</li>`).join('');
    const ekle = ro ? '' : `<span class="satir"><input class="girdi mono" data-yasak-yeni placeholder="${esc(t('masaustu.roller.yasak_ekle_yer'))}" aria-label="${esc(t('masaustu.roller.yasak_ekle_yer'))}"><button class="dugme kucuk" type="button" data-yasak-ekle>${esc(t('masaustu.roller.ekle'))}</button></span>`;
    return `<ul class="rol-yasaklar">${kilitli}${ek}</ul>${ekle}`;
  }

  function duzenleyiciHtml(r) {
    const ro = s.saltOkunur ? 'disabled' : '';
    const kd = r.kademe || { varsayilan: 'normal', izinli: ['normal'] };
    const gerekenAdlari = Object.keys(d.gerekenler);
    return `<div class="rol-duzen">
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.ad'))}</span><input class="girdi" data-rol-ad value="${esc(r.ad)}" ${ro} aria-label="${esc(t('masaustu.roller.ad'))}"></div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.ne_yapar'))}</span><input class="girdi rol-uzun" data-rol-aciklama value="${esc(r.aciklama || '')}" ${ro} aria-label="${esc(t('masaustu.roller.ne_yapar'))}"></div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.guc'))}<small>${esc(t('masaustu.roller.guc_alt'))}</small></span><span class="rol-guc">
        ${secim(t('masaustu.roller.guc'), M.KADEMELER.map(k => [k, kademeAdi(k)]), kd.varsayilan, 'data-kademe')}
        <span class="rol-cipler"><small>${esc(t('masaustu.roller.guc_gerekirse'))}</small>${M.KADEMELER.filter(k => k !== kd.varsayilan).map(k => `<button type="button" class="rol-cip" aria-pressed="${kd.izinli.includes(k)}" data-izinli="${k}" ${ro}>${esc(kademeAdi(k))}</button>`).join('')}</span></span></div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.gerekenler'))}<small>${esc(t('masaustu.roller.gerekenler_alt'))}</small></span><span class="rol-cipler">${gerekenAdlari.map(g =>
        `<button type="button" class="rol-cip" aria-pressed="${(r.gerekenler || []).includes(g)}" data-gereken="${esc(g)}" ${ro}>${esc(d.gerekenler[g])}</button>`).join('')}</span></div>
      <div class="rol-blok"><h4>${esc(t('masaustu.roller.kim_yapar'))}</h4><p class="ipucu">${esc(t('masaustu.roller.kim_yapar_alt'))}</p>${dolduranHtml(r)}</div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.izin_yazma'))}</span>${acKapa(t('masaustu.roller.izin_yazma'), r.izinler?.yazma !== false, 'data-izin-yazma')}</div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.izin_ag'))}</span>${acKapa(t('masaustu.roller.izin_ag'), r.izinler?.ag !== false, 'data-izin-ag')}</div>
      <div class="rol-blok"><h4>${esc(t('masaustu.roller.yasaklar'))}</h4><p class="ipucu">${esc(t('masaustu.roller.yasaklar_alt'))}</p>${yasakHtml(r)}</div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.ucretsiz_once'))}<small>${esc(t('masaustu.roller.ucretsiz_once_alt'))}</small></span>${acKapa(t('masaustu.roller.ucretsiz_once'), !!r.maliyet?.ucretsiz_once, 'data-ucretsiz')}</div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.bildirim'))}<small>${esc(t('masaustu.roller.bildirim_alt'))}</small></span>${secim(t('masaustu.roller.bildirim'), [['onemli', t('masaustu.roller.bildirim_onemli')], ['kapali', t('masaustu.roller.bildirim_kapali')]], r.bildirim?.seviye === 'kapali' ? 'kapali' : 'onemli', 'data-bildirim')}</div>
      ${!s.saltOkunur && r.tur === 'isci' ? `<div class="ayar-satir"><span></span><button class="dugme kucuk" type="button" data-rol-sil>${simge('sil', 16)}${esc(t('masaustu.roller.rol_sil'))}</button></div>` : ''}
    </div>`;
  }

  function rolHtml(r) {
    const acik = s.acik.has(r.id);
    const ozet = M.rolOzeti(s.taslak, r.id);
    return `<li class="rol-kart${acik ? ' acik' : ''}${s.hatalar.rol[r.id] ? ' hatali' : ''}" data-rol="${esc(r.id)}">
      <button class="rol-bas" type="button" aria-expanded="${acik}" data-ac>
        <span class="rol-bas-ad"><b>${esc(r.ad)}</b><small>${esc(ozet.length ? ozet.join(', ') : t('masaustu.roller.bos_rol'))}</small></span>
        <span class="etiket">${esc(t(r.tur === 'yonetici' ? 'masaustu.roller.yonetici' : 'masaustu.roller.isci'))}</span>
        ${simge(acik ? 'yukari' : 'asagi', 16)}
      </button>${satirHata(r.id)}${acik ? duzenleyiciHtml(r) : ''}</li>`;
  }

  function modellerHtml() {
    const km = (s.taslak.kademe_modelleri && s.taslak.kademe_modelleri.claude) || d.kademeModelleri;
    const ro = s.saltOkunur ? 'disabled' : '';
    return `<div class="rol-blok"><h4>${esc(t('masaustu.roller.modeller'))}</h4><p class="ipucu">${esc(t('masaustu.roller.modeller_alt'))}</p>
      ${M.KADEMELER.map(k => `<div class="ayar-satir"><span>${esc(kademeAdi(k))}</span><input class="girdi" list="rolClaudeModel" data-kademe-model="${k}" value="${esc(km[k] || '')}" ${ro} aria-label="${esc(kademeAdi(k))}"></div>`).join('')}
      <datalist id="rolClaudeModel">${d.claudeModelleri.map(m => `<option value="${esc(m)}">`).join('')}</datalist></div>`;
  }

  function ciz() {
    const hesaplar = [...new Set(M.baglantilar(s.taslak).map(b => b.hesap_etiketi).filter(Boolean))];
    const durumMetni = s.saltOkunur ? [t('masaustu.roller.duzen_simdiki'), t('masaustu.roller.duzen_simdiki_alt')]
      : [t('masaustu.roller.duzen_kendi'), s.degisti ? t('masaustu.roller.duzen_taslak') : t('masaustu.roller.duzen_kendi_alt')];
    kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.roller.ipucu'))}</p>
      ${s.dosyaHatasi ? `<p class="hata-satir">${simge('uyari', 14)} ${esc(t('masaustu.roller.dosya_hatali'))}</p>` : ''}
      <div class="ayar-satir"><span>${esc(durumMetni[0])}<small>${esc(durumMetni[1])}</small></span></div>
      <div class="ayar-satir"><span>${esc(t('masaustu.roller.hazir'))}<small>${esc(t('masaustu.roller.hazir_alt'))}</small></span>
        <span class="satir">${d.sablonlar.map(ad => `<button class="dugme kucuk" type="button" data-sablon="${esc(ad)}" title="${esc(t(`masaustu.roller.sablon_${SABLON_ANAHTAR[ad]}_alt`))}">${esc(t(`masaustu.roller.sablon_${SABLON_ANAHTAR[ad]}`))}</button>`).join('')}</span></div>
      ${s.hatalar.genel.map(m => `<p class="hata-satir">${esc(m)}</p>`).join('')}
      <ul class="rol-liste">${(s.taslak.roller || []).map(rolHtml).join('')}</ul>
      <datalist id="rolHesap">${hesaplar.map(h => `<option value="${esc(h)}">`).join('')}</datalist>
      ${s.saltOkunur ? '' : `<div class="satir rol-yeni"><input class="girdi" id="rolYeniAd" placeholder="${esc(t('masaustu.roller.rol_ekle_yer'))}" aria-label="${esc(t('masaustu.roller.rol_ekle_yer'))}"><button class="dugme kucuk" type="button" id="rolEkle">${simge('arti', 16)}${esc(t('masaustu.roller.rol_ekle'))}</button></div>`}
      ${modellerHtml()}
      ${s.saltOkunur ? '' : `<div class="satir rol-kaydet"><button class="dugme ana" type="button" id="rollerKaydet">${esc(t('ortak.kaydet'))}</button>
        ${d.dosyaVar ? `<button class="dugme kucuk metin-d" type="button" id="rollerKaldir" title="${esc(t('masaustu.roller.kaldir_alt'))}">${esc(t('masaustu.roller.kaldir'))}</button>` : ''}</div>`}
      ${s.yeniden || s.degisti ? `<p class="ipucu">${esc(t('masaustu.roller.yeniden'))}</p>` : ''}`;
    bagla();
  }

  function bagla() {
    kok.querySelectorAll('[data-sablon]').forEach(b => b.onclick = async () => {
      try {
        s.taslak = M.tabanPaketleriniKoru(await u.kopru.rollerSablon(b.dataset.sablon));
        s.saltOkunur = false; s.degisti = true; s.acik.clear(); s.hatalar = M.hatalariDagit([]); ciz();
      } catch (e) { hataBildir(e); }
    });
    kok.querySelectorAll('.rol-kart').forEach(li => {
      const id = li.dataset.rol;
      const q = sec => li.querySelector(sec);
      const qa = sec => li.querySelectorAll(sec);
      q('[data-ac]').onclick = () => { if (s.acik.has(id)) s.acik.delete(id); else s.acik.add(id); ciz(); };
      if (s.saltOkunur) return;
      const r = M.rolBul(s.taslak, id);
      q('[data-rol-ad]')?.addEventListener('change', e => degis(() => { const v = e.target.value.trim(); if (!v) return false; r.ad = v; }));
      q('[data-rol-aciklama]')?.addEventListener('change', e => degis(() => { r.aciklama = e.target.value.trim(); }));
      qa('[data-kademe]').forEach(b => b.onclick = () => degis(() => M.kademeAyarla(s.taslak, id, b.dataset.kademe)));
      qa('[data-izinli]').forEach(b => b.onclick = () => degis(() => M.kademeIzinDegistir(s.taslak, id, b.dataset.izinli)));
      qa('[data-gereken]').forEach(b => b.onclick = () => degis(() => M.gerekenDegistir(s.taslak, id, b.dataset.gereken)));
      qa('[data-izin-yazma]').forEach(b => b.onclick = () => degis(() => M.izinAyarla(s.taslak, id, 'yazma', b.dataset.izinYazma === '1')));
      qa('[data-izin-ag]').forEach(b => b.onclick = () => degis(() => M.izinAyarla(s.taslak, id, 'ag', b.dataset.izinAg === '1')));
      qa('[data-ucretsiz]').forEach(b => b.onclick = () => degis(() => M.ucretsizOnceAyarla(s.taslak, id, b.dataset.ucretsiz === '1')));
      qa('[data-bildirim]').forEach(b => b.onclick = () => degis(() => M.bildirimAyarla(s.taslak, id, b.dataset.bildirim)));
      q('[data-rol-sil]')?.addEventListener('click', () => degis(() => { s.acik.delete(id); return M.rolSil(s.taslak, id); }));
      qa('.rol-dolduran').forEach(x => {
        const bid = x.dataset.b;
        x.querySelectorAll('[data-tasi]').forEach(b => b.onclick = () => degis(() => M.doldurenTasi(s.taslak, bid, Number(b.dataset.tasi))));
        x.querySelector('[data-cikar]')?.addEventListener('click', () => degis(() => M.doldurenSil(s.taslak, bid)));
      });
      const form = q('[data-ekle-form]');
      if (form) {
        const alan = ad => form.querySelector(`[data-alan="${ad}"]`);
        const modelListesi = () => {
          const p = alan('saglayici').value;
          const l = p === 'claude' ? d.claudeModelleri : UCRETSIZ_MODEL[p] || [];
          form.querySelector('datalist').innerHTML = l.map(m => `<option value="${esc(m)}">`).join('');
        };
        alan('saglayici').onchange = modelListesi;
        form.querySelector('[data-dolduran-ekle]').onclick = () => degis(() => !!M.doldurenEkle(s.taslak, id, {
          saglayici: alan('saglayici').value, model: alan('model').value, hesap_etiketi: alan('hesap_etiketi').value, cihaz: alan('cihaz').value,
        }));
      }
      qa('[data-yasak-sil]').forEach(b => b.onclick = () => degis(() => M.yasakSil(s.taslak, id, b.closest('[data-yasak]').dataset.yasak, d.taban)));
      const yasakEkle = () => degis(() => M.yasakEkle(s.taslak, id, q('[data-yasak-yeni]').value, d.taban));
      q('[data-yasak-ekle]')?.addEventListener('click', yasakEkle);
      q('[data-yasak-yeni]')?.addEventListener('keydown', e => { if (e.key === 'Enter') yasakEkle(); });
    });
    if (s.saltOkunur) return;
    kok.querySelectorAll('[data-kademe-model]').forEach(g => g.onchange = () => degis(() => M.kademeModeliAyarla(s.taslak, g.dataset.kademeModel, g.value)));
    const rolEkle = () => degis(() => { const r = M.rolEkle(s.taslak, kok.querySelector('#rolYeniAd').value); if (!r) return false; s.acik.add(r.id); });
    kok.querySelector('#rolEkle').onclick = rolEkle;
    kok.querySelector('#rolYeniAd').onkeydown = e => { if (e.key === 'Enter') rolEkle(); };
    kok.querySelector('#rollerKaydet').onclick = async () => {
      try {
        const c = await u.kopru.rollerKaydet(s.taslak);
        if (!c.tamam) {
          s.hatalar = M.hatalariDagit(c.hatalar);
          for (const id of Object.keys(s.hatalar.rol)) s.acik.add(id);
          ciz(); bildir(t('masaustu.roller.hatali'), { hata: true });
          return;
        }
        s.hatalar = M.hatalariDagit([]); s.degisti = false; s.yeniden = true; d.dosyaVar = true; ciz();
        bildir(`${t('masaustu.roller.kaydedildi')} ${t('masaustu.roller.yeniden')}`);
      } catch (e) { hataBildir(e); }
    };
    kok.querySelector('#rollerKaldir')?.addEventListener('click', async () => {
      try { await u.kopru.rollerKaldir(); bildir(t('masaustu.roller.yeniden')); await rollerAyari(kok, u); } catch (e) { hataBildir(e); }
    });
  }

  ciz();
}
