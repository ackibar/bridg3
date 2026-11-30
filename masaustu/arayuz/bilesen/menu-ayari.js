// Sol simge menüsündeki istasyonların sırası ve görünürlüğü (Ayarlar → "Menü").
// Çekirdek bölümler üstte, istasyonlar ince çizgiden sonra kullanıcının seçtiği sırada,
// Diğer, Ayarlar ve kullanım simgesi ise her zaman en altta kalır.

import { esc, simge, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

export const ISTASYONLAR = ['yayin', 'tezgah'];

// Ek bölümler (modül bayrakları; ortak/moduller.cjs): ayar.moduller etkin değerleri ana süreçten gelir. Alan yoksa hepsi açık sayılır.
export const MODULLER = ['tezgah', 'yayin_merkezi', 'finans', 'premiere'];
const ISTASYON_MODUL = { tezgah: 'tezgah', yayin: 'yayin_merkezi' };
export const modulAcik = (ayar, ad) => ayar?.moduller?.[ISTASYON_MODUL[ad] || ad] !== false;

export function istasyonSiraCoz(sira) {
  const temiz = Array.isArray(sira) ? [...new Set(sira.filter(x => ISTASYONLAR.includes(x)))] : [];
  for (const id of ISTASYONLAR) if (!temiz.includes(id)) temiz.push(id);
  return temiz;
}

export function istasyonGizliCoz(gizli) {
  return Array.isArray(gizli) ? [...new Set(gizli.filter(x => ISTASYONLAR.includes(x)))] : [];
}

export function gorunurIstasyonlar(ayar) {
  const gizli = new Set(istasyonGizliCoz(ayar?.istasyonGizli));
  return istasyonSiraCoz(ayar?.istasyonSira).filter(id => !gizli.has(id) && modulAcik(ayar, id));
}

export function istasyonTasi(sira, id, yon) {
  const liste = istasyonSiraCoz(sira);
  const i = liste.indexOf(id);
  const hedef = i + (yon === 'yukari' || yon === -1 ? -1 : 1);
  if (i < 0 || hedef < 0 || hedef >= liste.length) return liste;
  [liste[i], liste[hedef]] = [liste[hedef], liste[i]];
  return liste;
}

export function istasyonGorunurlukDegistir(gizli, id, acik) {
  if (!ISTASYONLAR.includes(id)) return istasyonGizliCoz(gizli);
  const kume = new Set(istasyonGizliCoz(gizli));
  if (acik) kume.delete(id);
  else kume.add(id);
  return [...kume];
}

// Sol menüde istasyon düğmelerini ve üstlerindeki ayracı günceller; çekirdek bölümlere ve en alttaki
// Diğer / Ayarlar / kullanım düğmelerine dokunmaz.
export function istasyonMenusuCiz(menu, u) {
  menu.querySelectorAll('.menu-ayrac').forEach(el => el.remove());
  for (const id of ISTASYONLAR) menu.querySelector(`[data-bolum="${id}"]`)?.remove();
  const gorunur = gorunurIstasyonlar(u.ayar);
  if (!gorunur.length) return;
  const onune = menu.querySelector('.dm-dugme') || menu.querySelector('[data-bolum="ayarlar"]') || menu.querySelector('.kp-dugme') || null;
  const ayrac = document.createElement('span');
  ayrac.className = 'menu-ayrac';
  ayrac.setAttribute('aria-hidden', 'true');
  menu.insertBefore(ayrac, onune);
  for (const id of gorunur) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.bolum = id;
    const ad = t(`masaustu.bolum.${id}`);
    b.setAttribute('aria-label', ad);
    b.title = ad;
    b.innerHTML = simge(id, 22);
    if (u.simdiki === id) b.classList.add('secili');
    b.onclick = () => u.git(id);
    menu.insertBefore(b, onune);
  }
}

