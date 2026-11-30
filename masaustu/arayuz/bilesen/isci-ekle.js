// Ayarlar → "İşçi ekle": Claude Code, Codex CLI, Gemini CLI, OpenCode, Claude API, Gemini API. Her satırda araç bulundu mu,
// giriş (yalnız dosya varlığı), bağlı mı ve Ekle/Kaldır. Claude Code ana yuvadır: düğmesi "Köprüyü kur" bölümüne götürür.
// Aynı şirketten ikinci bağlantı (Kural D) ya da OpenCode abonelik eklentisi (Kural B) varsa satır pasiftir ve nedeni yazılır.
// İşi ana süreç yapar (ana/isci-ekle-ana.js → kopru isci-ekle/isci-kaldir); anahtar ekrana gelmez, çıktı satır satır altta.

import { esc, bildir, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const ADLAR = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI', opencode: 'OpenCode', 'claude-api': 'Claude API', 'gemini-api': 'Gemini API' };

// Satırın alt bilgisi: araç / giriş / bağlantı durumu (düz metin, esc ile basılır).
export function satirAlt(s) {
  const p = [];
  if (s.bulundu !== null) p.push(t(s.bulundu ? 'masaustu.isci.bulundu' : 'masaustu.isci.bulunmadi'));
  if (s.bulundu && s.giris !== null) p.push(t(s.giris ? 'masaustu.isci.giris_var' : 'masaustu.isci.giris_yok'));
  if (s.ucretli) p.push(t('masaustu.isci.ucretli'));
  p.push(s.bagli ? t('masaustu.isci.bagli', { ad: s.ad || ADLAR[s.id] }) : t('masaustu.isci.bagli_degil'));
  return p.join(' · ');
}

export function engelYazisi(e) {
  if (!e) return '';
  if (e.kod === 'sirket') return t('masaustu.isci.engel_sirket', { sirket: e.sirketAd });
  if (e.kod === 'eklenti') return t('masaustu.isci.engel_eklenti', { eklentiler: (e.eklentiler || []).join(', ') });
  return t('masaustu.isci.hata_bilinmeyen');
}

export function satirHtml(s, mesgul = null) {
  const pasif = !s.bagli && !!s.engel;
  const dugme = s.ana
    ? `<button class="dugme kucuk" type="button" data-isci-kur>${esc(t('masaustu.isci.kopruye_git'))}</button>`
    : s.kurulu || s.bagli
      ? `<button class="dugme kucuk" type="button" data-isci-kaldir="${esc(s.id)}"${mesgul ? ' disabled' : ''}>${esc(t(mesgul === s.id ? 'masaustu.isci.kaldiriliyor' : 'masaustu.isci.kaldir'))}</button>`
      : `<button class="dugme kucuk" type="button" data-isci-ekle="${esc(s.id)}"${pasif || mesgul ? ' disabled' : ''}>${esc(t(mesgul === s.id ? 'masaustu.isci.ekleniyor' : 'masaustu.isci.ekle'))}</button>`;
  return `<div class="ayar-satir${pasif ? ' pasif' : ''}" data-isci="${esc(s.id)}"><span><span class="nokta kucuk ${s.bagli ? 'yesil' : ''}"></span>${esc(ADLAR[s.id] || s.id)}<small>${esc(satirAlt(s))}</small>${pasif ? `<small>${esc(engelYazisi(s.engel))}</small>` : ''}</span>${dugme}</div>`;
}

export async function isciEkleAyari(kok, u) {
  if (!kok || !u.kopru.isciDurum) return;
  let mesgul = null;
  const cikti = [];
  const ciz = satirlar => {
    kok.innerHTML = `<p class="ipucu" style="margin:0">${esc(t('masaustu.isci.ipucu'))}</p>${satirlar.map(s => satirHtml(s, mesgul)).join('')}`
      + (cikti.length ? `<pre class="kurulum-cikti">${esc(cikti.slice(-40).join('\n'))}</pre>` : '');
    kok.querySelector('[data-isci-kur]')?.addEventListener('click', () => document.getElementById('kurulumB')?.scrollIntoView({ behavior: 'smooth' }));
    kok.querySelectorAll('[data-isci-ekle]').forEach(b => b.onclick = () => calistir('ekle', b.dataset.isciEkle));
    kok.querySelectorAll('[data-isci-kaldir]').forEach(b => b.onclick = () => calistir('kaldir', b.dataset.isciKaldir));
  };
  const yenile = async () => {
    try { ciz(await u.kopru.isciDurum()); } catch (e) { kok.innerHTML = `<p class="ipucu">${esc(e.message || e)}</p>`; }
  };
  const birak = u.kopru.onIsciCikti?.(({ metin }) => {
    cikti.push(String(metin));
    const p = kok.querySelector('pre.kurulum-cikti');
    if (p) p.textContent = cikti.slice(-40).join('\n');
  });
  async function calistir(is, id) {
    if (mesgul) return;
    mesgul = id;
    cikti.length = 0;
    await yenile();
    try {
      const r = await (is === 'ekle' ? u.kopru.isciEkle(id) : u.kopru.isciKaldir(id));
      bildir(t(is === 'ekle' ? 'masaustu.isci.eklendi' : 'masaustu.isci.kaldirildi', { ad: ADLAR[id] || id }));
      mesgul = null;
      if (r?.satirlar) ciz(r.satirlar); else await yenile();
    } catch (e) {
      mesgul = null;
      hataBildir(e);
      await yenile();
    }
  }
  await yenile();
  return birak;
}
