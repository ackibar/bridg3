'use strict';
// Mac-API yuvasının MCP kaydı: köprü dizinine mcp/ kopyası + ~/.claude-api kullanıcı kapsamına cihaz-koprusu kaydı
// (masaustu/ana/kurulum.js yolu, CLAUDE_CONFIG_DIR=~/.claude-api). Hook yazılmaz; settings.json'a dokunulmaz.

const path = require('path');
const kurulum = require('../masaustu/ana/kurulum');
const { mcpTazele } = require('../mcp/mcp-kopya');

// Döner: { kod, dosya }. kod 0 = kayıt tamam. calistirici testte sahte süreç verir.
async function mcpKaydet({ kopruDizini, claudeDizin, claude = 'claude', node = process.execPath, env = process.env, calistirici, kaynak = path.join(__dirname, '..', 'mcp') }) {
  mcpTazele(kopruDizini, kaynak);
  const ortam = { ...env, CLAUDE_CONFIG_DIR: claudeDizin };
  delete ortam.ELECTRON_RUN_AS_NODE;
  await kurulum.calistir(claude, ['mcp', 'remove', '-s', 'user', kurulum.MCP_ADI], { env: ortam, calistirici }); // yoksa hata verir: önemsiz
  const ekle = await kurulum.calistir(claude, ['mcp', 'add-json', '-s', 'user', kurulum.MCP_ADI, JSON.stringify(kurulum.mcpTanimi({ dizin: kopruDizini, node }))], { env: ortam, calistirici });
  return { kod: ekle.kod, dosya: path.join(kopruDizini, 'mcp', 'mcp.js') };
}

module.exports = { mcpKaydet };
