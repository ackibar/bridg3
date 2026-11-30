'use strict';

// Araç bekçisi: yan etkiden sonra zincir durur, döngü 4. çağrıda kesilir, görev süre sınırı (22 Eki chrome_ac olayı).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const b = require('./arac-bekcisi');
const oc = require('./opencode-arka');
const codex = require('./codex');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-bekci-'));
const sahteIstek = kayit => async (yontem, yol, govde) => {
  if (yontem !== 'GET' && govde?.durum) kayit?.push(govde);
  return yol.startsWith('/gorev/') && yontem === 'GET' ? { durum: 'basladi' } : {};
};

// satirlar: [{ akim: 'stdout'|'stderr', metin }]; kill gelirse 143 ile kapanır, gelmezse sonda kod ile.
function sahteSurec({ kod = 1, satirlar = [], kapanma = true } = {}) {
  const s = new EventEmitter();
  s.stdout = new EventEmitter(); s.stderr = new EventEmitter(); s.stdin = { on() {}, end() {} };
  s.pid = 12345; s.oldurmeler = 0; let kapandi = false;
  const kapat = k => { if (!kapandi) { kapandi = true; s.emit('close', k); } };
  s.kill = () => { s.oldurmeler++; setImmediate(() => kapat(143)); };
  setTimeout(() => {
    for (const x of satirlar) { if (kapandi) break; s[x.akim || 'stdout'].emit('data', Buffer.from(`${x.metin}\n`)); }
    if (kapanma) setTimeout(() => kapat(kod), 2);
  }, 2);
  return s;
}

test('yanEtkiliMi: chrome_ac/yazma/bash yan etkili; okuma araçları ve salt okuma komutları değil', () => {
  assert.equal(b.yanEtkiliMi('bridg3-chrome_chrome_ac', { url: 'x' }), true);
  assert.equal(b.yanEtkiliMi('mcp__bridg3-chrome__chrome_tikla'), true);
  assert.equal(b.yanEtkiliMi('write'), true);
  assert.equal(b.yanEtkiliMi('bash', 'npm install'), true);
  assert.equal(b.yanEtkiliMi('bash', 'git status && rm x'), true);
  assert.equal(b.yanEtkiliMi('bash', 'git status'), false);
  assert.equal(b.yanEtkiliMi('read', 'a.js'), false);
  assert.equal(b.yanEtkiliMi('bridg3-chrome_chrome_metin'), false);
});

test('DonguBekcisi: aynı ya da neredeyse aynı argüman 4. çağrıda döngü sayılır; farklı çağrı sayacı sıfırlar', () => {
  const d = new b.DonguBekcisi();
  assert.equal(d.kaydet('chrome_ac', { url: 'https://www.youtube.com/watch?v=a1' }).dongu, false);
  assert.equal(d.kaydet('chrome_ac', { url: 'https://youtube.com/watch?v=b2' }).dongu, false);
  assert.equal(d.kaydet('chrome_ac', '{"url":"https://m.youtube.com/watch?v=c3"}').dongu, false);
  const r = d.kaydet('chrome_ac', { url: 'https://www.youtube.com/watch?v=d4' });
  assert.equal(r.dongu, true); assert.equal(r.sayi, 4);
  const e = new b.DonguBekcisi();
  for (let i = 0; i < 3; i++) e.kaydet('read', 'a.js');
  e.kaydet('read', 'b.js');
  assert.equal(e.kaydet('read', 'a.js').dongu, false);
});

test('satirdanArac: OpenCode düz metin araç satırı okunur, düz metin araç sayılmaz', () => {
  assert.deepEqual(b.satirdanArac('|  bridg3-chrome_chrome_ac  {"url":"https://www.youtube.com"}'), { ad: 'bridg3-chrome_chrome_ac', arg: '{"url":"https://www.youtube.com"}' });
  assert.deepEqual(b.satirdanArac('|  Bash     git status'), { ad: 'bash', arg: 'git status' });
  assert.equal(b.satirdanArac('Şarkıyı açıyorum şimdi'), null);
});

test('sureDk: ayardan okunur, yoksa 20', () => {
  assert.equal(b.sureDk({}), 20);
  assert.equal(b.sureDk({ opencode_sure_dk: 5 }), 5);
  assert.equal(b.sureDk({ gorev_sure_dk: 7 }), 7);
});

const ZINCIR = { opencode_modeller: ['opencode/deepseek-v4.1-flash-free', 'opencode/glm-5.3-flash-free'] };

