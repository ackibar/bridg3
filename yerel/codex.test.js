require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Codex işçisi (yerel/codex.js, yerel/codex-ayar.js): argümanlar, --json olay ayrıştırma, başlatma ve MCP kaydı.
// node --test yerel/codex.test.js — gerçek codex çalışmaz (sahte süreç), sunucuya bir şey gitmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const cx = require('./codex');
const ayarli = require('./codex-ayar');

// codex-cli 0.163.0'ın gerçek `codex exec --json` çıktısı (geçici klasörde tek dosya oluşturma denemesi, 18 Eki 2026).
const GERCEK = [
  { type: 'thread.started', thread_id: '01a150a1-7110-78e0-ae7a-5dd3138ce99f' },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'İstenen dosyayı oluşturup yalnızca belirtilen metni yazıyorum.' } },
  { type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: '/bin/zsh -lc "printf \'%s\' \'merhaba codex\' > merhaba.txt"', aggregated_output: '', exit_code: null, status: 'in_progress' } },
  { type: 'item.completed', item: { id: 'item_1', type: 'command_execution', command: '/bin/zsh -lc "printf \'%s\' \'merhaba codex\' > merhaba.txt"', aggregated_output: '', exit_code: 0, status: 'completed' } },
  { type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: '`merhaba.txt` oluşturuldu; içinde yalnızca `merhaba codex` yazıyor.' } },
  { type: 'turn.completed', usage: { input_tokens: 36750, cached_input_tokens: 29696, output_tokens: 99, reasoning_output_tokens: 0 } },
];
// Aynı denemenin ilk hali: config.toml'daki model ChatGPT hesabıyla desteklenmiyordu.
const MODEL_HATASI = [
  { type: 'thread.started', thread_id: '01a150a1-2605-7293-b2bc-afae1d6dcd35' },
  { type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Model metadata for `gpt-6-astra` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.' } },
  { type: 'turn.started' },
  { type: 'error', message: '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-astra\' model is not supported when using Codex with a ChatGPT account."}}' },
  { type: 'turn.failed', error: { message: '{"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-astra\' model is not supported when using Codex with a ChatGPT account."}}' } },
];

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'codex-test-'));

test('argümanlar: exec --json -C, kum havuzu workspace-write (tehlikeli kipler verilemez), istem stdin\'den', () => {
  const a = cx.arglar({}, '/p', '/s.txt');
  assert.deepEqual(a, ['exec', '--json', '-C', '/p', '-s', 'workspace-write', '--skip-git-repo-check', '--color', 'never', '-o', '/s.txt', '-']);
  assert.equal(cx.kumHavuzu({ codex_sandbox: 'read-only' }), 'read-only');
  assert.equal(cx.kumHavuzu({ codex_sandbox: 'danger-full-access' }), 'workspace-write');
  for (const ayar of [{}, { codex_sandbox: 'danger-full-access' }, { codex_model: 'gpt-6-luna' }]) {
    const l = cx.arglar(ayar, '/p').join(' ');
    assert.doesNotMatch(l, /dangerously|danger-full-access|approve-for-me/);
  }
  assert.deepEqual(cx.arglar({ codex_model: 'gpt-6-luna' }, '/p').slice(-3), ['-m', 'gpt-6-luna', '-']);
  assert.equal(cx.modelAdi({ codex_model: 'x; rm' }), null, 'model adı süzülür');
});

test('köprü kuralları istemin başında: deploy, D1, kanca, kendi dal', () => {
  assert.match(cx.KURALLAR, /Deploy yok/);
  assert.match(cx.KURALLAR, /D1/);
  assert.match(cx.KURALLAR, /kanca\.js.*rapor-kanca\.js/);
  assert.match(cx.KURALLAR, /Commit yalnız kendi dalına/);
});

