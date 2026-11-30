// Sohbetin altındaki "Arka planda çalışıyor" alanı: tur bitse de süren arka plan alt ajanları (Agent, run_in_background)
// ve gönderilen görevler (gorev_gonder, kopru havuz dagit). Durum (saf, testli) ile görünüm (HTML dizesi) ayrıdır; sohbet.js olay, gorev ve
// html çağırır, alanı kendisi yerleştirir. Ayar "sade" iken hiçbir şey izlenmez ve gösterilmez (eski davranış).
// Görev durumu sohbet.js'teki mevcut görev yoklamasından (4 sn, yalnız izlenen iş varken) gelir.
import { BITTI } from './gorev-takip.js';
import { kac, hesapSinifi, sureYazi, iscidenAlan } from './durum-adimlar.js';
import { modelEtiket } from './model-etiket.js';
import { gizliAdMi } from './havuz-mantik.js';
import { degisinceYaz } from './cizim-zamanlama.mjs';

export const EN_COK_ISCI = 3;
export const SOLMA_MS = 3000; // biten (yeşil tikli) satır bu kadar kalır; hata satırı tıklanana dek durur

// adayi: Agent çağrıları (girdide run_in_background yazmasa da claude ajanı arka planda başlatabilir; bu ancak sonuçtaki
// async_launched ile bilinir). Sonuç gelince arka planda başlayan ajan buradan künyesiyle listeye girer.
// eklenen: bu sohbetin `havuz ekle` ile eklediği havuz kayıtları; `havuz dagit` başka sohbetlerin işlerini de gönderse yalnız bunlar görünür.
export const yeniIsciler = () => ({ liste: [], gorevBekle: new Map(), altBekle: new Map(), adayi: new Map(), eklenen: new Set() });

const bul = (d, id) => d.liste.find(i => i.id === id);
const bitir = (i, simdi, durum) => { if (i && i.durum === 'suren') { i.durum = durum; i.bit = simdi; } };
const dolu = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v));

// Görev künyesi: işi alan hesap ve makine sonuçtan (gerçek adıyla); girdide yazmayan alan sonuçtan tamamlanır.
const gorevKunyesi = (k, g) => {
  const hesap = g.hesap || k.hesap;
  return dolu({ kim: k.kim || (g.kime !== hesap ? g.kime : g.makine), is: k.is, model: k.model, hesap });
};

