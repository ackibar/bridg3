require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Köprüyü kur / onar (ana/kurulum.js): kurulum durumu (katılma, kancalar, servis, MCP), Node/claude arama,
// MCP tanımı (ikinci hesapta KOPRU_DIZIN) ve kur + MCP kaydı adımları. Alt süreçler sahtedir; gerçek kurulum çalışmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const k = require('../ana/kurulum');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kurulum-'));

function ev({ katil = true, kanca = true, servis = true, mcp = true, kayit = true, claudeDizin = null } = {}) {
  const e = gecici();
  const dizin = path.join(e, '.cihaz-koprusu');
  fs.mkdirSync(dizin);
  if (katil) fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac' }));
  const cDizin = claudeDizin ? path.join(e, claudeDizin) : path.join(e, '.claude');
  fs.mkdirSync(cDizin, { recursive: true });
  if (kanca) fs.writeFileSync(path.join(cDizin, 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: `KOPRU_DIZIN="${dizin}" "/usr/local/bin/node" "/depo/yerel/kanca.js"` }] }] } }));
  if (servis) { fs.mkdirSync(path.join(e, 'Library', 'LaunchAgents'), { recursive: true }); fs.writeFileSync(path.join(e, 'Library', 'LaunchAgents', 'com.bridg3.kopru-servis.plist'), ''); }
  if (mcp) { fs.mkdirSync(path.join(dizin, 'mcp')); fs.writeFileSync(path.join(dizin, 'mcp', 'mcp.js'), ''); }
  if (kayit) fs.writeFileSync(k.claudeJsonYolu(claudeDizin ? cDizin : null, e), JSON.stringify({ mcpServers: { 'cihaz-koprusu': { command: 'node', args: [path.join(dizin, 'mcp', 'mcp.js')] } } }));
  return { e, dizin, cDizin: claudeDizin ? cDizin : undefined };
}

test('kurulumDurumu: hepsi varsa kurulu', () => {
  const { e, dizin } = ev();
  const d = k.kurulumDurumu({ dizin, ev: e, platform: 'darwin' });
  assert.equal(d.kurulu, true);
  assert.deepEqual(d.eksik, []);
  assert.equal(d.cihaz, 'Mac');
});

test('kurulumDurumu: eksik parçalar tek tek', () => {
  for (const [ne, alan] of [['kanca', 'kancalar'], ['servis', 'servis'], ['mcp', 'mcpDosya'], ['kayit', 'mcpKayit'], ['katil', 'katilmis']]) {
    const { e, dizin } = ev({ [ne]: false });
    const d = k.kurulumDurumu({ dizin, ev: e, platform: 'darwin' });
    assert.equal(d.kurulu, false, ne);
    assert.deepEqual(d.eksik, [alan], ne);
  }
});

test('kurulumDurumu: başka köprü dizinine yazılmış kanca bu yuvanın sayılmaz; ikinci hesap kendi Claude dizininden', () => {
  const { e, dizin } = ev();
  const d = k.kurulumDurumu({ dizin: dizin + '-2', ev: e, platform: 'darwin' });
  assert.equal(d.kancalar, false);
  const h2 = ev({ claudeDizin: '.claude-ikinci' });
  assert.equal(k.kurulumDurumu({ dizin: h2.dizin, claudeDizin: h2.cDizin, ev: h2.e, platform: 'darwin' }).kurulu, true);
  // Ev dizinindeki .claude.json ikinci hesabın kaydı sayılmaz.
  assert.equal(k.kurulumDurumu({ dizin: h2.dizin, ev: h2.e, platform: 'darwin' }).mcpKayit, false);
});

test('nodeBul: önce giriş kabuğunun PATH\'i, yoksa bilinen yerler; Electron yolu dönmez', () => {
  const var_ = new Set(['/usr/local/bin/node', '/nvm/node']);
  assert.equal(k.nodeBul({ platform: 'darwin', varMi: f => var_.has(f), kabuk: () => '/nvm/node' }), '/nvm/node');
  assert.equal(k.nodeBul({ platform: 'darwin', varMi: f => var_.has(f), kabuk: () => { throw new Error('yok'); } }), '/usr/local/bin/node');
  assert.equal(k.nodeBul({ platform: 'darwin', varMi: () => false, kabuk: () => '' }), null);
  assert.equal(k.nodeBul({ platform: 'darwin', varMi: f => var_.has(f), kabuk: () => 'node' }), '/usr/local/bin/node', 'göreli yol kabul edilmez');
});

test('claudeBul: kurulumun yazdığı claude_yol önce', () => {
  assert.equal(k.claudeBul({ ayar: { claude_yol: '/x/claude' }, varMi: f => f === '/x/claude', kabuk: () => '/y/claude' }), '/x/claude');
  assert.equal(k.claudeBul({ ayar: {}, varMi: f => f === '/y/claude', kabuk: () => '/y/claude' }), '/y/claude');
});

