// Araç çağrısı bekçisi (OpenCode ve Codex arka plan işçileri ortak kullanır).
// Olay (22 Eki, #8a12a0c5): zayıf ücretsiz model bridg3-chrome chrome_ac'ı ~50 kez döngüde çağırdı; hata sonrası
// zincir görevi sıradaki modelle baştan çalıştırdı, aynı yan etkiler tekrarlandı. Bu modül:
//  - yanEtkiliMi: salt okuma olmayan araç (chrome_ac/tikla/yaz, dosya yazma, bash…) → hata sonrası zincir durur.
//  - DonguBekcisi: aynı araç aynı (ya da neredeyse aynı) argümanla art arda ESIK'ten fazla çağrılırsa döngü.
//  - satirdanArac: OpenCode düz metin çıktısındaki araç satırını ("| bridg3-chrome_chrome_ac {…}") okur.

'use strict';

const DONGU_ESIGI = 3; // art arda 3'e kadar serbest, 4. çağrıda kesilir
const VARSAYILAN_SURE_DK = 20;

// Salt okuma araçları (ad küçük harfe çevrilip MCP öneki atıldıktan sonra karşılaştırılır).
const SALT_OKUMA = new Set([
  'read', 'glob', 'grep', 'list', 'ls', 'webfetch', 'websearch', 'web_search', 'todoread', 'todowrite', 'codesearch',
  'view_file', 'list_dir', 'grep_search', 'find_by_name', 'read_url_content', 'search_web', 'view_file_outline',
  'chrome_metin', 'chrome_sekmeler', 'chrome_ekran', 'chrome_bekle',
  'gorev_oku', 'gorevler', 'cihazlar', 'kutuphane', 'kutuphane_oku', 'gelen_dosyalar', 'rutinler',
]);
const SALT_OKUMA_KOMUT = /^\s*(git\s+(status|diff|log|show)\b|ls\b|cat\b|grep\b|head\b|tail\b|pwd\b|wc\b|rg\b|find\b(?!.*-(delete|exec)))/;
const KOMUT_ARACLARI = new Set(['bash', 'shell', 'run_command', 'command_execution', 'exec']);

function yalinAd(ad) {
  const s = String(ad || '').trim().toLowerCase();
  const m = /(chrome_(?!chrome_)[a-z_]+)$/.exec(s); // bridg3-chrome_chrome_ac, mcp__bridg3-chrome__chrome_ac
  if (m) return m[1];
  return s.replace(/^mcp__[^_]+(?:-[^_]+)*__/, '').replace(/^.*\./, '');
}

function komutMetni(arg) {
  if (typeof arg === 'string') return arg;
  if (Array.isArray(arg)) return arg.join(' ');
  if (arg && typeof arg === 'object') return String(arg.command ?? arg.cmd ?? arg.CommandLine ?? '');
  return '';
}

