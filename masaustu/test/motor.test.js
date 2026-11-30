const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const motor = require('../ana/motor');

// Sahte claude süreci: stdin'e yazılanları toplar, stdout'a satır basılabilir.
function sahteSurec() {
  const cagrilar = [];
  const spawnFn = (komut, arg, sec) => {
    const s = new EventEmitter();
    s.stdin = new PassThrough(); s.stdout = new PassThrough(); s.stderr = new PassThrough();
    s.exitCode = null; s.signalCode = null;
    s.yazilan = [];
    s.stdin.on('data', p => s.yazilan.push(...String(p).split('\n').filter(Boolean).map(x => JSON.parse(x))));
    s.kill = () => { s.exitCode = 0; s.emit('close', 0); };
    s.stdin.on('finish', () => setImmediate(() => { if (s.exitCode === null) { s.exitCode = 0; s.emit('close', 0); } }));
    s.bas = o => s.stdout.write(JSON.stringify(o) + '\n');
    cagrilar.push({ komut, arg, sec, s });
    return s;
  };
  return { spawnFn, cagrilar };
}
const bekle = () => new Promise(r => setImmediate(r));

test('argümanlar: stream-json giriş/çıkış, stdio izin aracı, model, efor, sürdürme', () => {
  const a = motor.argumanlar({ model: 'haiku', efor: 'low', kip: 'default', oturum: 'abc-123' });
  const deger = b => a[a.indexOf(b) + 1];
  assert.equal(deger('--input-format'), 'stream-json');
  assert.equal(deger('--output-format'), 'stream-json');
  assert.ok(a.includes('-p') && a.includes('--verbose'));
  assert.equal(deger('--permission-prompt-tool'), 'stdio');
  assert.equal(deger('--permission-mode'), 'default');
  assert.equal(deger('--model'), 'haiku');
  assert.equal(deger('--effort'), 'low');
  assert.equal(deger('--resume'), 'abc-123');
});

test('argümanlar: bilinmeyen model/efor/kip yok sayılır, geçersiz oturum kimliği hata', () => {
  const a = motor.argumanlar({ model: 'gpt', efor: 'cok', kip: 'bypassPermissions' });
  assert.ok(!a.includes('--model') && !a.includes('--effort') && !a.includes('--resume'));
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'auto');
  assert.throws(() => motor.argumanlar({ oturum: 'x; rm -rf /' }), /geçersiz/);
});

test('cevir: init, akan metin, düşünme, araç, araç sonucu, sonuç', () => {
  const tur = o => motor.cevir(o).map(e => e.tur);
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'init', session_id: 's1', model: 'claude-haiku', cwd: 'C:\\x' }), [{ tur: 'basladi', oturum: 's1', model: 'claude-haiku', cwd: 'C:\\x' }]);
  assert.deepEqual(motor.cevir({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Mer' } } }), [{ tur: 'parca', metin: 'Mer' }]);
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'local_command_stdout', content: 'Cleared' }), [{ tur: 'komut-cikti', metin: 'Cleared' }]);
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'compact_boundary' }), [{ tur: 'kompakt-bitti' }]);
  assert.deepEqual(motor.cevir({ type: 'assistant', timestamp: '2026-10-21T09:00:00Z', uuid: 'm1', message: { content: [{ type: 'text', text: 'done' }] } }), [{ tur: 'metin', metin: 'done', uuid: 'm1', timestamp: '2026-10-21T09:00:00Z' }]);
  assert.deepEqual(tur({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'thinking' } } }), ['dusunuyor']);
  const a = motor.cevir({ type: 'assistant', message: { content: [{ type: 'text', text: 'Tamam.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm   test' } }] } });
  assert.deepEqual(a, [{ tur: 'metin', metin: 'Tamam.' }, { tur: 'arac', id: 't1', ad: 'Bash', ozet: 'Bash: npm test' }]);
  assert.deepEqual(motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true }] } }), [{ tur: 'arac-sonuc', id: 't1', hata: true }]);
  const b = motor.cevir({ type: 'result', is_error: false, result: 'bitti', total_cost_usd: 0.01, duration_ms: 900, session_id: 's1' })[0];
  assert.equal(b.tur, 'bitti'); assert.equal(b.oturum, 's1'); assert.equal(b.hata, false);
  // Alt ajan içi ana akışa metin olarak girmez, kartına gider (alt-metin; ayrıntı: alt-ajan.test.js); iç kullanıcı metinleri akışa girmez.
  assert.deepEqual(motor.cevir({ type: 'assistant', parent_tool_use_id: 'x', message: { content: [{ type: 'text', text: 'iç' }] } }), [{ tur: 'alt-metin', ust: 'x', metin: 'iç' }]);
  assert.deepEqual(motor.cevir({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }), []);
  assert.deepEqual(motor.cevir({ type: 'user', message: { content: 'Selam<system-reminder>gizli</system-reminder>' } }), [{ tur: 'ben', metin: 'Selam' }]);
  assert.deepEqual(motor.cevir({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }), [{ tur: 'bilgi', metin: 'Durduruldu.' }]);
});

