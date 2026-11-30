// Kural D (kendi kipi): şirket başına tek bağlantı. Saf modül: dosya okumaz, yazmaz; çağıran veriyi verir.
// Anthropic = Claude Code ya da Claude API; OpenAI = Codex CLI ya da OpenAI API / api.openai.com adresli uyumlu bağlantı;
// Google = Gemini CLI ya da Gemini API. OpenRouter, Groq, DeepSeek, Mistral, yerel (Ollama, LM Studio) ve OpenCode ücretsiz
// modelleri bu üç şirketten sayılmaz (şirketsiz). Model seçimi serbesttir; yalnız bağlantı (hesap) sayılır.
'use strict';

const SIRKETLER = Object.freeze(['anthropic', 'openai', 'google']);
const SIRKET_ADLARI = Object.freeze({ anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google' });

// ortak/roller.cjs SAGLAYICILAR adı (ve İşçi ekle satırları) → şirket. opencode, openrouter, yerel şirketsiz.
const SAGLAYICI_SIRKET = Object.freeze({
  claude: 'anthropic', 'claude-api': 'anthropic',
  codex: 'openai', 'openai-api': 'openai',
  gemini: 'google', 'gemini-api': 'google',
});

// OpenAI uyumlu bağlantının adresindeki sunucu adı → şirket. Yalnız bu üç resmi API adresi; gerisi şirketsiz.
const ADRES_SIRKET = Object.freeze({
  'api.openai.com': 'openai',
  'api.anthropic.com': 'anthropic',
  'generativelanguage.googleapis.com': 'google',
});

function sirketSaglayici(saglayici) {
  return Object.hasOwn(SAGLAYICI_SIRKET, String(saglayici || '')) ? SAGLAYICI_SIRKET[saglayici] : null;
}

function sunucuAdi(adres) {
  const s = String(adres || '').trim();
  if (!s) return '';
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/\.$/, ''); } catch { return ''; }
}

function sirketAdres(adres) {
  const ad = sunucuAdi(adres);
  return ad && Object.hasOwn(ADRES_SIRKET, ad) ? ADRES_SIRKET[ad] : null;
}

// Bağlantının şirketi: önce sağlayıcı, sonra adres (openrouter/yerel türlü uyumlu bağlantı api.openai.com'a gidiyorsa OpenAI).
function baglantiSirketi(b = {}) {
  return sirketSaglayici(b.saglayici) || sirketAdres(b.adres || b.base_url || b.baseURL) || null;
}

// baglantilar: sıralı [{ id, saglayici, adres? }]. İlk gelen etkin kalır, aynı şirketten sonrakiler kapatılacaklara girer.
// Döner: { etkin: [...], kapatilacak: [{ ...b, sirket, ilk: <etkin kalanın id'si> }] }.
function cakismalar(baglantilar = []) {
  const ilk = {};
  const etkin = [];
  const kapatilacak = [];
  for (const b of baglantilar || []) {
    if (!b) continue;
    const s = baglantiSirketi(b);
    if (s && ilk[s]) { kapatilacak.push({ ...b, sirket: s, ilk: ilk[s] }); continue; }
    if (s) ilk[s] = b.id || b.saglayici || s;
    etkin.push(b);
  }
  return { etkin, kapatilacak };
}

// Yeni bağlantı (saglayici/adres) eklenmek istendiğinde: aynı şirketten bağlı olan varsa { sirket, ad, mevcut } döner, yoksa null.
// bagli: [{ id, saglayici, adres? }] (bağlı sayılanlar). Aynı bağlantının kendisi (aynı id) çakışma sayılmaz.
function cakisan(yeni, bagli = []) {
  const s = baglantiSirketi(yeni);
  if (!s) return null;
  const m = (bagli || []).find(b => b && b.id !== yeni.id && baglantiSirketi(b) === s);
  return m ? { sirket: s, ad: SIRKET_ADLARI[s], mevcut: m.id || m.saglayici } : null;
}

module.exports = { SIRKETLER, SIRKET_ADLARI, SAGLAYICI_SIRKET, ADRES_SIRKET, sirketSaglayici, sunucuAdi, sirketAdres, baglantiSirketi, cakismalar, cakisan };
