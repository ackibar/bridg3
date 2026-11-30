// Ayarlar: cihaz adı, sunucu durumu, köprüyü kur / onar, hesaplar ve makineler (görünen adlar), görünüm ve terminal SSH hedefleri.
// Bu makinede iki yerel hesap varsa (bilesen/hesap.js) köprü bilgisi ve "Köprüyü kur / onar" her hesap için ayrıdır.
// Köprünün kendi ayarına (ayar.json) yazılmaz; uygulama ayarı kendi dosyasındadır. Canlı bağlantının durumu da burada;
// hesap ya da makine haberinde (arayuz/canli.js) adlar yeniden okunur (biri düzenleniyorsa beklenir).

import { esc, simge, bildir, hataBildir, hesapRengi, once } from '../ortak.js';
import { etiketAdlariAyari } from '../bilesen/oturum-listesi-arayuz.js';
import { t, tarihSaat } from '/ortak/dil/dil.js';
import { canliBagli, terminalCanli } from '../canli.js';
import { hesapRozeti, yerelHesapAdi } from '../bilesen/hesap.js';
import { kilitAyari } from '../bilesen/kilit.js';
import { katmanAyari } from '../bilesen/katman-ayari.js';
import { menuAyari } from '../bilesen/menu-ayari.js';
import { panoAyari } from '../bilesen/pano-ayari.js';
import { driveAyari } from '../bilesen/drive-ayari.js';
import { arsivAyari } from '../bilesen/arsiv-ayari.js';
import { apiAyari } from '../bilesen/api-ayari.js';
import { gaAyari } from '../bilesen/ga-ayari.js';
import { dagitimAyari } from '../bilesen/dagitim-ayari.js';
import { rollerAyari } from '../bilesen/roller-ayari.js';
import { isciEkleAyari } from '../bilesen/isci-ekle.js';
import { yerelCihazlar } from '../bilesen/yerel-cihazlar.js';
import { guvenlikAyari } from '../bilesen/guvenlik-ayari.js';
import { adimMetni } from '../bilesen/ilk-kurulum.js';
// Boşta otomatik sıkıştırma kapatıldı (25 Eki: token tasarrufu baştan yazılacak; ana/baglam-izle.js OTOMATIK_SIKISTIR_KAPALI). Ayar satırı gizli.
const BOSTA_SIKISTIR_GOSTER = false;

