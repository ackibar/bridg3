// Gemini CLI işçisi (yerel/gm-baslat.js): komut, ortam, yol bulma, Windows sarmalayıcısı ve görev akışı.
// node --test yerel/gm-baslat.test.js — gerçek gemini çalışmaz (spawnFn sahte süreç verir).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const gm = require('./gm-baslat');

const geciciDizin = () => {
  const kok = process.env.BRIDG3_TEST_EV ? path.join(process.env.BRIDG3_TEST_EV, 'gm-baslat') : os.tmpdir();
  fs.mkdirSync(kok, { recursive: true });
  return fs.mkdtempSync(path.join(kok, 'd-'));
};

function sahteSpawn({ stdout = '', stderr = '', kod = 0, hata = null, bekle = false } = {}) {
  const cagrilar = [];
  const fn = (komut, arglar, secenek) => {
    const s = new EventEmitter();
    s.stdout = new PassThrough(); s.stderr = new PassThrough(); s.stdin = new PassThrough();
    s.pid = 4242; s.exitCode = null; s.signalCode = null;
    let girdi = ''; s.stdin.on('data', d => { girdi += d; });
    s.kill = () => { s.olduruldu = true; setImmediate(() => s.emit('close', 143)); return true; };
    const c = { komut, arglar, secenek, s, girdi: () => girdi };
    cagrilar.push(c);
    if (!bekle) setImmediate(() => {
      if (hata) return s.emit('error', new Error(hata));
      if (stdout) s.stdout.write(stdout);
      if (stderr) s.stderr.write(stderr);
      setImmediate(() => s.emit('close', kod));
    });
    return s;
  };
  return { fn, cagrilar };
}

const ortam = { PATH: '/yok', HOME: '/ev/kullanici', GEMINI_API_KEY: 'AIzaGIZLI', GOOGLE_API_KEY: 'AIzaGIZLI2', DIGER: '1' };

test('arglar: başsız json çıktı, yolo; model yalnız geçerli Gemini adıysa; devam oturumu --resume ile', () => {
  assert.deepEqual(gm.arglar({}, {}), ['-p', '', '--output-format', 'json', '--approval-mode', 'yolo']);
  assert.deepEqual(gm.arglar({}, { model: 'gemini-3.8-flash' }).slice(-2), ['--model', 'gemini-3.8-flash']);
  assert.deepEqual(gm.arglar({ gm_model: 'gemini-4-pro' }, { model: 'opus' }).slice(-2), ['--model', 'gemini-4-pro']);
  assert.ok(!gm.arglar({ gm_model: 'kötü; rm' }, { model: 'sonnet' }).includes('--model'));
  assert.deepEqual(gm.arglar({}, {}, 'ses-1').slice(-2), ['--resume', 'ses-1']);
  assert.ok(!gm.arglar({}, {}, 'kötü kimlik').includes('--resume'));
});

test('ortamKur: API anahtarları silinir, HOME korunur, köprü değişkenleri konur', () => {
  const o = gm.ortamKur(ortam, '/kopru', 'g1');
  assert.equal(o.GEMINI_API_KEY, undefined);
  assert.equal(o.GOOGLE_API_KEY, undefined);
  assert.equal(o.HOME, '/ev/kullanici');
  assert.equal(o.KOPRU_DIZIN, '/kopru');
  assert.equal(o.KOPRU_GOREV, 'g1');
  assert.equal(o.DIGER, '1');
  assert.equal(ortam.GEMINI_API_KEY, 'AIzaGIZLI', 'taban ortam değişmez');
});

test('geminiYolu: önce ayar.gm_yol, sonra PATH; Windows PATHEXT; yoksa null', () => {
  assert.equal(gm.geminiYolu({ gm_yol: '/ozel/gemini' }), '/ozel/gemini');
  const varMi = y => y === '/b/bin/gemini';
  assert.equal(gm.geminiYolu({}, { ortam: { PATH: '/a/bin:/b/bin' }, platform: 'darwin', varMi }), '/b/bin/gemini');
  assert.equal(gm.geminiYolu({}, { ortam: { PATH: '/a/bin' }, platform: 'darwin', varMi }), null);
  const win = 'C:\\Users\\a\\AppData\\Roaming\\npm\\gemini.cmd';
  assert.equal(gm.geminiYolu({}, { ortam: { Path: 'C:\\x;C:\\Users\\a\\AppData\\Roaming\\npm', PATHEXT: '.EXE;.CMD' }, platform: 'win32', varMi: y => y === win }), win);
});

test('komutHazirla: Windows .cmd → paket betiği node ile; yoksa kaçışlı cmd.exe; diğerleri aynen', () => {
  const cmd = 'C:\\Users\\a b\\npm\\gemini.cmd';
  const js = 'C:\\Users\\a b\\npm\\node_modules\\@google\\gemini-cli\\dist\\index.js';
  const a = ['-p', '', '--output-format', 'json'];
  assert.deepEqual(gm.komutHazirla(cmd, a, { platform: 'win32', node: 'C:\\node.exe', varMi: y => y === js }), { komut: 'C:\\node.exe', arglar: [js, ...a], secenek: {} });
  const c = gm.komutHazirla(cmd, a, { platform: 'win32', node: 'C:\\node.exe', varMi: () => false, comspec: 'cmd.exe' });
  assert.equal(c.komut, 'cmd.exe');
  assert.deepEqual(c.arglar.slice(0, 3), ['/d', '/s', '/c']);
  assert.equal(c.secenek.windowsVerbatimArguments, true);
  assert.match(c.arglar[3], /gemini\.cmd/);
  assert.match(c.arglar[3], / \^\^\^"\^\^\^" /, 'boş -p argümanı kaçışlı tırnakla gider');
  assert.deepEqual(gm.komutHazirla('/usr/local/bin/gemini', a, { platform: 'darwin' }), { komut: '/usr/local/bin/gemini', arglar: a, secenek: {} });
});

