// Is havuzu form dogrulama, dal adi onerisi ve kademe kisiti mantigi (DOM yok).

export const HAVUZ_ISCILER = ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel'];
// Gizli işçiler (ayar.gizli_isciler; yerel/gizli-isci.js ile aynı varsayılan: Codex). Ana süreçten gelen işçi verisiyle
// güncellenir (isci-mantik isciKartlari); arayüzde yalnız listelerden çıkarır, bağlantıya dokunmaz.
let gizliIsciler = ['Mac-CX', 'Mac-OC2'];
export const gizliIsciAyarla = l => { if (Array.isArray(l)) gizliIsciler = l.slice(); };
export const gizliIsciListesi = () => gizliIsciler.slice();
// Kural A: kendi kipinde tek hesap (ana süreçten girdi.kendi); ek hesap seçenekleri (devir hedefi vb.) gösterilmez.
let tekHesap = false;
export const tekHesapAyarla = v => { tekHesap = v === true; };
export const tekHesapMi = () => tekHesap;
export const gorunenHavuzIscileri = () => HAVUZ_ISCILER.filter(i => !gizliIsciler.includes(i));
// Rozet/kim adı gizli işçiye mi ait (Mac-CX adıyla ya da Codex hesap adıyla).
export const gizliAdMi = ad => { const a = String(ad || ''); return !!a && gizliIsciler.some(g => g === a || (g === 'Mac-CX' && /codex/i.test(a))); };
// OpenCode işçileri (yerel/dagitici.js OPENCODE_ISCILER ile aynı): kademe kısıtı hepsine uygulanır.
export const OPENCODE_ISCILER = ['Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel'];
// Madde 3: kendi kipinde havuz işçileri sabit adlardan değil ana süreçten gelen işçi listesinden ([{ ad, saglayici,
// havuz }], ana/isciler.js isciListesi); dizi yerinde değiştirilir ki içe aktaranlar aynı listeyi görsün.
const HAVUZ_VARSAYILAN = HAVUZ_ISCILER.slice();
const OPENCODE_VARSAYILAN = ['Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel'];
export function havuzIscileriAyarla(liste) {
  if (!Array.isArray(liste)) {
    // Liste yoksa (bizim kipi) varsayılan sabit liste.
    HAVUZ_ISCILER.splice(0, HAVUZ_ISCILER.length, ...HAVUZ_VARSAYILAN);
    OPENCODE_ISCILER.splice(0, OPENCODE_ISCILER.length, ...OPENCODE_VARSAYILAN);
    return;
  }
  const havuz = liste.filter(x => x && x.havuz === true && typeof x.ad === 'string' && !/-(2|OC2)$/i.test(x.ad));
  HAVUZ_ISCILER.splice(0, HAVUZ_ISCILER.length, ...havuz.map(x => x.ad));
  OPENCODE_ISCILER.splice(0, OPENCODE_ISCILER.length, ...havuz.filter(x => ['opencode', 'openrouter', 'yerel'].includes(x.saglayici)).map(x => x.ad));
}
export const HAVUZ_KADEMELER = ['ucuz', 'normal', 'guclu'];
export const HAVUZ_DEPOLAR = ['~/cihaz-koprusu', '~/3d-istasyon'];

const TR_HARITA = {
  '\u00e7': 'c', '\u00c7': 'c',
  '\u011f': 'g', '\u011e': 'g',
  '\u0131': 'i', '\u0130': 'i',
  '\u00f6': 'o', '\u00d6': 'o',
  '\u015f': 's', '\u015e': 's',
  '\u00fc': 'u', '\u00dc': 'u',
};

export function dalOner(baslik, azami = 48) {
  const ham = String(baslik ?? '').trim();
  if (!ham) return '';
  const sade = ham
    .replace(/[\u00e7\u00c7\u011f\u011e\u0131\u0130\u00f6\u00d6\u015f\u015e\u00fc\u00dc]/g, h => TR_HARITA[h] || h)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!sade) return '';
  return sade.slice(0, Math.max(1, azami)).replace(/-+$/g, '');
}

export function dalGecerliMi(dal) {
  const s = String(dal ?? '').trim();
  if (!s || s.length > 80) return false;
  if (s.includes('..') || s.includes('//') || s.endsWith('.lock')) return false;
  if (/^[./-]|[./-]$/.test(s)) return false;
  return /^[a-z0-9][a-z0-9._/-]*$/i.test(s);
}

