// İlk kurulum sihirbazı (kendi kurulumu): Başla → Depolama → Modeller → Rol düzeni → Telefon → Bilmen gerekenler.
// Yalnız köprü hiç kurulmamışken çıkar (ana/sihirbaz.js gerekMi); bulut köprüsüne bağlı kurulumda görünmez.
// Kilit ekranıyla aynı çerçeve (kilit.css) + sihirbaz.css. Kare başına tek fikir; metinler masaustu.sihirbaz.*.
// Döner: 'bagla' (var olan Bridg3'e katılma ekranı açılsın) ya da 'yeni' (kurulum bitti, sayfa yenilensin).

import { esc, LOGO } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { ADIMLAR, ADIM_SAYISI, SABLONLAR, sonraki, onceki, adimNo, varsayilanDepolama, varsayilanSecim, sablonOner, devamOlurMu, modelDurumAnahtari } from './sihirbaz-mantik.js';
import { kodKutusu, tunelDurumMetni } from './yerel-cihazlar.js';
import { guvenlikListesi } from './guvenlik-ayari.js';

const temizHata = e => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const anahtarAd = s => String(s).replace(/-/g, '_');
const GIRIS_KOMUTU = { claude: 'claude', codex: 'codex', gemini: 'gemini', opencode: 'opencode' };