function yanEtkiliMi(ad, arg) {
  const a = yalinAd(ad);
  if (!a) return false;
  if (KOMUT_ARACLARI.has(a)) {
    const k = komutMetni(arg).replace(/^\/bin\/(ba|z)?sh\s+-l?c\s+/, '').replace(/^['"]|['"]$/g, '');
    return !(k && SALT_OKUMA_KOMUT.test(k) && !/[;&|>]/.test(k));
  }
  return !SALT_OKUMA.has(a);
}

// "Neredeyse aynı": URL'lerin sorgu/parçası atılır, sayılar ve boşluklar sadeleşir, anahtarlar sıralanır.
function normallestir(arg) {
  const tek = v => {
    if (typeof v === 'string') {
      let s = v.trim().toLowerCase();
      s = s.replace(/https?:\/\/[^\s"']+/g, u => { try { const x = new URL(u); return x.host.replace(/^www\.|^m\./, '') + x.pathname.replace(/\/+$/, ''); } catch { return u; } });
      return s.replace(/\d+/g, '#').replace(/\s+/g, ' ');
    }
    if (Array.isArray(v)) return v.map(tek);
    if (v && typeof v === 'object') return Object.keys(v).sort().reduce((o, k) => { o[k] = tek(v[k]); return o; }, {});
    return v;
  };
  if (typeof arg === 'string') { try { return JSON.stringify(tek(JSON.parse(arg))); } catch { return JSON.stringify(tek(arg)); } }
  return JSON.stringify(tek(arg ?? null));
}

// Dosya düzenleme araçları: bazı işçiler çoğu kez yalnız yolu verir, içerik gelmez. Aynı dosyaya art arda farklı
// düzenlemeler "aynı argüman" görünüp yanlış döngü sayılıyordu (22 Eki, üç görev kesildi). İçerik yoksa eşik geniş.
const DUZENLEME = new Set(['edit_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'edit', 'write', 'patch', 'multiedit']);
const YOL_ANAHTARI = /^(path|file|file_path|filepath|targetfile|target_file|absolutepath)$/i;
const DUZENLEME_ESIK_KATI = 4;
function icerikYok(arg) {
  if (!arg || typeof arg !== 'object' || Array.isArray(arg)) return typeof arg !== 'object';
  return Object.keys(arg).every(k => YOL_ANAHTARI.test(k));
}

class DonguBekcisi {
  constructor({ esik = DONGU_ESIGI } = {}) { this.esik = esik; this.anahtar = null; this.sayi = 0; this.yanEtki = false; this.toplam = 0; }
  // Her araç çağrısında çağrılır; döngüyse { dongu: true, arac, sayi } döner.
  kaydet(ad, arg) {
    if (!ad) return { dongu: false };
    this.toplam++;
    if (yanEtkiliMi(ad, arg)) this.yanEtki = true;
    const anahtar = `${yalinAd(ad)} ${normallestir(arg)}`;
    if (anahtar === this.anahtar) this.sayi++; else { this.anahtar = anahtar; this.sayi = 1; }
    const esik = DUZENLEME.has(yalinAd(ad)) && icerikYok(arg) ? this.esik * DUZENLEME_ESIK_KATI : this.esik;
    return { dongu: this.sayi > esik, arac: yalinAd(ad), sayi: this.sayi };
  }
}

// OpenCode düz metin çıktısının araç satırı: "|  bridg3-chrome_chrome_ac  {"url":…}", "|  Bash  git status",
// "⚙ write path". Araç değilse null.
const YERLESIK = new Set(['bash', 'read', 'write', 'edit', 'patch', 'glob', 'grep', 'list', 'webfetch', 'websearch', 'todowrite', 'todoread', 'task', 'multiedit', 'codesearch']);
function satirdanArac(satir) {
  const s = String(satir || '').replace(/\x1b\[[0-9;]*m/g, '').trim();
  const m = /^(?:[|│┃⚙→✓✗•*]\s*)?([\w.-]+)\s+(.*)$/.exec(s);
  if (!m) return null;
  const [, ad, arg] = m;
  const kucuk = ad.toLowerCase();
  if (YERLESIK.has(kucuk) && /^[|│┃⚙→]/.test(s)) return { ad: kucuk, arg: arg.trim() };
  if (/_/.test(ad) && /^\{.*\}$/.test(arg.trim())) return { ad, arg: arg.trim() };
  return null;
}

// Görev başına toplam süre (dakika): ayar[anahtar] ?? ayar.gorev_sure_dk ?? 20.
function sureDk(ayar = {}, anahtar = 'opencode_sure_dk', varsayilan = VARSAYILAN_SURE_DK) {
  const n = Number(ayar?.[anahtar] ?? ayar?.gorev_sure_dk);
  return n > 0 ? n : varsayilan;
}

const DONGU_MESAJI = (arac, sayi) => `Döngü algılandı: "${arac}" aracı aynı argümanla art arda ${sayi} kez çağrıldı; görev durduruldu.`;

module.exports = { DONGU_ESIGI, VARSAYILAN_SURE_DK, yalinAd, yanEtkiliMi, normallestir, DonguBekcisi, satirdanArac, sureDk, DONGU_MESAJI };