test('ayniYol: Windows ayırıcısı ve harf farkı aynı yer; Windows dışında harf farkı başka yer', () => {
  assert.equal(k.ayniYol('C:\\Users\\X\\.cihaz-koprusu', 'c:/users/x/.cihaz-koprusu/', 'win32'), path.sep === '\\');
  assert.equal(k.ayniYol('/a/b/../c', '/a/c', 'darwin'), true);
  assert.equal(k.ayniYol('/a/C', '/a/c', 'darwin'), false);
  assert.equal(k.mcpTanimi({ dizin: path.join(path.sep, 'U', 'x', '.cihaz-koprusu', '.'), node: '/n', ev: path.join(path.sep, 'U', 'x') }).env, undefined);
});

test('mcpTanimi: varsayılan dizinde KOPRU_DIZIN yok, ikinci hesapta var; Node yoksa Electron düz Node olarak', () => {
  const e = path.join(path.sep, 'Users', 'x');
  const d1 = path.join(e, '.cihaz-koprusu'), d2 = path.join(e, '.cihaz-koprusu-2');
  assert.deepEqual(k.mcpTanimi({ dizin: d1, node: '/n', ev: e }), { type: 'stdio', command: '/n', args: [path.join(d1, 'mcp', 'mcp.js')] });
  assert.deepEqual(k.mcpTanimi({ dizin: d2, node: '/n', ev: e }).env, { KOPRU_DIZIN: d2 });
  const t = k.mcpTanimi({ dizin: d1, node: null, ev: e });
  assert.equal(t.command, process.execPath);
  assert.deepEqual(t.env, { ELECTRON_RUN_AS_NODE: '1' });
});

// Sahte alt süreç: komut + argümanlara göre çıktı ve çıkış kodu.
function sahteCalistirici(yanit) {
  const cagri = [];
  const f = (komut, arglar, o) => {
    cagri.push({ komut, arglar, env: o.env });
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    const { kod = 0, cikti = '' } = yanit(komut, arglar) || {};
    setImmediate(() => { if (cikti) c.stdout.emit('data', Buffer.from(cikti)); c.emit('close', kod); });
    return c;
  };
  return { f, cagri };
}

test('kurVeKaydet: kopru kur (gerçek Node, ELECTRON_RUN_AS_NODE süzülür), sonra MCP remove + add-json', async () => {
  const { f, cagri } = sahteCalistirici((c, a) => (a[1] === 'kur' ? { cikti: "hook'lar → /x/settings.json  (Mac)\nMCP → /x/mcp.js\n" } : {}));
  const satirlar = [];
  const r = await k.kurVeKaydet({ depo: '/depo', dizin: path.join(os.homedir(), '.cihaz-koprusu'), node: '/n', claude: '/c', env: { A: '1', ELECTRON_RUN_AS_NODE: '1' }, satir: (m, t) => satirlar.push([t, m]), calistirici: f });
  assert.equal(r.tamam, true);
  assert.deepEqual(cagri.map(c => [c.komut, ...c.arglar.slice(0, 2)]), [['/n', path.join('/depo', 'yerel', 'kopru.js'), 'kur'], ['/c', 'mcp', 'remove'], ['/c', 'mcp', 'add-json']]);
  assert.equal(cagri[0].env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(cagri[0].env.A, '1');
  assert.deepEqual(JSON.parse(cagri[2].arglar.at(-1)).args, [path.join(os.homedir(), '.cihaz-koprusu', 'mcp', 'mcp.js')]);
  assert.deepEqual(satirlar.filter(s => s[0] === 'adim').map(s => s[1]), ['kur', `mcp:${k.MCP_ADI}`]);
  assert.ok(satirlar.some(s => s[0] === 'cikti' && s[1].includes('MCP →')));
});

test('kurVeKaydet: kur başarısızsa MCP adımına geçmez; Node yoksa hiç çalışmaz', async () => {
  const { f, cagri } = sahteCalistirici(() => ({ kod: 1, cikti: 'Köprü kurulmamış' }));
  const r = await k.kurVeKaydet({ depo: '/depo', dizin: '/d', node: '/n', claude: '/c', calistirici: f });
  assert.deepEqual([r.tamam, r.hata, cagri.length], [false, 'kur', 1]);
  const s = sahteCalistirici(() => ({}));
  const r2 = await k.kurVeKaydet({ depo: '/depo', dizin: '/d', node: null, calistirici: s.f });
  assert.deepEqual([r2.tamam, r2.hata, s.cagri.length], [false, 'node', 0]);
});
