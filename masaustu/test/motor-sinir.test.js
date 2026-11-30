const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const motor = require('../ana/motor');

// Sahte claude süreci: stdin'e yazılanları toplar, stdout'a satır basılabilir.
function sahteSurec() {
  const cagrilar = [];
  const spawnFn = (komut, arg, sec) => {
    const s = new EventEmitter();
    s.stdin = new PassThrough(); s.stdout = new PassThrough(); s.stderr = new PassThrough();
    s.exitCode = null; s.signalCode = null; s.yazilan = [];
    s.stdin.on('data', p => String(p).split('\n').filter(Boolean).forEach(x => { try { s.yazilan.push(JSON.parse(x)); } catch { s.yazilan.push(x); } }));
    s.kill = () => { s.exitCode = 0; s.emit('close', 0); };
    s.stdin.on('finish', () => setImmediate(() => { if (s.exitCode === null) { s.exitCode = 0; s.emit('close', 0); } }));
    s.bas = o => s.stdout.write(JSON.stringify(o) + '\n');
    cagrilar.push({ komut, arg, sec, s });
    return s;
  };
  return { spawnFn, cagrilar };
}
const bekle = () => new Promise(r => setImmediate(r));
const dinle = o => { const e = []; o.on('olay', x => e.push(x)); return e; };
const TEL = 'Stop hook feedback:\n[Kullanıcıdan telefonla gelen mesaj]\nMerhaba';

