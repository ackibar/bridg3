// Ayrık görev oturumları: node --test yerel/gorev-oturum.test.js
// Sahte süreç (node -e) Claude yerine stream-json yazar. Gerçek claude denemesi için: KOPRU_GERCEK_CLAUDE=1
// (haiku ile tek kelimelik istem; claude PATH'te ya da KOPRU_CLAUDE_YOL'da olmalı).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const go = require('./gorev-oturum');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-oturum-'));
const uyu = ms => new Promise(r => setTimeout(r, ms));
const satir = o => JSON.stringify(o);
const ARAC = (ad, girdi) => satir({ type: 'assistant', session_id: 'oturum-1', message: { content: [{ type: 'tool_use', name: ad, input: girdi }] } });

// stdin'deki istemi okur, olayları aralıklarla yazar, sonda (sonuc verilirse) result olayı yazar.
function sahteBetik({ bekle = 300, sonuc = true } = {}) {
  return `
    const yaz = s => process.stdout.write(s + '\\n');
    let istem = ''; process.stdin.on('data', d => istem += d);
    process.stdin.on('end', async () => {
      yaz(${JSON.stringify(satir({ type: 'system', subtype: 'init', session_id: 'oturum-1' }))});
      yaz(${JSON.stringify(ARAC('Bash', { command: 'npm test' }))});
      await new Promise(r => setTimeout(r, ${bekle}));
      yaz(${JSON.stringify(ARAC('Edit', { file_path: '/x/servis.js' }))});
      ${sonuc ? `yaz(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'tamam: ' + istem.trim(), session_id: 'oturum-1' }));` : ''}
    });`;
}
const baslatSahte = (dizin, gorev, secenek, ek) => go.baslat({ dizin, gorev, komut: process.execPath, arglar: ['-e', sahteBetik(secenek)], cwd: dizin, ortam: process.env, istem: 'merhaba', ek });

test('çıktı dosyasından ilerleme: oturum, adım sayısı, son eylem, sonuç', () => {
  const ozet = go.ciktiCoz([satir({ type: 'system', session_id: 's1' }), ARAC('Bash', { command: 'git   status' }), 'bozuk satır', ARAC('Read', { file_path: '/a/b.js' }),
    satir({ type: 'result', is_error: false, result: 'ok' })].join('\n'));
  assert.equal(ozet.oturum, 's1');
  assert.equal(ozet.adim, 2);
  assert.equal(ozet.sonEylem, 'Read: /a/b.js');
  assert.equal(ozet.sonucOlay.result, 'ok');
  assert.equal(go.ilerlemeMetni(ozet), 'Çalışıyor · 2 adım · son: Read: /a/b.js');
  assert.equal(go.ciktiCoz('').adim, 0);
});

test('ayrık süreç: kayıt yazılır, izleyici olayları ve sonucu okur, istem stdin\'den gelir', async () => {
  const dizin = geciciDizin();
  const { kayit, surec } = baslatSahte(dizin, 'g1', { bekle: 300 }, { model: 'haiku', deneme: 0 });
  assert.ok(kayit.pid > 0);
  assert.equal(go.kayitOku(dizin, 'g1').model, 'haiku');
  assert.ok(go.yasiyor(kayit));
  const olaylar = [];
  const ozet = await new Promise(coz => go.izle(go.yollar(dizin, 'g1').cikti, {
    yasiyorMu: () => surec.exitCode === null, olay: o => olaylar.push(o.type), bitti: coz, aralik: 50,
  }));
  assert.equal(ozet.sonucOlay.result, 'tamam: merhaba');
  assert.equal(ozet.adim, 2);
  assert.deepEqual(olaylar, ['system', 'assistant', 'assistant', 'result']);
  go.kayitSil(dizin, 'g1');
  assert.equal(go.kayitlar(dizin).length, 0);
});

test('servis ölünce oturum sürer: başlatan süreç çıktıktan sonra ayrık çocuk yaşar ve sonucunu dosyaya yazar', async () => {
  const dizin = geciciDizin();
  // Servisi taklit eden süreç oturumu başlatıp hemen çıkar (kickstart -k / Stop-Process gibi).
  const servis = `const go = require(${JSON.stringify(path.join(__dirname, 'gorev-oturum.js'))});
    go.baslat({ dizin: ${JSON.stringify(dizin)}, gorev: 'g2', komut: process.execPath, arglar: ['-e', ${JSON.stringify(sahteBetik({ bekle: 1500 }))}], cwd: ${JSON.stringify(dizin)}, ortam: process.env, istem: 'devam' });
    process.exit(0);`;
  assert.equal(spawnSync(process.execPath, ['-e', servis]).status, 0);
  const kayit = go.kayitOku(dizin, 'g2');
  assert.ok(go.yasiyor(kayit), 'servis çıktıktan sonra oturum yaşamalı');
  // Yeni servis: süreç yaşıyor → izle
  assert.equal(go.karar(kayit, { durum: 'basladi' }, { yasar: true, ozet: go.ciktiOku(dizin, 'g2') }).is, 'izle');
  for (let i = 0; i < 60 && go.yasiyor(kayit); i++) await uyu(100);
  assert.ok(!go.yasiyor(kayit));
  const ozet = go.ciktiOku(dizin, 'g2');
  assert.equal(ozet.sonucOlay.result, 'tamam: devam');
  // Servis kapalıyken bitmiş: sonuç dosyadan bildirilir
  assert.equal(go.karar(kayit, { durum: 'basladi' }, { yasar: false, ozet }).is, 'sonuc');
});