test('calistir: istem stdin\'den kurallarla gider, yanıt bitti olarak bildirilir, oturum sonraki mesaj için saklanır', async () => {
  const dizin = geciciDizin();
  const { fn, cagrilar } = sahteSpawn({ stdout: 'uyarı satırı\n' + JSON.stringify({ session_id: 'ses-9', response: 'Tamamlandı.', stats: {} }) });
  const bildirimler = [];
  const r = await gm.calistir({ dizin, ayar: { gm_yol: '/x/gemini' }, g: { id: 'g1', model: 'gemini-3.8-flash' }, istem: 'işi yap', cwd: dizin,
    bildir: (d, e) => bildirimler.push([d, e]), spawnFn: fn, tabanOrtam: ortam });
  assert.equal(r.kod, 0);
  assert.equal(cagrilar[0].komut, '/x/gemini');
  assert.deepEqual(cagrilar[0].arglar, ['-p', '', '--output-format', 'json', '--approval-mode', 'yolo', '--model', 'gemini-3.8-flash']);
  assert.equal(cagrilar[0].secenek.shell, false);
  assert.equal(cagrilar[0].secenek.env.GEMINI_API_KEY, undefined);
  assert.equal(cagrilar[0].secenek.env.KOPRU_GOREV, 'g1');
  assert.match(cagrilar[0].girdi(), /^Bridg3 \/ Cihaz Köprüsü görevi/);
  assert.match(cagrilar[0].girdi(), /işi yap$/);
  assert.deepEqual(bildirimler.map(b => b[0]), ['calisiyor', 'bitti']);
  assert.equal(bildirimler[1][1].sonuc, 'Tamamlandı.');
  assert.equal(gm.calisanlar.has('g1'), false);
  // Aynı sohbetin sonraki görevi önceki oturumu sürdürür.
  const ikinci = sahteSpawn({ stdout: JSON.stringify({ response: 'devam' }) });
  await gm.calistir({ dizin, ayar: { gm_yol: '/x/gemini' }, g: { id: 'g2', devam: 'g1' }, istem: 'sürdür', bildir: () => {}, spawnFn: ikinci.fn, tabanOrtam: ortam });
  assert.deepEqual(ikinci.cagrilar[0].arglar.slice(-2), ['--resume', 'ses-9']);
  fs.rmSync(dizin, { recursive: true, force: true });
});

test('calistir: hata çıkışı, JSON hatası ve başlatma hatası hata olarak bildirilir', async () => {
  const dizin = geciciDizin();
  const kosu = async secenek => {
    const { fn } = sahteSpawn(secenek); const l = [];
    await gm.calistir({ dizin, ayar: { gm_yol: '/x/gemini' }, g: { id: `h-${Math.random()}` }, istem: 'x', bildir: (d, e) => l.push([d, e]), spawnFn: fn, tabanOrtam: ortam });
    return l.at(-1);
  };
  assert.deepEqual(await kosu({ stderr: 'giriş gerekli', kod: 1 }), ['hata', { sonuc: 'giriş gerekli' }]);
  assert.deepEqual(await kosu({ stdout: JSON.stringify({ error: { message: 'kota doldu' } }), kod: 0 }), ['hata', { sonuc: 'kota doldu' }]);
  assert.deepEqual(await kosu({ hata: 'ENOENT' }), ['hata', { sonuc: 'ENOENT' }]);
  fs.rmSync(dizin, { recursive: true, force: true });
});

test('calistir: gemini bulunamazsa süreç açılmaz; durdur çalışan görevi kapatır', async () => {
  const dizin = geciciDizin();
  const yok = sahteSpawn(); const l = [];
  assert.equal(await gm.calistir({ dizin, ayar: {}, g: { id: 'y1' }, istem: 'x', bildir: (d, e) => l.push([d, e]), spawnFn: yok.fn, tabanOrtam: { PATH: '' }, varMi: () => false }), null);
  assert.equal(yok.cagrilar.length, 0);
  assert.match(l[0][1].sonuc, /gemini bulunamadı/);

  const s = sahteSpawn({ bekle: true }); const l2 = [];
  const p = gm.calistir({ dizin, ayar: { gm_yol: '/x/gemini' }, g: { id: 'd1' }, istem: 'x', bildir: (d, e) => l2.push([d, e]), spawnFn: s.fn, tabanOrtam: ortam, oldurmeMs: 10 });
  await new Promise(r => setImmediate(r));
  assert.equal(gm.calisanlar.has('d1'), true);
  gm.durdur(dizin);
  const r = await p;
  assert.equal(r.durduruldu, true);
  assert.equal(l2.at(-1)[0], 'hata');
  assert.equal(gm.calisanlar.has('d1'), false);
  fs.rmSync(dizin, { recursive: true, force: true });
});

test('kota: Gemini CLI kotası okunamaz, bilinmiyor (null)', () => {
  assert.equal(gm.kotaBilgisi(), null);
});
