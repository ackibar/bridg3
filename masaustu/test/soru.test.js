const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const motor = require('../ana/motor');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'soru-mantik.js')).href);
// claude 2.1.296 stream-json'da gelen gerçek biçim (AskUserQuestion, --permission-prompt-tool stdio).
const SORULAR = [
  { question: 'What is your favorite color?', header: 'Color', options: [{ label: 'Red', description: 'Red' }, { label: 'Green', description: 'Green' }], multiSelect: false },
  { question: 'Which fruits do you like?', header: 'Fruits', options: [{ label: 'Apple' }, { label: 'Pear' }, { label: 'Plum' }], multiSelect: true },
];

function sahteSurec() {
  const s = new EventEmitter();
  s.stdin = new PassThrough(); s.stdout = new PassThrough(); s.stderr = new PassThrough();
  s.exitCode = null; s.signalCode = null; s.yazilan = [];
  s.stdin.on('data', p => s.yazilan.push(...String(p).split('\n').filter(Boolean).map(x => JSON.parse(x))));
  s.bas = o => s.stdout.write(JSON.stringify(o) + '\n');
  return s;
}
const bekle = () => new Promise(r => setImmediate(r));

test('cevir: AskUserQuestion izin isteği soruları taşır; özet ilk soru', () => {
  const [e] = motor.cevir({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: SORULAR } } });
  assert.equal(e.tur, 'izin');
  assert.deepEqual(e.sorular, SORULAR);
  assert.equal(e.ozet, 'AskUserQuestion: What is your favorite color?');
  const [b] = motor.cevir({ type: 'control_request', request_id: 'q2', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' } } });
  assert.equal(b.sorular, undefined);
});

test('Oturum: soru cevabı izin + updatedInput.answers olarak yazılır; sorulmayan ve boş cevap atılır', async () => {
  const s = sahteSurec();
  const o = new motor.Oturum({ spawnFn: () => s });
  o.gonder('sor');
  s.bas({ type: 'control_request', request_id: 'q1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: SORULAR } } });
  await bekle();
  assert.deepEqual(o.sorular('q1'), SORULAR);
  assert.throws(() => o.soruYanit('q1', { 'Başka soru': 'x', [SORULAR[0].question]: '  ' }), /cevap/i);
  assert.equal(o.soruYanit('q1', { [SORULAR[0].question]: 'Green', [SORULAR[1].question]: ['Apple', 'Pear'], 'Başka soru': 'x' }), true);
  assert.equal(o.soruYanit('q1', {}), false, 'aynı istek iki kez yanıtlanmaz');
  await bekle();
  assert.deepEqual(s.yazilan.at(-1), { type: 'control_response', response: { subtype: 'success', request_id: 'q1', response: { behavior: 'allow',
    updatedInput: { questions: SORULAR, answers: { 'What is your favorite color?': 'Green', 'Which fruits do you like?': 'Apple, Pear' } } } } });
});

test('soru kartı: seçimlerden cevaplar; tek seçimde son, çokluda hepsi ve Diğer metni; eksik soru', async () => {
  const { cevaplariTopla } = await yukle();
  assert.deepEqual(cevaplariTopla(SORULAR, [{ secilen: ['Red'] }, { secilen: ['Apple', 'Plum'], diger: ' Kiraz ' }]).cevaplar,
    { 'What is your favorite color?': 'Red', 'Which fruits do you like?': 'Apple, Plum, Kiraz' });
  assert.deepEqual(cevaplariTopla(SORULAR, [{ secilen: [], diger: 'Mor' }, { secilen: ['Pear'] }]).cevaplar['What is your favorite color?'], 'Mor');
  assert.equal(cevaplariTopla(SORULAR, [{ secilen: ['Red'] }, { secilen: [] }]).eksik, SORULAR[1]);
});