test('argümanlar: boş çağrı varsayılanları ve sabit listeler', () => {
  const a = motor.argumanlar();
  assert.ok(!a.includes('--model') && !a.includes('--effort') && !a.includes('--resume'));
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'auto');
  assert.ok(a.includes('--chrome'));
  assert.deepEqual(motor.MODELLER, ['opus', 'sonnet', 'haiku', 'fable']);
  assert.deepEqual(motor.EFORLAR, ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(motor.KIPLER, ['auto', 'acceptEdits', 'default', 'plan']);
}); test('argümanlar: her geçerli değer eklenir, büyük harf bilinmez', () => {
  const deger = (o, b) => { const a = motor.argumanlar(o); return a[a.indexOf(b) + 1]; };
  for (const model of motor.MODELLER) assert.equal(deger({ model }, '--model'), model);
  for (const efor of motor.EFORLAR) assert.equal(deger({ efor }, '--effort'), efor);
  for (const kip of motor.KIPLER) assert.equal(deger({ kip }, '--permission-mode'), kip);
  assert.ok(!motor.argumanlar({ model: 'Opus' }).includes('--model'));
  assert.equal(deger({ kip: 'AUTO' }, '--permission-mode'), 'auto');
}); test('argümanlar: oturum kimliği 1 ve 64 karakterde geçer, 65 ve geçersiz karakterde hata', () => {
  const resume = n => motor.argumanlar({ oturum: n }).includes('--resume');
  assert.equal(resume('a'), true);
  assert.equal(resume('a'.repeat(64)), true);
  assert.equal(resume('a_b-9'), true);
  assert.throws(() => motor.argumanlar({ oturum: 'a'.repeat(65) }), /geçersiz/);
  for (const kotu of ['a b', 'a:b', 'a/b', 'ç', 'a\ny', 'a.b']) assert.throws(() => motor.argumanlar({ oturum: kotu }), /geçersiz/);
  for (const bos of [null, undefined, '', 0]) assert.ok(!motor.argumanlar({ oturum: bos }).includes('--resume'));
}); test('argümanlar: chrome yalnız false ile kapanır; ekArg sona eklenir, dizi değişmez', () => {
  assert.ok(!motor.argumanlar({ chrome: false }).includes('--chrome'));
  for (const chrome of [undefined, null, 0, '', 'hayır']) assert.ok(motor.argumanlar({ chrome }).includes('--chrome'));
  const ek = ['--mcp-config', '{"mcpServers":{}}'];
  assert.deepEqual(motor.argumanlar({ ekArg: ek }).slice(-2), ek);
  assert.deepEqual(ek, ['--mcp-config', '{"mcpServers":{}}']);
  assert.notEqual(motor.argumanlar(), motor.argumanlar());
}); test('aracOzeti: alan önceliği, boş değer atlama, boşluk ve 120 karakter sınırı', () => {
  assert.equal(motor.aracOzeti('Bash'), 'Bash');
  assert.equal(motor.aracOzeti('A', { command: 'c', file_path: 'f', path: 'p' }), 'A: c');
  assert.equal(motor.aracOzeti('A', { command: '', file_path: 'f' }), 'A: f');
  assert.equal(motor.aracOzeti('A', { command: 0, pattern: 'p' }), 'A: p');
  assert.equal(motor.aracOzeti('A', { command: 'x'.repeat(120) }), `A: ${'x'.repeat(120)}`);
  assert.equal(motor.aracOzeti('A', { command: 'x'.repeat(121) }).length, 123);
  assert.equal(motor.aracOzeti('A', { command: 'a\n\t b  c' }), 'A: a b c');
  assert.equal(motor.aracOzeti('A', { command: ' a ' }), 'A:  a ', 'kırpma yok, yalnız boşluk sadeleşir');
  assert.equal(motor.aracOzeti('A', { command: 123 }), 'A: 123');
  assert.equal(motor.aracOzeti('A', { command: { a: 1 } }), 'A: [object Object]');
  assert.equal(motor.aracOzeti('A', { questions: [{ question: 'Ne?' }] }), 'A: Ne?');
  for (const questions of [[], [{}], 'abc']) assert.equal(motor.aracOzeti('A', { questions }), 'A');
  assert.equal(motor.aracOzeti('', { command: 'c' }), ': c');
}); test('cevir: nesne olmayan ve bilinmeyen satırlar boş dizi', () => {
  for (const v of [null, undefined, 0, '', 'metin', 5, [], true]) assert.deepEqual(motor.cevir(v), []);
  assert.deepEqual(motor.cevir({}), []);
  assert.deepEqual(motor.cevir({ type: 'bilinmeyen' }), []);
}); test('cevir: system init ve task_notification sınırları', () => {
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'init' }), [{ tur: 'basladi', oturum: undefined, model: null, cwd: null }]);
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'bilinmeyen' }), []);
  const n = s => motor.cevir({ type: 'system', subtype: 'task_notification', tool_use_id: 't', status: s, summary: 'x' })[0];
  assert.equal(n('completed').durum, 'bitti');
  assert.equal(n('failed').durum, 'hata');
  assert.equal(n(undefined).durum, 'hata');
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'task_notification', status: 'completed' }), []);
  assert.equal(motor.cevir({ type: 'system', subtype: 'task_notification', tool_use_id: 't', summary: 'x'.repeat(401) })[0].ozet.length, 400);
  assert.equal(motor.cevir({ type: 'system', subtype: 'task_notification', tool_use_id: 't', summary: 123 })[0].ozet, '123');
}); test('cevir: yarım stream_event olayları ve alt ajan bastırması', () => {
  assert.deepEqual(motor.cevir({ type: 'stream_event' }), []);
  const d = delta => motor.cevir({ type: 'stream_event', event: { type: 'content_block_delta', delta } });
  assert.deepEqual(d({ type: 'text_delta', text: '' }), []);
  assert.deepEqual(d({ type: 'text_delta' }), []);
  assert.deepEqual(d({ type: 'thinking_delta' }), [{ tur: 'dusunuyor' }]);
  assert.deepEqual(motor.cevir({ type: 'stream_event', event: { type: 'bilinmeyen' } }), []);
  const olay = { type: 'stream_event', parent_tool_use_id: 'x', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'iç' } } };
  assert.deepEqual(motor.cevir(olay), []);
  assert.deepEqual(motor.cevir(olay, { ust: 'y' }), []);
}); test('cevir: assistant içerik sınırları ve alt ajan künyesi', () => {
  assert.deepEqual(motor.cevir({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'x' }] } }), []);
  assert.deepEqual(motor.cevir({ type: 'assistant' }), []);
  assert.deepEqual(motor.cevir({ type: 'assistant', message: { content: [{ type: 'text', text: '   ' }] } }), []);
  const [e] = motor.cevir({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a1', name: 'Agent', input: { description: '  iki   boşluk ', prompt: 123, model: 'sonnet', run_in_background: true } }] } });
  assert.equal(e.tur, 'arac');
  assert.deepEqual(e.alt, { tip: 'general-purpose', aciklama: 'iki boşluk', model: 'sonnet', istem: '123', arka: true });
  assert.equal(motor.cevir({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'b1', name: 'Bash', input: {} }] } })[0].alt, undefined);
}); test('cevir: tool_result içerik biçimleri ve alt ajan sonucu', () => {
  const r = (content, ek = {}) => motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', ...ek, content }] } })[0];
  assert.equal(r('abc').metin, 'abc');
  assert.equal(r([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]).metin, 'a\nb');
  assert.equal('metin' in r(undefined), false);
  assert.equal('metin' in r(''), false);
  assert.equal(r('x', { is_error: 'evet' }).hata, true);
  const veri = { agentId: 'ajan-1', status: 'completed', totalDurationMs: 5, totalToolUseCount: 2, resolvedModel: 'sonnet' };
  const [a] = motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'x' }] }, tool_use_result: veri });
  assert.deepEqual(a.alt, { durum: 'bitti', sure: 5, arac: 2, model: 'sonnet', ajan: 'ajan-1' });
  const [h] = motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: 'x' }] }, tool_use_result: { agentId: 'boş luk', status: 'async_launched' } });
  assert.deepEqual(h.alt, { durum: 'arka' });
  for (const ek of [{ isSidechain: true }, { isMeta: true }]) {
    assert.deepEqual(motor.cevir({ type: 'user', ...ek, message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'x' }] } }), []);
  }
}); test('cevir: kullanıcı metni temizliği ve durdurma notu', () => {
  const u = content => motor.cevir({ type: 'user', message: { content } });
  assert.deepEqual(u('<system-reminder>x</system-reminder>'), []);
  assert.deepEqual(u('   '), []);
  assert.deepEqual(u('<command-name>/clear</command-name>'), []);
  assert.deepEqual(u('Gizli<system-reminder>x</system-reminder>'), [{ tur: 'ben', metin: 'Gizli' }]);
  assert.deepEqual(u('[Request interrupted by user]'), [{ tur: 'bilgi', metin: 'Durduruldu.' }]);
  assert.deepEqual(u(' [Request interrupted by user]'), [{ tur: 'bilgi', metin: 'Durduruldu.' }], 'kırpıldıktan sonra eşleşir');
  assert.deepEqual(u('<task-notification><summary>x</summary></task-notification>'), []);
}); test('cevir: isReplay, isMeta, telefon ve attachment', () => {
  assert.deepEqual(motor.cevir({ type: 'user', isReplay: true, message: { content: 'x' } }), [{ tur: 'ben-islendi' }]);
  assert.deepEqual(motor.cevir({ type: 'user', isMeta: true, message: { content: 'normal' } }), []);
  assert.deepEqual(motor.cevir({ type: 'user', isMeta: true, message: { content: TEL } }), [{ tur: 'ben', metin: 'Merhaba', telefon: true, etiket: 'Telefondan' }]);
  assert.equal(motor.cevir({ type: 'attachment', rendered: [{ content: TEL }] })[0].telefon, true);
  assert.deepEqual(motor.cevir({ type: 'attachment', rendered: [{ content: 'normal' }] }), []);
  assert.equal(motor.cevir({ type: 'attachment', rendered: [{ content: TEL }, { content: 'ikinci' }] }).length, 1);
}); test('cevir: control_request sınırları ve soru listesi', () => {
  assert.deepEqual(motor.cevir({ type: 'control_request', request: { subtype: 'bilinmeyen' } }), []);
  assert.deepEqual(motor.cevir({ type: 'control_request' }), []);
  const [e] = motor.cevir({ type: 'control_request', request_id: 'r', request: { subtype: 'can_use_tool', tool_name: 'Bash' } });
  assert.deepEqual(e.girdi, {}); assert.equal(e.aciklama, ''); assert.equal(e.ozet, 'Bash');
  const soru = (questions, id) => motor.cevir({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions } } })[0];
  assert.equal('sorular' in soru('x', 'r2'), false);
  assert.deepEqual(soru([], 'r3').sorular, []);
  assert.deepEqual(motor.cevir({ type: 'control_cancel_request' }), [{ tur: 'izin-iptal', id: undefined }]);
}); test('cevir: result, rate_limit ve uuid sınırları', () => {
  assert.deepEqual(motor.cevir({ type: 'result' }), [{ tur: 'bitti', hata: false, sonuc: '', maliyet: null, sure: null, oturum: null }]);
  const [r] = motor.cevir({ type: 'result', result: 42, total_cost_usd: 0, duration_ms: 0, is_error: 'x' });
  assert.equal(r.sonuc, ''); assert.equal(r.maliyet, 0); assert.equal(r.sure, 0); assert.equal(r.hata, true);
  assert.deepEqual(motor.cevir({ type: 'rate_limit_event' }), [{ tur: 'limit', bilgi: {} }]);
  assert.equal(motor.cevir({ type: 'user', uuid: 'u1', message: { content: 'x' } })[0].uuid, 'u1');
  assert.equal(motor.cevir({ type: 'assistant', uuid: 'u2', message: { content: [{ type: 'text', text: 'x' }] } })[0].uuid, 'u2');
  const [p] = motor.cevir({ type: 'stream_event', uuid: 'u3', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } } });
  assert.equal('uuid' in p, false);
  assert.equal('uuid' in motor.cevir({ type: 'user', uuid: '', message: { content: 'x' } })[0], false);
}); test('satirBolucu: boş/bozuk satır, JSON skalerleri ve bölünen satır', () => {
  const gelen = [];
  const b = motor.satirBolucu(o => gelen.push(o));
  b(''); b('\n\n   \n'); b('bozuk\n{"a":1}\r\n');
  assert.deepEqual(gelen, [{ a: 1 }]);
  b('5\n"x"\nnull\ntrue\n');
  assert.deepEqual(gelen, [{ a: 1 }, 5, 'x', null, true]);
  b('{"b":2}'); assert.equal(gelen.at(-1), true);
  b('\n'); assert.deepEqual(gelen.at(-1), { b: 2 });
  b('{"c":'); b('3}\n{"d":4}\n{"e"'); assert.deepEqual(gelen.slice(-2), [{ c: 3 }, { d: 4 }]);
  b(':5}\n'); assert.deepEqual(gelen.at(-1), { e: 5 });
}); test('kullaniciSatiri: boş metin, kırpma, sayı, satır sonu ve ekler', () => {
  const c = (m, e) => JSON.parse(motor.kullaniciSatiri(m, e)).message.content;
  assert.equal(c(''), ''); assert.equal(c('   '), ''); assert.equal(c(null), ''); assert.equal(c(42), '42');
  assert.equal(c(' a\nb '), 'a\nb');
  assert.ok(motor.kullaniciSatiri('x').endsWith('\n') && !motor.kullaniciSatiri('x').endsWith('\n\n'));
  assert.equal(c('x', ['/a.png', { yol: '/b.pdf' }, { yol: '' }, '']), 'x\n\nEkli dosyalar:\n- /a.png\n- /b.pdf');
  assert.equal(c('x', [{ yol: 0 }]), 'x');
  assert.equal(c('x', ['/a.png', '/a.png']), 'x\n\nEkli dosyalar:\n- /a.png\n- /a.png');
  assert.equal(c('  ', ['/a.png']), 'Ekli dosyalar:\n- /a.png');
}); test('izinSatiri ve soruSatiri: varsayılanlar, girdi değişmezliği', () => {
  const y = s => JSON.parse(s).response.response;
  assert.deepEqual(y(motor.izinSatiri('r', 'izin', { a: 1 })), { behavior: 'allow', updatedInput: { a: 1 } });
  assert.deepEqual(y(motor.izinSatiri('r', 'izin')), { behavior: 'allow', updatedInput: {} });
  assert.deepEqual(y(motor.izinSatiri('r', 'izin', 0)), { behavior: 'allow', updatedInput: {} });
  for (const karar of ['red', 'İZİN', undefined]) assert.equal(y(motor.izinSatiri('r', karar)).behavior, 'deny');
  assert.equal(JSON.parse(motor.izinSatiri('', 'izin')).response.request_id, '');
  const girdi = { questions: [{ question: 'q' }] };
  assert.deepEqual(y(motor.soruSatiri('r', girdi, { q: 'a' })).updatedInput, { questions: [{ question: 'q' }], answers: { q: 'a' } });
  assert.deepEqual(girdi, { questions: [{ question: 'q' }] });
  assert.deepEqual(y(motor.soruSatiri('r', undefined, null)).updatedInput, { answers: null });
}); test('cevaplariTemizle: sorulmayan/boş cevaplar, 4000 sınırı ve bozuk girdi', () => {
  const sorular = [{ question: 'q1' }, { question: 'q2' }, {}];
  assert.deepEqual(motor.cevaplariTemizle(sorular, { q1: ' a ', q2: '  ', q3: 'x', ' q1 ': 'y' }), { q1: 'a' });
  assert.deepEqual(motor.cevaplariTemizle(sorular, { q1: ['a', 'b'] }), { q1: 'a, b' });
  assert.deepEqual(motor.cevaplariTemizle(sorular, { q1: 0 }), { q1: '0' });
  assert.deepEqual(motor.cevaplariTemizle(sorular, { q1: null, q2: [] }), null);
  assert.deepEqual(motor.cevaplariTemizle(sorular, { q1: { a: 1 } }), { q1: '[object Object]' });
  assert.equal(motor.cevaplariTemizle([{ question: 'q' }], { q: 'x'.repeat(4000) }).q.length, 4000);
  assert.equal(motor.cevaplariTemizle([{ question: 'q' }], { q: 'x'.repeat(4001) }).q.length, 4000);
  for (const s of [null, undefined, [], 'x', 5, {}]) assert.equal(motor.cevaplariTemizle(s, { q: 'a' }), null);
  for (const v of [null, undefined, 'x', 5, ['a'], () => {}]) assert.equal(motor.cevaplariTemizle([{ question: 'q' }], v), null);
}); test('Oturum: varsayılanlar ve baslat iki kez süreç açmaz', () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  assert.deepEqual([o.claude, o.cwd, o.model, o.efor, o.kip, o.kimlik], ['claude', process.cwd(), null, null, 'auto', null]);
  assert.equal(o.chrome, true); assert.equal(o.acik, false); assert.equal(o.mesgul, false); assert.equal(o.izinler.size, 0);
  o.baslat(); o.baslat();
  assert.equal(cagrilar.length, 1); assert.equal(o.acik, true);
  assert.deepEqual(cagrilar[0].sec.stdio, ['pipe', 'pipe', 'pipe']);
  assert.equal(cagrilar[0].sec.windowsHide, true); assert.equal(cagrilar[0].sec.cwd, process.cwd());
}); test('Oturum: boş mesaj süreç açmaz, ek varken boş metin yazılır', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  for (const bos of ['', '   ', null, undefined, 0]) assert.throws(() => o.gonder(bos), /boş/);
  assert.equal(cagrilar.length, 0); assert.equal(o.mesgul, false);
  o.sonTelefonMesaji = 'eski'; o.gonder('  ', ['/a.png']);
  await bekle();
  assert.equal(cagrilar[0].s.yazilan[0].message.content, 'Ekli dosyalar:\n- /a.png');
  assert.equal(o.mesgul, true); assert.equal(o.sonTelefonMesaji, null);
  const o2 = new motor.Oturum({ spawnFn }); o2.gonder(42);
  await bekle();
  assert.equal(cagrilar[1].s.yazilan[0].message.content, '42');
}); test('Oturum: yaz süreci başlatır; izinYanit bilinmeyen ya da kapalıyken false', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  assert.equal(o.izinYanit('yok', 'izin'), false);
  o.yaz('ham\n');
  await bekle();
  assert.equal(o.acik, true); assert.deepEqual(cagrilar[0].s.yazilan, ['ham']);
  o.izinler.set('r', { a: 1 });
  assert.equal(o.izinYanit('r', 'izin'), true); assert.equal(o.izinler.has('r'), false);
  assert.equal(o.izinYanit('r', 'izin'), false);
  cagrilar[0].s.exitCode = 1; cagrilar[0].s.emit('close', 1);
  o.izinler.set('r2', {});
  assert.equal(o.izinYanit('r2', 'izin'), false);
}); test('Oturum: soruYanit cevapsız hata verir, bekleyen soru korunur', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  o.izinler.set('q', { questions: [{ question: 'Ad?' }] });
  assert.equal(o.soruYanit('q', { 'Ad?': 'Orhan' }), false, 'süreç yokken yanıtlanmaz');
  o.baslat(); o.izinler.set('q', { questions: [{ question: 'Ad?' }] });
  assert.throws(() => o.soruYanit('q', {}), /Cevap yok/);
  assert.throws(() => o.soruYanit('q', { Başka: 'x' }), /Cevap yok/);
  assert.equal(o.izinler.has('q'), true); assert.deepEqual(o.sorular('q'), [{ question: 'Ad?' }]);
  assert.equal(o.soruYanit('q', { 'Ad?': 'Orhan' }), true);
  await bekle();
  assert.equal(o.izinler.has('q'), false);
  assert.deepEqual(cagrilar[0].s.yazilan.at(-1).response.response.updatedInput.answers, { 'Ad?': 'Orhan' });
  assert.equal(o.soruYanit('q', { 'Ad?': 'Orhan' }), false);
  o.izinler.set('x', { a: 1 });
  assert.equal(o.sorular('x'), null); assert.equal(o.sorular('yok'), null);
}); test('Oturum: durdur yalnız meşgulken yazar, istek kimliği benzersiz', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  o.durdur(); assert.equal(cagrilar.length, 0);
  o.gonder('iş'); o.durdur(); o.durdur();
  await bekle();
  const s = cagrilar[0].s;
  const y = s.yazilan.filter(x => x.type === 'control_request');
  assert.deepEqual(y.map(x => x.request.subtype), ['interrupt', 'interrupt']);
  assert.notEqual(y[0].request_id, y[1].request_id);
  assert.match(y[0].request_id, /^durdur-\d+-\d+$/);
  s.bas({ type: 'result' }); await bekle();
  assert.equal(o.mesgul, false);
  o.durdur(); await bekle();
  assert.equal(s.yazilan.filter(x => x.type === 'control_request').length, 2);
}); test('Oturum: satirIsle meşguliyet geçişleri', () => {
  const { spawnFn } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  const olaylar = dinle(o);
  o.satirIsle({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'x' }] } });
  assert.equal(o.mesgul, false, 'araç sonucu tek başına meşgul etmez');
  o.satirIsle({ type: 'control_cancel_request', request_id: 'r' });
  assert.equal(o.mesgul, false, 'izin iptali meşgul etmez');
  o.satirIsle({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'a' } } });
  assert.equal(o.mesgul, true);
  o.satirIsle({ type: 'control_cancel_request', request_id: 'r2' });
  assert.equal(o.mesgul, true);
  o.satirIsle({ type: 'result' }); assert.equal(o.mesgul, false);
  o.satirIsle({ type: 'control_request', request_id: 'r3', request: { subtype: 'can_use_tool', tool_name: 'Bash' } });
  assert.equal(o.mesgul, true, 'izin isteği tur başlatır');
  assert.deepEqual(olaylar.map(e => e.tur), ['arac-sonuc', 'izin-iptal', 'parca', 'izin-iptal', 'bitti', 'izin']);
  const sayi = olaylar.length;
  o.satirIsle({ type: 'bilinmeyen' });
  assert.equal(olaylar.length, sayi);
}); test('Oturum: init/bitti kimliği günceller, izin haritası işlenir', () => {
  const { spawnFn } = sahteSurec();
  const o = new motor.Oturum({ spawnFn, oturum: 'ilk' });
  o.satirIsle({ type: 'system', subtype: 'init', session_id: 'yeni' });
  assert.equal(o.kimlik, 'yeni');
  o.satirIsle({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'x' } } });
  assert.equal(o.izinler.get('r1').command, 'x');
  o.satirIsle({ type: 'control_cancel_request', request_id: 'r1' });
  assert.equal(o.izinler.has('r1'), false);
  o.satirIsle({ type: 'control_request', request_id: 'r2', request: { subtype: 'can_use_tool', tool_name: 'Bash' } });
  o.satirIsle({ type: 'result' });
  assert.equal(o.izinler.has('r2'), true, 'bitti bekleyen izinleri silmez');
  o.satirIsle({ type: 'result', session_id: 'son' }); assert.equal(o.kimlik, 'son');
  o.satirIsle({ type: 'result' }); assert.equal(o.kimlik, 'son', 'kimliksiz sonuç kimliği silmez');
}); test('Oturum: aynı telefon mesajı tekrarı süzülür, başka olay süzgeci açar', () => {
  const { spawnFn } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  const olaylar = dinle(o);
  const tel = { type: 'user', message: { content: TEL } };
  const selam = { type: 'user', message: { content: TEL.replace('Merhaba', 'Selam') } };
  o.satirIsle(tel); o.satirIsle(tel);
  assert.equal(olaylar.filter(e => e.tur === 'ben').length, 1); assert.equal(olaylar.at(-1).metin, 'Merhaba');
  o.satirIsle(selam); o.satirIsle(selam);
  assert.equal(olaylar.filter(e => e.tur === 'ben').length, 2, 'değişen metin geçer, tekrarı süzülür');
  o.satirIsle({ type: 'result' }); o.satirIsle(tel);
  assert.equal(olaylar.filter(e => e.tur === 'ben').length, 3);
}); test('Oturum: stderr 4000, close hatası 1500 karakterle kırpılır', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  const olaylar = dinle(o);
  o.gonder('x');
  const s = cagrilar[0].s;
  s.stderr.write('a'.repeat(5000)); await bekle();
  assert.equal(o.hata.length, 4000);
  s.stderr.write('SON'); await bekle();
  assert.equal(o.hata.length, 4000); assert.ok(o.hata.endsWith('SON'));
  s.emit('error', new Error('spawn yok')); assert.equal(o.hata, 'spawn yok');
  s.stderr.write('b'.repeat(5000)); await bekle();
  s.exitCode = 1; s.emit('close', 1);
  assert.equal(olaylar.at(-1).hata.length, 1500);
  o.gonder('yeni'); await bekle();
  assert.equal(o.hata, '', 'yeni süreç hatayı temizler');
}); test('Oturum: close yarida bilgisi verir, bekleyen izinleri iptal eder, eski süreci yok sayar', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  const olaylar = dinle(o);
  o.gonder('uzun');
  const s = cagrilar[0].s;
  o.izinler.set('a', {}); o.izinler.set('b', {});
  s.exitCode = 1; s.emit('close', 1);
  assert.deepEqual(olaylar.map(e => e.tur), ['izin-iptal', 'izin-iptal', 'kapandi']);
  assert.deepEqual(olaylar.slice(0, 2).map(e => e.id).sort(), ['a', 'b']);
  assert.equal(olaylar.at(-1).yarida, true); assert.equal(olaylar.at(-1).kod, 1);
  assert.equal(o.izinler.size, 0); assert.equal(o.acik, false); assert.equal(o.mesgul, false);
  o.gonder('ikinci');
  const s2 = cagrilar[1].s;
  s.emit('close', 0);
  assert.equal(olaylar.at(-1).tur, 'kapandi', 'eski sürecin close olayı yeniden işlenmez');
  s2.bas({ type: 'system', subtype: 'init', session_id: 'ikinci-1' }); s2.bas({ type: 'result' });
  await bekle();
  s2.exitCode = 0; s2.emit('close', 0);
  assert.equal(olaylar.at(-1).yarida, false); assert.equal(olaylar.at(-1).hata, '');
}); test('Oturum: kapat süreç yokken sessiz, kapatiliyor hata gizler', () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn });
  o.kapat(); assert.equal(cagrilar.length, 0);
  const olaylar = dinle(o);
  o.gonder('x'); o.kapat(); assert.equal(o.kapatiliyor, true);
  cagrilar[0].s.exitCode = 1; cagrilar[0].s.emit('close', 1);
  assert.equal(olaylar.at(-1).hata, '', 'kullanıcı kapattıysa hata gösterilmez');
  assert.equal(o.kapatiliyor, false);
  o.kapat(); assert.equal(olaylar.length, 1);
}); test('Oturum: degistir undefined değeri yok sayar, meşgulken süreç kapatmaz', async () => {
  const { spawnFn, cagrilar } = sahteSurec();
  const o = new motor.Oturum({ spawnFn, model: 'opus', efor: 'low', kip: 'auto' });
  assert.equal(o.degistir(), false);
  assert.equal(o.degistir({ model: undefined, efor: undefined, kip: undefined }), false);
  assert.equal(o.degistir({ model: 'opus' }), false);
  o.gonder('bir');
  const s = cagrilar[0].s;
  s.bas({ type: 'system', subtype: 'init', session_id: 's1' });
  await bekle();
  assert.equal(o.degistir({ model: 'haiku' }), true);
  assert.equal(o.acik, true, 'meşgulken kapatılmaz');
  s.bas({ type: 'result' }); await bekle();
  assert.equal(o.degistir({ efor: 'high' }), true);
  assert.equal(o.degistir({ kip: 'plan' }), true);
  assert.equal(o.degistir({ model: null }), true, 'null da değişikliktir');
  await bekle(); await bekle();
  assert.equal(o.acik, false);
}); test('acikOturum: boş kimlik null, ilk eşleşme döner, dizi çiftleri de çalışır', () => {
  const sohbetler = new Map([['a', { o: { kimlik: 'x' } }], ['b', { o: { kimlik: 'x' } }]]);
  assert.equal(motor.acikOturum(sohbetler, 'x'), 'a');
  for (const bos of [null, undefined, '', 0]) assert.equal(motor.acikOturum(sohbetler, bos), null);
  assert.equal(motor.acikOturum(new Map(), 'x'), null);
  assert.equal(motor.acikOturum([['c', { o: { kimlik: 'y' } }]], 'y'), 'c');
});

test.todo('cevir: user içeriği dizi/metin dışında (ör. sayı) olunca TypeError fırlatır; bozuk satır tüm okuma akışını düşürür');
test.todo('cevaplariTemizle: "__proto__" soru metnine verilen cevap sessizce kaybolur');
test.todo('kullaniciSatiri: ek listesindeki null/undefined öğe TypeError fırlatır');
test.todo('aracOzeti: girdi null geldiğinde TypeError fırlatır');
test.todo('Oturum: null ayarla kurulunca TypeError fırlatır');