export function sihirbazEkrani(kok, kopru, ilk = {}) {
  return new Promise(coz => {
    const d = { adim: ilk.suruyor ? 'depolama' : 'basla', depolamaListe: null, depolama: null, modeller: null, secili: null, sablon: null, kod: null, tunel: null, hata: '' };
    let sayac = null, tunelBirak = null, cihazYoklama = null, kapandi = false;

    kok.innerHTML = `<div class="kilit serit-ust"></div><div class="kilit-ic sihirbaz" role="dialog" aria-modal="true" aria-labelledby="shBaslik">
      <div class="kilit-logo">${LOGO}</div><div class="sihirbaz-govde"></div></div>`;
    const govde = kok.querySelector('.sihirbaz-govde');

    const kart = (veri, ad, alt, secili, rozet = '') => `<button type="button" class="sihirbaz-secim${secili ? ' secili' : ''}" ${veri} aria-pressed="${secili ? 'true' : 'false'}">
        <span class="sihirbaz-secim-ad">${esc(ad)}${rozet ? `<span class="sihirbaz-rozet">${esc(rozet)}</span>` : ''}</span>${alt ? `<small>${esc(alt)}</small>` : ''}</button>`;
    const ayak = ({ geri = true, devam = true, devamMetin = t('masaustu.sihirbaz.devam'), ek = '' } = {}) => `<div class="sihirbaz-ayak">
        ${geri ? `<button type="button" class="dugme-metin" data-sh-geri>${esc(t('masaustu.sihirbaz.geri'))}</button>` : '<span></span>'}
        <span class="satir">${ek}${devam ? `<button type="button" class="dugme ana" data-sh-devam ${devamOlurMu(d.adim, d) ? '' : 'disabled'}>${esc(devamMetin)}</button>` : ''}</span></div>`;
    const ust = (baslik, alt) => `${d.adim === 'basla' ? '' : `<p class="sihirbaz-sayac">${esc(t('masaustu.sihirbaz.adim', { no: adimNo(d.adim), toplam: ADIM_SAYISI }))}</p>`}
      <h1 id="shBaslik">${esc(baslik)}</h1>${alt ? `<p class="ipucu sihirbaz-alt">${esc(alt)}</p>` : ''}`;
    const hataSatiri = () => (d.hata ? `<p class="kilit-hata" role="alert">${esc(d.hata)}</p>` : '');

    function temizle() {
      clearInterval(sayac); sayac = null;
      clearInterval(cihazYoklama); cihazYoklama = null;
      tunelBirak?.(); tunelBirak = null;
    }
    function bitir(sonuc) { if (kapandi) return; kapandi = true; temizle(); coz(sonuc); }
    function git(adim) { temizle(); d.adim = adim; d.hata = ''; ciz(); }

    // --- Adımlar ---
    const ADIM = {
      basla() {
        govde.innerHTML = `${ust(t('masaustu.sihirbaz.basla.baslik'), t('masaustu.sihirbaz.basla.alt'))}
          <div class="sihirbaz-secimler">
            ${kart('data-sh-yeni', t('masaustu.sihirbaz.basla.yeni'), t('masaustu.sihirbaz.basla.yeni_alt'), false)}
            ${kart('data-sh-bagla', t('masaustu.sihirbaz.basla.bagla'), t('masaustu.sihirbaz.basla.bagla_alt'), false)}
          </div>${hataSatiri()}`;
        govde.querySelector('[data-sh-bagla]').onclick = () => bitir('bagla');
        govde.querySelector('[data-sh-yeni]').onclick = async () => {
          try { await kopru.sihirbazBasla(); git('depolama'); } catch (e) { d.hata = temizHata(e); ciz(); }
        };
      },

      async depolama() {
        if (!d.depolamaListe) {
          govde.innerHTML = `${ust(t('masaustu.sihirbaz.depolama.baslik'))}<p class="ipucu">${esc(t('ortak.yukleniyor'))}</p>`;
          d.depolamaListe = await kopru.depolamaListe().catch(() => ({ bulunan: [] }));
          d.depolama ||= varsayilanDepolama(d.depolamaListe);
          if (d.adim !== 'depolama') return;
        }
        const bulunan = d.depolamaListe.bulunan || [];
        const secimler = bulunan.map((b, i) => kart(`data-sh-depo="${i}"`, t(`masaustu.depolama.ad.${anahtarAd(b.tur)}`), b.kok, d.depolama?.tur === b.tur && (d.depolama.kok || null) === (b.kok || null), i === 0 ? t('masaustu.sihirbaz.onerilen') : '')).join('');
        const kendi = d.depolama?.tur === 'klasor' ? kart('data-sh-depo-kendi', t('masaustu.depolama.ad.klasor'), d.depolama.kok, true) : '';
        govde.innerHTML = `${ust(t('masaustu.sihirbaz.depolama.baslik'), t('masaustu.sihirbaz.depolama.alt'))}
          ${bulunan.length ? '' : `<p class="ipucu">${esc(t('masaustu.sihirbaz.depolama.bos'))}</p>`}
          <div class="sihirbaz-secimler">${secimler}${kendi}</div>
          <button type="button" class="dugme-metin" data-sh-klasor>${esc(t('masaustu.sihirbaz.depolama.klasor_sec'))}</button>
          ${hataSatiri()}${ayak()}`;
        govde.querySelectorAll('[data-sh-depo]').forEach(b => b.onclick = () => { const x = bulunan[Number(b.dataset.shDepo)]; d.depolama = { tur: x.tur, kok: x.kok || null }; ciz(); });
        govde.querySelector('[data-sh-klasor]').onclick = async () => {
          try {
            const r = await kopru.depolamaSec('klasor');
            if (!r) return;
            const l = await kopru.depolamaListe().catch(() => null);
            if (l) d.depolamaListe = l;
            d.depolama = { tur: 'klasor', kok: l?.secili?.yol || null };
            ciz();
          } catch (e) { d.hata = temizHata(e); ciz(); }
        };
        baglaGeriDevam(async () => {
          const s = d.depolama;
          // Klasör seçimi depolama-sec ile zaten yazıldı; bulunan bir sağlayıcı burada yazılır.
          if (s.tur !== 'klasor') await kopru.depolamaSec(s.tur, s.tur === 'google-drive' ? undefined : s.kok || undefined);
        });
      },

      async modeller() {
        if (!d.modeller) {
          govde.innerHTML = `${ust(t('masaustu.sihirbaz.model.baslik'))}<p class="ipucu">${esc(t('masaustu.sihirbaz.model.araniyor'))}</p>`;
          d.modeller = await kopru.sihirbazModeller().catch(() => []);
          d.secili ||= varsayilanSecim(d.modeller);
          if (d.adim !== 'modeller') return;
        }
        const sat = m => {
          const isaret = d.secili.includes(m.saglayici);
          const alt = t(modelDurumAnahtari(m), { komut: GIRIS_KOMUTU[m.id] || m.id });
          return `<label class="sihirbaz-model${m.bulundu ? '' : ' yok'}">
              <input type="checkbox" data-sh-model="${esc(m.saglayici)}" ${isaret ? 'checked' : ''} ${m.bulundu || m.id === 'claude' ? '' : 'disabled'}>
              <span><b>${esc(t(`masaustu.sihirbaz.model.ad.${m.id}`))}</b><small>${esc(alt)}</small></span></label>`;
        };
        const claudeYok = !d.modeller.find(m => m.id === 'claude')?.bulundu;
        govde.innerHTML = `${ust(t('masaustu.sihirbaz.model.baslik'), t('masaustu.sihirbaz.model.alt'))}
          <div class="sihirbaz-modeller">${d.modeller.map(sat).join('')}</div>
          ${claudeYok ? `<p class="ipucu sihirbaz-not">${esc(t('masaustu.sihirbaz.model.claude_kur'))}</p>` : ''}
          ${d.secili.includes('claude') ? '' : `<p class="ipucu sihirbaz-not">${esc(t('masaustu.sihirbaz.model.claude_gerek'))}</p>`}
          ${hataSatiri()}${ayak({ ek: `<button type="button" class="dugme kucuk" data-sh-yenile>${esc(t('masaustu.sihirbaz.model.yenile'))}</button>` })}`;
        govde.querySelectorAll('[data-sh-model]').forEach(c => c.onchange = () => {
          const ad = c.dataset.shModel;
          d.secili = c.checked ? [...new Set([...d.secili, ad])] : d.secili.filter(x => x !== ad);
          d.sablon = null; // seçim değişti: öneri yeniden hesaplanır
          ciz();
        });
        govde.querySelector('[data-sh-yenile]').onclick = () => { d.modeller = null; d.secili = null; ciz(); };
        baglaGeriDevam();
      },

      roller() {
        const oneri = sablonOner(d.secili);
        d.sablon ||= oneri;
        govde.innerHTML = `${ust(t('masaustu.sihirbaz.roller.baslik'), t('masaustu.sihirbaz.roller.alt'))}
          <div class="sihirbaz-secimler">${SABLONLAR.map(s => kart(`data-sh-sablon="${s}"`, t(`masaustu.sihirbaz.sablon.${anahtarAd(s)}.ad`), t(`masaustu.sihirbaz.sablon.${anahtarAd(s)}.alt`), d.sablon === s, s === oneri ? t('masaustu.sihirbaz.onerilen') : '')).join('')}</div>
          ${hataSatiri()}${ayak()}`;
        govde.querySelectorAll('[data-sh-sablon]').forEach(b => b.onclick = () => { d.sablon = b.dataset.shSablon; ciz(); });
        baglaGeriDevam(() => kopru.sihirbazRollerYaz(d.sablon, d.secili));
      },

      async telefon() {
        const ciz2 = () => {
          if (d.adim !== 'telefon') return;
          const icerik = d.kod ? kodKutusu(d.kod, `<span class="satir"><button type="button" class="dugme kucuk" data-sh-kod>${esc(t('masaustu.yerel.yeni_kod'))}</button></span>`)
            : d.hata ? `<button type="button" class="dugme kucuk" data-sh-tekrar>${esc(t('masaustu.sihirbaz.telefon.tekrar'))}</button>`
              : `<p class="ipucu">${esc(t('masaustu.sihirbaz.telefon.hazirlaniyor'))}</p>`;
          govde.innerHTML = `${ust(t('masaustu.sihirbaz.telefon.baslik'), t('masaustu.sihirbaz.telefon.alt'))}
            <div class="sihirbaz-kod">${icerik}</div>
            ${d.tunel ? `<p class="ipucu sihirbaz-tunel">${esc(tunelDurumMetni(d.tunel))}</p>` : ''}
            ${d.bagli ? `<p class="sihirbaz-tamam">${esc(t('masaustu.sihirbaz.telefon.baglandi'))}</p>` : ''}
            ${hataSatiri()}${ayak({ ek: d.bagli ? '' : `<button type="button" class="dugme-metin" data-sh-sonra>${esc(t('masaustu.sihirbaz.telefon.sonra'))}</button>`, devamMetin: t('masaustu.sihirbaz.devam') })}`;
          govde.querySelector('[data-sh-kod]')?.addEventListener('click', () => kodAl());
          govde.querySelector('[data-sh-tekrar]')?.addEventListener('click', () => git('telefon'));
          govde.querySelector('[data-sh-sonra]')?.addEventListener('click', () => git(sonraki('telefon')));
          baglaGeriDevam();
        };
        const kodAl = async () => {
          // Sunucu yeni açıldıysa ilk denemeler "hazır değil" döner: kısa aralıkla birkaç kez sorulur.
          for (let i = 0; i < 20 && d.adim === 'telefon'; i++) {
            try { d.kod = await kopru.yerelKod(); d.hata = ''; ciz2(); return; } catch (e) { if (i === 19) { d.hata = temizHata(e); ciz2(); } }
            await new Promise(r => setTimeout(r, 500));
          }
        };
        ciz2();
        try { await kopru.sihirbazSunucuAc(); } catch (e) { d.hata = temizHata(e); ciz2(); return; }
        if (d.adim !== 'telefon') return;
        tunelBirak = kopru.onYerelTunel?.(x => { const acildi = x?.durum === 'acik' && d.tunel?.durum !== 'acik'; d.tunel = x; if (acildi) kodAl(); else ciz2(); }) || null;
        kopru.yerelTunel?.().then(x => { d.tunel = x; ciz2(); }, () => {});
        await kodAl();
        // Kalan süre yarım dakikada bir yenilenir; yeni telefon eşleşmesi üç saniyede bir yoklanır.
        sayac = setInterval(() => { if (d.kod && !document.hidden) ciz2(); }, 30000);
        const ilkSayi = await kopru.yerelCihazlar().then(l => (l.telefonlar || []).length, () => 0);
        cihazYoklama = setInterval(async () => {
          const n = await kopru.yerelCihazlar().then(l => (l.telefonlar || []).length, () => ilkSayi);
          if (n > ilkSayi && !d.bagli) { d.bagli = true; ciz2(); }
        }, 3000);
      },

      bilgi() {
        govde.innerHTML = `${ust(t('masaustu.sihirbaz.bilgi.baslik'), t('masaustu.sihirbaz.bilgi.alt'))}
          <div class="sihirbaz-bilgi">${guvenlikListesi()}</div>
          ${hataSatiri()}${ayak({ devamMetin: t('masaustu.sihirbaz.bilgi.tamam') })}`;
        baglaGeriDevam(async () => { await kopru.sihirbazBitir(); });
      },
    };

    // Geri / Devam düğmeleri. once: Devam'da önce çalışacak iş (hata olursa adımda kalınır).
    function baglaGeriDevam(once) {
      govde.querySelector('[data-sh-geri]')?.addEventListener('click', () => git(onceki(d.adim)));
      const dv = govde.querySelector('[data-sh-devam]');
      if (!dv) return;
      dv.onclick = async () => {
        dv.disabled = true;
        try { await once?.(); } catch (e) { d.hata = temizHata(e); ciz(); return; }
        if (d.adim === ADIMLAR[ADIMLAR.length - 1]) bitir('yeni'); else git(sonraki(d.adim));
      };
    }

    function ciz() {
      if (kapandi) return;
      Promise.resolve(ADIM[d.adim]()).catch(e => { d.hata = temizHata(e); });
      govde.querySelector('[data-sh-devam]:not([disabled]), button')?.focus({ preventScroll: true });
    }
    ciz();
  });
}
