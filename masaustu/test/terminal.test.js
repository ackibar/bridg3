const test = require('node:test');
const assert = require('node:assert');
const terminal = require('../ana/terminal');

test('hedefler: "Bu makine" başta; geçersiz ve tekrarlı SSH hedefleri atılır', () => {
  const l = terminal.hedefler([{ ad: 'Mac', ssh: 'mac' }, { ad: 'Kötü', ssh: 'mac; rm -rf ~' }, { ssh: 'mac' }, { ad: 'Sunucu', ssh: 'yerel@10.0.0.2' }]);
  assert.deepEqual(l.map(h => h.id), ['yerel', 'ssh:mac', 'ssh:yerel@10.0.0.2']);
  assert.equal(l[0].ad, 'Bu makine');
});

test('kabuk: Windows PowerShell, Mac zsh, SSH', () => {
  assert.equal(terminal.kabuk({ tur: 'yerel' }, 'win32').dosya, 'powershell.exe');
  assert.equal(terminal.kabuk({ tur: 'yerel' }, 'darwin', {}).dosya, '/bin/zsh');
  assert.equal(terminal.kabuk({ tur: 'yerel' }, 'darwin', { SHELL: '/opt/fish' }).dosya, '/opt/fish');
  assert.deepEqual(terminal.kabuk({ tur: 'ssh', ssh: 'mac' }, 'win32'), { dosya: 'ssh.exe', arg: ['mac'] });
  assert.throws(() => terminal.kabuk({ tur: 'ssh', ssh: '-oProxyCommand=x' }, 'darwin'), /geçersiz/);
});

test('komutHazirla: istem işaretleri, satır sonları, boş ve denetim karakteri', () => {
  assert.equal(terminal.komutHazirla('$ npm test\r\n'), 'npm test');
  assert.equal(terminal.komutHazirla('PS C:\\> Get-ChildItem\n\nPS> dir'), 'Get-ChildItem\ndir');
  assert.throws(() => terminal.komutHazirla('  \n '), /boş/);
  assert.throws(() => terminal.komutHazirla('echo \x1b]0;x\x07'), /denetim/);
  assert.throws(() => terminal.komutHazirla('a'.repeat(10001)), /uzun/);
});

test('komutCalistir: onay verilmeden terminale hiçbir şey yazılmaz', async () => {
  const yazilan = [];
  let sorulan = null;
  const r = await terminal.komutCalistir({ metin: '$ ls -la\n$ pwd', sekmeAdi: 'Mac', yaz: v => yazilan.push(v), sor: async (k, ad) => { sorulan = [k, ad]; return false; } });
  assert.deepEqual(r, { calisti: false, neden: 'iptal' });
  assert.deepEqual(sorulan, ['ls -la\npwd', 'Mac'], 'onay penceresi temizlenmiş komutu gösterir');
  assert.deepEqual(yazilan, []);
});

test('komutCalistir: onaylanınca gösterilen komut aynen yazılır', async () => {
  const yazilan = [];
  let gosterilen;
  const r = await terminal.komutCalistir({ metin: 'ls -la\npwd\n', sekmeAdi: 'Bu makine', yaz: v => yazilan.push(v), sor: async k => { gosterilen = k; return true; } });
  assert.equal(r.calisti, true);
  assert.deepEqual(yazilan, ['ls -la\rpwd\r']);
  assert.equal(yazilan[0].replace(/\r/g, '\n').trim(), gosterilen);
});

test('komutCalistir: geçersiz komut onaya bile gelmez', async () => {
  let soruldu = false;
  const r = await terminal.komutCalistir({ metin: '   ', yaz: () => assert.fail('yazılmamalı'), sor: async () => { soruldu = true; return true; } });
  assert.equal(r.calisti, false);
  assert.equal(soruldu, false);
});

test('Terminaller: sekme açar, veri ve kapanış olaylarını iletir', () => {
  const olaylar = [];
  let veriFn, cikisFn, yazilan = '';
  const pty = { spawn: (dosya, arg, sec) => ({ dosya, arg, sec, onData: f => { veriFn = f; }, onExit: f => { cikisFn = f; }, write: v => { yazilan += v; }, resize() {}, kill() {} }) };
  const t = new terminal.Terminaller({ pty, olay: (...a) => olaylar.push(a) });
  const { id, ad } = t.ac({ id: 'ssh:mac', ad: 'Mac', tur: 'ssh', ssh: 'mac' });
  assert.equal(ad, 'Mac');
  assert.equal(t.sekmeler.get(id).p.arg[0], 'mac');
  t.yaz(id, 'ls\r');
  assert.equal(yazilan, 'ls\r');
  veriFn('çıktı');
  cikisFn({ exitCode: 0 });
  assert.deepEqual(olaylar, [[id, 'veri', 'çıktı'], [id, 'kapandi', 0]]);
  assert.equal(t.sekmeler.size, 0);
});
