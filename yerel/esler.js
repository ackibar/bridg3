'use strict';
// Köprü yuvaları (ESLER) ve `kopru katil` ad → yuva eşlemesi; kopru.js'ten ayrıldı ki yan etkisiz test edilebilsin.
// Kural A: kendi kipinde (KIMLIK.kendiPaketi) tek hesap vardır. İkinci Claude hesabı (~/.claude-ikinci, profil 2) ve ikinci
// OpenCode veri dizini (~/.opencode-2, oc2 yuvası) yalnız bizim kipinde kurulur; kendi kipinde -2 / -OC2 adları reddedilir.

const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');
const ROLLER = require('../ortak/roller.cjs');

function vscodeYollari(platform = process.platform, env = process.env) {
  return platform === 'win32'
    ? [path.win32.join(env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'), path.win32.join(env.LOCALAPPDATA || '', 'Programs', 'VS Code 2', 'Code.exe')]
    : ['/Applications/Visual Studio Code.app', '/Applications/VS Code 2.app'];
}

function eslerKur({ ev, platform = process.platform, env = process.env, kendi = KIMLIK.kendiPaketi() } = {}) {
  const VSCODE = vscodeYollari(platform, env);
  const ikinci = ROLLER.ikinciHesapAcikMi(kendi);
  return [
    { kopru: KIMLIK.veriKoku(ev), claude: path.join(ev, '.claude'), vscode: VSCODE[0], varsayilan: true },
    // İkinci Claude hesabı (yalnız bizim kipinde).
    ...(ikinci ? [{ kopru: KIMLIK.kopruDizini('2', ev), claude: path.join(ev, '.claude-ikinci'), vscode: VSCODE[1], profil: 2 }] : []),
    // Gemini CLI (abonelik girişi, ~/.gemini OAuth): hook yok, görevi servis `gemini -p` ile yürütür (gm-baslat.js).
    { kopru: KIMLIK.kopruDizini('gm', ev), tur: 'gemini' },
    // Codex (OpenAI Codex CLI): hook yok, görevi servis `codex exec` ile yürütür (codex.js), MCP ~/.codex/config.toml'a
    // eklenir (codex-ayar.js).
    { kopru: KIMLIK.kopruDizini('cx', ev), tur: 'codex' },
    // OpenCode (ücretsiz modeller): hook yok, görevi servis `opencode run` ile yürütür (opencode-arka.js).
    { kopru: KIMLIK.kopruDizini('oc', ev), tur: 'opencode' },
    // İkinci OpenCode hesabı (yalnız bizim kipinde): kimlik bilgisi ayrı XDG_DATA_HOME'da, birinciyle karışmaz.
    ...(ikinci ? [{ kopru: KIMLIK.kopruDizini('oc2', ev), tur: 'opencode', isci: 'Mac-OC2', ocVeri: path.join(ev, '.opencode-2', 'data') }] : []),
    // OpenRouter: yalnız OpenRouter ücretsiz modelleri, ayrı kuyruk ve sayaç; OpenCode verisini kullanır.
    { kopru: KIMLIK.kopruDizini('or', ev), tur: 'opencode', isci: 'Mac-OR' },
    // Yerel MLX işçisi; ayrı köprü dizini ve tek eşzamanlı görev.
    { kopru: KIMLIK.kopruDizini('yerel', ev), tur: 'opencode', isci: 'Mac-Yerel' },
    // Claude API (token başına ücretli): `claude -p`, ANTHROPIC_API_KEY ve ayrı CLAUDE_CONFIG_DIR; kapalı varsayılan (api-isci.js).
    { kopru: KIMLIK.kopruDizini('api', ev), tur: 'api', isci: 'Mac-API' },
    // Gemini API (token başına ücretli): GEMINI_API_KEY ve ayrı HOME; kapalı varsayılan (ga-isci.js).
    { kopru: KIMLIK.kopruDizini('ga', ev), tur: 'gemini-api', isci: 'Mac-GA' },
  ];
}

// `kopru katil` için ad → yuva. sayac: { claude: n } (aynı davetteki düz adlar sırayla Claude yuvalarına). Bulunamazsa
// { hata } döner. Kendi kipinde ikinci hesap son ekleri (-2, -OC2) reddedilir.
function katilYeri(ad, esler, sayac = { claude: 0 }, { kendi = KIMLIK.kendiPaketi() } = {}) {
  const a = String(ad || '');
  if (kendi && ROLLER.ikinciHesapAdiMi(a)) return { hata: `${a}: ikinci hesap yuvası bu sürümde yok (tek hesap)` };
  const bul = f => esler.find(f);
  const e = /-GM$/i.test(a) ? bul(x => x.tur === 'gemini')
    : /-CX$/i.test(a) ? bul(x => x.tur === 'codex')
    : /-YEREL$/i.test(a) ? bul(x => x.isci === 'Mac-Yerel')
    : /-OC2$/i.test(a) ? bul(x => x.isci === 'Mac-OC2')
    : /-OR$/i.test(a) ? bul(x => x.isci === 'Mac-OR')
    : /-API$/i.test(a) ? bul(x => x.isci === 'Mac-API')
    : /-GA$/i.test(a) ? bul(x => x.isci === 'Mac-GA')
    : /-OC$/i.test(a) ? bul(x => x.tur === 'opencode' && !x.isci)
    : esler.filter(x => !x.tur)[sayac.claude++];
  return e ? { e } : { hata: `${a} için yer yok` };
}

// Sağlayıcı → eşzamanlı sınır (servis ve `kopru havuz planla/dagit` aynı tabloyu kullanır). ocSinir(isci): OpenCode
// ailesinin yuva ayarındaki opencode_eszamanli. Yerel model tek iş alır.
function saglayiciSinirlari({ claude, ocSinir }) {
  return {
    claude,
    codex: require('./codex').AZAMI_ESZAMANLI,
    gemini: require('./gm-baslat').AZAMI_ESZAMANLI,
    opencode: ocSinir, openrouter: ocSinir,
    yerel: 1,
    'claude-api': require('./api-isci').ESZAMANLI,
    'gemini-api': require('./ga-isci').ESZAMANLI,
  };
}

module.exports = { vscodeYollari, eslerKur, katilYeri, saglayiciSinirlari };
