// Model adi donusumu icin saf mantik (DOM yok; telefon ve masaustu ortak kullanir).
// Masaustu bu dosyayi /ortak/isci-mantik.js yolundan okur.

export const MODEL_ADI = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' };

// Model kimligini okunur kisa ada cevirir:
// opus/sonnet/haiku/fable, claude-opus-5-5 -> "Opus", gemini-4-argon-medium -> "Argon Medium".
export function modelAdi(m) {
  if (!m) return '';
  const s = String(m).trim().toLowerCase();
  if (!s) return '';
  if (MODEL_ADI[s]) return MODEL_ADI[s];
  const claude = /^claude-([a-z]+)/.exec(s);
  if (claude) return MODEL_ADI[claude[1]] || (claude[1][0].toUpperCase() + claude[1].slice(1));
  const temiz = s.replace(/^gemini-(?:[\d.]+-)?/, '').replace(/\[.*$/, '');
  return temiz.split(/[-_\s]+/).filter(Boolean).map(k => k[0].toUpperCase() + k.slice(1)).join(' ');
}

export const isciModelAdi = modelAdi;