test('süreç ölü, sonuç yok → oturumla yeniden; 2 denemeden sonra → hata', async () => {
  const dizin = geciciDizin();
  const { kayit } = baslatSahte(dizin, 'g3', { bekle: 10000, sonuc: false });
  await uyu(400);
  assert.ok(go.yasiyor(kayit));
  go.oldur(kayit.pid, 'SIGKILL');
  for (let i = 0; i < 50 && go.yasiyor(kayit); i++) await uyu(100);
  assert.ok(!go.yasiyor(kayit), 'öldürülen süreç ölü görünmeli');
  const ozet = go.ciktiOku(dizin, 'g3');
  assert.equal(ozet.sonucOlay, null);
  const g = { durum: 'basladi' };
  assert.deepEqual(go.karar(kayit, g, { yasar: false, ozet }), { is: 'yeniden', oturum: 'oturum-1', deneme: 1 });
  assert.deepEqual(go.karar({ ...kayit, deneme: 1 }, g, { yasar: false, ozet }), { is: 'yeniden', oturum: 'oturum-1', deneme: 2 });
  assert.equal(go.karar({ ...kayit, deneme: 2 }, g, { yasar: false, ozet }).is, 'hata');
  // Oturum kimliği hiç yazılmadan öldüyse baştan (oturum null); geçersiz kimlik argümana girmez
  assert.equal(go.karar({ deneme: 0 }, g, { yasar: false, ozet: go.ciktiCoz('') }).oturum, null);
  assert.equal(go.karar({ deneme: 0, oturum: '--fork' }, g, { yasar: false, ozet: go.ciktiCoz('') }).oturum, null);
  // Görev artık "basladi" değil (Claude kendisi raporlamış ya da iptal): yalnız temizlik
  assert.equal(go.karar(kayit, { durum: 'bitti' }, { yasar: false, ozet }).is, 'temizle');
  // Sunucu okunamadı: sonraki tura
  assert.equal(go.karar(kayit, null, { yasar: false, ozet }).is, 'bekle');
});

test('yeniden başlatmada önceki çıktı .1\'e alınır; açılıştan önce başlamış pid ölü sayılır', () => {
  const dizin = geciciDizin();
  const y = go.yollar(dizin, 'g4');
  fs.mkdirSync(y.klasor, { recursive: true });
  fs.writeFileSync(y.cikti, 'eski\n');
  const { surec } = baslatSahte(dizin, 'g4', { bekle: 0 });
  assert.equal(fs.readFileSync(y.cikti + '.1', 'utf8'), 'eski\n');
  surec.kill();
  go.kayitSil(dizin, 'g4');
  assert.equal(fs.existsSync(y.cikti + '.1'), false);
  assert.equal(go.yasiyor({ pid: process.pid, baslangic: Date.now() - os.uptime() * 1000 - 3600000 }), false);
  assert.equal(go.yasiyor({ pid: process.pid, baslangic: Date.now() }), true);
  assert.equal(go.yasiyor({}), false);
});

test('çalışan oturumlar sayılır (kopru guvenli-yeniden-baslat)', async () => {
  const dizin = geciciDizin();
  const { surec } = baslatSahte(dizin, 'g5', { bekle: 5000 });
  go.kayitYaz(dizin, { gorev: 'olu', pid: 999999, baslangic: Date.now() });
  assert.deepEqual(go.calisanlar([dizin, path.join(dizin, 'yok')]).map(k => k.gorev), ['g5']);
  go.oldur(surec.pid, 'SIGKILL');
});

test('takılı görev: "basladi" ve 15 dakikadır nabız yok', async () => {
  const { takiliMi, takiliEkle } = await import('../sunucu/src/takili.js');
  const simdi = Date.parse('2026-10-18T12:00:00Z');
  assert.equal(takiliMi({ durum: 'basladi', guncel: simdi - 16 * 60000 }, simdi), true);
  assert.equal(takiliMi({ durum: 'basladi', guncel: simdi - 14 * 60000 }, simdi), false);
  assert.equal(takiliMi({ durum: 'bitti', guncel: simdi - 99 * 60000 }, simdi), false);
  assert.equal(takiliMi({ durum: 'bekliyor', guncel: 0 }, simdi), false);
  assert.deepEqual(takiliEkle({ id: 'x', durum: 'basladi', guncel: 0 }, simdi), { id: 'x', durum: 'basladi', guncel: 0, takili: true });
});

test('gerçek claude ayrık başlar ve sonucu dosyaya yazar', { skip: !process.env.KOPRU_GERCEK_CLAUDE, timeout: 180000 }, async () => {
  const dizin = geciciDizin();
  const { kayit, surec } = go.baslat({
    dizin, gorev: 'gercek', komut: process.env.KOPRU_CLAUDE_YOL || 'claude', cwd: dizin, ortam: process.env, istem: 'Sadece "ok" de.',
    arglar: ['-p', '--output-format', 'stream-json', '--verbose', '--model', 'haiku', '--permission-mode', 'default'],
  });
  const ozet = await new Promise(coz => go.izle(go.yollar(dizin, 'gercek').cikti, { yasiyorMu: () => surec.exitCode === null && surec.signalCode === null, bitti: coz, aralik: 200 }));
  assert.equal(surec.exitCode, 0, go.hataOku(dizin, 'gercek'));
  assert.ok(ozet.oturum, 'oturum kimliği okunmalı');
  assert.match(String(ozet.sonucOlay?.result), /ok/i);
  assert.equal(go.karar(kayit, { durum: 'basladi' }, { yasar: false, ozet }).is, 'sonuc');
});