// Bir sohbet olayını arka plan durumuna uygular. opt.hesap: oturumun hesap adı; opt.gecmis: döküm yeniden okunuyor;
// opt.canli: süreç hâlâ çalışıyor (geçmişte bitiş yazılmamış alt ajan hâlâ sürüyor olabilir).
export function isciOlayUygula(d, e, simdi = Date.now(), opt = {}) {
  const gecmis = !!opt.gecmis;
  switch (e.tur) {
    case 'arac': {
      if (e.alt?.arka) {
        const k = iscidenAlan(e, opt.hesap) || {};
        // Geçmişte bitiş ancak alt-bitti ile bilinir; künye orada eşlenir.
        if (gecmis) d.altBekle.set(e.id, k);
        else d.liste.push({ id: e.id, tur: 'alt', k, durum: 'suren', bas: simdi });
      } else if (e.alt) d.adayi.set(e.id, iscidenAlan(e, opt.hesap) || {});
      else if (e.isci) d.gorevBekle.set(e.id, iscidenAlan(e, opt.hesap) || {});
      break;
    }
    case 'arac-sonuc': {
      const aday = d.adayi.get(e.id);
      d.adayi.delete(e.id);
      // Agent sonucu async_launched: ajan arka planda başladı; bitişi alt-bitti (task_notification) ile gelir.
      if (aday && e.alt?.durum === 'arka' && !gecmis && !bul(d, e.id)) d.liste.push({ id: e.id, tur: 'alt', k: aday, durum: 'suren', bas: simdi });
      // run_in_background ile 'arac'ta listeye giren ajan hiç başlamadıysa (izin reddi, araç hatası: sonuç is_error) bitişi
      // (alt-bitti) asla gelmez; satır sonsuza dek "sürüyor" kalmasın diye düşer.
      if (e.hata && e.alt?.durum !== 'arka') d.liste = d.liste.filter(i => !(i.id === e.id && i.tur === 'alt' && i.durum === 'suren'));
      const k = d.gorevBekle.get(e.id);
      d.gorevBekle.delete(e.id);
      if (k) for (const id of e.eklenen || []) d.eklenen.add(id); // `ekle && dagit` zincirinde dagit hata verse de ekleme olmuştur
      // Geçmişte görevin bitip bitmediği bilinmez: satır gizli (dogrula) açılır, ilk görev yoklaması karar verir.
      const yeni = (id, gorevId, kunye) => d.liste.push({ id, tur: 'gorev', gorevId, k: kunye, durum: 'suren', bas: simdi, ...(gecmis ? { dogrula: true } : {}) });
      if (k && e.gorev && !e.hata) yeni(e.id, e.gorev.id, gorevKunyesi(k, e.gorev));
      // Havuz dağıtımı (Bash: kopru havuz dagit): gönderilen her iş ayrı satır; görev yoklaması gorev_gonder'deki gibi izler.
      // Sohbet havuza iş eklediyse yalnız onlar; eşleşecek ekleme yoksa (yalnız dagit) gönderilenlerin hepsi.
      const bizim = h => !d.eklenen.size || !h.kayit || d.eklenen.has(h.kayit);
      if (k && e.havuz && !e.hata) for (const h of e.havuz) if (bizim(h) && !d.liste.some(i => i.gorevId === h.id)) {
        yeni(`${e.id}:${h.id}`, h.id, dolu({ kim: h.kime, is: h.is || k.is, model: h.model || k.model, hesap: h.hesap || k.hesap }));
      }
      break;
    }
    case 'alt-bitti': {
      if (gecmis) {
        // Geçmişte alt-bitti, arac-sonuc'tan önce gelir (alt-ajan.js gecmisiZenginlestir): künye adaydan da alınır.
        const k = d.altBekle.get(e.id) || d.adayi.get(e.id);
        d.altBekle.delete(e.id); d.adayi.delete(e.id);
        // Dökümde task_notification, alt ajan dosyasından türeyen "durdu"dan sonra gelebilir: bitiş kesinse satır düşer.
        if (e.durum !== 'durdu') d.liste = d.liste.filter(i => !(i.id === e.id && i.tur === 'alt'));
        // Süre: dökümün ilk–son satır farkı; çalışan ajanda son satır ≈ şimdi, o yüzden başlangıç yaklaşık bulunur.
        if (k && e.durum === 'durdu' && opt.canli) d.liste.push({ id: e.id, tur: 'alt', k, durum: 'suren', bas: simdi - (e.sure || 0) });
      } else bitir(bul(d, e.id), simdi, e.durum === 'hata' ? 'hata' : 'bitti');
      break;
    }
    // Süreç kapanınca arka plan alt ajanı silinmez: bitişi (alt-bitti) yeniden başlayan süreçte gelebilir. Satır "kapali"
    // işaretlenir; yeni süreç başlayıp bir tur bitişine dek haber gelmezse ajanın akıbeti bilinemez, satır düşer (uydurma "sürüyor" yok).
    case 'kapandi':
      d.liste = d.liste.filter(i => i.tur === 'alt' && i.durum !== 'bitti');
      for (const i of d.liste) if (i.durum === 'suren') i.kapali = true;
      d.gorevBekle.clear(); d.altBekle.clear(); d.adayi.clear(); break;
    case 'basladi': for (const i of d.liste) if (i.kapali) i.yeniSurec = true; break;
    case 'bitti': if (!gecmis) d.liste = d.liste.filter(i => !(i.kapali && i.yeniSurec && i.durum === 'suren')); break;
  }
  return d;
}