export function izinliKademeler(kime, ocKademeler) {
  if (!OPENCODE_ISCILER.includes(kime)) return [...HAVUZ_KADEMELER];
  const liste = Array.isArray(ocKademeler)
    ? ocKademeler.filter(k => HAVUZ_KADEMELER.includes(k))
    : [];
  return liste.length ? liste : ['ucuz'];
}

export function kademeSec(kime, kademe, ocKademeler) {
  const izinli = izinliKademeler(kime, ocKademeler);
  return izinli.includes(kademe) ? kademe : izinli[0];
}

export function depoCoz(depo) {
  const s = String(depo ?? '~/cihaz-koprusu').trim().toLowerCase();
  if (!s || s === 'cihaz-koprusu' || s === '~/cihaz-koprusu' || s === 'bridg3') return '~/cihaz-koprusu';
  if (s === '3d-istasyon' || s === '~/3d-istasyon' || s === '3d') return '~/3d-istasyon';
  return null;
}

export function havuzFormDogrula(form, { ocKademeler } = {}) {
  const baslik = String(form?.baslik ?? '').trim();
  if (!baslik) return { gecerli: false, alan: 'baslik', kod: 'baslik_gerekli' };
  const metin = String(form?.metin ?? '').trim();
  if (!metin) return { gecerli: false, alan: 'metin', kod: 'metin_gerekli' };
  const hamKime = String(form?.kime ?? '').trim();
  const kime = !hamKime || hamKime === 'otomatik' ? null : hamKime;
  if (kime !== null && !HAVUZ_ISCILER.includes(kime)) {
    return { gecerli: false, alan: 'kime', kod: 'isci_gecersiz' };
  }
  const kademe = String(form?.kademe ?? 'normal').trim() || 'normal';
  if (!HAVUZ_KADEMELER.includes(kademe)) {
    return { gecerli: false, alan: 'kademe', kod: 'kademe_gecersiz' };
  }
  const izinli = izinliKademeler(kime, ocKademeler);
  if (!izinli.includes(kademe)) {
    return { gecerli: false, alan: 'kademe', kod: 'oc_kademe_kisitli', isci: kime, izinli, oneri: izinli[0] };
  }
  const depo = depoCoz(form?.depo ?? '~/cihaz-koprusu');
  if (!depo) return { gecerli: false, alan: 'depo', kod: 'depo_gecersiz' };
  const hamDal = String(form?.dal ?? '').trim();
  const dal = hamDal || dalOner(baslik);
  if (!dalGecerliMi(dal)) return { gecerli: false, alan: 'dal', kod: 'dal_gecersiz' };
  return { gecerli: true, veri: { baslik, metin, kime, kademe, depo, dal } };
}

export function kisaRapor(metin, azami = 600) {
  const s = String(metin ?? '').trim();
  if (!s) return '';
  return s.length <= azami ? s : `${s.slice(0, Math.max(1, azami - 1)).trimEnd()}\u2026`;
}

export function projeBilgisi(proje) {
  const s = String(proje ?? '').trim().replace(/\\/g, '/');
  if (!s) return { depo: null, dal: null };
  const m = /\/(cihaz-koprusu|3d-istasyon)-wt\/([^/]+)$/.exec(s);
  if (!m) return { depo: null, dal: null };
  return { depo: `~/${m[1]}`, dal: m[2] };
}

export function tokenBilgisi(token) {
  if (!token || typeof token !== 'object' || Array.isArray(token)) return null;
  const sayiMi = v => v != null && v !== '' && Number.isFinite(Number(v));
  const girdi = sayiMi(token.girdi) ? Number(token.girdi) : 0;
  const onbellek_okuma = sayiMi(token.onbellek_okuma) ? Number(token.onbellek_okuma) : 0;
  const onbellek_yazma = sayiMi(token.onbellek_yazma) ? Number(token.onbellek_yazma) : 0;
  const cikti = sayiMi(token.cikti) ? Number(token.cikti) : 0;
  const parcaVar = ['girdi', 'onbellek_okuma', 'onbellek_yazma', 'cikti'].some(k => sayiMi(token[k]));
  const toplam = sayiMi(token.toplam)
    ? Number(token.toplam)
    : (parcaVar ? girdi + onbellek_okuma + onbellek_yazma + cikti : null);
  if (toplam == null) return null;
  return { girdi, onbellek_okuma, onbellek_yazma, cikti, toplam };
}
