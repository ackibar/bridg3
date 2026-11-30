// Bridg3 ortak Chrome MCP kaydı (`kopru chrome-mcp kur [--deneme]`):
// Claude Hesap 1 (~/.claude.json), Claude ek hesabı (~/.claude-ikinci/.claude.json),
// Codex (~/.codex/config.toml), Gemini (~/.gemini/settings.json) ve
// OpenCode (~/.config/opencode/opencode.jsonc) ayarlarına "bridg3-chrome" sunucusunu ekler.
// Kayıt zaten varsa dokunmaz; değiştirdiği her dosyanın önce .yedek-<tarih> kopyasını alır.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

// Ad ortak/kimlik.cjs'ten: bizim kurulumda 'bridg3-chrome', kendi kurulumu paketinde ayrı ad (bizim kaydı ezmez).
const MCP_ADI = KIMLIK.chromeMcpAdi();

const damga = (t = new Date()) => {
  const p = n => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`;
};

const tomlDizgi = s => JSON.stringify(String(s));

function yedekAl(dosya, simdi = new Date()) {
  if (!fs.existsSync(dosya)) return undefined;
  const boy = fs.statSync(dosya).size;
  if (boy === 0) return undefined;
  const yedek = `${dosya}.yedek-${damga(simdi)}`;
  fs.copyFileSync(dosya, yedek);
  try { fs.chmodSync(yedek, 0o600); } catch {}
  return yedek;
}

function jsonIstemciKaydet({ istemci, dosya, model, kopruDizini, betik, node, deneme, simdi }) {
  let eski = '';
  try { eski = fs.readFileSync(dosya, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const nesne = eski.trim() ? JSON.parse(eski) : {};
  if (nesne?.mcpServers?.[MCP_ADI]) {
    return { istemci, model, durum: 'var', dosya };
  }
  const tanim = {
    type: 'stdio',
    command: node,
    args: [betik],
    env: { KOPRU_DIZIN: kopruDizini, BRIDG3_MODEL: model },
  };
  const yazilacak = JSON.stringify({ [MCP_ADI]: tanim }, null, 2);
  if (deneme) return { istemci, model, durum: 'eklenecek', dosya, yazilacak };
  const yedek = eski.trim() ? yedekAl(dosya, simdi) : undefined;
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  nesne.mcpServers = { ...(nesne.mcpServers || {}), [MCP_ADI]: tanim };
  fs.writeFileSync(dosya, JSON.stringify(nesne, null, 2) + '\n', { mode: 0o600 });
  return { istemci, model, durum: 'eklendi', dosya, yedek, yazilacak };
}

function codexBolumu({ kopruDizini, betik, node, model = 'Codex' }) {
  return [
    `# Cihaz Köprüsü (Bridg3): Ortak Chrome MCP sunucusu. Ekleyen: kopru chrome-mcp kur (yerel/chrome-mcp-ayar.js).`,
    `[mcp_servers.${MCP_ADI}]`,
    `command = ${tomlDizgi(node)}`,
    `args = [${tomlDizgi(betik)}]`,
    'startup_timeout_sec = 20',
    'tool_timeout_sec = 120',
    '',
    `[mcp_servers.${MCP_ADI}.env]`,
    `KOPRU_DIZIN = ${tomlDizgi(kopruDizini)}`,
    `BRIDG3_MODEL = ${tomlDizgi(model)}`,
    '',
  ].join('\n');
}

const codexBolumVar = metin =>
  new RegExp(`^\\s*\\[mcp_servers\\.(${MCP_ADI}|"${MCP_ADI}")\\]\\s*$`, 'm').test(String(metin || ''));

function codexIstemciKaydet({ dosya, model = 'Codex', kopruDizini, betik, node, deneme, simdi }) {
  let eski = '';
  try { eski = fs.readFileSync(dosya, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (codexBolumVar(eski)) return { istemci: 'codex', model, durum: 'var', dosya };
  const bolum = codexBolumu({ kopruDizini, betik, node, model });
  if (deneme) return { istemci: 'codex', model, durum: 'eklenecek', dosya, yazilacak: bolum };
  const yedek = eski ? yedekAl(dosya, simdi) : undefined;
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  const ayrac = !eski ? '' : eski.endsWith('\n\n') ? '' : eski.endsWith('\n') ? '\n' : '\n\n';
  fs.appendFileSync(dosya, ayrac + bolum, { mode: 0o600 });
  return { istemci: 'codex', model, durum: 'eklendi', dosya, yedek, yazilacak: bolum };
}

// JSONC sözcük çözümleyici: yorumları (// ve /* */) atlayarak dizgileri ve yapısal karakterleri konumlarıyla döner.
function jsoncTokenlar(metin) {
  const s = String(metin || '');
  const t = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && s[i + 1] === '/') {
      i += 2;
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '"') {
      const bas = i++;
      let ham = '"';
      while (i < s.length) {
        const ch = s[i++];
        ham += ch;
        if (ch === '\\' && i < s.length) ham += s[i++];
        else if (ch === '"') break;
      }
      let deger = '';
      try { deger = JSON.parse(ham); } catch {}
      t.push({ tur: 'str', deger, bas, bit: i });
      continue;
    }
    if ('{}[]:,'.includes(c)) {
      t.push({ tur: c, bas: i, bit: i + 1 });
      i++;
      continue;
    }
    const bas = i;
    while (i < s.length && !/[\s{}[\]:,"/]/.test(s[i])) i++;
    t.push({ tur: 'atom', bas, bit: i });
  }
  return t;
}

function jsoncYorumTemizle(metin) {
  const s = String(metin || '');
  let cikti = '', i = 0;
  while (i < s.length) {
    if (s[i] === '"') {
      cikti += s[i++];
      while (i < s.length) {
        const ch = s[i++];
        cikti += ch;
        if (ch === '\\' && i < s.length) cikti += s[i++];
        else if (ch === '"') break;
      }
    } else if (s[i] === '/' && s[i + 1] === '/') {
      i += 2;
      while (i < s.length && s[i] !== '\n') i++;
    } else if (s[i] === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
    } else {
      cikti += s[i++];
    }
  }
  return cikti.replace(/,(\s*[}\]])/g, '$1');
}

