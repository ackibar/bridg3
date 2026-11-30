// Claude'un seçenekli sorusu (AskUserQuestion): sohbet akışında tıklanabilir kart. Her soru için seçenek düğmeleri
// (çoklu seçimde birden fazla), "Diğer" serbest metni; Cevapla ile cevaplar ana sürece gider (kopru.sohbetCevap →
// motor.soruYanit: izin + updatedInput.answers). Reddet izin reddidir. Telefondaki soru kartıyla aynı cevap biçimi:
// { "<soru metni>": "<etiket>" }, birden çok seçim ve Diğer metni ", " ile birleşir.

import { esc, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';
import { cevaplariTopla } from './soru-mantik.js';

const bloklar = sorular => sorular.map((q, i) => `<fieldset class="soru-blok" data-soru="${i}"${q.multiSelect ? ' data-coklu="1"' : ''}>
  <legend>${q.header ? `<span class="soru-bas">${esc(q.header)}</span>` : ''}<span class="soru-metin">${esc(q.question)}</span></legend>
  ${q.multiSelect ? `<small class="soru-ipucu">${t('masaustu.soru.coklu')}</small>` : ''}
  <div class="soru-secenekler" role="${q.multiSelect ? 'group' : 'radiogroup'}">${(q.options || []).map((o, n) => `<button type="button" class="soru-secenek" role="${q.multiSelect ? 'checkbox' : 'radio'}" aria-checked="false" data-etiket="${esc(o.label)}">
    <span class="soru-no">${n + 1}</span><span class="soru-yazi"><b>${esc(o.label)}</b>${o.description && o.description !== o.label ? `<small>${esc(o.description)}</small>` : ''}</span></button>`).join('')}</div>
  <input class="soru-diger" type="text" maxlength="2000" placeholder="${esc(t('masaustu.soru.diger'))}" aria-label="${esc(t('masaustu.soru.diger'))}">
</fieldset>`).join('');

// Kartı akışa ekler ve bağlar. o: { ekle(html) → öğe, anahtar() → sohbet anahtarı, kopru, kapat(yazı) (izin kartı gibi kapanır) }.
// e: izin olayı; sorular yoksa (pencere yenilendi) ana süreçten alınır. Döner: kart öğesi (g.izinler'e girer).
export function soruKarti(e, { ekle, anahtar, kopru, kapat }) {
  const n = ekle(`<div class="izin-k soru-k" data-izin-id="${esc(e.id)}">
    <div class="satir"><span class="nokta turuncu"></span><b>${t('masaustu.soru.baslik')}</b></div>
    <div class="soru-bloklar"></div>
    <div class="satir"><button class="dugme turuncu kucuk" type="button" data-soru-gonder>${t('masaustu.soru.cevapla')}</button><button class="dugme bos-d kucuk" type="button" data-soru-red>${t('ortak.reddet')}</button></div></div>`);
  let sorular = Array.isArray(e.sorular) ? e.sorular : null;
  const kap = n.querySelector('.soru-bloklar');
  const ciz = () => { kap.innerHTML = sorular?.length ? bloklar(sorular) : `<div class="eylem">${esc(e.ozet || e.arac)}</div>`; };
  ciz();
  // Cevapla, her soru için bir seçenek seçilene ya da yazılana kadar soluk kalır.
  const hazirMi = () => [...kap.querySelectorAll('.soru-blok')].every(b => b.querySelector('.soru-secenek[aria-checked="true"]') || b.querySelector('.soru-diger').value.trim());
  const durumCiz = () => {
    if (n.classList.contains('karar')) return;
    n.querySelector('[data-soru-gonder]').classList.toggle('hazir-degil', !sorular?.length || !hazirMi());
    kap.querySelectorAll('.soru-diger').forEach(x => x.classList.toggle('dolu', !!x.value.trim()));
  };
  kap.addEventListener('click', () => setTimeout(durumCiz));
  kap.addEventListener('input', durumCiz);
  if (!sorular) kopru.sohbetSorular(anahtar(), e.id).then(q => { if (q?.length && !n.classList.contains('karar')) { sorular = q; ciz(); durumCiz(); } }).catch(() => {});

  kap.addEventListener('click', ev => {
    const b = ev.target.closest('.soru-secenek');
    if (!b || n.classList.contains('karar')) return;
    const blok = b.closest('.soru-blok');
    const acik = b.getAttribute('aria-checked') !== 'true';
    if (!blok.dataset.coklu) {
      blok.querySelectorAll('.soru-secenek').forEach(x => x.setAttribute('aria-checked', 'false'));
      blok.querySelector('.soru-diger').value = '';
    }
    b.setAttribute('aria-checked', String(acik));
  });
  // Tek seçimli soruda Diğer'e yazmak seçili seçeneği bırakır; Enter cevaplar.
  kap.addEventListener('input', ev => {
    const blok = ev.target.closest('.soru-blok');
    if (blok && !blok.dataset.coklu && ev.target.value.trim()) blok.querySelectorAll('.soru-secenek').forEach(x => x.setAttribute('aria-checked', 'false'));
  });
  kap.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('.soru-diger') && !ev.isComposing) { ev.preventDefault(); gonder(); } });

  const dugmeler = acik => n.querySelectorAll('button, input').forEach(x => { x.disabled = !acik; });
  async function gonder() {
    if (!sorular?.length || n.classList.contains('karar')) return;
    const secimler = [...kap.querySelectorAll('.soru-blok')].map(b => ({
      secilen: [...b.querySelectorAll('.soru-secenek[aria-checked="true"]')].map(x => x.dataset.etiket), diger: b.querySelector('.soru-diger').value }));
    const r = cevaplariTopla(sorular, secimler);
    if (r.eksik) return hataBildir(new Error(t('masaustu.soru.cevaplanmadi', { soru: r.eksik.header || r.eksik.question })));
    dugmeler(false);
    // Ana süreç kartı izin-karar olayıyla da kapatır; kapanış yazısı ondan önce hazır olsun.
    n.dataset.kapanis = `${t('masaustu.soru.cevaplandi')}: ${Object.values(r.cevaplar).join(' · ')}`;
    try { await kopru.sohbetCevap(anahtar(), e.id, r.cevaplar); kapat(n.dataset.kapanis); }
    catch (x) { delete n.dataset.kapanis; dugmeler(true); hataBildir(x); }
  }
  n.querySelector('[data-soru-gonder]').onclick = gonder;
  durumCiz();
  n.querySelector('[data-soru-red]').onclick = async () => {
    dugmeler(false);
    try { await kopru.sohbetIzin(anahtar(), e.id, 'red'); kapat(t('ortak.reddedildi')); }
    catch (x) { dugmeler(true); hataBildir(x); }
  };
  return n;
}