test('Windows: codex.cmd kabuksuz çalışsın diye paketin bin/codex.js\'i node ile', () => {
  const yol = 'C:\\Users\\u\\AppData\\Roaming\\npm\\codex.cmd';
  const js = path.join(path.dirname(yol), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  assert.deepEqual(cx.komutu(yol, 'win32', 'node.exe', f => f === js), { komut: 'node.exe', on: [js] });
  assert.deepEqual(cx.komutu(yol, 'win32', 'node.exe', () => false), { komut: yol, on: [] });
  assert.deepEqual(cx.komutu('/Users/u/.local/bin/codex', 'darwin'), { komut: '/Users/u/.local/bin/codex', on: [] });
});

test('olaylar: gerçek çıktıdan oturum, son yanıt, kullanım; ilerleme kabuk sarmalayıcısız komut', () => {
  const o = GERCEK.reduce(cx.olayIsle, {});
  assert.equal(o.oturum, '01a150a1-7110-78e0-ae7a-5dd3138ce99f');
  assert.equal(o.son, '`merhaba.txt` oluşturuldu; içinde yalnızca `merhaba codex` yazıyor.');
  assert.equal(o.bitti, true);
  assert.equal(o.basarisiz, undefined);
  assert.equal(o.kullanim.output_tokens, 99);
  assert.deepEqual(GERCEK.map(cx.ilerlemeMetni).filter(Boolean), ["Komut: printf '%s' 'merhaba codex' > merhaba.txt"]);
  const h = MODEL_HATASI.reduce(cx.olayIsle, {});
  assert.equal(h.basarisiz, true);
  assert.equal(h.hata, "The 'gpt-6-astra' model is not supported when using Codex with a ChatGPT account.");
  assert.equal(cx.ilerlemeMetni({ type: 'item.started', item: { type: 'mcp_tool_call', server: 'cihaz-koprusu', tool: 'gorev_guncelle' } }), 'Araç: cihaz-koprusu.gorev_guncelle');
});

// Sahte codex süreci: verilen olayları yazar, kodla kapanır.
function sahteSurec(olaylar, kod, alinan) {
  return (komut, arglar, secenek) => {
    const s = new EventEmitter();
    s.pid = 4242;
    s.stdout = new EventEmitter(); s.stderr = new EventEmitter();
    s.stdin = { on() {}, end(m) { alinan.istem = m; } };
    s.kill = () => {};
    Object.assign(alinan, { komut, arglar, secenek });
    setImmediate(() => {
      s.stdout.emit('data', olaylar.map(o => JSON.stringify(o)).join('\n') + '\n');
      setImmediate(() => s.emit('close', kod));
    });
    return s;
  };
}

function baslat(olaylar, kod) {
  const dizin = gecici(), alinan = {}, nabizlar = [];
  return new Promise(coz => {
    const bildirimler = [];
    cx.baslat({
      dizin, ayar: { codex_yol: process.execPath, codex_model: 'gpt-6-luna' }, g: { id: 'g1' }, istem: 'merhaba.txt oluştur', cwd: dizin,
      istemci: { gorevNabiz: (id, ilerleme) => { nabizlar.push(ilerleme); return Promise.resolve(); } },
      calistir: sahteSurec(olaylar, kod, alinan),
      bildir: (durum, ek) => { bildirimler.push([durum, ek]); if (durum !== 'calisiyor') coz({ bildirimler, alinan, dizin, nabizlar }); },
    });
  });
}

test('başlatma: istem kurallarla stdin\'den, -C proje; bitince son yanıt rapor, kayıt silinir', async () => {
  const r = await baslat(GERCEK, 0);
  assert.equal(r.alinan.komut, process.execPath);
  assert.deepEqual(r.alinan.arglar.slice(0, 4), ['exec', '--json', '-C', r.dizin]);
  assert.equal(r.alinan.secenek.cwd, r.dizin);
  assert.equal(r.alinan.secenek.env.KOPRU_DIZIN, r.dizin);
  assert.ok(r.alinan.istem.startsWith(cx.KURALLAR) && r.alinan.istem.endsWith('merhaba.txt oluştur'));
  assert.deepEqual(r.bildirimler.map(b => b[0]), ['calisiyor', 'bitti']);
  assert.match(r.bildirimler[1][1].sonuc, /merhaba\.txt/);
  assert.deepEqual(fs.readdirSync(path.join(r.dizin, 'codex')), []);
  assert.equal(cx.calisanlar.size, 0);
});

test('gerçek model: seçilen model görev kaydına yazılır; bilinmiyorsa (ayar da görev de yoksa) hiçbir şey yazılmaz', async () => {
  const durumlar = [[{ codex_yol: process.execPath, codex_model: 'gpt-6-luna' }, { id: 'g1' }, ['g1', 'gpt-6-luna']], [{ codex_yol: process.execPath }, { id: 'g2' }, null]];
  for (const [ayar, g, beklenen] of durumlar) {
    const modeller = [], dizin = gecici();
    await new Promise(coz => cx.baslat({
      dizin, ayar, g, istem: 'merhaba', cwd: dizin,
      istemci: { gorevNabiz: () => Promise.resolve(), gorevModeli: (id, m) => { modeller.push([id, m]); return Promise.resolve(); } },
      calistir: sahteSurec(GERCEK, 0, {}), bildir: d => { if (d !== 'calisiyor') coz(); },
    }));
    assert.deepEqual(modeller, beklenen ? [beklenen] : []);
  }
});

test('başlatma: turn.failed → hata, okunur ileti', async () => {
  const r = await baslat(MODEL_HATASI, 1);
  assert.deepEqual(r.bildirimler.at(-1), ['hata', { sonuc: "The 'gpt-6-astra' model is not supported when using Codex with a ChatGPT account." }]);
});

test('yarıda kalan: süreci ölmüş "basladi" görev reddedilir; yaşayan beklenir; kapanmış görevin kaydı silinir', async () => {
  const dizin = gecici(), k = path.join(dizin, 'codex');
  fs.mkdirSync(k);
  for (const [id, pid] of [['a', 11], ['b', 22], ['c', 33]]) fs.writeFileSync(path.join(k, `${id}.json`), JSON.stringify({ gorev: id, pid }));
  const guncellenen = [];
  const ist = {
    gorev: async id => ({ id, durum: id === 'c' ? 'bitti' : 'basladi' }),
    gorevGuncelle: async (id, durum, rapor) => { guncellenen.push([id, durum]); assert.match(rapor, /yarıda kaldı/); },
  };
  await cx.yarimKalanlar(dizin, ist, () => {}, { yasar: pid => pid === 22 });
  assert.deepEqual(guncellenen, [['a', 'reddedildi']]);
  assert.deepEqual(fs.readdirSync(k).sort(), ['b.json']);
});

test('MCP kaydı: config.toml\'a bölüm eklenir, önce yedek alınır, eski satırlar korunur; ikinci kez dokunulmaz', () => {
  const ev = gecici(), kopru = path.join(gecici(), '.cihaz-koprusu-cx');
  const dosya = path.join(ev, 'config.toml');
  const eski = 'model = "x"\n\n[mcp_servers.baska]\ncommand = "y"\n';
  fs.writeFileSync(dosya, eski);
  const kaynak = path.join(__dirname, '..', 'mcp');
  const r = ayarli.mcpKaydet(kopru, { ortam: { CODEX_HOME: ev }, node: '/usr/bin/node', kaynakKok: kaynak, simdi: new Date(2026, 9, 18, 23, 0, 42) });
  assert.equal(r.durum, 'eklendi');
  assert.equal(path.basename(r.yedek), 'config.toml.yedek-2026-10-18-230042');
  assert.equal(fs.readFileSync(r.yedek, 'utf8'), eski);
  const yeni = fs.readFileSync(dosya, 'utf8');
  assert.ok(yeni.startsWith(eski));
  assert.match(yeni, /\[mcp_servers\.cihaz-koprusu\]\ncommand = "\/usr\/bin\/node"\nargs = \[".*mcp\.js"\]/);
  assert.match(yeni, /KOPRU_DIZIN = ".*\.cihaz-koprusu-cx"/);
  assert.match(yeni, /\[mcp_servers\.cihaz-koprusu\.tools\.gorev_guncelle\]\napproval_mode = "approve"/);
  assert.doesNotMatch(yeni, /tools\.gorev_gonder\]/, 'başka cihaza iş açmak onaysız değil');
  assert.ok(fs.existsSync(path.join(kopru, 'mcp', 'mcp.js')));
  assert.equal(ayarli.mcpKaydet(kopru, { ortam: { CODEX_HOME: ev }, kaynakKok: kaynak }).durum, 'var');
  assert.equal(fs.readFileSync(dosya, 'utf8'), yeni);
});

