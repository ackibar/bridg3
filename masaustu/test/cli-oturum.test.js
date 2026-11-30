// Claude dışı hesapların canlı sohbeti (ana/cli-oturum.js): çıktı akarak olaylara dönüşür, sonraki mesaj aynı oturumu sürdürür,
// döngü bekçisi korunur. Gerçek CLI çalışmaz; spawnFn sahte süreç verir.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { CliOturum, komutArglari, TURLER } = require('../ana/cli-oturum');

function sahteSpawn(satirlarListesi) {
  const cagrilar = [];
  const fn = (komut, arglar, secenek) => {
    const s = new EventEmitter();
    s.stdout = new PassThrough(); s.stderr = new PassThrough(); s.stdin = new PassThrough();
    let girdi = ''; s.stdin.on('data', d => { girdi += d; });
    s.exitCode = null; s.signalCode = null;
    s.kill = () => { s.olduruldu = true; setImmediate(() => { s.exitCode = 143; s.emit('close', 143); }); };
    const satirlar = satirlarListesi[cagrilar.length] || [];
    cagrilar.push({ komut, arglar, secenek, s, girdi: () => girdi });
    setImmediate(() => {
      for (const l of satirlar) { if (s.olduruldu) break; s.stdout.write(`${JSON.stringify(l)}\n`); }
      setImmediate(() => { if (!s.olduruldu) { s.exitCode = 0; s.emit('close', 0); } });
    });
    return s;
  };
  return { fn, cagrilar };
}
const bitene = o => new Promise(coz => { const l = []; o.on('olay', e => { l.push(e); if (e.tur === 'bitti') coz(l); }); });

test('Gemini CLI: metin akarak gelir, istem stdin\'den gider, ikinci mesaj --resume ile aynı oturumda', async () => {
  const { fn, cagrilar } = sahteSpawn([
    [{ type: 'init', session_id: 's-1', model: 'gemini-3.8-flash' },
      { type: 'message', role: 'user', content: 'merhaba de' },
      { type: 'message', role: 'assistant', content: 'mer', delta: true },
      { type: 'message', role: 'assistant', content: 'haba', delta: true },
      { type: 'result', status: 'success', stats: {} }],
    [{ type: 'init', session_id: 's-1' }, { type: 'message', role: 'assistant', content: 'devam', delta: true }, { type: 'result', status: 'success' }],
  ]);
  const o = new CliOturum({ tur: 'gemini', cwd: '/yok', model: 'gemini-3.8-flash', efor: 'low', yol: '/x/gemini', spawnFn: fn,
    ortam: { PATH: '/yok', GEMINI_API_KEY: 'gizli', GOOGLE_API_KEY: 'gizli2' } });
  let p = bitene(o);
  o.gonder('merhaba de');
  let l = await p;
  assert.deepEqual(l.filter(e => e.tur === 'parca').map(e => e.metin), ['mer', 'haba']);
  assert.deepEqual(l.filter(e => e.tur === 'metin').map(e => e.metin), ['merhaba']);
  assert.equal(l.find(e => e.tur === 'basladi').oturum, 's-1');
  assert.equal(l.at(-1).hata, false);
  assert.equal(cagrilar[0].komut, '/x/gemini');
  assert.deepEqual(cagrilar[0].arglar, ['-p', '', '--output-format', 'stream-json', '--approval-mode', 'yolo', '--model', 'gemini-3.8-flash'], 'efor ad sonuna eklenmez');
  assert.equal(cagrilar[0].secenek.env.GEMINI_API_KEY, undefined, 'ücretli API anahtarı CLI\'ye geçmez');
  assert.equal(cagrilar[0].secenek.env.GOOGLE_API_KEY, undefined);
  assert.match(cagrilar[0].girdi(), /^Bridg3 sohbeti/); // ilk mesajda kısa kurallar, stdin'den
  p = bitene(o);
  o.gonder('devam et');
  l = await p;
  assert.deepEqual(l.filter(e => e.tur === 'metin').map(e => e.metin), ['devam']);
  assert.deepEqual(cagrilar[1].arglar.slice(-2), ['--resume', 's-1']);
  assert.equal(cagrilar[1].girdi(), 'devam et'); // kurallar yalnız ilk turda
  assert.equal(o.mesgul, false);
});