test('cevir: hook system event block kararını görünür kanca olayına çevirir', () => {
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'hook_response', decision: 'block', hook_name: 'UserPromptSubmit', reason: 'Önbellek soğuk' }),
    [{ tur: 'kanca-blok', neden: 'Önbellek soğuk', kanca: 'UserPromptSubmit' }]);
  assert.deepEqual(motor.cevir({ type: 'attachment', attachment: { type: 'hook_blocking_error', blockingError: { command: 'hook', blockingError: 'Durduruldu' } } }),
    [{ tur: 'kanca-blok', neden: 'Durduruldu', kanca: '' }]);
});

test('cevir: izin isteği (control_request can_use_tool) ve iptali', () => {
  const [e] = motor.cevir({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'PowerShell', input: { command: 'mkdir a' }, description: 'Klasör aç' } });
  assert.equal(e.tur, 'izin'); assert.equal(e.id, 'r1'); assert.equal(e.arac, 'PowerShell'); assert.equal(e.ozet, 'PowerShell: mkdir a'); assert.deepEqual(e.girdi, { command: 'mkdir a' });
  assert.deepEqual(motor.cevir({ type: 'control_cancel_request', request_id: 'r1' }), [{ tur: 'izin-iptal', id: 'r1' }]);
});

test('satirBolucu: parçalara bölünmüş satırlar ve bozuk satır', () => {
  const gelen = [];
  const b = motor.satirBolucu(o => gelen.push(o));
  b('{"a":1}\n{"b"'); b(':2}\nbozuk\n'); b('{"c":3}');
  assert.deepEqual(gelen, [{ a: 1 }, { b: 2 }]);
  b('\n');
  assert.deepEqual(gelen.at(-1), { c: 3 });
});

test('Oturum: mesaj stdin\'e stream-json gider, ekler yol olarak eklenir', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ claude: 'claude', cwd: process.cwd(), model: 'haiku', spawnFn });
  o.gonder('Bunu incele', [{ yol: 'C:\\Users\\a\\b.png' }, 'C:\\x\\c.pdf']);
  await bekle();
  const s = cagrilar[0].s;
  assert.equal(cagrilar.length, 1);
  assert.equal(cagrilar[0].sec.windowsHide, true);
  assert.equal(s.yazilan[0].type, 'user');
  assert.equal(s.yazilan[0].message.content, 'Bunu incele\n\nEkli dosyalar:\n- C:\\Users\\a\\b.png\n- C:\\x\\c.pdf');
  assert.equal(o.mesgul, true);
});

test('Oturum: oturum kimliği yakalanır, izin yanıtı control_response olarak yazılır', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  const olaylar = [];
  o.on('olay', e => olaylar.push(e));
  o.gonder('selam');
  const s = cagrilar[0].s;
  s.bas({ type: 'system', subtype: 'init', session_id: 'oturum-1' });
  s.bas({ type: 'control_request', request_id: 'r9', request: { subtype: 'can_use_tool', tool_name: 'Write', input: { file_path: 'a.txt', content: 'x' } } });
  await bekle();
  assert.equal(o.kimlik, 'oturum-1');
  assert.ok(olaylar.some(e => e.tur === 'izin' && e.id === 'r9'));
  assert.equal(o.izinYanit('r9', 'izin'), true);
  assert.equal(o.izinYanit('r9', 'izin'), false, 'aynı istek iki kez yanıtlanmaz');
  await bekle();
  const y = s.yazilan.at(-1);
  assert.deepEqual(y, { type: 'control_response', response: { subtype: 'success', request_id: 'r9', response: { behavior: 'allow', updatedInput: { file_path: 'a.txt', content: 'x' } } } });
  s.bas({ type: 'control_request', request_id: 'r10', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'rm x' } } });
  await bekle();
  o.izinYanit('r10', 'red');
  await bekle();
  assert.equal(s.yazilan.at(-1).response.response.behavior, 'deny');
  s.bas({ type: 'result', is_error: false, result: 'tamam', session_id: 'oturum-1' });
  await bekle();
  assert.equal(o.mesgul, false);
});

test('Oturum: model değişince süreç kapanır, sonraki mesaj aynı oturumu --resume ile açar', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ model: 'opus', spawnFn });
  o.gonder('bir');
  const s1 = cagrilar[0].s;
  s1.bas({ type: 'system', subtype: 'init', session_id: 'sur-42' });
  s1.bas({ type: 'result', session_id: 'sur-42' });
  await bekle();
  assert.equal(o.degistir({ model: 'haiku' }), true);
  await bekle(); await bekle();
  assert.equal(o.acik, false);
  o.gonder('iki');
  const a = cagrilar[1].arg;
  assert.equal(a[a.indexOf('--resume') + 1], 'sur-42');
  assert.equal(a[a.indexOf('--model') + 1], 'haiku');
  assert.equal(o.degistir({ model: 'haiku' }), false, 'aynı değer değişiklik sayılmaz');
});

