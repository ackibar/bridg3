// Bildirim Merkezi: aynı kullanıcının bütün cihazlarından (Mac, Mac-2, Windows, işçiler) gelen bildirimler
// (görev bitti, onay bekliyor, izin isteği, hata, kanca engeli, disk uyarısı vb.) tek listede, cihaz rozetiyle.
// Okundu bilgisi sunucuda cihazlar arası eşittir; onay bekleyenler listeden doğrudan onaylanabilir / reddedilebilir.

import { bildir, durumHapi, esc, hataBildir, makineRozeti, once } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { olayDinle } from '/ortak/canli.js';
import {
  FILTRELER,
  bildirimleriSuz,
  cihazRozetiMetni,
  cihazSecenekleri,
  bildirimEylemleri,
  bildirimOzeti,
} from '../bilesen/bildirim-mantik.js';

const YOKLAMA_MS = 30 * 1000;

const FILTRE_ANAHTAR = {
  hepsi: 'masaustu.bildirimler.filtre.hepsi',
  okunmamis: 'masaustu.bildirimler.filtre.okunmamis',
  onay: 'masaustu.bildirimler.filtre.onay',
  gorev: 'masaustu.bildirimler.filtre.gorev',
  hata: 'masaustu.bildirimler.filtre.hata',
  uyari: 'masaustu.bildirimler.filtre.uyari',
};

const TUR_ANAHTAR = {
  onay: 'masaustu.bildirimler.tur.onay',
  gorev: 'masaustu.bildirimler.tur.gorev',
  hata: 'masaustu.bildirimler.tur.hata',
  bekci: 'masaustu.bildirimler.tur.bekci',
  disk: 'masaustu.bildirimler.tur.disk',
  uyari: 'masaustu.bildirimler.tur.uyari',
  oturum: 'masaustu.bildirimler.tur.oturum',
  guvenlik: 'masaustu.bildirimler.tur.guvenlik',
  fatura: 'masaustu.bildirimler.tur.fatura',
};

const DURUM_ANAHTAR = {
  onaylandi: 'masaustu.bildirimler.durum.onaylandi',
  reddedildi: 'masaustu.bildirimler.durum.reddedildi',
  basladi: 'masaustu.bildirimler.durum.basladi',
  bitti: 'masaustu.bildirimler.durum.bitti',
};

const DURUM_RENK = {
  bekliyor: 'turuncu',
  onaylandi: 'yesil',
  basladi: 'mavi',
  bitti: 'yesil',
  reddedildi: 'kirmizi',
  hata: 'kirmizi',
};

export function bildirimSatirHtml(b, { mesgul = false, simdi = Date.now() } = {}) {
  const rozetMetni = cihazRozetiMetni(b);
  const okunmamis = !b.okundu;
  const turKey = TUR_ANAHTAR[b.tur] || 'masaustu.bildirimler.tur.uyari';
  const turMetin = t(turKey);
  const durumKey = DURUM_ANAHTAR[b.durum];
  const durumMetin = b.durum === 'bekliyor' ? t('masaustu.bildirimler.tur.onay') : (durumKey ? t(durumKey) : '');
  const durumRenk = DURUM_RENK[b.durum] || (b.tur === 'hata' || b.tur === 'bekci' ? 'kirmizi' : (b.tur === 'disk' ? 'turuncu' : ''));
  const ey = bildirimEylemleri(b);
  const kapali = mesgul ? ' disabled' : '';
  const zaman = Number(b.guncel || b.olusma) || simdi;

  const cihazHtml = `<span class="bildirim-cihaz">${makineRozeti(rozetMetni)}</span>`;
  const turHtml = `<span class="bildirim-tur">${esc(turMetin)}</span>`;
  const durumHtml = durumMetin ? durumHapi(durumMetin, durumRenk) : '';
  const okunmamisNokta = okunmamis ? '<span class="bildirim-nokta"></span>' : '';

  const dugmeler = [];
  if (ey.onayla) {
    const karar = ey.baslatMi ? 'basla' : 'izin';
    const etiket = ey.baslatMi ? t('masaustu.bildirimler.eylem.baslat') : t('masaustu.bildirimler.eylem.onayla');
    const sinif = ey.baslatMi ? 'turuncu' : 'mavi';
    dugmeler.push(`<button class="dugme ${sinif} kucuk" type="button" data-bildirim-karar="${karar}"${kapali}>${esc(etiket)}</button>`);
  }
  if (ey.hepIzin) {
    dugmeler.push(`<button class="dugme yesil kucuk" type="button" data-bildirim-karar="hep"${kapali}>${esc(t('masaustu.bildirimler.eylem.hep'))}</button>`);
  }
  if (ey.reddet) {
    dugmeler.push(`<button class="dugme bos-d kucuk" type="button" data-bildirim-karar="reddet"${kapali}>${esc(t('masaustu.bildirimler.eylem.reddet'))}</button>`);
  }
  if (ey.oturumaGit) {
    dugmeler.push(`<button class="dugme metin-d kucuk" type="button" data-bildirim-oturum="${esc(b.oturum)}"${kapali}>${esc(t('masaustu.bildirimler.eylem.oturuma_git'))}</button>`);
  } else if (ey.goreveGit) {
    dugmeler.push(`<button class="dugme metin-d kucuk" type="button" data-bildirim-gorev="${esc(b.gorevId)}"${kapali}>${esc(t('masaustu.bildirimler.eylem.goreve_git'))}</button>`);
  }
  if (ey.okunduYap && !String(b.id || '').startsWith('yerel-izin:')) {
    dugmeler.push(`<button class="dugme metin-d kucuk" type="button" data-bildirim-oku="${esc(b.id)}"${kapali}>${esc(t('masaustu.bildirimler.okundu_yap'))}</button>`);
  }

  return `<article class="bildirim-satir${okunmamis ? ' okunmamis' : ''}${ey.bekleyenOnay ? ' bekliyor' : ''}" data-bildirim-id="${esc(b.id)}">
    <div class="bildirim-ust">
      <div class="bildirim-sol">${okunmamisNokta}${cihazHtml}${turHtml}${durumHtml}</div>
      <span class="bildirim-zaman">${esc(once(zaman, simdi))}</span>
    </div>
    <h3 class="bildirim-baslik">${esc(b.baslik || turMetin)}</h3>
    ${b.govde ? `<p class="bildirim-govde">${esc(b.govde)}</p>` : ''}
    ${dugmeler.length ? `<div class="satir bildirim-eylemler">${dugmeler.join('')}</div>` : ''}
  </article>`;
}

