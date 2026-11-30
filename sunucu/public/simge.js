// Arayüz simgeleri: inline stroke SVG (24'lük çizim alanı, renk currentColor'dan gelir).
import { t } from './dil/dil.js';

const YOL = {
  ana: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  sohbet: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  kutuphane: '<path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z"/><path d="M8 7h6"/>',
  // Dişli (güneşe benzeyen ışınlı çizim kullanılmaz).
  ayarlar: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  kalkan: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  geri: '<path d="M15 18l-6-6 6-6"/>',
  ileri: '<path d="M9 6l6 6-6 6"/>',
  asagi: '<path d="M6 9l6 6 6-6"/>',
  kapat: '<path d="M18 6L6 18M6 6l12 12"/>',
  arti: '<path d="M12 5v14M5 12h14"/>',
  gonder: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  ok: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  yukari: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  ara: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  ekran: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  uzak: '<rect x="2" y="4" width="13" height="10" rx="2"/><path d="M6 18h5M8.5 14v4"/><path d="M18 8a4 4 0 0 1 0 6M20.5 5.5a8 8 0 0 1 0 11"/>',
  rutin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  dosya: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  yayin: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/>',
  // Tezgâh istasyonu: fiyat etiketi (Dolap satışı; Tezgâh'ın kendi logosu da etiket)
  tezgah: '<path d="M3 4.8V11a2 2 0 0 0 .6 1.4l8.2 8.2a1.8 1.8 0 0 0 2.6 0l6.2-6.2a1.8 1.8 0 0 0 0-2.6L12.4 3.6A2 2 0 0 0 11 3H4.8A1.8 1.8 0 0 0 3 4.8z"/><circle cx="8" cy="8" r="1.6"/>',
  // İşçiler: iki kişi (çalışan ekip)
  isciler: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9.5" r="2.6"/><path d="M16.2 14.3A5 5 0 0 1 21 19.5"/>',
  mikrofon: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  resim: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="9.5" r="1.8"/><path d="M21 16l-5.2-5.2a1.5 1.5 0 0 0-2.1 0L5 19.5"/>',
  gorsel: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15.5l-4.5-4.5a1.5 1.5 0 0 0-2.1 0L6 19.5"/>',
  kamera: '<path d="M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>',
  ek: '<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
  belge: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/>',
  ses: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  sesKapali: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l5 6M21 9l-5 6"/>',
  ayar: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  kilit: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  parmak: '<path d="M12 11v4M8 8a6 6 0 0 1 10 4.5c0 2-.4 3.8-1 5.5M6 12c0 2.5.6 4.7 1.6 6.6M12 6a6 6 0 0 0-3 .8M10 11a2 2 0 0 1 4 0c0 3-.5 5.5-1.5 7.5"/>',
  uyari: '<path d="M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  soru: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7M12 17h.01"/>',
  plan: '<path d="M9 4h6v3H9z"/><path d="M15 5h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3M9 12h6M9 16h4"/>',
  geriAl: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  sil: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  kalem: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  tamam: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  gecis: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  yildiz: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  durdur: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  tamEkran: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  kucult: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  yenile: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
  baglanti: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a14.5 14.5 0 0 1 20 0"/><circle cx="12" cy="19.5" r=".8"/>',
  bekle: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  telefon: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  ekip: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 20a6 6 0 0 0-3-5.2"/>',
  izgara: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  klasor: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  disari: '<path d="M12 15V4M7 9l5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>',
  liste: '<path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"/>',
  bildirimler: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
};

// Logo: iç içe geçmiş iki yuvarlak köşeli halka (simge/bridg3-on.svg; halkalar kesişimlerde birbirinin altından geçer).
export const LOGO = '<svg class="logo" width="28" height="28" viewBox="232 232 560 560" aria-hidden="true"><defs><mask id="b3k1"><rect width="1024" height="1024" fill="#fff"/><rect x="533" y="419" width="68" height="66"/></mask><mask id="b3k2"><rect width="1024" height="1024" fill="#fff"/><rect x="423" y="539" width="68" height="66"/></mask></defs><g fill="none" stroke="#D2D2D2" stroke-width="34"><rect x="257" y="352" width="310" height="220" rx="62" mask="url(#b3k1)"/><rect x="457" y="452" width="310" height="220" rx="62" mask="url(#b3k2)"/></g></svg>';

export function simge(ad, boy = 20) {
  return `<svg class="simge" width="${boy}" height="${boy}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${YOL[ad] || ''}</svg>`;
}

// Alt ekranların geri düğmesi; yazı verilirse dönülen yerin adı da görünür ("‹ Ana").
export const geriDugmesi = yazi => `<button class="geri${yazi ? ' yazili' : ''}" type="button" aria-label="${t('ortak.geri')}">${simge('geri', 22)}${yazi ? `<span>${yazi}</span>` : ''}</button>`;