export function menuAyari(kok, u) {
  if (!kok) return;
  function ciz() {
    const sira = istasyonSiraCoz(u.ayar?.istasyonSira).filter(id => modulAcik(u.ayar, id));
    const gizli = new Set(istasyonGizliCoz(u.ayar?.istasyonGizli));
    kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.ayarlar.menu.ipucu'))}</p>`
      + sira.map((id, i) => {
        const ad = t(`masaustu.bolum.${id}`);
        const acik = !gizli.has(id);
        return `<div class="ayar-satir" data-menu-istasyon="${id}">
          <span class="satir">${simge(id, 18)}<span>${esc(ad)}</span></span>
          <span class="satir">
            <button class="dugme kucuk" type="button" data-istasyon-yukari="${id}"${i === 0 ? ' disabled' : ''} title="${esc(t('masaustu.ayarlar.menu.yukari'))}" aria-label="${esc(t('masaustu.ayarlar.menu.yukari'))}">↑</button>
            <button class="dugme kucuk" type="button" data-istasyon-asagi="${id}"${i === sira.length - 1 ? ' disabled' : ''} title="${esc(t('masaustu.ayarlar.menu.asagi'))}" aria-label="${esc(t('masaustu.ayarlar.menu.asagi'))}">↓</button>
            <span class="secim" role="radiogroup" aria-label="${esc(ad)}">${[true, false].map(v =>
              `<button type="button" role="radio" aria-checked="${acik === v}" data-istasyon-goster="${id}" data-acik="${v}">${esc(t(v ? 'masaustu.ayarlar.menu.goster' : 'masaustu.ayarlar.menu.gizle'))}</button>`).join('')}</span>
          </span>
        </div>`;
      }).join('')
      + `<p class="ipucu" style="margin:12px 0 0">${esc(t('masaustu.moduller.baslik'))}: ${esc(t('masaustu.moduller.ipucu'))}</p>`
      + MODULLER.map(m => {
        const acik = modulAcik(u.ayar, m);
        return `<div class="ayar-satir" data-modul="${m}"><span>${esc(t(`masaustu.moduller.${m}`))}</span>
          <span class="secim" role="radiogroup" aria-label="${esc(t(`masaustu.moduller.${m}`))}">${[true, false].map(v =>
            `<button type="button" role="radio" aria-checked="${acik === v}" data-modul-ayar="${m}" data-acik="${v}">${esc(t(v ? 'masaustu.ayarlar.acik' : 'masaustu.ayarlar.kapali'))}</button>`).join('')}</span></div>`;
      }).join('');

    kok.querySelectorAll('[data-modul-ayar]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      try {
        u.ayar = await u.kopru.ayarYaz({ moduller: { [b.dataset.modulAyar]: b.dataset.acik === 'true' } });
        u.menuCiz?.();
        ciz();
      } catch (e) { hataBildir(e); }
    });

    kok.querySelectorAll('[data-istasyon-goster]').forEach(b => b.onclick = async () => {
      if (b.getAttribute('aria-checked') === 'true') return;
      const yeniGizli = istasyonGorunurlukDegistir(u.ayar?.istasyonGizli, b.dataset.istasyonGoster, b.dataset.acik === 'true');
      try {
        u.ayar = await u.kopru.ayarYaz({ istasyonGizli: yeniGizli });
        u.menuCiz?.();
        ciz();
      } catch (e) { hataBildir(e); }
    });

    const tasi = async (id, yon) => {
      const yeniSira = istasyonTasi(u.ayar?.istasyonSira, id, yon);
      try {
        u.ayar = await u.kopru.ayarYaz({ istasyonSira: yeniSira });
        u.menuCiz?.();
        ciz();
      } catch (e) { hataBildir(e); }
    };
    kok.querySelectorAll('[data-istasyon-yukari]').forEach(b => b.onclick = () => tasi(b.dataset.istasyonYukari, 'yukari'));
    kok.querySelectorAll('[data-istasyon-asagi]').forEach(b => b.onclick = () => tasi(b.dataset.istasyonAsagi, 'asagi'));
  }
  ciz();
}