export function bildirimlerEkrani(kok, u) {
  kok.innerHTML = '<div class="serit"></div><div class="kaydir"><div class="sayfa bildirimler-sayfa"></div></div>';
  const sayfa = kok.querySelector('.sayfa');
  let son = null, istek = 0, zaman = null;
  let etkinFiltre = 'hepsi';
  let etkinCihaz = 'hepsi';
  const mesgul = new Set();

  function kayitBul(id) {
    return (son?.bildirimler || []).find(x => x.id === id) || null;
  }

  function ciz() {
    if (!son) return;
    const liste = Array.isArray(son.bildirimler) ? son.bildirimler : [];
    const ozet = bildirimOzeti(liste);
    const cihazlar = cihazSecenekleri(liste, son.cihazlar || []);
    if (etkinCihaz !== 'hepsi' && !cihazlar.some(c => c.ad === etkinCihaz)) etkinCihaz = 'hepsi';
    const suzulen = bildirimleriSuz(liste, { filtre: etkinFiltre, cihaz: etkinCihaz });
    const simdi = Number(son.simdi) || Date.now();
    const okunmamisSunucu = liste.some(b => !b.okundu && !String(b.id || '').startsWith('yerel-izin:'));

    const filtreDugmeleri = FILTRELER.map(k =>
      `<button type="button" role="radio" data-bildirim-filtre="${k}" aria-checked="${etkinFiltre === k}">${esc(t(FILTRE_ANAHTAR[k]))}</button>`
    ).join('');

    const cihazOpts = [`<option value="hepsi"${etkinCihaz === 'hepsi' ? ' selected' : ''}>${esc(t('masaustu.bildirimler.cihaz.hepsi'))}</option>`]
      .concat(cihazlar.map(c => `<option value="${esc(c.ad)}"${etkinCihaz === c.ad ? ' selected' : ''}>${esc(c.ad)} (${c.toplam})</option>`))
      .join('');

    const bosMetin = liste.length ? t('masaustu.bildirimler.bos_filtre') : t('masaustu.bildirimler.bos');

    sayfa.innerHTML = `<header class="is-ust bildirim-ust-baslik">
      <div class="bildirim-baslik-satir">
        <div>
          <h1>${esc(t('masaustu.bildirimler.baslik'))}</h1>
          <p class="ipucu bildirim-altbaslik">${esc(t('masaustu.bildirimler.alt'))}</p>
        </div>
        <div class="satir">
          ${okunmamisSunucu ? `<button class="dugme bos-d kucuk" type="button" data-hepsi-oku>${esc(t('masaustu.bildirimler.tumu_okundu'))}</button>` : ''}
          <button class="dugme metin-d kucuk" type="button" data-bildirim-yenile>${esc(t('masaustu.bildirimler.yenile'))}</button>
        </div>
      </div>
      <div class="is-serit bildirim-serit">
        <div class="is-ozet-kutu ${ozet.okunmamis ? 'canli' : ''}"><b>${ozet.okunmamis}</b><span>${esc(t('masaustu.bildirimler.okunmamis_sayisi', { n: ozet.okunmamis }))}</span></div>
        <div class="is-ozet-kutu ${ozet.bekleyenOnay ? 'uyari' : ''}"><b>${ozet.bekleyenOnay}</b><span>${esc(t('masaustu.bildirimler.onay_sayisi', { n: ozet.bekleyenOnay }))}</span></div>
        <div class="bildirim-filtreler">
          <span class="secim" role="radiogroup" aria-label="${esc(t('masaustu.bildirimler.baslik'))}">${filtreDugmeleri}</span>
          <label class="bildirim-cihaz-secim">
            <select data-bildirim-cihaz aria-label="${esc(t('masaustu.bildirimler.cihaz.hepsi'))}">${cihazOpts}</select>
          </label>
        </div>
      </div>
    </header>
    <section class="bolumcuk bildirim-bolum">
      ${suzulen.length
        ? `<div class="bildirim-liste">${suzulen.map(b => bildirimSatirHtml(b, { mesgul: mesgul.has(b.id), simdi })).join('')}</div>`
        : `<p class="ipucu">${esc(bosMetin)}</p>`}
    </section>`;
  }

  sayfa.addEventListener('click', async e => {
    const filtreBtn = e.target.closest('[data-bildirim-filtre]');
    if (filtreBtn) {
      etkinFiltre = filtreBtn.dataset.bildirimFiltre || 'hepsi';
      ciz();
      return;
    }
    const yenileBtn = e.target.closest('[data-bildirim-yenile]');
    if (yenileBtn) {
      await yenile();
      return;
    }
    const hepsiBtn = e.target.closest('[data-hepsi-oku]');
    if (hepsiBtn) {
      hepsiBtn.disabled = true;
      try {
        await u.kopru.bildirimOku({ hepsi: true });
        await yenile();
      } catch (err) { hataBildir(err); ciz(); }
      return;
    }
    const okuBtn = e.target.closest('[data-bildirim-oku]');
    if (okuBtn) {
      const id = okuBtn.dataset.bildirimOku;
      if (!id) return;
      mesgul.add(id);
      ciz();
      try {
        await u.kopru.bildirimOku({ id });
        await yenile();
      } catch (err) { hataBildir(err); } finally { mesgul.delete(id); ciz(); }
      return;
    }
    const oturumBtn = e.target.closest('[data-bildirim-oturum]');
    if (oturumBtn) {
      u.git?.('sohbet', { anahtar: oturumBtn.dataset.bildirimOturum });
      return;
    }
    const gorevBtn = e.target.closest('[data-bildirim-gorev]');
    if (gorevBtn) {
      u.git?.('sohbet');
      return;
    }
    const kararBtn = e.target.closest('[data-bildirim-karar]');
    if (kararBtn) {
      const satir = kararBtn.closest('[data-bildirim-id]');
      const id = satir?.dataset.bildirimId;
      const kayit = kayitBul(id);
      const karar = kararBtn.dataset.bildirimKarar;
      if (!id || !kayit || !karar || kararBtn.disabled) return;
      mesgul.add(id);
      ciz();
      try {
        await u.kopru.bildirimOnay({
          id: kayit.id,
          izinId: kayit.izinId,
          gorevId: kayit.gorevId,
          erisimId: kayit.erisimId,
          sohbetAnahtar: kayit.sohbetAnahtar,
          yerelSohbet: kayit.yerelSohbet,
          ozetHash: kayit.ozetHash,
          govde: kayit.govde,
          karar,
        });
        bildir(karar === 'reddet' || karar === 'red' ? t('masaustu.bildirimler.red_iletildi') : t('masaustu.bildirimler.onay_iletildi'));
        await yenile();
      } catch (err) {
        bildir(t('masaustu.bildirimler.islem_hatasi', { neden: String(err?.message || err) }), { hata: true });
      } finally {
        mesgul.delete(id);
        ciz();
      }
    }
  });

  sayfa.addEventListener('change', e => {
    const sel = e.target.closest('[data-bildirim-cihaz]');
    if (!sel) return;
    etkinCihaz = sel.value || 'hepsi';
    ciz();
  });

  async function yenile() {
    const n = ++istek;
    try {
      const v = await u.kopru.bildirimListe();
      if (n !== istek) return;
      son = v;
      u.bildirimRozetGuncelle?.(v);
      ciz();
    } catch (err) {
      if (n !== istek) return;
      if (son) hataBildir(err);
      else sayfa.innerHTML = `<header><h1>${esc(t('masaustu.bildirimler.baslik'))}</h1></header><p class="ipucu">${esc(t('masaustu.bildirimler.islem_hatasi', { neden: String(err?.message || err) }))}</p>`;
    }
  }

  const etkinMi = () => !kok.hidden && !document.hidden;
  document.addEventListener('visibilitychange', () => { if (etkinMi()) yenile(); });
  u.kopru.onBildirimler?.(() => {
    yenile();
  });
  olayDinle(o => {
    if (!o || o.tur !== 'degisti') return;
    if (!o.kaynak || o.kaynak === 'bildirim' || o.kaynak === 'gorev') {
      yenile();
    }
  });

  sayfa.innerHTML = `<header><h1>${esc(t('masaustu.bildirimler.baslik'))}</h1></header><p class="ipucu">${esc(t('masaustu.bildirimler.bos'))}</p>`;

  return {
    goster() {
      yenile();
      zaman ||= setInterval(() => { if (etkinMi()) yenile(); }, YOKLAMA_MS);
    },
    canli() { if (etkinMi()) yenile(); },
  };
}