test('Gemini CLI: araç satırları ve hata sonucu; geçersiz model eklenmez; yalnız üç CLI türü var', async () => {
  const { fn } = sahteSpawn([[
    { type: 'init', session_id: 's-2' },
    { type: 'tool_use', tool_name: 'run_shell_command', tool_id: 't1', parameters: { command: 'ls' } },
    { type: 'tool_result', tool_id: 't1', status: 'success', output: 'a' },
    { type: 'result', status: 'error', error: { type: 'Kota', message: 'kota doldu' } },
  ]]);
  const o = new CliOturum({ tur: 'gemini', cwd: '/yok', yol: '/x/gemini', spawnFn: fn });
  const p = bitene(o);
  o.gonder('listele');
  const l = await p;
  assert.deepEqual(l.map(e => e.tur), ['basladi', 'arac', 'arac-sonuc', 'bitti']);
  assert.equal(l.find(e => e.tur === 'arac').ozet, 'run_shell_command: ls');
  assert.equal(l.at(-1).hata, true);
  assert.match(l.at(-1).sonuc, /kota doldu/);
  assert.ok(!komutArglari({ tur: 'gemini', istem: 'x', model: 'opus' }).arglar.includes('--model'));
  assert.deepEqual(TURLER, ['codex', 'opencode', 'gemini']);
});

test('codex: araç satırı ve yanıt; sonraki mesaj exec resume <thread>', async () => {
  const { fn, cagrilar } = sahteSpawn([
    [{ type: 'thread.started', thread_id: 't-9' },
      { type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'ls' } },
      { type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'ls', exit_code: 0 } },
      { type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: 'Bitti.' } },
      { type: 'turn.completed', usage: {} }],
    [{ type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'Tamam.' } }],
  ]);
  const o = new CliOturum({ tur: 'codex', cwd: '/tmp', model: 'gpt-6-luna', efor: 'low', yol: '/x/codex', spawnFn: fn });
  let p = bitene(o);
  o.gonder('listele');
  let l = await p;
  assert.deepEqual(l.map(e => e.tur), ['basladi', 'arac', 'arac-sonuc', 'metin', 'bitti']);
  assert.equal(o.kimlik, 't-9');
  assert.ok(cagrilar[0].arglar.includes('workspace-write'));
  p = bitene(o);
  o.gonder('sürdür');
  l = await p;
  const a = cagrilar[1].arglar;
  assert.deepEqual(a.slice(-3), ['resume', 't-9', '-']);
});

test('opencode: -s ile oturum sürer; çalışırken gelen mesaj sıraya girer', async () => {
  const { fn, cagrilar } = sahteSpawn([
    [{ type: 'text', sessionID: 'ses_1', part: { type: 'text', text: 'bir' } }],
    [{ type: 'text', sessionID: 'ses_1', part: { type: 'text', text: 'iki' } }],
  ]);
  const o = new CliOturum({ tur: 'opencode', cwd: '/tmp', model: 'opencode/big-pickle', yol: '/x/opencode', spawnFn: fn });
  const l = [];
  const iki = new Promise(coz => { let n = 0; o.on('olay', e => { l.push(e); if (e.tur === 'bitti' && ++n === 2) coz(); }); });
  o.gonder('bir');
  o.gonder('iki'); // meşgulken
  await iki;
  assert.deepEqual(l.filter(e => e.tur === 'metin').map(e => e.metin), ['bir', 'iki']);
  assert.ok(l.some(e => e.tur === 'ben-islendi'));
  const a = cagrilar[1].arglar;
  assert.equal(a[a.indexOf('-s') + 1], 'ses_1');
  assert.equal(a.at(-1), 'iki');
});

test('döngü bekçisi: aynı araç art arda eşikten fazla çağrılınca süreç durur', async () => {
  const adim = i => ({ type: 'tool_use', tool_name: 'chrome_ac', tool_id: `t${i}`, parameters: { url: 'https://a.com' } });
  const { fn, cagrilar } = sahteSpawn([[adim(1), adim(2), adim(3), adim(4), adim(5), adim(6)]]);
  const o = new CliOturum({ tur: 'gemini', cwd: '/yok', yol: '/x/gemini', spawnFn: fn });
  const p = bitene(o);
  o.gonder('aç');
  const l = await p;
  assert.ok(cagrilar[0].s.olduruldu);
  assert.equal(l.filter(e => e.tur === 'arac').length, 4);
  assert.ok(l.at(-1).hata);
  assert.match(l.at(-1).sonuc, /Döngü/);
});

test('komutArglari: geçersiz oturum kimliği ve model eklenmez', () => {
  const a = komutArglari({ tur: 'opencode', istem: 'x', model: 'a b', oturum: 'kötü kimlik' });
  assert.deepEqual(a.arglar, ['run', '--format', 'json', 'x']);
  assert.throws(() => new CliOturum({ tur: 'claude' }));
});