function girinti(metin, girintiStr) {
  return metin.split('\n').map((s, i) => (i === 0 ? s : girintiStr + s)).join('\n');
}

// JSONC içindeki yorumları bozmadan "mcp" nesnesine "bridg3-chrome" kaydını ekler (ad verilirse o adla; yerel/isci-ekle.js).
function jsoncMcpEkle(eskiMetin, tanim, ad = MCP_ADI) {
  const MCP_ADI = ad;
  const s = String(eskiMetin || '');
  const tok = jsoncTokenlar(s);
  const kayitMetni = girinti(JSON.stringify(tanim, null, 2), '    ');
  if (!tok.length) {
    const on = s.trim() ? s.trimEnd() + '\n' : '';
    return {
      var: false,
      metin: `${on}{\n  "mcp": {\n    "${MCP_ADI}": ${kayitMetni}\n  }\n}\n`,
    };
  }
  if (tok[0].tur !== '{') throw new Error('opencode.jsonc kök nesnesi bulunamadı.');

  let derinlik = 0, mcpAcIdx = -1, mcpKapatIdx = -1, kokKapatIdx = -1;
  for (let i = 0; i < tok.length; i++) {
    const tk = tok[i];
    if (tk.tur === '{' || tk.tur === '[') {
      derinlik++;
    } else if (tk.tur === '}' || tk.tur === ']') {
      if (derinlik === 2 && mcpAcIdx >= 0 && mcpKapatIdx < 0 && tk.tur === '}') mcpKapatIdx = i;
      derinlik--;
      if (derinlik === 0 && tk.tur === '}') { kokKapatIdx = i; break; }
    } else if (derinlik === 1 && tk.tur === 'str' && tk.deger === 'mcp' && tok[i + 1]?.tur === ':' && tok[i + 2]?.tur === '{') {
      mcpAcIdx = i + 2;
    }
  }
  if (kokKapatIdx < 0) throw new Error('opencode.jsonc kapanış parantezi bulunamadı.');

  if (mcpAcIdx >= 0 && mcpKapatIdx > mcpAcIdx) {
    let d = 2;
    for (let i = mcpAcIdx + 1; i < mcpKapatIdx; i++) {
      const tk = tok[i];
      if (tk.tur === '{' || tk.tur === '[') d++;
      else if (tk.tur === '}' || tk.tur === ']') d--;
      else if (d === 2 && tk.tur === 'str' && tk.deger === MCP_ADI && tok[i + 1]?.tur === ':') {
        return { var: true, metin: s };
      }
    }
    const onceki = tok[mcpKapatIdx - 1];
    const bosMcp = mcpKapatIdx === mcpAcIdx + 1;
    const virgulVar = onceki.tur === ',';
    const eklenecek = `    "${MCP_ADI}": ${kayitMetni}\n  `;
    if (bosMcp || virgulVar) {
      const ayrac = s.slice(onceki.bit, tok[mcpKapatIdx].bas).includes('\n') ? '' : '\n';
      return {
        var: false,
        metin: s.slice(0, tok[mcpKapatIdx].bas) + ayrac + eklenecek + s.slice(tok[mcpKapatIdx].bas),
      };
    }
    return {
      var: false,
      metin: s.slice(0, onceki.bit) + ',' + s.slice(onceki.bit, tok[mcpKapatIdx].bas) + '\n' + eklenecek + s.slice(tok[mcpKapatIdx].bas),
    };
  }

  const onceki = tok[kokKapatIdx - 1];
  const bosKok = kokKapatIdx === 1;
  const virgulVar = onceki.tur === ',';
  const mcpBlok = `  "mcp": {\n    "${MCP_ADI}": ${kayitMetni}\n  }\n`;
  if (bosKok || virgulVar) {
    const ayrac = s.slice(onceki.bit, tok[kokKapatIdx].bas).includes('\n') ? '' : '\n';
    return {
      var: false,
      metin: s.slice(0, tok[kokKapatIdx].bas) + ayrac + mcpBlok + s.slice(tok[kokKapatIdx].bas),
    };
  }
  return {
    var: false,
    metin: s.slice(0, onceki.bit) + ',' + s.slice(onceki.bit, tok[kokKapatIdx].bas) + '\n' + mcpBlok + s.slice(tok[kokKapatIdx].bas),
  };
}

