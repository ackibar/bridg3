// Sohbet listesinin üstündeki "Kaldığın işler": başka cihazda bırakılan işler (sunucu + Google Drive). Satıra tıklayınca
// notla yeni sohbet açılır; Drive'da tam döküm varsa "Tam geçmiş" aynı oturumu bu cihazda sürdürür. Klasörün bu cihazdaki
// karşılığı yoksa klasör sorulur ve eşleme kaydedilir; taşınabilir disk takılı değilse beklenir, takılınca kendiliğinden açılır.

import { esc, once, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { gorunurKayitlar, durumEtiketi, devamEylemi, altSatir, YENILEME_MS, gizliMi, yenilenmeliMi } from './kaldigin-mantik.js';

const DISK_YOKLAMA_MS = 5000;
// Bölüm katlanır; varsayılan kapalı (oturum listesine yer kalsın), son seçim hatırlanır.
const DEPO = 'bridg3.kaldigin.acik';

// yuva: kök öğe; o: { oturumAc(oturum), notlaBaslat(r) }.
export function kaldiginIsler(yuva, u, o) {
  if (!yuva || !u.kopru.kaldiginIsler) return { yenile() {}, birak() {} };
  let liste = [];
  const bekleyen = new Map(); // oturum → { tam } (disk takılınca açılacak)
  let diskZamanlayici = null;
  let yenilemeZamanlayici = null;
  let sonCanli = 0;
  const belge = typeof document === 'undefined' ? null : document;
  let acik = false;
  try { acik = window.localStorage.getItem(DEPO) === '1'; } catch {}

  function ciz() {
    const l = gorunurKayitlar(liste);
    yuva.hidden = !l.length;
    if (!l.length) { yuva.innerHTML = ''; return; }
    yuva.innerHTML = `<div class="kaldigin gorev-grubu${acik ? ' acik' : ''}"><button type="button" class="gg-bas" data-kaldigin-katla aria-expanded="${acik}"><span class="gg-ok" aria-hidden="true"></span><span class="gg-ad">${esc(t('masaustu.kaldigin.baslik'))}</span><span class="gg-sayi">${l.length}</span></button>
      ${!acik ? '' : `<div class="gg-liste">${l.map(k => {
        const d = durumEtiketi(k, t);
        return `<div class="o-sat kaldigin-sat"><button class="o" type="button" data-kaldigin="${esc(k.oturum)}" title="${esc(t('masaustu.kaldigin.notla_devam_ipucu'))}">
          <b><span class="o-ad">${esc(k.baslik || t('masaustu.sohbet.oturum'))}</span></b><span>${esc(altSatir(k, once))}</span>
          ${d ? `<span class="kaldigin-durum ${d.tur}">${esc(d.metin)}</span>` : ''}</button>
          <span class="kaldigin-eylem">${k.tamGecmis ? `<button type="button" class="dugme kucuk" data-kaldigin-tam="${esc(k.oturum)}" title="${esc(t('masaustu.kaldigin.tam_ipucu'))}">${esc(t('masaustu.kaldigin.tam'))}</button>` : ''}
          <button type="button" class="dugme kucuk" data-kaldigin-bitir="${esc(k.oturum)}" title="${esc(t('masaustu.kaldigin.kaldir'))}" aria-label="${esc(t('masaustu.kaldigin.kaldir'))}">×</button></span></div>`;
      }).join('')}</div>`}</div>`;
    yuva.querySelector('[data-kaldigin-katla]').onclick = () => {
      acik = !acik;
      try { window.localStorage.setItem(DEPO, acik ? '1' : '0'); } catch {}
      ciz();
    };
    yuva.querySelectorAll('[data-kaldigin]').forEach(b => b.onclick = () => devam(b.dataset.kaldigin, { tam: false }));
    yuva.querySelectorAll('[data-kaldigin-tam]').forEach(b => b.onclick = () => devam(b.dataset.kaldiginTam, { tam: true }));
    yuva.querySelectorAll('[data-kaldigin-bitir]').forEach(b => b.onclick = async () => {
      try { await u.kopru.kaldiginIsBitir(b.dataset.kaldiginBitir); liste = liste.filter(k => k.oturum !== b.dataset.kaldiginBitir); ciz(); } catch (e) { hataBildir(e); }
    });
  }

  async function yenile() {
    // Pencere/sekme gizliyken sunucuya ve diske hiç gidilmez (uyanınca tazelenir).
    if (gizliMi(belge)) return liste;
    try {
      const r = await u.kopru.kaldiginIsler();
      liste = Array.isArray(r?.liste) ? r.liste : [];
    } catch { liste = []; }
    ciz();
    return liste;
  }

  async function devam(oturum, { tam = false, hedefCwd = null } = {}) {
    try {
      const r = await u.kopru.kaldiginIsDevam(oturum, { tam, ...(hedefCwd ? { hedefCwd } : {}) });
      const eylem = devamEylemi(r);
      if (eylem === 'oturum-ac') { bekleyen.delete(oturum); await o.oturumAc(r.oturum); }
      else if (eylem === 'notla-baslat') { bekleyen.delete(oturum); await o.notlaBaslat(r); }
      else if (eylem === 'klasor-sor') {
        bildir(t('masaustu.kaldigin.klasor_sor', { yol: r.kaynak || '' }));
        const hedef = await u.kopru.klasorSec();
        if (!hedef) return;
        if (r.kaynak) await u.kopru.yolEslemeEkle(r.kaynak, hedef);
        return devam(oturum, { tam, hedefCwd: hedef });
      } else if (eylem === 'disk-bekle') {
        bildir(t('masaustu.kaldigin.disk_yok', { etiket: r.etiket }));
        bekleyen.set(oturum, { tam });
        diskBekle();
      } else bildir(t('masaustu.kaldigin.bulunamadi'), { hata: true });
    } catch (e) { hataBildir(e); }
  }

  // Disk bekleyen iş varken 5 sn'de bir yoklanır; disk takılınca iş kendiliğinden açılır.
  function diskBekle() {
    if (diskZamanlayici) return;
    diskZamanlayici = setInterval(async () => {
      if (!bekleyen.size) { clearInterval(diskZamanlayici); diskZamanlayici = null; return; }
      if (gizliMi(belge)) return;
      const l = await yenile();
      for (const [oturum, x] of [...bekleyen]) {
        const k = l.find(y => y.oturum === oturum);
        if (!k) { bekleyen.delete(oturum); continue; }
        if (k.diskTakili) { bekleyen.delete(oturum); await devam(oturum, x); }
      }
    }, DISK_YOKLAMA_MS);
  }

  function yenilemeyiDur() {
    if (yenilemeZamanlayici) { clearInterval(yenilemeZamanlayici); yenilemeZamanlayici = null; }
  }
  function yenilemeyiKur() {
    if (yenilemeZamanlayici || gizliMi(belge)) return;
    yenilemeZamanlayici = setInterval(yenile, YENILEME_MS);
    yenile();
  }
  // Gizliyken zamanlayıcı tamamen durur; görünür olunca hemen bir tur atıp yeniden kurulur.
  function gorunurlukDegisti() {
    if (gizliMi(belge)) yenilemeyiDur();
    else yenilemeyiKur();
  }
  if (belge?.addEventListener) belge.addEventListener('visibilitychange', gorunurlukDegisti);
  yenilemeyiKur();

  return {
    yenile,
    // Canlı olay çok sık gelirse ağ turu 30 sn'de bir birleştirilir; gizliyken hiç gidilmez.
    canliOlay() {
      const simdi = Date.now();
      if (!yenilenmeliMi({ belge, sonCanli, simdi })) return;
      sonCanli = simdi;
      yenile();
    },
    birak() {
      yenilemeyiDur();
      if (diskZamanlayici) clearInterval(diskZamanlayici);
      if (belge?.removeEventListener) belge.removeEventListener('visibilitychange', gorunurlukDegisti);
    },
  };
}
