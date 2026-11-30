'use strict';

// Süreç grubu öldürme (yerel/surec-agaci.js) ve Codex/Gemini CLI işçilerinde iptal → SIGTERM → SIGKILL, exit var close yok.
// node --test yerel/surec-agaci.test.js — gerçek codex/gemini çalışmaz (sahte süreç).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const agac = require('./surec-agaci');
const cx = require('./codex');
const gm = require('./gm-baslat');
const oc = require('./opencode-arka');

const yasiyor = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const bekle = ms => new Promise(r => setTimeout(r, ms));
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'surec-agaci-test-'));
// Testi canlı tutan (ref'li) üst sınır: unref'li zamanlayıcılar beklenirken döngü boşalmasın.
const sinirli = (p, ms = 3000) => { let t; return Promise.race([p, new Promise((_, h) => { t = setTimeout(() => h(new Error('zaman aşımı')), ms); })]).finally(() => clearTimeout(t)); };

// Sahte süreç: SIGTERM'i yok sayar; SIGKILL'de 'exit' verir ama 'close' hiç gelmez (boru torunda kalmış gibi).
function inatciSurec(sinyaller, { olaylar = [], cikisKodu = null } = {}) {
  const s = new EventEmitter();
  s.pid = 5151; s.exitCode = null;
  s.stdout = new EventEmitter(); s.stderr = new EventEmitter();
  s.stdin = { on() {}, end() {} };
  s.kill = sinyal => {
    sinyaller.push(sinyal);
    if (sinyal === 'SIGKILL' && s.exitCode === null) { s.exitCode = 137; s.emit('exit', null, 'SIGKILL'); }
  };
  setImmediate(() => {
    if (olaylar.length) s.stdout.emit('data', olaylar.map(o => JSON.stringify(o)).join('\n') + '\n');
    if (cikisKodu !== null) setImmediate(() => { s.exitCode = cikisKodu; s.emit('exit', cikisKodu); });
  });
  return s;
}

test('grupMu / grupSecenegi / grupla: yalnız gerçek spawn grupla başlar, sahte süreç grupsuz', () => {
  assert.equal(agac.grupMu(() => {}, spawn), false);
  assert.equal(agac.grupMu(spawn, spawn), true);
  assert.deepEqual(agac.grupSecenegi(true, 'darwin'), { detached: true });
  assert.deepEqual(agac.grupSecenegi(true, 'win32'), {});
  assert.deepEqual(agac.grupSecenegi(false), {});
  assert.equal(agac.grupla({}, false).kopruGrup, undefined);
  assert.equal(agac.grupla({}, true).kopruGrup, true);
});

test('opencode-arka eski adlarla aynı yardımcıları dışa aktarır', () => {
  assert.equal(oc.agaciOldur, agac.agaciOldur);
  assert.equal(oc.surecDurdur, agac.surecDurdur);
});

test('surecDurdur: grupsuz sahte süreçte yalnız kill(); SIGTERM → bekleme → SIGKILL, close gelince SIGKILL iptal', async () => {
  const sinyaller = [];
  agac.surecDurdur(inatciSurec(sinyaller), 30);
  assert.deepEqual(sinyaller, ['SIGTERM']);
  await bekle(60);
  assert.deepEqual(sinyaller, ['SIGTERM', 'SIGKILL']);

  const s2 = [], uslu = inatciSurec(s2);
  agac.surecDurdur(uslu, 30);
  uslu.emit('close', 0);
  await bekle(60);
  assert.deepEqual(s2, ['SIGTERM']);
});

test('kapanisBekle: exit var close yok → grup öldürülür ve bitir çağrılır; close gelirse çağrılmaz', async () => {
  const sinyaller = [], s = inatciSurec(sinyaller);
  const bitti = new Promise(coz => agac.kapanisBekle(s, coz, 20));
  s.emit('exit', 0);
  assert.equal(await sinirli(bitti), 0);
  assert.deepEqual(sinyaller, ['SIGKILL']);

  const s2 = inatciSurec([]); let cagri = 0;
  agac.kapanisBekle(s2, () => cagri++, 20);
  s2.emit('exit', 0); s2.emit('close', 0);
  await bekle(50);
  assert.equal(cagri, 0);
});

test('agaciOldur: gerçek süreç grubunda ana süreç ve torun birlikte ölür', { skip: process.platform === 'win32' }, async () => {
  const kod = `const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore','inherit','inherit']});console.log('TORUN '+c.pid);setInterval(()=>{},1000);`;
  const grup = agac.grupMu(spawn, spawn);
  const surec = agac.grupla(spawn(process.execPath, ['-e', kod], { stdio: ['ignore', 'pipe', 'pipe'], ...agac.grupSecenegi(grup) }), grup);
  const torun = await new Promise(coz => surec.stdout.on('data', d => { const m = /TORUN (\d+)/.exec(String(d)); if (m) coz(Number(m[1])); }));
  assert.ok(yasiyor(torun));
  agac.agaciOldur(surec, 'SIGTERM');
  await bekle(300);
  assert.equal(yasiyor(surec.pid), false);
  assert.equal(yasiyor(torun), false);
});

