// Köprüyü kur / onar (Ayarlar): VS Code eklentisinin "Köprü: Kur" ve "MCP'yi kaydet" komutlarının masaüstü karşılığı.
// Kurulum CLI'nin yaptığıdır (yerel/kopru.js kur: Claude kancaları, MCP kopyası, arka plan servisi, kopru komutu); alt
// süreçte gerçek Node ile çalışır, çünkü kancaya ve servise çalıştıranın yolu yazılır (Electron'un yolu yazılmamalı).
// Sonra Claude'un kullanıcı kapsamına MCP kaydı tazelenir (claude mcp remove + add-json; hesabın CLAUDE_CONFIG_DIR'i, ana.js env).
// Yerel hesap başına çalışır (Hesap 1: ~/.cihaz-koprusu, Ek hesap: ~/.cihaz-koprusu-2; ana/hesaplar.js).
// Parola ya da anahtar istemez: köprüye katılmamış makinede (ayar.json'da anahtar yok) kurulum yapılamaz, yol gösterilir
// (diğer makinede kopru davet, burada kopru katil). Çıktıda gizli değer yoktur (kur yalnız yolları yazar).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

// MCP adı ortak/kimlik.cjs'ten: bizim kurulumda 'cihaz-koprusu'; kendi kurulumu paketi kendi adıyla kaydolur, bizim kaydı
// silmez/ezmez (claude mcp remove + add-json yalnız bu adla çalışır).
const MCP_ADI = KIMLIK.mcpAdi();
const AZAMI_CIKTI = 20000;
const ZAMAN_ASIMI_MS = 120 * 1000;

const okuJson = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
// İki yol aynı yer mi: platformdan bağımsız (path.resolve ayırıcıyı ve sürücüyü düzler; Windows'ta büyük/küçük harf yok sayılır).
const ayniYol = (a, b, platform = process.platform) => {
  const n = y => path.resolve(String(y));
  return platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
};