// Görev yoklamasının aldığı görev listesi: sonuçlanan (bitti/hata/reddedildi/iptal) görevler işaretlenir.
// Geçmişten gelen (dogrula) satır: görev sürüyorsa görünür olur, sonuçlanmışsa ya da listede yoksa (son 24 saatin dışı) sessizce düşer.
export function gorevleriUygula(d, gorevler = [], simdi = Date.now()) {
  const gelen = new Set();
  for (const g of gorevler || []) {
    gelen.add(String(g.id));
    const i = d.liste.find(x => x.tur === 'gorev' && x.durum === 'suren' && x.gorevId === String(g.id));
    if (!i) continue;
    // İşçi gerçek modelini (görev kaydına yazılmış) başladığında bildirir; satır henüz bilinmeyen modeli bu yoklamayla alır.
    if (g.model && g.model !== i.k?.model) i.k = { ...i.k, model: g.model };
    if (i.dogrula) {
      if (BITTI.includes(g.durum)) { isciKapat(d, i.id); continue; }
      delete i.dogrula;
      if (Number.isFinite(g.olusma)) i.bas = g.olusma;
    }
    if (BITTI.includes(g.durum)) bitir(i, simdi, g.durum === 'bitti' ? 'bitti' : 'hata');
  }
  d.liste = d.liste.filter(i => !i.dogrula || gelen.has(i.gorevId));
  return d;
}

// Biten (yeşil) satırlar SOLMA_MS sonra düşer.
export function solanlariAyikla(d, simdi) {
  d.liste = d.liste.filter(i => i.durum !== 'bitti' || simdi - i.bit < SOLMA_MS);
  return d;
}

export const isciKapat = (d, id) => { d.liste = d.liste.filter(i => i.id !== id); return d; };

// Görünüm: en yeni EN_COK_ISCI satır; kalanı "+N işçi daha". Hiç satır yoksa boş dize (alan çizilmez).
// ana: tur süren ana oturum ({ kim, model, hesap, bas }); işçilerin üstünde ayrı satır, "+N daha" sayısına girmez.
export function gorunum(d, { t, simdi = Date.now(), ondalik = ',', ana = null, sabitSure = false } = {}) {
  // Gizli işçinin (ayar.gizli_isciler, varsayılan Codex) satırı görünmez.
  const liste = d.liste.filter(i => !i.dogrula && !gizliAdMi(i.k?.kim) && !gizliAdMi(i.k?.hesap)); // geçmişten gelen, henüz yoklanmamış görev görünmez
  if (!liste.length && !ana) return '';
  const gorunen = liste.slice(-EN_COK_ISCI);
  const daha = liste.length - gorunen.length;
  return `<div class="isci-baslik">${kac(t('masaustu.sohbet.isci_arka_plan'))}</div>`
    + (ana ? satirHtml({ id: 'ana', tur: 'ana', durum: 'suren', bas: ana.bas, k: { kim: ana.kim, model: ana.model, hesap: ana.hesap } }, simdi, t, ondalik, sabitSure) : '')    + gorunen.map(i => satirHtml(i, simdi, t, ondalik, sabitSure)).join('')
    + (daha ? `<div class="alt-satir">${kac(t('masaustu.sohbet.adim_isci_daha', { n: daha }))}</div>` : '');
}