function opencodeIstemciKaydet({ dosya, model = 'OpenCode', kopruDizini, betik, node, deneme, simdi }) {
  let eski = '';
  try { eski = fs.readFileSync(dosya, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const tanim = {
    type: 'local',
    command: [node, betik],
    enabled: true,
    environment: { KOPRU_DIZIN: kopruDizini, BRIDG3_MODEL: model },
  };
  const sonuc = jsoncMcpEkle(eski, tanim);
  if (sonuc.var) return { istemci: 'opencode', model, durum: 'var', dosya };
  const yazilacak = JSON.stringify({ [MCP_ADI]: tanim }, null, 2);
  if (deneme) return { istemci: 'opencode', model, durum: 'eklenecek', dosya, yazilacak };
  const yedek = eski ? yedekAl(dosya, simdi) : undefined;
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  fs.writeFileSync(dosya, sonuc.metin, { mode: 0o600 });
  return { istemci: 'opencode', model, durum: 'eklendi', dosya, yedek, yazilacak };
}

function hedefDosyalar(ev = os.homedir(), ortam = process.env) {
  return {
    claude1: path.join(ev, '.claude.json'),
    claude2: path.join(ev, '.claude-ikinci', '.claude.json'),
    codex: path.join(ortam.CODEX_HOME || path.join(ev, '.codex'), 'config.toml'),
    gemini: path.join(ev, '.gemini', 'settings.json'),
    opencode: path.join(ev, '.config', 'opencode', 'opencode.jsonc'),
  };
}

function kur(secenek = {}) {
  const ev = secenek.ev || os.homedir();
  const ortam = secenek.ortam || process.env;
  const kopruDizini = secenek.kopruDizini || KIMLIK.veriKoku(ev);
  const node = secenek.node || process.execPath;
  const kaynakKok = secenek.kaynakKok || path.join(__dirname, '..', 'mcp');
  const deneme = Boolean(secenek.deneme || secenek.kuru);
  const simdi = secenek.simdi || new Date();

  if (!deneme) {
    require('../mcp/mcp-kopya').mcpTazele(kopruDizini, kaynakKok);
  }
  const betik = path.join(kopruDizini, 'mcp', 'mcp-chrome.js');
  const dosyalar = hedefDosyalar(ev, ortam);
  const ortak = { kopruDizini, betik, node, deneme, simdi };

  // Kurulu olmayan istemciye (ayar dizini yok, ör. Windows'ta Codex) ayar dosyası yaratılmaz.
  const kurulu = (dosya, istemci, model, kaydet) =>
    fs.existsSync(path.dirname(dosya)) ? kaydet() : { istemci, model, durum: 'atlandi', dosya };
  return [
    kurulu(dosyalar.claude1, 'claude-1', 'Claude-1', () => jsonIstemciKaydet({ ...ortak, istemci: 'claude-1', model: 'Claude-1', dosya: dosyalar.claude1 })),
    // Kural A: ikinci Claude hesabının ayarına yalnız bizim kipinde yazılır; kendi kipinde tek hesap.
    !require('../ortak/roller.cjs').ikinciHesapAcikMi() ? { istemci: 'claude-2', model: 'Claude-2', durum: 'atlandi', dosya: dosyalar.claude2 } : kurulu(dosyalar.claude2, 'claude-2', 'Claude-2', () => jsonIstemciKaydet({ ...ortak, istemci: 'claude-2', model: 'Claude-2', dosya: dosyalar.claude2 })),
    kurulu(dosyalar.codex, 'codex', 'Codex', () => codexIstemciKaydet({ ...ortak, dosya: dosyalar.codex, model: 'Codex' })),
    kurulu(dosyalar.gemini, 'gemini', 'Gemini', () => jsonIstemciKaydet({ ...ortak, istemci: 'gemini', model: 'Gemini', dosya: dosyalar.gemini })),
    kurulu(dosyalar.opencode, 'opencode', 'OpenCode', () => opencodeIstemciKaydet({ ...ortak, dosya: dosyalar.opencode, model: 'OpenCode' })),
  ];
}

module.exports = {
  MCP_ADI,
  damga,
  hedefDosyalar,
  codexBolumu,
  codexBolumVar,
  jsoncMcpEkle,
  jsoncYorumTemizle,
  kur,
};
