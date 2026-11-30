// Sohbet listesinin arama kutusu (listenin üstünde, tek arama): yazdıkça liste süzülür. Başlıklar hemen arayüzde,
// içerik (mesaj metinleri) kısa bir beklemeden sonra ana süreçte aranır (ana/oturum-ara.js); içerikte eşleşen satırın
// altında kısa parça görünür. Kısayollar: ⌘K / Ctrl+K
// her yerden (uygulama.js Sohbet'e geçirir), ⌘F / Ctrl+F oturum paneli odaktayken. Esc temizler, Enter ilk sonucu açar,
// aşağı ok ilk satıra iner.

import { esc } from '../ortak.js';
import { kelimeler, vurguAraliklari } from './oturum-listesi-duzen.js';

const BEKLEME_MS = 180;

// kutu: arama girdisi; panel: oturum paneli (⌘F burada geçerli); liste: #liste; degisti(): listeyi yeniden çizer.
export function oturumArama(u, { kutu, panel, liste, degisti }) {
  let sorgu = '', icerik = new Map(), sira = 0, beklemede = false, zaman = null;
  const mac = u.kopru.platform === 'darwin';

  async function icerikAra() {
    const n = ++sira, q = sorgu;
    let l = [];
    try { l = await u.kopru.oturumAra(q); } catch {}
    if (n !== sira) return; // arada yeni harf yazıldı
    beklemede = false;
    icerik = new Map(l.map(x => [x.oturum, x]));
    degisti();
  }
  function yaz(v) {
    sorgu = v;
    clearTimeout(zaman);
    sira++; // yoldaki eski sonuç uygulanmaz
    if (!kelimeler(sorgu).length) { beklemede = false; icerik = new Map(); degisti(); return; }
    beklemede = true;
    degisti(); // başlık eşleşmeleri hemen; önceki içerik sonuçları yeni sonuç gelene dek kalır (liste zıplamaz)
    zaman = setTimeout(icerikAra, BEKLEME_MS);
  }
  kutu.addEventListener('input', () => yaz(kutu.value));
  kutu.addEventListener('keydown', e => {
    if (e.key === 'Escape' && kutu.value) { e.preventDefault(); e.stopPropagation(); kutu.value = ''; yaz(''); }
    else if (e.key === 'Enter') { e.preventDefault(); liste.querySelector('[data-ac]')?.click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); liste.querySelector('[data-ac]')?.focus(); }
  });
  // ⌘F yalnız oturum paneli odaktayken (sohbet bölmesindeki metin kutusunun kendi davranışı bozulmasın).
  panel.addEventListener('keydown', e => {
    if ((mac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); odakla(); }
  });
  function odakla() { kutu.focus(); kutu.select(); }

  // İçerik eşleşmesinde satırın altındaki kısa parça (eşleşen kelimeler vurgulu).
  function parcaHtml(metin) {
    const k = kelimeler(sorgu);
    let h = '', i = 0;
    for (const [b, s] of vurguAraliklari(metin, k)) { h += `${esc(metin.slice(i, b))}<mark>${esc(metin.slice(b, s))}</mark>`; i = s; }
    return h + esc(metin.slice(i));
  }

  return { sorgu: () => sorgu, icerik: () => icerik, araniyor: () => beklemede, odakla, parcaHtml };
}
