// Otomatik model seçimi ve mesaj yanındaki küçük model etiketi.
// Ayar açıkken ve kullanıcı elle model seçmemişken: kısa/basit mesajlar Sonnet, kod/uzun işler Opus ile yanıtlanır.

export const KISA_MODEL = 'sonnet';
export const UZUN_MODEL = 'opus';
export const UCUZ_MODEL = 'haiku';

export const AZAMI_KISA_UZUNLUK = 160;
export const AZAMI_KISA_KELIME = 25;
export const AZAMI_KISA_SATIR = 2;

const VARSAYILAN_ADLAR = {
  opus: 'Opus',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
  fable: 'Fable',
};

const htmlKacir = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function asciiKucult(metin) {
  return String(metin || '')
    .toLowerCase()
    .replace(/\u0131/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const KOD_SOZCUKLERI = /\b(function|const|let|var|import|export|require|class|async|await|return|try|catch|typeof|interface|struct|def|fn)\b/;
const KOD_ISARETLERI = /`|=>|[{}[\];]/;
const DOSYA_DESENI = /(?:^|\s)(?:\/[\w.-]+\/|~\/|\.\/|\.\.\/)|[\w-]+\.(?:js|mjs|cjs|ts|tsx|jsx|py|json|css|html|md|sh|sql|yml|yaml|toml|rs|go|java|kt|swift|c|cpp|h)\b/i;
const KOMUT_HATA_DESENI = /\b(npm|node|git|wrangler|docker|pytest|cargo|TypeError|ReferenceError|SyntaxError|Error:|at\s+[\w.$]+\s*\()/i;
const UZUN_IS_KELIMELERI = /\b(kod|code|implement|uygula|duzelt|fix|debug|hata|bug|refactor|yaz|write|ekle|add|olustur|create|degistir|modify|guncelle|update|sil|remove|delete|tasarla|design|mimari|analiz|analyze|incele|review|optimize|commit|merge|branch|fonksiyon|bilesen|component|modul|module|endpoint|veritabani|database|sql|script|betik|regex|algoritma)\b/;

export function kodBelirtisiVarMi(metin) {
  const s = String(metin || '').trim();
  if (!s) return false;
  if (KOD_ISARETLERI.test(s) || KOD_SOZCUKLERI.test(s) || DOSYA_DESENI.test(s) || KOMUT_HATA_DESENI.test(s)) {
    return true;
  }
  const norm = asciiKucult(s);
  return UZUN_IS_KELIMELERI.test(norm);
}

export function mesajTuruCoz(metin, { ekSayisi = 0 } = {}) {
  if (Number(ekSayisi) > 0) return 'kod_uzun';
  const s = String(metin || '').trim();
  if (!s) return 'kisa_basit';
  const satirlar = s.split(/\r?\n/).filter(x => x.trim());
  const kelimeler = s.split(/\s+/).filter(Boolean);
  if (s.length > AZAMI_KISA_UZUNLUK || kelimeler.length > AZAMI_KISA_KELIME || satirlar.length > AZAMI_KISA_SATIR) {
    return 'kod_uzun';
  }
  if (kodBelirtisiVarMi(s)) return 'kod_uzun';
  return 'kisa_basit';
}

export function otomatikModelSec(metin, { otomatikAcik = false, elleSecildi = false, mevcutModel = UZUN_MODEL, ekSayisi = 0 } = {}) {
  const varsayilan = mevcutModel || UZUN_MODEL;
  if (!otomatikAcik) {
    return { model: varsayilan, otomatik: false, neden: 'kapali' };
  }
  if (elleSecildi) {
    return { model: varsayilan, otomatik: false, neden: 'elle' };
  }
  const tur = mesajTuruCoz(metin, { ekSayisi });
  const model = tur === 'kod_uzun' ? UZUN_MODEL : KISA_MODEL;
  return { model, otomatik: true, neden: tur };
}

export function modelEtiketiHtml(model, modelAdlari = {}) {
  const k = String(model || '').trim();
  if (!k) return '';
  const ad = modelAdlari[k] || VARSAYILAN_ADLAR[k] || k;
  return `<span class="mesaj-model" data-mesaj-model="${htmlKacir(k)}">${htmlKacir(ad)}</span>`;
}