test('worktree klasöründe ortak .git dizini yazılabilir eklenir (commit EPERM olmasın)', () => {
  const oku = () => 'gitdir: /Users/x/depo/.git/worktrees/dal\n';
  const windows = process.platform === 'win32';
  const cwd = windows ? 'C:\\Users\\x\\depo-wt\\dal' : '/Users/x/depo-wt/dal';
  const gitdir = windows ? 'C:\\Users\\x\\depo\\.git\\worktrees\\dal' : '/Users/x/depo/.git/worktrees/dal';
  assert.equal(cx.ortakGitDizini(cwd, () => `gitdir: ${gitdir}\n`), path.resolve(windows ? 'C:\\Users\\x\\depo\\.git' : '/Users/x/depo/.git'));
  assert.equal(cx.ortakGitDizini('/p', () => { throw new Error('yok'); }), null);
  assert.equal(cx.ortakGitDizini('/p', () => 'bozuk'), null);
  const a = cx.arglar({}, '/w', null, '/Users/x/depo/.git');
  assert.deepEqual(a.slice(a.indexOf('--add-dir'), a.indexOf('--add-dir') + 2), ['--add-dir', '/Users/x/depo/.git']);
  assert.ok(!cx.arglar({ codex_sandbox: 'read-only' }, '/w', null, '/Users/x/depo/.git').includes('--add-dir'));
});