test('Oturum: geçmişten açılan sohbet ilk mesajda --resume ile başlar; süreç ölürse yeniden açılır', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ oturum: 'eski-1', spawnFn });
  const olaylar = [];
  o.on('olay', e => olaylar.push(e));
  o.gonder('devam');
  assert.equal(cagrilar[0].arg[cagrilar[0].arg.indexOf('--resume') + 1], 'eski-1');
  cagrilar[0].s.stderr.write('çöktü');
  await bekle();
  cagrilar[0].s.exitCode = 1; cagrilar[0].s.emit('close', 1);
  assert.equal(olaylar.at(-1).tur, 'kapandi');
  assert.equal(olaylar.at(-1).yarida, true);
  assert.match(olaylar.at(-1).hata, /çöktü/);
  o.gonder('tekrar');
  assert.equal(cagrilar.length, 2);
  assert.equal(cagrilar[1].arg[cagrilar[1].arg.indexOf('--resume') + 1], 'eski-1');
});

test('Oturum: durdur yalnız meşgulken interrupt denetim isteği yazar', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  o.gonder('uzun iş');
  o.durdur();
  await bekle();
  const y = cagrilar[0].s.yazilan.at(-1);
  assert.equal(y.type, 'control_request');
  assert.equal(y.request.subtype, 'interrupt');
  assert.throws(() => o.gonder('  '), /boş/);
});

test('acikOturum: aynı oturum kimliği için açık süreç bulunur (yenilemeden sonra ikinci süreç açılmaz)', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const sohbetler = new Map();
  const ac = (oturum) => {
    const var_ = motor.acikOturum(sohbetler, oturum);
    if (var_) return var_;
    const anahtar = `s${sohbetler.size + 1}`;
    sohbetler.set(anahtar, { o: new motor.Oturum({ oturum, spawnFn }) });
    return anahtar;
  };
  const a = ac('eski-7');
  sohbetler.get(a).o.gonder('selam');
  assert.equal(ac('eski-7'), a, 'aynı oturum aynı anahtarı döndürür');
  // Yeni sohbetin kimliği init ile gelir; sonra o kimlikle açma da mevcut süreci bulur.
  const b = ac(null);
  sohbetler.get(b).o.gonder('yeni');
  cagrilar[1].s.bas({ type: 'system', subtype: 'init', session_id: 'yeni-1' });
  await bekle();
  assert.equal(ac('yeni-1'), b);
  assert.notEqual(ac(null), b, 'kimliksiz açma her zaman yeni süreçtir');
  assert.equal(motor.acikOturum(sohbetler, 'yok'), null);
  assert.equal(cagrilar.length, 2);
});

test('Oturum: meşgulken gönderilen mesaj hemen stdin\'e yazılır; sıradaki tur başlayınca yeniden meşgul olur', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  o.gonder('ilk iş');
  const s = cagrilar[0].s;
  s.bas({ type: 'system', subtype: 'init', session_id: 'q-1' });
  await bekle();
  assert.equal(o.mesgul, true);
  o.gonder('arada bir not');
  o.gonder('bir not daha');
  await bekle();
  assert.equal(cagrilar.length, 1, 'aynı süreç kullanılır');
  assert.deepEqual(s.yazilan.map(y => y.message.content), ['ilk iş', 'arada bir not', 'bir not daha']);
  assert.equal(o.mesgul, true);
  s.bas({ type: 'result', is_error: false, result: 'tamam', session_id: 'q-1' });
  await bekle();
  assert.equal(o.mesgul, false);
  // claude sıradaki mesajla yeni tura başlar.
  s.bas({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Not alındı' } } });
  await bekle();
  assert.equal(o.mesgul, true);
  s.bas({ type: 'result', is_error: false, result: 'tamam', session_id: 'q-1' });
  await bekle();
  assert.equal(o.mesgul, false);
});

test('argumanlar: Claude in Chrome varsayılan açık (--chrome); Ayarlar kapattıysa bayrak yok; ekArg sonda', () => {
  assert.ok(motor.argumanlar({}).includes('--chrome'));
  assert.ok(!motor.argumanlar({ chrome: false }).includes('--chrome'));
  const mcp = ['--mcp-config', '{"mcpServers":{}}'];
  assert.deepStrictEqual(motor.argumanlar({ ekArg: mcp }).slice(-2), mcp);
});

test('cevir: yazdığımız mesajın yankısı (isReplay) yeni balon değil, ben-islendi olur; bayrak argümanlarda', () => {
  assert.ok(motor.argumanlar({}).includes('--replay-user-messages'));
  assert.deepStrictEqual(motor.cevir({ type: 'user', isReplay: true, message: { role: 'user', content: 'ARAYA: 2+2?' } }), [{ tur: 'ben-islendi' }]);
  assert.deepStrictEqual(motor.cevir({ type: 'user', message: { role: 'user', content: 'merhaba' } }), [{ tur: 'ben', metin: 'merhaba' }]);
});