const TIK_SVG = '<svg class="simge" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
function satirHtml(i, simdi, t, ondalik, sabitSure) {
  const bitti = i.durum !== 'suren';
  const k = i.k || {};
  const ikon = bitti ? (i.durum === 'hata' ? '!' : TIK_SVG) : '';
  const ad = k.kim ? `<span class="isci-ad">${kac(k.kim)}</span>` : '';
  const is = k.is ? `<span class="ne">${k.kim ? '· ' : ''}${kac(k.is)}</span>` : (ad ? '' : `<span class="ne">${kac(t(i.tur === 'gorev' ? 'masaustu.sohbet.isci_gorev' : 'masaustu.sohbet.isci_alt'))}</span>`);
  const rozet = `${k.model ? `<span class="rozet" title="${kac(k.model)}">${kac(modelEtiket(k.model))}</span>` : ''}${k.hesap ? `<span class="rozet ${hesapSinifi(k.hesap)}">${kac(k.hesap)}</span>` : ''}`;
  const sure = bitti ? sureYazi((i.bit || simdi) - i.bas, t, ondalik) : sabitSure ? '' : sureYazi(simdi - i.bas, t, ondalik, true);
  const kapat = i.durum === 'hata' ? ` data-kapat="${kac(i.id)}" title="${kac(t('masaustu.sohbet.isci_kapat'))}"` : '';
  return `<div class="isci-satir ${i.durum}"${kapat}><i>${ikon}</i><span class="kim">${ad}${is}${rozet}</span><span class="s"${!bitti ? ` data-bas="${i.bas}"` : ''}>${kac(sure)}</span></div>`;
}

// sohbet.js'e bağlanan ince katman. ayar: () => 'adimlar' | 'sade'; hesapAdi: g => oturumun hesap etiketi ('' olabilir).
export function durumIsciler({ t, ayar, dil = () => 'tr', hesapAdi = () => '', simdi = () => Date.now() }) {
  const acik = () => ayar() !== 'sade';
  const ondalik = () => (dil() === 'en' ? '.' : ',');
  const durum = g => (g.arkaIsci ??= yeniIsciler());
  const gorevSuren = g => !!g.arkaIsci?.liste.some(i => i.tur === 'gorev' && i.durum === 'suren');
  return {
    olay(g, e, opt = {}) {
      if (!acik()) return;
      if (e.tur === 'basladi') g.anaModel = e.model || null; // oturumun gerçek modeli (süreç başlangıç olayı); yoksa etiket boş kalır, eski tur modeli taşınmaz
      if (e.tur === 'bitti') g.anaModel = null;
      isciOlayUygula(durum(g), e, simdi(), { hesap: hesapAdi(g), ...opt });
    },
    // Görev yoklamasında: izlenen (süren) gönderilmiş görev var mı; yoksa yoklama durur.
    gorevIzleniyor: g => acik() && gorevSuren(g),
    gorevler(g, liste) { if (acik() && g.arkaIsci) gorevleriUygula(g.arkaIsci, liste, simdi()); },
    kapat(g, id) { if (g.arkaIsci) isciKapat(g.arkaIsci, id); },
    saatGerekli: g => !!g.mesgul || !!g.arkaIsci?.liste.some(i => i.durum === 'suren' || i.durum === 'bitti'),
    // Alanın HTML'i (boş: çizilmez). Süresi dolan yeşil satırlar burada düşer.
    // Tur süren (g.mesgul) ana oturum da bir satır olur; tur bitince satır kalkar.
    sureleriYenile(el) {
      for (const s of el.querySelectorAll('.s[data-bas]')) degisinceYaz(s, 'textContent', sureYazi(simdi() - Number(s.dataset.bas), t, ondalik(), true));
    },
    html(g, { sabitSure = false } = {}) {
      if (!g.mesgul) g.anaBas = null; // sade ayarında da: tur sürmüyorsa sonraki turda süre eskiden saymaz
      if (!acik()) return '';
      if (g.mesgul) g.anaBas ??= simdi();
      if (!g.arkaIsci && !g.mesgul) return '';
      const hesap = hesapAdi(g);
      const ana = g.mesgul ? { kim: t('masaustu.sohbet.isci_ana'), model: g.anaModel || '', hesap, bas: g.anaBas } : null;
      solanlariAyikla(durum(g), simdi());
      return gorunum(durum(g), { t, simdi: simdi(), ondalik: ondalik(), ana, sabitSure });
    },
  };
}