export function ayarlarEkrani(kok, u) {
  kok.innerHTML = '<div class="serit"></div><div class="kaydir"><div class="sayfa ayarlar"></div></div>';
  const sayfa = kok.querySelector('.sayfa');
  let panoBirak = null;
  let yerelBirak = null;
  let isciBirak = null;
  const canliSatiri = () => `<span>${t('masaustu.ayarlar.canli')}<small>${t(!canliBagli() ? 'masaustu.ayarlar.canli_kopuk' : terminalCanli() ? 'masaustu.ayarlar.canli_terminal' : 'masaustu.ayarlar.canli_acik')}</small></span><span class="satir"><span class="nokta ${canliBagli() ? 'yesil' : 'kirmizi'}"></span>${canliBagli() ? t('masaustu.ayarlar.bagli') : t('masaustu.ayarlar.bagli_degil')}</span>`;

  async function ciz() {
    const a = u.ayar = await u.kopru.ayarAl();
    const hs = a.hesaplar?.length ? a.hesaplar : [{ no: 1, cihaz: a.kopru.cihaz, kopru: a.kopru.dizin }];
    const cok = hs.length > 1;
    // İki hesapta her hesabın satırı: cihaz adı, köprü ve Claude dizini, gelen görevleri kimin karşıladığı.
    const hesapSatiri = h => `<div class="ayar-satir"><span>${cok ? `${hesapRozeti(u, h.no)}${esc(yerelHesapAdi(u, h.no))}` : t('masaustu.ayarlar.cihaz_adi')}<small>${esc(h.kopru)}</small>${cok && h.claude ? `<small>${esc(t('masaustu.ayarlar.claude_dizini', { yol: h.claude }))}</small>` : ''}${cok ? `<small>${t(h.gorevYeri === 'terminal' ? 'masaustu.ayarlar.gorev_terminal' : 'masaustu.ayarlar.gorev_masaustu')}</small>` : ''}</span><b>${esc(h.cihaz || t('masaustu.ayarlar.kurulu_degil'))}</b></div>`;
    // Sohbetlere eklenen Claude araçları (ana/motor.js --chrome, ana/ana.js bilgisayarArg): yeni açılan sohbetlerde geçerli.
    const aracSatiri = (k, ad, alt, varsayilan = true) => `<div class="ayar-satir"><span>${ad}<small>${alt}</small></span><span class="secim" role="radiogroup" aria-label="${esc(ad)}">${[true, false].map(v => `<button type="button" role="radio" aria-checked="${(varsayilan ? a[k] !== false : a[k] === true) === v}" data-arac="${k}" data-acik="${v}">${t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali')}</button>`).join('')}</span></div>`;
    sayfa.innerHTML = `<header><h1>${t('masaustu.bolum.ayarlar')}</h1><p class="alt-yazi">Bridg3 ${esc(a.surum)} · ${a.platform === 'darwin' ? 'macOS' : a.platform === 'win32' ? 'Windows' : esc(a.platform)}</p></header>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.kopru')}</h2><div class="kart">
        ${hs.map(hesapSatiri).join('')}
        <div class="ayar-satir" id="sunucu"><span>${t('masaustu.ayarlar.sunucu')}<small>${t('masaustu.ayarlar.denetleniyor')}</small></span><span class="nokta"></span></div>
        <div class="ayar-satir" id="canli">${canliSatiri()}</div>
      </div></section>
      <section class="bolumcuk" id="kurulumB"><h2>${t('masaustu.kurulum.baslik')}</h2>${hs.map(h => `${cok ? `<h3 class="kart-baslik hesap-bas">${hesapRozeti(u, h.no)}${esc(yerelHesapAdi(u, h.no))}</h3>` : ''}<div class="kart" data-kurulum="${h.no}"><p class="ipucu">${t('masaustu.ayarlar.denetleniyor')}</p></div>`).join('')}</section>
      ${a.sunucuModu === 'yerel' ? `<section class="bolumcuk"><h2>${t('masaustu.yerel.baslik')}</h2><div class="kart" id="yerelCihazlar"></div></section>` : ''}
      ${a.sunucuModu === 'yerel' ? `<section class="bolumcuk"><h2>${t('masaustu.guvenlik.baslik')}</h2><div class="kart" id="guvenlikAyari"></div></section>` : ''}
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.hesap_makine')}</h2><div class="kart" id="hesapMakine"><p class="ipucu">${t('ortak.yukleniyor')}</p></div></section>
      <section class="bolumcuk" id="isciEkleB"><h2>${t('masaustu.isci.baslik')}</h2><div class="kart" id="isciEkleAyari"><p class="ipucu">${t('ortak.yukleniyor')}</p></div></section>
      <section class="bolumcuk" id="dagitimB"><h2>${t('masaustu.dagitim.baslik')}</h2><div class="kart" id="dagitimAyari"><p class="ipucu">${t('ortak.yukleniyor')}</p></div></section>
      <section class="bolumcuk" id="rollerB"><h2>${t('masaustu.roller.baslik')}</h2><div class="kart" id="rollerAyari"><p class="ipucu">${t('ortak.yukleniyor')}</p></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.araclar')}</h2><div class="kart">
        <p class="ipucu" style="margin:0">${t('masaustu.ayarlar.araclar_ipucu')}</p>
        ${aracSatiri('otomatikModel', t('masaustu.ayarlar.otomatik_model'), t('masaustu.ayarlar.otomatik_model_alt'), false)}
        ${aracSatiri('chrome', t('masaustu.ayarlar.chrome'), t('masaustu.ayarlar.chrome_alt'))}
        ${a.platform === 'darwin' ? aracSatiri('bilgisayar', t('masaustu.ayarlar.bilgisayar'), t('masaustu.ayarlar.bilgisayar_alt'), false) : ''}
      </div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.acilir')}</h2><div class="kart">
        <p class="ipucu" style="margin:0">${t('masaustu.ayarlar.acilir_ipucu')}</p>
        <div class="ayar-satir"><span>${t('masaustu.ayarlar.acilir_duzey')}<small>${t('masaustu.ayarlar.acilir_duzey_alt')}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ayarlar.acilir_duzey'))}">${['hepsi', 'onemli', 'kapali'].map(k => `<button type="button" role="radio" aria-checked="${(a.acilirDuzey || 'onemli') === k}" data-acilir-duzey="${k}">${t(`masaustu.ayarlar.acilir.${k}`)}</button>`).join('')}</span></div>
        <div class="ayar-satir"><span>${t('masaustu.ayarlar.acilir_ses')}<small>${t('masaustu.ayarlar.acilir_ses_alt')}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ayarlar.acilir_ses'))}">${[true, false].map(v => `<button type="button" role="radio" aria-checked="${(a.acilirSes !== false) === v}" data-acilir-ses="${v}">${t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali')}</button>`).join('')}</span></div>
        <div class="satir"><button class="dugme kucuk" id="acilirDene" type="button">${t('masaustu.ayarlar.acilir_dene')}</button></div>
      </div></section>
      ${BOSTA_SIKISTIR_GOSTER && a.platform === 'darwin' ? `<section class="bolumcuk"><h2>${t('masaustu.ayarlar.bosta_baslik')}</h2><div class="kart">
        <div class="ayar-satir"><span>${t('masaustu.ayarlar.bosta_sikistir')}<small>${t('masaustu.ayarlar.bosta_sikistir_alt')}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ayarlar.bosta_sikistir'))}">${[true, false].map(v => `<button type="button" role="radio" aria-checked="${(a.bostaOtomatikSikistir === true) === v}" data-bosta-sikistir="${v}">${t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali')}</button>`).join('')}</span></div>
      </div></section>` : ''}
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.pano.baslik')}</h2><div class="kart" id="panoAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.arsiv.ayar_baslik')}</h2><div class="kart" id="arsivAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.api.baslik')}</h2><div class="kart" id="apiAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ga.baslik')}</h2><div class="kart" id="gaAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.drive.baslik')}</h2><div class="kart" id="driveAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.katman.baslik')}</h2><div class="kart" id="katmanAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.kilit.ayar_baslik')}</h2><div class="kart" id="kilitAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.gorunum')}</h2><div class="kart">
        <div class="ayar-satir"><span>${t('dil.baslik')}<small>${t('masaustu.ayarlar.dil_ipucu')}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('dil.baslik'))}">${['oto', 'tr', 'en'].map(k => `<button type="button" role="radio" aria-checked="${(a.dilTercih || 'oto') === k}" data-dil="${k}"${k === 'oto' ? '' : ` lang="${k}"`}>${t(`dil.${k}`)}</button>`).join('')}</span></div>
        <div class="ayar-satir"><span>${t('masaustu.ayarlar.yazi_boyu')}</span><span class="secim" role="radiogroup">${['kucuk', 'orta', 'buyuk'].map(k => `<button type="button" role="radio" aria-checked="${a.yaziBoyu === k}" data-boy="${k}">${t(`masaustu.ayarlar.boy.${k}`)}</button>`).join('')}</span></div>
        <div class="ayar-satir"><span>${t('masaustu.ayarlar.durum_gosterge')}<small>${t('masaustu.ayarlar.durum_gosterge_alt')}</small></span><span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.ayarlar.durum_gosterge'))}">${['adimlar', 'sade'].map(k => `<button type="button" role="radio" aria-checked="${(a.durumGosterge || 'adimlar') === k}" data-durum-gosterge="${k}">${t(`masaustu.ayarlar.durum.${k}`)}</button>`).join('')}</span></div>
        <div class="ayar-satir"><span>${t('masaustu.ayarlar.tema')}<small>${t('masaustu.ayarlar.tema_alt')}</small></span><span class="soluk-m">${t('masaustu.ayarlar.koyu')}</span></div>
      </div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.menu.baslik')}</h2><div class="kart" id="menuAyari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.etiketler')}</h2><div class="kart" id="etiketAdlari"></div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.terminal_hedefleri')}</h2><div class="kart">
        <p class="ipucu" style="margin:0">${t('masaustu.ayarlar.terminal_ipucu')}</p>
        <div class="ssh-liste" id="ssh">${a.ssh.map((h, i) => `<div class="satir"><input class="girdi" data-i="${i}" data-alan="ad" value="${esc(h.ad)}" placeholder="${esc(t('masaustu.ayarlar.ad'))}" aria-label="${esc(t('masaustu.ayarlar.ad'))}"><input class="girdi mono" data-i="${i}" data-alan="ssh" value="${esc(h.ssh)}" placeholder="${esc(t('masaustu.ayarlar.ssh_hedefi'))}" aria-label="${esc(t('masaustu.ayarlar.ssh_hedefi'))}"><button class="dugme simge-d" data-sil="${i}" type="button" aria-label="${esc(t('ortak.sil'))}">${simge('sil', 18)}</button></div>`).join('')}</div>
        <div class="satir"><button class="dugme kucuk" id="sshEkle" type="button">${simge('arti', 14)}${t('masaustu.ayarlar.hedef_ekle')}</button><button class="dugme kucuk ana" id="sshKaydet" type="button">${t('ortak.kaydet')}</button></div>
      </div></section>
      <section class="bolumcuk"><h2>${t('masaustu.ayarlar.guvenlik_agi')}</h2><div class="kart" id="guvenlikAgi"><p class="ipucu">${t('masaustu.ayarlar.denetleniyor')}</p></div></section>`;
    sunucuDenetle();
    for (const h of hs) kurulumCiz(h.no);
    hesapMakine();
    guvenlikAgiCiz();
    menuAyari(sayfa.querySelector('#menuAyari'), u);
    etiketAdlariAyari(sayfa.querySelector('#etiketAdlari'), u);
    panoBirak?.();
    panoBirak = panoAyari(sayfa.querySelector('#panoAyari'), u);
    yerelBirak?.();
    yerelBirak = yerelCihazlar(sayfa.querySelector('#yerelCihazlar'), u); // kendi sunucun: cihazlar, Cihaz ekle (yalnız sunucuModu 'yerel')
    guvenlikAyari(sayfa.querySelector('#guvenlikAyari'), u); // kendi sunucun: Bilmen gerekenler + durum (yalnız sunucuModu 'yerel')
    driveAyari(sayfa.querySelector('#driveAyari'), u); // Google Drive: klasör, devam notu, md yedeği, klasör eşlemeleri
    isciBirak?.(); isciEkleAyari(sayfa.querySelector('#isciEkleAyari'), u).then(b => { isciBirak = b; }, () => {}); // İşçi ekle: CLI/API işçisi, şirket başına tek bağlantı
    dagitimAyari(sayfa.querySelector('#dagitimAyari'), u); // Dağıtım ve sınırlar: otomatik dağıtım, vites, rutinler, sınırlar, telefondan terminal
    rollerAyari(sayfa.querySelector('#rollerAyari'), u); // Roller: rol + dolduran, roller.json (yeniden baslatinca gecerli)
    apiAyari(sayfa.querySelector('#apiAyari'), u); // Claude API: anahtar, açık/kapalı, aylık sınır, bu ay harcama
    gaAyari(sayfa.querySelector('#gaAyari'), u); // Gemini API: anahtar, açık/kapalı, aylık sınır, modeller, bu ay harcama
    arsivAyari(sayfa.querySelector('#arsivAyari'), u); // Oturum arşivi: açık/kapalı, kaç günden eski, devir arşivi
    katmanAyari(sayfa.querySelector('#katmanAyari'), u); // Üst katman: kısayol, bağlam, hızlı eylemler (bilesen/katman-ayari.js)
    kilitAyari(sayfa.querySelector('#kilitAyari'), u); // kendi PIN'i, boşta kilit (bilesen/kilit.js)
    // Dil: kalıcı yazılır, ana süreç menüleri yeniden kurar; arayüz yeni dille baştan yüklenir.
    sayfa.querySelectorAll('[data-dil]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      try { await u.kopru.ayarYaz({ dil: b.dataset.dil }); location.reload(); } catch (e) { hataBildir(e); }
    });
    sayfa.querySelectorAll('[data-arac]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      try { u.ayar = await u.kopru.ayarYaz({ [b.dataset.arac]: b.dataset.acik === 'true' }); bildir(t('masaustu.ayarlar.arac_degisti')); ciz(); } catch (e) { hataBildir(e); }
    });
    sayfa.querySelectorAll('[data-bosta-sikistir]').forEach(b => b.onclick = async () => {
      try { u.ayar = await u.kopru.ayarYaz({ bostaOtomatikSikistir: b.dataset.bostaSikistir === 'true' }); ciz(); } catch (e) { hataBildir(e); }
    });
    // Açılır bildirim (ana/acilir-bagla.js): düzey, ses ve örnek kart.
    sayfa.querySelectorAll('[data-acilir-duzey]').forEach(b => b.onclick = async () => { try { u.ayar = await u.kopru.ayarYaz({ acilirDuzey: b.dataset.acilirDuzey }); ciz(); } catch (e) { hataBildir(e); } });
    sayfa.querySelectorAll('[data-acilir-ses]').forEach(b => b.onclick = async () => { try { u.ayar = await u.kopru.ayarYaz({ acilirSes: b.dataset.acilirSes === 'true' }); ciz(); } catch (e) { hataBildir(e); } });
    sayfa.querySelector('#acilirDene').onclick = () => u.kopru.acilirDene().catch(hataBildir);
    sayfa.querySelectorAll('[data-durum-gosterge]').forEach(b => b.onclick = async () => { try { u.ayar = await u.kopru.ayarYaz({ durumGosterge: b.dataset.durumGosterge }); document.dispatchEvent(new Event('durum-gosterge-degisti')); ciz(); } catch (e) { hataBildir(e); } });
    sayfa.querySelectorAll('[data-boy]').forEach(b => b.onclick = async () => { u.ayar = await u.kopru.ayarYaz({ yaziBoyu: b.dataset.boy }); u.gorunumUygula(); ciz(); });
    const liste = () => [...sayfa.querySelectorAll('#ssh .satir')].map(s => ({ ad: s.querySelector('[data-alan=ad]').value.trim(), ssh: s.querySelector('[data-alan=ssh]').value.trim() }));
    sayfa.querySelector('#sshEkle').onclick = () => { sayfa.querySelector('#ssh').insertAdjacentHTML('beforeend', `<div class="satir"><input class="girdi" data-alan="ad" placeholder="${esc(t('masaustu.ayarlar.ad'))}"><input class="girdi mono" data-alan="ssh" placeholder="${esc(t('masaustu.ayarlar.ssh_hedefi'))}"></div>`); };
    sayfa.querySelectorAll('[data-sil]').forEach(b => b.onclick = () => b.closest('.satir').remove());
    sayfa.querySelector('#sshKaydet').onclick = async () => {
      const l = liste().filter(h => h.ssh);
      if (l.some(h => !/^[\w.@-]{1,100}$/.test(h.ssh))) return hataBildir(t('masaustu.ayarlar.ssh_gecersiz'));
      try { u.ayar = await u.kopru.ayarYaz({ ssh: l.map(h => ({ ad: h.ad || h.ssh, ssh: h.ssh })) }); bildir(t('ortak.kaydedildi')); ciz(); } catch (e) { hataBildir(e); }
    };
  }

  // İşi hesap yapar, makine yalnız yerdir. Adlar telefonda ve görev gönderirken (kime: "Ek hesap") aynıdır.
  async function hesapMakine() {
    const k = sayfa.querySelector('#hesapMakine');
    let o;
    try { o = await u.kopru.ozet(); } catch (e) { k.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
    const makineler = [...new Map((o.cihazlar || []).map(c => [c.makine || c.ad, c])).keys()];
    const satir = (tur, anahtar, ad, alt, renk = null) => `<div class="ayar-satir"><span>${renk != null ? `<span class="nokta kucuk ${renk}"></span>` : ''}${esc(ad)}<small>${esc(alt)}</small></span>
      <span class="satir"><input class="girdi" data-${tur}="${esc(anahtar)}" value="${esc(ad)}" maxlength="32" aria-label="${esc(t('masaustu.ayarlar.yeni_ad', { ad }))}"><button class="dugme kucuk" type="button" data-kaydet="${tur}">${t('ortak.kaydet')}</button></span></div>`;
    const hesaplar = o.hesaplar?.liste || [];
    k.innerHTML = (hesaplar.length ? `<h3 class="kart-baslik">${t('masaustu.ayarlar.hesaplar')}</h3>${hesaplar.map(h => satir('hesap', h.id, h.ad, `${h.tur === 'gemini' ? 'Gemini CLI · ' : h.tur === 'codex' ? 'Codex CLI · ' : ''}${h.acik.length ? t('masaustu.hesap.acik', { yer: h.acik.join(', ') }) : t('masaustu.hesap.hicbirinde')}`, hesapRengi(hesaplar, h.id))).join('')}` : '')
      + (makineler.length ? `<h3 class="kart-baslik">${t('masaustu.makineler')}</h3>${makineler.map(m => satir('makine', m, m, (o.cihazlar || []).filter(c => (c.makine || c.ad) === m).map(c => c.hesap).join(', '))).join('')}` : '')
      || `<p class="ipucu">${t('masaustu.ayarlar.hesap_yok')}</p>`;
    k.querySelectorAll('[data-kaydet]').forEach(b => b.onclick = async () => {
      const girdi = b.parentElement.querySelector('input'), ad = girdi.value.trim(), tur = b.dataset.kaydet, anahtar = girdi.dataset[tur];
      if (!ad || ad === girdi.defaultValue) return;
      try {
        await (tur === 'hesap' ? u.kopru.hesapAdlandir(anahtar, ad) : u.kopru.makineAdlandir(anahtar, ad));
        bildir(t('masaustu.ayarlar.ad_degisti')); hesapMakine();
      } catch (e) { hataBildir(e); }
    });
  }

  // Köprüyü kur / onar (ana/kurulum.js): ne kurulu ne eksik; düğme kopru kur'u çalıştırıp MCP kaydını tazeler, çıktı altta.
  // Köprüye katılmamış makinede düğme yoktur (anahtar burada istenmez): katılma yolu yazılır.
  // Hesap başına (no): durum ve çıktı ayrı; aynı anda tek kurulum (kuruluyor: kurulan hesabın no'su).
  let kuruluyor = null;
  const ciktilar = new Map(); // hesap no → [{ tur, metin }]
  const KONTROLLER = [['katilmis', 'katilmis'], ['kancalar', 'kancalar'], ['servis', 'servis'], ['mcpDosya', 'mcp_dosya'], ['mcpKayit', 'mcp_kayit']];
  async function kurulumCiz(no = 1, d) {
    const k = sayfa.querySelector(`[data-kurulum="${no}"]`);
    if (!k) return;
    const cikti = ciktilar.get(no) || [];
    try { d ??= await u.kopru.kurulumDurumu(no); } catch (e) { k.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
    k.innerHTML = `<p class="ipucu" style="margin:0">${t(d.katilmis ? (d.kurulu ? 'masaustu.kurulum.kurulu' : 'masaustu.kurulum.eksik') : 'masaustu.kurulum.katilmamis_ipucu')}</p>
      ${KONTROLLER.map(([c, ad]) => `<div class="ayar-satir"><span><span class="nokta kucuk ${d[c] ? 'yesil' : 'kirmizi'}"></span>${t(`masaustu.kurulum.${ad}`)}</span><span class="soluk-m">${t(d[c] ? 'masaustu.kurulum.tamam' : 'masaustu.kurulum.yok')}</span></div>`).join('')}
      ${d.katilmis ? `<div class="satir"><button class="dugme kucuk ${d.kurulu ? '' : 'ana'}" data-kur type="button"${kuruluyor ? ' disabled' : ''}>${simge('yenile', 14)}${t(kuruluyor === no ? 'masaustu.kurulum.suruyor' : d.kurulu ? 'masaustu.kurulum.onar' : 'masaustu.kurulum.kur')}</button><span class="ipucu">${t('masaustu.kurulum.ne_yapar')}</span></div>` : ''}
      <pre class="kurulum-cikti"${cikti.length ? '' : ' hidden'}>${cikti.map(c => `<span class="${c.tur}">${esc(c.metin)}</span>`).join('\n')}</pre>`;
    const b = k.querySelector('[data-kur]');
    if (b) b.onclick = () => kurulumCalistir(no);
  }
  // Öbür hesabın düğmesi de kurulum sürerken kapalı/açık olsun.
  const hepsiniCiz = () => sayfa.querySelectorAll('[data-kurulum]').forEach(k => kurulumCiz(Number(k.dataset.kurulum)));

  async function kurulumCalistir(no) {
    if (kuruluyor) return;
    kuruluyor = no;
    const cikti = [];
    ciktilar.set(no, cikti);
    const birak = u.kopru.onKurulumCikti(({ metin, tur, hesap }) => {
      if ((hesap || 1) !== no) return;
      cikti.push({ tur, metin: tur === 'adim' ? adimMetni(metin) : tur === 'hata' ? t(`masaustu.kurulum.hata.${metin}`) : metin });
      const p = sayfa.querySelector(`[data-kurulum="${no}"] .kurulum-cikti`);
      if (p) { p.hidden = false; p.insertAdjacentHTML('beforeend', `${p.childElementCount ? '\n' : ''}<span class="${tur}">${esc(cikti.at(-1).metin)}</span>`); p.scrollTop = p.scrollHeight; }
    });
    hepsiniCiz();
    try {
      const r = await u.kopru.kurulumCalistir(no);
      cikti.push({ tur: r.tamam ? 'tamam' : 'hata', metin: t(r.tamam ? 'masaustu.kurulum.bitti' : `masaustu.kurulum.hata.${r.hata || 'kur'}`, { ad: r.mcpAdi || 'cihaz-koprusu' }) });
      if (r.tamam) bildir(t('masaustu.kurulum.bitti', { ad: r.mcpAdi || 'cihaz-koprusu' })); else hataBildir(t(`masaustu.kurulum.hata.${r.hata || 'kur'}`));
      kuruluyor = null; birak(); kurulumCiz(no, r.durum); hepsiniCiz();
    } catch (e) {
      hataBildir(e);
      kuruluyor = null; birak(); hepsiniCiz();
    }
  }

  async function sunucuDenetle() {
    const s = await u.kopru.sunucuDurumu().catch(e => ({ kurulu: true, acik: false, hata: e.message }));
    const k = sayfa.querySelector('#sunucu');
    if (!k) return;
    k.innerHTML = !s.kurulu ? `<span>${t('masaustu.ayarlar.sunucu')}<small>${t('masaustu.kopru_kurulu_degil')}</small></span><span class="nokta"></span>`
      : `<span>${t('masaustu.ayarlar.sunucu')}<small>${esc(s.sunucu)}${s.acik ? ` · ${s.gecikme} ms` : ` · ${esc(s.hata || t('masaustu.ayarlar.ulasilamadi'))}`}</small></span><span class="satir"><span class="nokta ${s.acik ? 'yesil' : 'kirmizi'}"></span>${s.acik ? t('masaustu.ayarlar.bagli') : t('masaustu.ayarlar.bagli_degil')}</span>`;
  }

  // Güvenlik ağı (ana/saglam.js, ana/guvenli-kip.js): şu an çalışan commit, son duman testi, saklanan sağlam sürümler,
  // seçilen sürümle açma ve acilis.log'u Finder'da gösterme.
  async function guvenlikAgiCiz() {
    const k = sayfa.querySelector('#guvenlikAgi');
    if (!k || !u.kopru.guvenlikAgi) return;
    let g;
    try { g = await u.kopru.guvenlikAgi(); } catch (e) { k.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; return; }
    const etkin = g.saglamKipi || g.calisan || { commit: '', kisa: '', kirli: false };
    const calisanNotlar = [];
    if (g.saglamKipi) calisanNotlar.push(esc(t('masaustu.ayarlar.guvenlik_saglam_kipte', { commit: g.saglamKipi.commit })));
    if (etkin.kirli) calisanNotlar.push(esc(t('masaustu.ayarlar.guvenlik_kirli')));
    const d = g.sonDuman;
    const surumSatiri = s => `<div class="ayar-satir"><span><span class="satir"><code class="mono">${esc(s.kisa)}</code>${s.kirli ? `<span class="etiket">${esc('-kirli')}</span>` : ''}${s.enSon ? `<span class="etiket">${esc(t('masaustu.ayarlar.guvenlik_en_son'))}</span>` : ''}${s.etkin ? `<span class="etiket">${esc(t('masaustu.ayarlar.guvenlik_etkin'))}</span>` : ''}</span><small>${esc(tarihSaat(s.zaman))} · ${esc(once(s.zaman))}${s.kirli ? ` · ${esc(t('masaustu.ayarlar.guvenlik_kirli'))}` : ''}</small></span><button class="dugme kucuk" type="button" data-saglam-ac="${esc(s.commit)}">${t('masaustu.ayarlar.guvenlik_bu_surumle_ac')}</button></div>`;
    k.innerHTML = `<p class="ipucu" style="margin:0">${t('masaustu.ayarlar.guvenlik_ipucu')}</p>
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.guvenlik_calisan')}${calisanNotlar.length ? `<small>${calisanNotlar.join(' · ')}</small>` : ''}</span><span class="satir"><code class="mono">${esc(etkin.kisa || '—')}</code>${etkin.kirli ? `<span class="etiket">${esc('-kirli')}</span>` : ''}</span></div>
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.guvenlik_son_duman')}${d ? `<small>${esc(tarihSaat(d.zaman))} · ${esc(once(d.zaman))}</small>` : ''}</span>${d ? `<span class="satir"><span class="nokta ${d.tamam ? 'yesil' : 'kirmizi'}"></span>${esc(t(d.tamam ? 'masaustu.ayarlar.guvenlik_duman_gecti' : 'masaustu.ayarlar.guvenlik_duman_kaldi', { gecti: d.gecti, toplam: d.toplam }))}</span>` : `<span class="soluk-m">${t('masaustu.ayarlar.guvenlik_duman_yok')}</span>`}</div>
      <h3 class="kart-baslik">${t('masaustu.ayarlar.guvenlik_surumler')}</h3>
      ${g.surumler?.length ? g.surumler.map(surumSatiri).join('') : `<p class="ipucu">${t('masaustu.ayarlar.guvenlik_surum_yok')}</p>`}
      <div class="ayar-satir"><span>${t('masaustu.ayarlar.guvenlik_gunluk')}${g.gunlukYolu ? `<small class="mono">${esc(g.gunlukYolu)}</small>` : ''}</span><button class="dugme kucuk" type="button" id="acilisGunlukGoster">${t('masaustu.ayarlar.guvenlik_gunluk_goster')}</button></div>`;
    k.querySelectorAll('[data-saglam-ac]').forEach(b => b.onclick = () => u.kopru.saglamSurumAc(b.dataset.saglamAc).catch(hataBildir));
    const gb = k.querySelector('#acilisGunlukGoster');
    if (gb) gb.onclick = () => u.kopru.acilisGunluguGoster().catch(hataBildir);
  }

  return {
    // arg.kurulum: ana ekrandaki "kurulu değil" uyarısından gelindi, bölüme kaydırılır.
    async goster(arg) { await ciz(); if (arg?.kurulum) sayfa.querySelector('#kurulumB')?.scrollIntoView({ block: 'start' }); },
    canli() { const k = sayfa.querySelector('#hesapMakine'); if (!kok.hidden && k && !k.contains(document.activeElement)) hesapMakine(); },
    canliDurum() { const s = sayfa.querySelector('#canli'); if (s) s.innerHTML = canliSatiri(); },
  };
}
