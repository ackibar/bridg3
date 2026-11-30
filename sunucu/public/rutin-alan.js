// Rutin kaydının imzalanan alanları ve okunur zaman metni (telefon tarafı, saf işlevler).
// mcp/rutin-ortak.js rutinAlanlari ve zamanMetni ile birebir aynı sonucu vermeli: telefon bu alanların
// kanonik JSON özetini imzalar, işçi kendi hesapladığıyla karşılaştırır (mcp/rutin.test.js denetler).
// zamanMetni etkin dilde; Türkçesi (varsayılan) eklentininkiyle birebir aynıdır.

import { t, tarih, saat, etkinDil } from './dil/dil.js';

export const MODELLER = ['opus', 'sonnet', 'haiku', 'fable'];
export const EFORLAR = ['low', 'medium', 'high', 'xhigh', 'max'];
// Gün adları Intl'den (Pazartesi = 0): 1 Ocak 2024 pazartesi.
export const gunAdi = (i, bicim = 'long') => tarih(Date.UTC(2024, 0, 1 + i, 12), { weekday: bicim, timeZone: 'UTC' });

// Formdan gelen değerleri sunucunun saklayacağı biçime getirir (rutinTemizle'nin telefondaki karşılığı;
// geçersiz değer sunucuda reddedilir).
export function rutinBicimle(g) {
  const z = { tur: g.zaman.tur, saat: g.zaman.saat };
  if (z.tur === 'haftalik' || z.tur === 'aylik') z.gun = Number(g.zaman.gun);
  return {
    id: g.id, ad: String(g.ad || '').trim(), metin: String(g.metin || '').trim(), zaman: z, saat_dilimi: g.saat_dilimi || 'Europe/Istanbul',
    kime: g.kime === 'otomatik' || !g.kime ? 'otomatik' : String(g.kime).trim(),
    model: MODELLER.includes(g.model) ? g.model : null, efor: EFORLAR.includes(g.efor) ? g.efor : null,
    kutuphane: [...new Set((g.kutuphane || []).map(String).filter(x => /^[0-9a-f]{16}$/.test(x)))].slice(0, 10),
    bildir: g.bildir !== false, onay_iste: !!g.onay_iste, acik: g.acik !== false,
  };
}

// İmzalanan alanlar: null yerine '' (kanonik JSON'da null olmasın).
export const rutinAlanlari = r => ({
  id: r.id, ad: r.ad, metin: r.metin, zaman: r.zaman, saat_dilimi: r.saat_dilimi, kime: r.kime,
  model: r.model || '', efor: r.efor || '', kutuphane: r.kutuphane || [], bildir: !!r.bildir, onay_iste: !!r.onay_iste, acik: !!r.acik,
});

// Ayın günü: Türkçe ek son rakamın okunuşuna uyar (1'i, 2'si, 6'sı, 20'si); İngilizce sıra sayısı (1st, 2nd, 3rd).
const EK = { 0: 'u', 1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u' };
const SIRA_EK = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
const ingSira = new Intl.PluralRules('en-US', { type: 'ordinal' });
const ayinGunu = g => (etkinDil() === 'tr' ? `${g}'${g === 20 ? 'si' : EK[g % 10]}` : `${g}${SIRA_EK[ingSira.select(g)]}`);
// "09:00" saklanır; Türkçede olduğu gibi, öbür dillerde Intl saat biçimiyle (9:00 AM).
const saatYaz = s => {
  if (etkinDil() === 'tr' || !/^\d\d:\d\d$/.test(s || '')) return s;
  return saat(Date.UTC(2024, 0, 1, Number(s.slice(0, 2)), Number(s.slice(3))), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
};
export function zamanMetni(z) {
  if (!z) return '';
  if (z.tur === 'saatlik') return t('rutin.zaman.saatlik', { dk: z.saat.slice(3) });
  const gun = z.tur === 'haftalik' ? gunAdi(z.gun - 1) : z.tur === 'aylik' ? ayinGunu(z.gun) : undefined;
  return t(`rutin.zaman.${z.tur}`, { gun, saat: saatYaz(z.saat) });
}