test('agaciOldur (Windows): yaşayan ağaç taskkill /T /F ile, çıkmış süreçte taskkill yok', () => {
  const cagrilar = [], calistir = (komut, argumanlar) => cagrilar.push([komut, ...argumanlar]);
  const sinyaller = [];
  const s = { pid: 4242, exitCode: null, signalCode: null, kopruGrup: true, kill: x => sinyaller.push(x) };
  agac.agaciOldur(s, 'SIGTERM', { platform: 'win32', calistir });
  assert.deepEqual(cagrilar, [['taskkill', '/PID', '4242', '/T', '/F']]);
  assert.deepEqual(sinyaller, []);
  s.exitCode = 0;
  agac.agaciOldur(s, 'SIGKILL', { platform: 'win32', calistir });
  assert.equal(cagrilar.length, 1);
  assert.deepEqual(sinyaller, ['SIGKILL']);
  // Grup işareti olmayan (sahte) süreçte yalnız kill().
  agac.agaciOldur({ pid: 1, exitCode: null, kill: x => sinyaller.push(x) }, 'SIGTERM', { platform: 'win32', calistir });
  assert.equal(cagrilar.length, 1);
});

// --- Codex işçisi ---
function codexCalistir(id, surec, ek = {}) {
  const dizin = gecici(), bildirimler = [];
  let secenek;
  const bitti = new Promise(coz => {
    cx.baslat({
      dizin, ayar: { codex_yol: process.execPath }, g: { id }, istem: 'x', cwd: dizin,
      istemci: { gorevNabiz: () => Promise.resolve() }, oldurmeMs: 30, kapanisMs: 20, ...ek,
      calistir: (k, a, s) => { secenek = s; return surec; },
      bildir: (d, e) => { bildirimler.push([d, e]); if (d !== 'calisiyor') coz(); },
    });
  });
  return { dizin, bildirimler, bitti, secenek: () => secenek };
}

test('codex: acil durdurma → SIGTERM, bekleme → SIGKILL; close gelmese de görev biter (sahte süreç grupsuz)', async () => {
  const sinyaller = [];
  const r = codexCalistir('cx-iptal', inatciSurec(sinyaller));
  assert.equal(r.secenek().detached, undefined);
  cx.durdur(r.dizin);
  assert.deepEqual(sinyaller, ['SIGTERM']);
  await sinirli(r.bitti);
  // SIGTERM yok sayıldı → SIGKILL; exit gelip close gelmeyince kapanışta grup bir kez daha SIGKILL alır.
  assert.deepEqual(sinyaller.slice(0, 2), ['SIGTERM', 'SIGKILL']);
  assert.equal(r.bildirimler.at(-1)[0], 'hata');
  assert.match(r.bildirimler.at(-1)[1].sonuc, /durduruldu/);
  assert.equal(cx.calisanlar.has('cx-iptal'), false);
});

test('codex: ana süreç çıktı, close gelmedi → kısa süre sonra görev biter', async () => {
  const olaylar = [{ type: 'item.completed', item: { type: 'agent_message', text: 'tamam' } }, { type: 'turn.completed', usage: {} }];
  const r = codexCalistir('cx-exit', inatciSurec([], { olaylar, cikisKodu: 0 }));
  await sinirli(r.bitti);
  assert.equal(r.bildirimler.at(-1)[0], 'bitti');
  assert.equal(r.bildirimler.at(-1)[1].sonuc, 'tamam');
  assert.equal(cx.calisanlar.has('cx-exit'), false);
});

// --- Gemini CLI işçisi (gm-baslat) ---
function gmCalistir(id, surec) {
  const dizin = gecici(), bildirimler = [];
  let secenek;
  const bitti = gm.calistir({
    dizin, ayar: { gm_yol: '/fake/gemini' }, g: { id }, istem: 'x', cwd: dizin, oldurmeMs: 30, kapanisMs: 20, tabanOrtam: {},
    spawnFn: (k, a, s) => { secenek = s; return surec; },
    bildir: (d, e) => bildirimler.push([d, e]),
  });
  return { dizin, bildirimler, bitti, secenek: () => secenek };
}

test('gemini: acil durdurma → SIGTERM, bekleme → SIGKILL; close gelmese de görev biter (sahte süreç grupsuz)', async () => {
  const sinyaller = [];
  const r = gmCalistir('gm-iptal', inatciSurec(sinyaller));
  assert.equal(r.secenek().detached, undefined);
  gm.durdur(r.dizin);
  assert.deepEqual(sinyaller, ['SIGTERM']);
  await sinirli(r.bitti);
  assert.deepEqual(sinyaller.slice(0, 2), ['SIGTERM', 'SIGKILL']);
  assert.equal(r.bildirimler.at(-1)[0], 'hata');
  assert.match(r.bildirimler.at(-1)[1].sonuc, /durduruldu/);
  assert.equal(gm.calisanlar.has('gm-iptal'), false);
});

test('gemini: ana süreç çıktı, close gelmedi → kısa süre sonra görev biter', async () => {
  const r = gmCalistir('gm-exit', inatciSurec([], { olaylar: [{ session_id: 's1', response: 'bitti' }], cikisKodu: 0 }));
  await sinirli(r.bitti);
  assert.equal(r.bildirimler.at(-1)[0], 'bitti');
  assert.equal(r.bildirimler.at(-1)[1].sonuc, 'bitti');
  assert.equal(gm.calisanlar.has('gm-exit'), false);
});