test('opencode: yan etkili araçtan sonra hata → sıradaki modele geçilmez, görev reddedildi', async () => {
  const dizin = geciciDizin(); const kayit = []; let cagri = 0;
  const { bitti } = await oc.baslat({ id: 'g-yan-etki', baslik: 'T', metin: 'youtube aç' }, sahteIstek(kayit), {
    dizin, ayar: ZINCIR, calismaYeri: dizin,
    baslat: () => { cagri++; return sahteSurec({ kod: 1, satirlar: [{ akim: 'stderr', metin: '|  bridg3-chrome_chrome_ac  {"url":"https://www.youtube.com"}' }, { akim: 'stderr', metin: 'Error: model hatası' }] }); },
  });
  const r = await bitti;
  assert.equal(cagri, 1, 'ikinci model başlatılmamalı');
  assert.equal(r.durum, 'reddedildi');
  assert.match(r.hata, /yan etkili araç/);
  assert.ok(kayit.some(k => k.durum === 'reddedildi'));
});

test('opencode: araç çağrılmadan düşen model → zincir sıradakiyle sürer', async () => {
  const dizin = geciciDizin(); let cagri = 0;
  const { bitti } = await oc.baslat({ id: 'g-aracsiz', baslik: 'T', metin: 'x' }, sahteIstek(), {
    dizin, ayar: ZINCIR, calismaYeri: dizin,
    baslat: () => { cagri++; return cagri === 1 ? sahteSurec({ kod: 1, satirlar: [{ akim: 'stderr', metin: 'Error: bağlantı koptu' }] }) : sahteSurec({ kod: 0, satirlar: [{ metin: 'tamam' }] }); },
  });
  const r = await bitti;
  assert.equal(cagri, 2);
  assert.equal(r.durum, 'bitti');
});

test('opencode: aynı araç 4. kez çağrılınca süreç durdurulur, görev "döngü algılandı" ile biter', async () => {
  const dizin = geciciDizin(); let surec, cagri = 0;
  const satir = { akim: 'stderr', metin: '|  bridg3-chrome_chrome_ac  {"url":"https://www.youtube.com/watch?v=1"}' };
  const { bitti } = await oc.baslat({ id: 'g-dongu', baslik: 'T', metin: 'x' }, sahteIstek(), {
    dizin, ayar: ZINCIR, calismaYeri: dizin,
    baslat: () => { cagri++; surec = sahteSurec({ satirlar: Array(10).fill(satir), kapanma: false }); return surec; },
  });
  const r = await bitti;
  assert.equal(cagri, 1);
  assert.equal(r.durum, 'reddedildi');
  assert.match(r.hata, /Döngü algılandı/);
  assert.match(r.hata, /4 kez/);
  assert.ok(surec.oldurmeler >= 1);
});

test('opencode: görev süre sınırı aşılınca süreç durdurulur ve bildirilir', async () => {
  const dizin = geciciDizin(); let surec; const bildirimler = [];
  const { bitti } = await oc.baslat({ id: 'g-sure', baslik: 'T', metin: 'x' }, sahteIstek(), {
    dizin, ayar: { ...ZINCIR, opencode_sure_dk: 1 }, calismaYeri: dizin, sureMs: 30,
    bildir: (t, v) => bildirimler.push([t, v]),
    baslat: () => { surec = sahteSurec({ kapanma: false }); return surec; },
  });
  const r = await bitti;
  assert.equal(r.durum, 'reddedildi');
  assert.match(r.hata, /1 dakikalık süre sınırını aştı/);
  assert.ok(surec.oldurmeler >= 1);
  assert.ok(bildirimler.some(([t]) => t === 'hata'));
});

test('codex: aynı MCP çağrısı 4. kez gelince süreç durur, döngü bildirilir', async () => {
  const dizin = geciciDizin(); let surec;
  const olay = JSON.stringify({ type: 'item.started', item: { type: 'mcp_tool_call', server: 'bridg3-chrome', tool: 'chrome_ac', arguments: { url: 'https://youtube.com' } } });
  const sonuc = await new Promise(coz => {
    codex.baslat({
      dizin, ayar: { codex_yol: process.execPath }, g: { id: 'g-cx-dongu' }, istem: 'x', cwd: dizin,
      istemci: { gorevNabiz: async () => {} },
      bildir: (t, v) => { if (t !== 'calisiyor') coz([t, v]); },
      calistir: () => { surec = sahteSurec({ satirlar: Array(6).fill({ metin: olay }), kapanma: false }); return surec; },
    });
  });
  assert.equal(sonuc[0], 'hata');
  assert.match(sonuc[1].sonuc, /Döngü algılandı/);
});

test('DonguBekcisi: içeriksiz dosya düzenlemesi (yalnız yol) aynı dosyaya art arda serbest; içerik aynıysa 4. çağrıda kesilir', () => {
  const d = new b.DonguBekcisi();
  for (let i = 1; i <= 12; i++) assert.equal(d.kaydet('edit_file', { path: '/a/ana.js' }).dongu, false);
  assert.equal(d.kaydet('edit_file', { path: '/a/ana.js' }).dongu, true);
  const e = new b.DonguBekcisi();
  const arg = { path: '/a/ana.js', old: 'x', new: 'y' };
  for (let i = 1; i <= 3; i++) assert.equal(e.kaydet('edit_file', arg).dongu, false);
  assert.equal(e.kaydet('edit_file', arg).dongu, true);
});