// Gerçek Node'un aranacağı yerler (Electron uygulamasının PATH'i Mac'te kısadır: kabuk PATH'i ayrıca sorulur).
function nodeAdaylari({ platform = process.platform, env = process.env, ev = os.homedir() } = {}) {
  if (platform === 'win32') {
    return [path.join(env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'), path.join(env.LOCALAPPDATA || '', 'Programs', 'nodejs', 'node.exe')];
  }
  return ['/opt/homebrew/bin/node', '/usr/local/bin/node', path.join(ev, '.volta', 'bin', 'node'), '/usr/bin/node'];
}

// where.exe çıktısından çalıştırılabilir yol: .exe, sonra .cmd/.bat. npm kurulumu uzantısız bir bash betiği de koyar
// (claude, claude.cmd, claude.ps1); where.exe onu ilk satırda verebilir, Windows onu çalıştıramaz.
function winKomutSec(cikti) {
  const l = String(cikti || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  return l.find(x => /\.exe$/i.test(x)) || l.find(x => /\.(cmd|bat)$/i.test(x)) || '';
}

// Komutun yolu (node, claude) ya da null. kabuk: giriş kabuğundaki PATH ile arama (nvm, fnm gibi kurulumlar).
function komutBul(ad, { adaylar = [], platform = process.platform, varMi = f => fs.existsSync(f), kabuk } = {}) {
  kabuk ??= () => (platform === 'win32'
    ? winKomutSec(execFileSync('where.exe', [ad], { encoding: 'utf8', timeout: 5000 }))
    : execFileSync('/bin/zsh', ['-lc', `command -v ${ad}`], { encoding: 'utf8', timeout: 5000 }).trim());
  try { const y = kabuk(); if (y && path.isAbsolute(y) && varMi(y)) return y; } catch {}
  return adaylar.find(varMi) || null;
}

const nodeBul = ({ platform = process.platform, env = process.env, ev = os.homedir(), varMi, kabuk } = {}) =>
  komutBul('node', { adaylar: nodeAdaylari({ platform, env, ev }), platform, varMi, kabuk });

// Claude: kurulumun yazdığı claude_yol, yoksa aranır (Windows'ta ~/.local/bin/claude.exe).
const claudeBul = ({ ayar = {}, platform = process.platform, ev = os.homedir(), env = process.env, varMi = f => fs.existsSync(f), kabuk } = {}) =>
  (ayar.claude_yol && varMi(ayar.claude_yol) ? ayar.claude_yol
    : komutBul('claude', { adaylar: platform === 'win32' ? [path.win32.join(ev, '.local', 'bin', 'claude.exe'), ...(env.APPDATA ? [path.win32.join(env.APPDATA, 'npm', 'claude.cmd')] : [])] : [path.join(ev, '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'], platform, varMi, kabuk }));

// Claude Code'un kullanıcı kapsamı ayarı: CLAUDE_CONFIG_DIR verilmişse onun içinde, yoksa ev dizininde .claude.json.
const claudeJsonYolu = (claudeDizin, ev = os.homedir()) => (claudeDizin ? path.join(claudeDizin, '.claude.json') : path.join(ev, '.claude.json'));

// Bu yuvanın kurulumu: { katilmis, kancalar, servis, mcpDosya, mcpKayit, kurulu, eksik: [...] }.
// dizin: köprü dizini; claudeDizin: CLAUDE_CONFIG_DIR (yoksa ~/.claude); servisYolu: launchd plist ya da başlangıç betiği.
function kurulumDurumu({ dizin, claudeDizin, ev = os.homedir(), platform = process.platform, env = process.env, varMi = f => fs.existsSync(f), oku = okuJson }) {
  const ayar = oku(path.join(dizin, 'ayar.json'), {}) || {};
  const katilmis = !!(ayar.sunucu && ayar.anahtar && ayar.cihaz);
  const cDizin = claudeDizin || path.join(ev, '.claude');
  const hooks = oku(path.join(cDizin, 'settings.json'), {})?.hooks || {};
  const dizinler = [dizin, dizin.replace(/\\/g, '/')]; // Windows'ta kanca komutu düz bölüyle yazılır
  const kancalar = Object.values(hooks).flat().some(g => (g?.hooks || []).some(h => /kanca\.js/.test(String(h?.command || '')) && dizinler.some(d => String(h.command).includes(`"${d}"`))));
  const servisYolu = platform === 'win32'
    ? path.join(env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', KIMLIK.paketKimligi().winServisAdi)
    : path.join(ev, 'Library', 'LaunchAgents', `${require('../../ortak/kimlik.cjs').paketKimligi().servisEtiketi}.plist`);
  const servis = varMi(servisYolu);
  const mcpBetik = path.join(dizin, 'mcp', 'mcp.js');
  const mcpDosya = varMi(mcpBetik);
  const kayit = oku(claudeJsonYolu(claudeDizin, ev), {})?.mcpServers?.[MCP_ADI];
  const mcpKayit = !!kayit && (kayit.args || []).some(a => ayniYol(a, mcpBetik, platform));
  const d = { katilmis, kancalar, servis, mcpDosya, mcpKayit };
  const eksik = Object.keys(d).filter(k => !d[k]);
  return { ...d, kurulu: !eksik.length, eksik, cihaz: ayar.cihaz || null };
}

// claude mcp add-json'a verilecek tanım. Varsayılan köprü dizini dışındakine KOPRU_DIZIN eklenir (ikinci hesap).
function mcpTanimi({ dizin, node, ev = os.homedir(), platform = process.platform }) {
  const t = node ? { type: 'stdio', command: node, args: [path.join(dizin, 'mcp', 'mcp.js')] }
    : { type: 'stdio', command: process.execPath, args: [path.join(dizin, 'mcp', 'mcp.js')], env: { ELECTRON_RUN_AS_NODE: '1' } };
  if (!ayniYol(dizin, KIMLIK.veriKoku(ev), platform)) t.env = { ...t.env, KOPRU_DIZIN: dizin };
  // Kendi kurulumu paketi: köprü dizinine kopyalanan MCP ortak/kimlik.cjs'e ulaşamaz, kökü ve gelen klasörünü ortamdan alır.
  const ek = KIMLIK.mcpOrtami(ev);
  if (Object.keys(ek).length) t.env = { ...t.env, ...ek, KOPRU_DIZIN: dizin };
  return t;
}

// Alt süreç: çıktı satır satır (satir) ve sonda tümü. Döner: { kod, cikti }.
function calistir(komut, arglar, { env = process.env, satir = () => {}, calistirici = spawn, sure = ZAMAN_ASIMI_MS, kabuk = false, ek = {} } = {}) {
  return new Promise(coz => {
    let cikti = '';
    let c;
    try { c = calistirici(komut, arglar, { env, windowsHide: true, shell: kabuk, ...ek }); } catch (e) { return coz({ kod: -1, cikti: e.message }); }
    const ekle = b => {
      const s = String(b);
      if (cikti.length < AZAMI_CIKTI) cikti += s.slice(0, AZAMI_CIKTI - cikti.length);
      for (const l of s.split(/\r?\n/)) if (l.trim()) satir(l);
    };
    const zaman = setTimeout(() => { try { c.kill(); } catch {} }, sure);
    c.stdout?.on('data', ekle);
    c.stderr?.on('data', ekle);
    c.on('error', e => { clearTimeout(zaman); ekle(e.message); coz({ kod: -1, cikti }); });
    c.on('close', kod => { clearTimeout(zaman); coz({ kod: kod ?? -1, cikti }); });
  });
}

// Windows'ta .cmd/.bat kabuksuz başlatılamaz; shell: true ise Node argümanları tırnaklamadan birleştirir ve add-json'un JSON'u
// bozulur. npm kurulumunun claude.cmd'si için yanındaki paketin cli.js'i gerçek Node ile çalıştırılır (codex.js ile aynı yol);
// cli.js yoksa cmd.exe /d /s /c ile, her argüman MSVCRT kurallarıyla tırnaklanıp cmd özel karakterleri ^ ile kaçırılarak
// (.cmd sarmalayıcısı %* ile ikinci kez açtığı için iki kez) verilir. Döner: { komut, arglar, secenek }.
const CMD_OZEL = /([()\][%!^"`<>&|;, *?])/g;
function winArguman(a, ikiKez) {
  let s = String(a).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  s = `"${s}"`.replace(CMD_OZEL, '^$1');
  return ikiKez ? s.replace(CMD_OZEL, '^$1') : s;
}
function komutHazirla(komut, arglar, { platform = process.platform, node, varMi = f => fs.existsSync(f), comspec = process.env.ComSpec || 'cmd.exe' } = {}) {
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(String(komut))) return { komut, arglar, secenek: {} };
  const cli = path.win32.join(path.win32.dirname(komut), 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  if (node && varMi(cli)) return { komut: node, arglar: [cli, ...arglar], secenek: {} };
  const satir = [String(komut).replace(CMD_OZEL, '^$1'), ...arglar.map(a => winArguman(a, true))].join(' ');
  return { komut: comspec, arglar: ['/d', '/s', '/c', `"${satir}"`], secenek: { windowsVerbatimArguments: true } };
}

// Kur + MCP kaydı. depo: kopru.js'in deposu; dizin: köprü dizini; claude: claude komutunun yolu (yoksa "claude").
// satir(metin, tur): ilerleme ('cikti' | 'adim' | 'hata'). Döner: { tamam, adimlar: [{ ad, kod }] }.
async function kurVeKaydet({ depo, dizin, claude, node, env = process.env, satir = () => {}, calistirici, platform = process.platform, varMi = f => fs.existsSync(f) }) {
  const adimlar = [];
  if (!node) { satir('node', 'hata'); return { tamam: false, adimlar, hata: 'node' }; }
  satir('kur', 'adim');
  const kurOrtam = { ...env };
  delete kurOrtam.ELECTRON_RUN_AS_NODE;
  const kur = await calistir(node, [path.join(depo, 'yerel', 'kopru.js'), 'kur'], { env: kurOrtam, satir: l => satir(l, 'cikti'), calistirici });
  adimlar.push({ ad: 'kur', kod: kur.kod });
  if (kur.kod !== 0) return { tamam: false, adimlar, hata: 'kur' };
  satir(`mcp:${MCP_ADI}`, 'adim'); // "ad:değer": arayüz (ilk-kurulum.js adimMetni) satırda gerçek MCP adını gösterir
  const komut = claude || 'claude';
  // Uzantısız "claude" (PATH araması) Windows'ta yalnız kabukla bulunur; .cmd/.bat komutHazirla ile, .exe doğrudan.
  const kabuk = platform === 'win32' && !/\.(exe|cmd|bat)$/i.test(komut);
  const hazirla = a => komutHazirla(komut, a, { platform, node, varMi });
  const sil = hazirla(['mcp', 'remove', '-s', 'user', MCP_ADI]);
  await calistir(sil.komut, sil.arglar, { env, calistirici, kabuk, ek: sil.secenek }); // yoksa hata verir: önemsiz
  const ek = hazirla(['mcp', 'add-json', '-s', 'user', MCP_ADI, JSON.stringify(mcpTanimi({ dizin, node, platform }))]);
  const ekle = await calistir(ek.komut, ek.arglar, { env, satir: l => satir(l, 'cikti'), calistirici, kabuk, ek: ek.secenek });
  adimlar.push({ ad: 'mcp', kod: ekle.kod });
  return { tamam: ekle.kod === 0, adimlar, ...(ekle.kod === 0 ? {} : { hata: 'mcp' }) };
}

module.exports = { ayniYol, winKomutSec, winArguman, komutHazirla, nodeAdaylari, komutBul, nodeBul, claudeBul, claudeJsonYolu, kurulumDurumu, mcpTanimi, calistir, kurVeKaydet, MCP_ADI };
