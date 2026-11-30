// Köprü kökü ve gelen klasörü (MCP tarafı). MCP köprü dizinine kopyalanıp oradan çalışır (mcp-kopya.js); orada ortak/ yoktur.
// Sıra: ortam (kendi kurulumu paketi MCP kaydına BRIDG3_VERI_KOKU / BRIDG3_GELEN koyar, ortak/kimlik.cjs mcpOrtami),
// kaynak ya da paket ağacında ortak/kimlik.cjs, o da yoksa bizim kurulumun yolları (~/.cihaz-koprusu, ~/Kopru-Gelen).
// Bizim kurulumda ortam boş ve kimlik bizim değerleri döndüğü için yollar bugünküyle aynıdır.
'use strict';
const os = require('os');
const path = require('path');

const kimlik = () => { try { return require('../ortak/kimlik.cjs'); } catch { return null; } };
const veriKoku = (env = process.env, ev = os.homedir()) =>
  env.BRIDG3_VERI_KOKU || kimlik()?.veriKoku(ev) || path.join(ev, '.cihaz-koprusu');
const gelenVarsayilan = (env = process.env, ev = os.homedir()) =>
  env.BRIDG3_GELEN || kimlik()?.gelenKlasoru(ev) || path.join(ev, 'Kopru-Gelen');

// Doğrudan aktarım portu (yerel/dogrudan.js dinler, istemci gönderir): bizim 8791, kendi kurulumu ayrı.
const dogrudanPort = (env = process.env) =>
  Number(env.BRIDG3_DOGRUDAN_PORT) || kimlik()?.durumKimligi().dogrudanPort || 8791;

// Kendi MCP sunucumuzun adı (görev istemindeki araç adı): bizim 'cihaz-koprusu'.
const mcpAdi = (env = process.env) => env.BRIDG3_MCP_ADI || kimlik()?.mcpAdi() || 'cihaz-koprusu';

module.exports = { veriKoku, gelenVarsayilan, dogrudanPort, mcpAdi };
