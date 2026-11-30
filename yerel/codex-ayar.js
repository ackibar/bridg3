// Codex (OpenAI Codex CLI, ChatGPT hesabı) yuvasının kurulumu: codex yolunu bulur ve cihaz-koprusu MCP sunucusunu
// Codex'in ayarına (~/.codex/config.toml, [mcp_servers.cihaz-koprusu]) ekler. Böylece arka planda çalışan
// `codex exec` (yerel/codex.js) gorev_guncelle ve dosya_gonder araçlarını kullanır.
// config.toml canlı bir ayardır: yalnız bu bölüm eklenir, başka satıra dokunulmaz; değiştirmeden önce yanına
// config.toml.yedek-<tarih> yedeği yazılır. Bölüm zaten varsa dosyaya hiç dokunulmaz (kullanıcı elle düzenlemiş olabilir).
// auth.json okunmaz.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// MCP adı ortak/kimlik.cjs'ten: bizim kurulumda 'cihaz-koprusu', kendi kurulumu paketinde ayrı ad (bizim bölümü ezmez).
const KIMLIK = require('../ortak/kimlik.cjs');
const MCP_ADI = KIMLIK.mcpAdi();
// Başsız çalışmada onay soracak kimse yok: araçların varsayılanı "prompt" (sorulursa reddedilir, ör. gorev_gonder ile
// başka cihaza iş açmak, rutin yazmak). Raporlama ve okuma araçları onaysız.
const ONAYSIZ_ARACLAR = ['gorev_guncelle', 'dosya_gonder', 'gorev_oku', 'gorevler', 'cihazlar', 'gelen_dosyalar', 'dosya_indir', 'kutuphane', 'kutuphane_oku'];
// Kendi kipinde (Madde 2, çapraz alt işçi) gorev_gonder de onaysızdır: sınırı MCP'deki kapı koyar (mcp/alt-gorev.js: ücretli
// işçiye ve kendine yok, derinlik 1, görev başına en çok 3 alt görev). Kapı görevi KOPRU_GOREV'den tanır; Codex bunu MCP
// sürecine env_vars ile geçirir (codex.js görev ortamına koyar). bizim kipinde bölüm bugünküyle aynı.
const KENDI_ONAYSIZ = Object.freeze(['gorev_gonder']);
const onaysizAraclar = (kendi = KIMLIK.kendiPaketi()) => (kendi ? [...ONAYSIZ_ARACLAR, ...KENDI_ONAYSIZ] : ONAYSIZ_ARACLAR.slice());

const codexEvi = (ortam = process.env) => ortam.CODEX_HOME || path.join(os.homedir(), '.codex');
const ayarDosyasi = (ortam = process.env) => path.join(codexEvi(ortam), 'config.toml');

// codex: ayar.codex_yol, Mac'te ~/.local/bin (npm önek kurulumu), Homebrew; Windows'ta npm genel dizini; sonra PATH.
function codexBul(ayar = {}, platform = process.platform) {
  const ev = os.homedir();
  const adaylar = ayar.codex_yol ? [ayar.codex_yol] : platform === 'win32'
    ? [path.join(process.env.APPDATA || '', 'npm', 'codex.cmd'), path.join(ev, '.local', 'bin', 'codex.exe')]
    : [path.join(ev, '.local', 'bin', 'codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex'];
  const bulunan = adaylar.find(y => { try { return fs.statSync(y).isFile(); } catch { return false; } });
  if (bulunan || ayar.codex_yol) return bulunan || null;
  try { return execFileSync(platform === 'win32' ? 'where.exe' : 'which', ['codex'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim() || null; } catch { return null; }
}

// TOML temel dizgisi: JSON kaçışları TOML ile uyumludur (\\, \", \n, \uXXXX).
const tomlDizgi = s => JSON.stringify(String(s));

function mcpBolumu(kopruDizini, node = process.execPath, { kendi = KIMLIK.kendiPaketi() } = {}) {
  const ad = MCP_ADI;
  return [
    `# Cihaz Köprüsü (Bridg3): Codex işçisinin görev raporu ve dosya araçları. Ekleyen: kopru kur (yerel/codex-ayar.js).`,
    `[mcp_servers.${ad}]`,
    `command = ${tomlDizgi(node)}`,
    `args = [${tomlDizgi(path.join(kopruDizini, 'mcp', 'mcp.js'))}]`,
    'startup_timeout_sec = 20',
    'tool_timeout_sec = 600',
    'default_tools_approval_mode = "prompt"',
    ...(kendi ? ['env_vars = ["KOPRU_GOREV"]'] : []),
    '',
    `[mcp_servers.${ad}.env]`,
    `KOPRU_DIZIN = ${tomlDizgi(kopruDizini)}`,
    ...Object.entries(KIMLIK.mcpOrtami()).map(([k, v]) => `${k} = ${tomlDizgi(v)}`), // bizim kurulumda boş
    ...onaysizAraclar(kendi).flatMap(a => ['', `[mcp_servers.${ad}.tools.${a}]`, 'approval_mode = "approve"']),
    '',
  ].join('\n');
}

const bolumVar = metin => new RegExp(`^\\s*\\[mcp_servers\\.(${MCP_ADI}|"${MCP_ADI}")\\]\\s*$`, 'm').test(String(metin || ''));

const damga = (t = new Date()) => {
  const p = n => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
};

// Bölümü ekler. Döner: { durum: 'var' | 'eklendi', dosya, yedek? }. MCP dosyaları köprü dizinine kopyalanır.
function mcpKaydet(kopruDizini, { ortam = process.env, node = process.execPath, kaynakKok = path.join(__dirname, '..', 'mcp'), simdi = new Date() } = {}) {
  require('../mcp/mcp-kopya').mcpTazele(kopruDizini, kaynakKok);
  const dosya = ayarDosyasi(ortam);
  let eski = '';
  try { eski = fs.readFileSync(dosya, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (bolumVar(eski)) return { durum: 'var', dosya };
  let yedek;
  if (eski) {
    yedek = `${dosya}.yedek-${damga(simdi)}`;
    fs.copyFileSync(dosya, yedek, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(yedek, 0o600);
  } else fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  const ayrac = !eski ? '' : eski.endsWith('\n\n') ? '' : eski.endsWith('\n') ? '\n' : '\n\n';
  fs.appendFileSync(dosya, ayrac + mcpBolumu(kopruDizini, node), { mode: 0o600 });
  return { durum: 'eklendi', dosya, yedek };
}

module.exports = { MCP_ADI, ONAYSIZ_ARACLAR, KENDI_ONAYSIZ, onaysizAraclar, codexEvi, ayarDosyasi, codexBul, mcpBolumu, bolumVar, mcpKaydet };
