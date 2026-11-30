// Telefondan terminal, makine tarafı: node --test yerel/terminal.test.js
// İmza doğrulama, ayar, acil durum, zaman aşımı, çıktı kesme ve süreç ağacını durdurma.
// Kabuk yerine çoğu denemede node çalışır (her platformda aynı); biri platformun gerçek kabuğunu dener.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const imza = require('./imza');
const terminal = require('./terminal');

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ACIK = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
const TELEFON = 'a1b2c3d4e5f60718';

function makine({ acik = true } = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-test-'));
  imza.guvenEkle(dizin, TELEFON, 'Telefon', ACIK);
  return { dizin, ayar: { cihaz: 'Mac', ...(acik ? { terminal_telefon: true } : {}) } };
}

// Telefonun yaptığı gibi (public/depo.js imzala): niyet kanonik biçimde imzalanır; sunucu ham metni taşır.
function imzala(alanlar, { anahtar = privateKey, telefon = TELEFON } = {}) {
  const niyet = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon, zaman: Date.now(), tur: 'terminal', cihaz: 'Mac', komut: 'echo merhaba', cwd: '', sure: 60000, ...alanlar };
  const ham = imza.kanonik(niyet);
  return { id: niyet.id, niyet: ham, imza: crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${ham}`), { key: anahtar, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
}

const nodeKabuk = betik => [process.execPath, ['-e', betik]];
const sessiz = { bildir: () => {}, terminalSinirDenetle: () => null };

// Sahte sunucu: gönderilenleri toplar; durdur bayrağı nabız yanıtında döner.
function sahteSunucu() {
  const s = { cagrilar: [], durdur: false };
  s.gonder = async (yol, govde) => { s.cagrilar.push({ yol, govde: JSON.parse(JSON.stringify(govde)) }); return yol.endsWith('/cikti') ? { durdur: s.durdur } : { ok: true }; };
  s.cikti = akis => s.cagrilar.filter(c => c.yol.endsWith('/cikti')).flatMap(c => c.govde.parcalar).filter(p => !akis || p.akis === akis).map(p => p.veri).join('');
  s.bitis = () => s.cagrilar.find(c => c.yol.endsWith('/bitti'))?.govde;
  return s;
}
const gunlukOku = dizin => fs.readFileSync(path.join(dizin, 'terminal.log'), 'utf8').trim().split('\n').map(s => JSON.parse(s));
const yasiyor = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function bekle(kosul, ms = 5000) {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return true; await new Promise(r => setTimeout(r, 50)); }
  return false;
}

test('imza: geçerli niyet kabul edilir; alanlar niyetten gelir', () => {
  const { dizin, ayar } = makine();
  const is = imzala({ komut: 'ls -la', cwd: '~/proje', sure: 300000 });
  const n = terminal.niyetDogrula(dizin, ayar, is);
  assert.equal(n.komut, 'ls -la');
  assert.equal(n.cwd, '~/proje');
  assert.equal(n.sure, 300000);
  assert.equal(n.telefon, TELEFON);
});

test('imza: değiştirilmiş komut, eski zaman damgası, tekrar nonce, güvenilmeyen telefon reddedilir', () => {
  const { dizin, ayar } = makine();
  // Sunucu komutu değiştirirse imza tutmaz.
  const is = imzala({ komut: 'echo zararsiz' });
  const bozuk = { ...is, niyet: is.niyet.replace('echo zararsiz', 'rm -rf ~') };
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, bozuk), /imza geçersiz/);
  // Klasör ya da zaman aşımı da imzalıdır.
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, { ...is, niyet: is.niyet.replace('"sure":60000', '"sure":3600000') }), /imza geçersiz/);
  // 2 dakikadan eski (ve 2 dakikadan ileri) niyet geçmez.
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({ zaman: Date.now() - 2 * 60 * 1000 - 1000 })), /eski/);
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({ zaman: Date.now() + 3 * 60 * 1000 })), /eski/);
  // Aynı nonce ikinci kez kullanılamaz.
  const tek = imzala();
  terminal.niyetDogrula(dizin, ayar, tek);
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, tek), /daha önce/);
  // Güven listesinde olmayan telefon (ya da listedeki kimlikle başka anahtar).
  const yabanci = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({}, { telefon: 'ffffffffffffffff' })), /güvenilen/);
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({}, { anahtar: yabanci })), /imza geçersiz/);
  // Başka cihaza imzalanan niyet, başka türde niyet, imzasız iş.
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({ cihaz: 'PC1' })), /başka cihaz/);
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({ tur: 'yeni' })), /beklenmeyen niyet türü/);
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, { ...imzala(), imza: null }), /imzasız/);
  // Sunucu işin kimliğini başka niyete bağlayamaz; zaman aşımı sınır dışıysa geçmez.
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, { ...imzala(), id: '0123456789abcdef' }), /bu işe ait değil/);
  assert.throws(() => terminal.niyetDogrula(dizin, ayar, imzala({ sure: 2 * 3600 * 1000 })), /zaman aşımı/);
});

test('ayar kapalıyken red: komut çalışmaz, sunucuya hata, günlüğe red', async () => {
  const { dizin, ayar } = makine({ acik: false });
  const sunucu = sahteSunucu();
  const t = new terminal.Terminal({ ...sessiz, kabuk: nodeKabuk });
  const is = imzala({ komut: 'require("fs").writeFileSync("calisti", "1")' });
  assert.equal(await t.tur(dizin, ayar, { terminal: [is] }, { gonder: sunucu.gonder }), 0);
  assert.equal(sunucu.bitis().durum, 'hata');
  assert.match(sunucu.bitis().neden, /kopru terminal-telefon acik/);
  assert.equal(gunlukOku(dizin)[0].olay, 'red');
  assert.ok(!fs.existsSync(path.join(os.homedir(), 'calisti')));
});

test('acil durumda red; çalışan komut acil gelince öldürülür', async () => {
  const { dizin, ayar } = makine();
  const kilit = path.join(dizin, 'acil.kilit');
  const acilMi = d => fs.existsSync(path.join(d, 'acil.kilit'));
  const t = new terminal.Terminal({ ...sessiz, kabuk: nodeKabuk, acilMi });

  // Sunucu acil derse (r.acil) yeni iş reddedilir.
  let sunucu = sahteSunucu();
  assert.equal(await t.tur(dizin, ayar, { terminal: [imzala()] }, { acil: true, gonder: sunucu.gonder }), 0);
  assert.match(sunucu.bitis().neden, /Acil/);

  // Çalışan komut: yoklamada acil gelince öldürülür.
  sunucu = sahteSunucu();
  assert.equal(await t.tur(dizin, ayar, { terminal: [imzala({ komut: 'console.log("basladi"); setInterval(() => {}, 1000)' })] }, { gonder: sunucu.gonder }), 1);
  assert.ok(await bekle(() => sunucu.cikti().includes('basladi')));
  await t.tur(dizin, ayar, { terminal: [] }, { acil: true, gonder: sunucu.gonder });
  await t.bekle();
  assert.equal(sunucu.bitis().durum, 'durduruldu');
  assert.match(sunucu.bitis().neden, /Acil/);

  // Yerel acil.kilit (ör. sınır aşımı ya da "kopru kapat") yoklamayı beklemeden öldürür.
  sunucu = sahteSunucu();
  await t.tur(dizin, ayar, { terminal: [imzala({ komut: 'setInterval(() => {}, 1000)' })] }, { gonder: sunucu.gonder });
  fs.writeFileSync(kilit, '1');
  await t.bekle();
  assert.equal(sunucu.bitis().durum, 'durduruldu');
  // Kilit durdukça yeni iş reddedilir.
  sunucu = sahteSunucu();
  assert.equal(await t.tur(dizin, ayar, { terminal: [imzala()] }, { gonder: sunucu.gonder }), 0);
  assert.match(sunucu.bitis().neden, /Acil/);
});

test('ayrı sınır: aşılınca yalnız terminal isteği reddedilir; acil ve genel sayaç yok', async () => {
  const { dizin, ayar } = makine();
  ayar.terminal_saatlik_sinir = 2;
  const acilMi = d => fs.existsSync(path.join(d, 'acil.kilit'));
  // terminalSinirDenetle verilmez: gerçek denetim.terminalSinirDenetle kullanılır.
  const t = new terminal.Terminal({ bildir: () => {}, kabuk: nodeKabuk, acilMi });
  for (let i = 0; i < 2; i++) {
    const s = sahteSunucu();
    assert.equal(await t.tur(dizin, ayar, { terminal: [imzala({ komut: '1' })] }, { gonder: s.gonder }), 1);
    await t.bekle();
  }
  for (let i = 0; i < 5; i++) {
    const s = sahteSunucu();
    assert.equal(await t.tur(dizin, ayar, { terminal: [imzala({ komut: '1' })] }, { gonder: s.gonder }), 0);
    assert.match(s.bitis().neden, /Terminal saatlik sınırı \(2/);
  }
  assert.ok(!acilMi(dizin), 'terminal kullanımı acil durdurmayı tetiklememeli');
  assert.ok(!fs.existsSync(path.join(dizin, 'komut-sayac.json')), 'genel telefon sayacına sayılmamalı');
  // Başka telefon etkilenmez (sayaç telefon başına).
  const diger = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  imza.guvenEkle(dizin, 'b1b2b3b4b5b6b7b8', 'Telefon 2', diger.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'));
  const s = sahteSunucu();
  assert.equal(await t.tur(dizin, ayar, { terminal: [imzala({ komut: '1' }, { anahtar: diger.privateKey, telefon: 'b1b2b3b4b5b6b7b8' })] }, { gonder: s.gonder }), 1);
  await t.bekle();
});

test('zaman aşımı: süre dolunca süreç öldürülür', async () => {
  let sonuc;
  const bitti = new Promise(r => terminal.calistir({ komut: 'setInterval(() => {}, 1000)', cwd: os.tmpdir(), sureMs: 400, kabuk: nodeKabuk, bitti: s => { sonuc = s; r(); } }));
  await bitti;
  assert.equal(sonuc.neden, 'zaman_asimi');
  assert.ok(sonuc.sure < 5000);
});

test('çıktı kesme: sınırdan fazlası atılır, "kesildi" notu düşülür, süreç sürer', async () => {
  const parcalar = [];
  let sonuc;
  // 3000 bayt stdout + biraz stderr; sınır 1000 bayt. Süreç kesildikten sonra da yazmaya devam eder.
  await new Promise(r => terminal.calistir({
    komut: 'process.stdout.write("x".repeat(3000)); process.stderr.write("e".repeat(500)); setTimeout(() => process.stdout.write("son"), 100)',
    cwd: os.tmpdir(), azami: 1000, kabuk: nodeKabuk, cikti: (akis, veri) => parcalar.push({ akis, veri }), bitti: s => { sonuc = s; r(); },
  }));
  const bayt = parcalar.filter(p => p.akis !== 'sistem').reduce((n, p) => n + Buffer.byteLength(p.veri), 0);
  assert.equal(bayt, 1000);
  assert.equal(sonuc.kesildi, true);
  assert.equal(sonuc.kod, 0);
  assert.match(parcalar.at(-1).veri, /kesildi/);
  assert.ok(!parcalar.some(p => p.veri.includes('son')));
  assert.equal(terminal.AZAMI_CIKTI, 1024 * 1024);
});

test('durdurma: telefonun Durdur\'u süreç ağacını (torun süreç dahil) öldürür', async () => {
  const { dizin, ayar } = makine();
  const sunucu = sahteSunucu();
  const t = new terminal.Terminal({ ...sessiz, kabuk: nodeKabuk });
  const betik = 'const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); console.log("torun " + c.pid); setInterval(() => {}, 1000)';
  await t.tur(dizin, ayar, { terminal: [imzala({ komut: betik })] }, { gonder: sunucu.gonder });
  assert.ok(await bekle(() => /torun \d+/.test(sunucu.cikti())));
  const torun = Number(/torun (\d+)/.exec(sunucu.cikti())[1]);
  assert.ok(yasiyor(torun));
  sunucu.durdur = true; // telefon Durdur'a bastı: sonraki nabız yanıtı { durdur: true }
  await t.bekle();
  assert.equal(sunucu.bitis().durum, 'durduruldu');
  assert.match(sunucu.bitis().neden, /Durdur: komut öldürüldü/);
  assert.ok(await bekle(() => !yasiyor(torun)), 'torun süreç de ölmeli');
  // Yoklamadaki terminalDurdur listesi de durdurur.
  const s2 = sahteSunucu();
  await t.tur(dizin, ayar, { terminal: [imzala({ komut: 'setInterval(() => {}, 1000)' })] }, { gonder: s2.gonder });
  const id = s2.cagrilar[0].yol.split('/')[2];
  await t.tur(dizin, ayar, { terminalDurdur: [id] }, { gonder: s2.gonder });
  await t.bekle();
  assert.equal(s2.bitis().durum, 'durduruldu');
});

test('tam akış: gerçek kabuk, sıralı stdout/stderr, çıkış kodu; günlükte komut var çıktı yok', async () => {
  const { dizin, ayar } = makine();
  const sunucu = sahteSunucu();
  const t = new terminal.Terminal(sessiz);
  const komut = process.platform === 'win32'
    ? 'Write-Output "merhaba dünya"; [Console]::Error.WriteLine("uyarı"); Write-Output (Get-Location).Path; exit 3'
    : 'echo "merhaba dünya"; echo uyarı 1>&2; pwd; exit 3';
  await t.tur(dizin, ayar, { terminal: [imzala({ komut, cwd: os.tmpdir() })] }, { gonder: sunucu.gonder });
  await t.bekle();
  const b = sunucu.bitis();
  assert.equal(b.durum, 'bitti');
  assert.equal(b.kod, 3);
  assert.ok(b.sure >= 0);
  assert.match(sunucu.cikti('stdout'), /merhaba dünya/);
  assert.match(sunucu.cikti('stdout'), new RegExp(path.basename(fs.realpathSync(os.tmpdir()))));
  assert.match(sunucu.cikti('stderr'), /uyarı/);
  // Parça sıraları artan ve tekil.
  const siralar = sunucu.cagrilar.filter(c => c.yol.endsWith('/cikti')).flatMap(c => c.govde.parcalar.map(p => p.sira));
  assert.deepEqual(siralar, [...siralar].sort((x, y) => x - y));
  assert.equal(new Set(siralar).size, siralar.length);
  assert.equal(sunucu.cagrilar[0].yol.endsWith('/durum'), true);
  const g = gunlukOku(dizin);
  assert.deepEqual(g.map(k => k.olay), ['basladi', 'bitti']);
  assert.equal(g[1].komut, komut);
  assert.equal(g[1].telefon, TELEFON);
  assert.equal(g[1].kod, 3);
  // Çıktı günlüğe yazılmaz: yalnız bu alanlar var.
  const alanlar = new Set(['zaman', 'olay', 'id', 'telefon', 'kullanici', 'cihaz', 'komut', 'cwd', 'sure', 'kod', 'durum', 'kesildi']);
  assert.ok(g.every(k => Object.keys(k).every(a => alanlar.has(a))));
});

test('klasör: boş ve ~ ev dizini; göreli ya da olmayan klasör reddedilir', () => {
  assert.equal(terminal.klasorBul(''), os.homedir());
  assert.equal(terminal.klasorBul('~'), os.homedir());
  assert.throws(() => terminal.klasorBul('proje'), /tam yol/);
  assert.throws(() => terminal.klasorBul(path.join(os.tmpdir(), 'yok-' + Date.now())), /Klasör yok/);
});

test('akış gönderici: başarısız gönderi kaybolmaz, aynı sırayla yeniden denenir', async () => {
  const gelen = [];
  let dus = 2;
  const g = terminal.akisGonderici('0123456789abcdef', async (yol, govde) => {
    if (dus-- > 0) throw new Error('ağ yok');
    gelen.push(...govde.parcalar);
    return {};
  });
  g.ekle('stdout', 'a'); g.ekle('stdout', 'b'); g.ekle('stderr', 'c');
  await g.tur(true).catch(() => {});
  await g.tur(true).catch(() => {});
  await g.kapat();
  assert.deepEqual(gelen.map(p => [p.sira, p.akis, p.veri]), [[1, 'stdout', 'ab'], [2, 'stderr', 'c']]);
});
