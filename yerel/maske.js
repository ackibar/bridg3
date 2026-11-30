// Mac'ten sunucuya (ve oradan telefona, bildirimlere) giden metinlerdeki gizli değerleri maskeler:
// API anahtarları, token'lar, parolalar, özel anahtarlar. Kanca ve servis her gövdeyi buradan geçirir.

const KALIPLAR = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g, // Anthropic, OpenAI
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS erişim anahtarı
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/g, // Stripe
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  /\b(?:npm|pypi)_[A-Za-z0-9_-]{20,}/g,
];
// "Bearer xxx", "password=xxx", "ANAHTAR: xxx" gibi: ad kalır, değer gizlenir.
// Düz yazıda yanlış eşleşmesin diye ad ile değer arasında ":" ya da "=" aranır (Bearer hariç).
// "İ" (U+0130) /i ile "i" sayılmaz: şifre adındaki i için [iİ] kullanılır. Tırnaklı değer boşluk içerebilir.
const ATAMA = /((?:password|passwd|parola|ş[iİ]fre|s[iİ]fre|secret|token|api[_-]?key|access[_-]?key|anahtar|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?)((?<=")[^"\n]{8,}(?=")|(?<=')[^'\n]{8,}(?=')|[^\s"'`,;]{8,})/gi;
const BEARER = /(\bbearer\s+)([A-Za-z0-9._~+/=-]{16,})/gi;

function maskeleMetin(s) {
  let m = s;
  for (const k of KALIPLAR) m = m.replace(k, '«gizli»');
  return m.replace(ATAMA, (_, ad) => `${ad}«gizli»`).replace(BEARER, (_, ad) => `${ad}«gizli»`);
}

// Nesnedeki tüm metin değerleri (iç içe) maskelenir; anahtar adları ve sayılar değişmez.
function maskele(v) {
  if (typeof v === 'string') return v.length > 7 ? maskeleMetin(v) : v;
  if (Array.isArray(v)) return v.map(maskele);
  // Soru metinleri cevapların anahtarıdır (AskUserQuestion): değişirse cevap eşleşmez.
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'sorular' ? x : maskele(x)]));
  return v;
}

// İçeriği hiç gönderilmeyecek dosyalar (yalnız adı ve satır sayısı gider).
const GIZLI_DOSYA = /(^|[\\/])(\.env(\..*)?|\.npmrc|\.netrc|\.pypirc|id_[a-z0-9]+|.*\.(pem|key|p12|pfx|keystore)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|ayar\.json|\.dev\.vars)$/i;
const gizliDosyaMi = yol => GIZLI_DOSYA.test(String(yol || ''));

module.exports = { maskele, maskeleMetin, gizliDosyaMi };
