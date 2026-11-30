'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const oc = require('./opencode-arka');
const gorevDurdur = require('./gorev-durdur');

const yasiyor = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const bekle = ms => new Promise(r => setTimeout(r, ms));

// Ana süreç, stdout borusunu tutan bir alt süreç (torun) açar ve bekler: OpenCode'un araç alt sürecini taklit eder.
function altSurecliAc() {
  const kod = `const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore','inherit','inherit']});console.log('TORUN '+c.pid);setInterval(()=>{},1000);`;
  const surec = spawn(process.execPath, ['-e', kod], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  surec.kopruGrup = true;
  return new Promise(coz => surec.stdout.on('data', function f(d) {
    const m = /TORUN (\d+)/.exec(String(d));
    if (m) { surec.stdout.off('data', f); coz({ surec, torun: Number(m[1]) }); }
  }));
}

test('agaciOldur: ana süreç ve alt süreci (süreç grubu) birlikte ölür', { skip: process.platform === 'win32' }, async () => {
  const { surec, torun } = await altSurecliAc();
  assert.ok(yasiyor(torun));
  oc.agaciOldur(surec, 'SIGTERM');
  await bekle(300);
  assert.equal(yasiyor(surec.pid), false);
  assert.equal(yasiyor(torun), false);
});

test('gorevOturumuDurdur: iptalde OpenCode süreç grubu (alt süreçler dahil) durur', { skip: process.platform === 'win32' }, async () => {
  const { surec, torun } = await altSurecliAc();
  const calisanlar = new Map([['g1', { surec }]]);
  const gunluk = [];
  assert.equal(gorevDurdur.gorevOturumuDurdur('g1', { opencodeArka: { calisanlar, agaciOldur: oc.agaciOldur }, gunluk: (...p) => gunluk.push(p[0]) }), true);
  await bekle(300);
  assert.equal(yasiyor(torun), false);
  assert.equal(calisanlar.get('g1').durduruldu, true);
});

test('surecDurdur: SIGTERM\'i yok sayan süreç SIGKILL ile öldürülür', { skip: process.platform === 'win32' }, async () => {
  const surec = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('hazir');setInterval(()=>{},1000)"], { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  surec.kopruGrup = true;
  await new Promise(r => surec.stdout.once('data', r));
  oc.surecDurdur(surec, 200);
  await new Promise(r => surec.once('close', r));
  assert.equal(surec.signalCode, 'SIGKILL');
});

test('baslat: iptal edilince sahte süreç kapanmasa bile görev takılmaz, süreç grubu öldürülür', async () => {
  const surec = new EventEmitter();
  surec.stdout = new EventEmitter(); surec.stderr = new EventEmitter(); surec.pid = 4242; surec.exitCode = null;
  const sinyaller = [];
  surec.kill = s => { sinyaller.push(s); if (s === 'SIGTERM') { surec.exitCode = 143; surec.emit('exit', 143); } }; // 'close' hiç gelmez (boru torunda)
  const dizin = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'kopru-oc-iptal-'));
  const guncellemeler = [];
  const r = await oc.baslat({ id: 'g-iptal', baslik: 'x', metin: 'y' }, { gorevGuncelle: async (id, d) => guncellemeler.push(d), gorevModeli: () => null },
    { dizin, ayar: {}, calismaYeri: dizin, baslat: () => { setTimeout(() => oc.durdur(dizin, 'g-iptal'), 20); return surec; } });
  const son = await r.bitti;
  assert.equal(son.durum, 'durduruldu');
  assert.ok(sinyaller.includes('SIGTERM'));
  assert.equal(oc.calisanlar.has('g-iptal'), false);
});
