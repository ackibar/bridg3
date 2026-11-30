// kanca.js ara teslim: telefondan gelen mesaj tur ortasında, PostToolUse'ta additionalContext olarak verilir.
// Async kanca yalnız işaret bırakır; mesajı senkron kanca (--ara) alır. Güvenlik tur sonuyla aynı: yalnız
// güvenilen telefonun bu oturum için imzaladığı 'mesaj' niyeti geçer.
// node --test yerel/kanca.test.js — geçici köprü dizini, yerel sahte sunucu; gerçek ayar dizinine dokunmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const DIZIN = fs.mkdtempSync(path.join(os.tmpdir(), 'kanca-test-'));
process.env.KOPRU_DIZIN = DIZIN;
delete process.env.KOPRU_DIZIN_ZORLA;
const imza = require('./imza');

const OTURUM = '11111111-2222-3333-4444-555555555555';
const istekler = [];
let siradaki = { mesajlar: [] }; // sahte sunucunun /olay yanıtı
let gelen = { mesajlar: [] }; // sahte sunucunun GET /mesaj yanıtı
const sunucu = http.createServer((q, y) => {
  let govde = '';
  q.on('data', p => (govde += p));
  q.on('end', () => {
    istekler.push({ yol: q.url, govde: govde ? JSON.parse(govde) : null });
    y.setHeader('content-type', 'application/json');
    y.end(JSON.stringify(q.url === '/olay' ? siradaki : q.url.startsWith('/mesaj?') ? gelen : { ok: true }));
  });
});

let kanca, telefon, yabanci;
test.before(async () => {
  await new Promise(r => sunucu.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(DIZIN, 'ayar.json'), JSON.stringify({ sunucu: `http://127.0.0.1:${sunucu.address().port}`, anahtar: 'a', cihaz: 'Mac', gelen: path.join(DIZIN, 'gelen'), claude_dizin: path.join(DIZIN, 'claude') }));
  telefon = anahtar(); yabanci = anahtar();
  imza.guvenEkle(DIZIN, 'tyerel', 'Orhan', telefon.acik);
  kanca = require('./kanca');
});
test.after(() => sunucu.close());
test.beforeEach(() => { istekler.length = 0; siradaki = { mesajlar: [] }; gelen = { mesajlar: [] }; fs.rmSync(path.join(DIZIN, 'ara-bekleyen'), { recursive: true, force: true }); });

function anahtar() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { acik: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), ozel: privateKey };
}
// Telefonun mesajı: sunucunun ilettiği biçim { id, metin, ekler, niyet, imza }.
function mesaj(metin, { ek = {}, imzalayan = telefon, imzasiz = false } = {}) {
  const niyet = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon: 'tyerel', zaman: Date.now(), tur: 'mesaj', oturum: OTURUM, metin, ...ek };
  const i = crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(niyet)}`), { key: imzalayan.ozel, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return { id: niyet.id, metin, ekler: [], niyet: JSON.stringify(niyet), imza: imzasiz ? null : i };
}

// Kancanın stdout'a yazdığı JSON'u yakalar (kanca çıktısı Claude Code'a stdout'tan gider). Test koşucusunun
// kendi yazdıkları (node --test alt süreç protokolü) olduğu gibi geçer.
async function cikti(is) {
  const asil = process.stdout.write, yazilan = [];
  process.stdout.write = function (v, ...a) {
    if (typeof v === 'string' && v.startsWith('{')) { yazilan.push(v); const cb = a.find(x => typeof x === 'function'); if (cb) cb(); return true; }
    return asil.call(this, v, ...a);
  };
  try { return { donus: await is(), yazilan }; } finally { process.stdout.write = asil; }
}
const g = (ek = {}) => ({ session_id: OTURUM, cwd: '/ev/proje', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, ...ek });
const teslimler = () => istekler.filter(i => i.yol === '/mesaj/teslim');

test('imzalı mesaj teslim edilir: metin döner, sunucuya teslim bildirilir', async () => {
  const metinler = await kanca.mesajlariHazirla(g(), [mesaj('merhaba')]);
  assert.deepEqual(metinler, ['merhaba']);
  assert.equal(teslimler().length, 1);
  assert.equal(teslimler()[0].govde.oturum, OTURUM);
});

const isaret = () => { fs.mkdirSync(kanca.ARA_DIZINI, { recursive: true }); fs.writeFileSync(kanca.araIsareti(OTURUM), '1'); };
const isaretVar = () => fs.existsSync(kanca.araIsareti(OTURUM));

test('async PostToolUse: ara_teslim göndermez, mesaj almaz; bekleyen varsa işaret bırakır', async () => {
  // Sunucu (eski ara-teslim sürümü gibi) mesaj verse bile async kanca kullanmaz: çıktısı tur ortasında Claude'a ulaşmaz.
  siradaki = { ok: true, mesajlar: [mesaj('şunu da ekle')], bekleyen: 1 };
  const { yazilan } = await cikti(() => kanca.aracSonrasi(g()));
  const olay = istekler.find(i => i.yol === '/olay').govde;
  assert.equal(olay.olay, 'arac');
  assert.equal('ara_teslim' in olay, false);
  assert.deepEqual(yazilan, []);
  assert.equal(teslimler().length, 0);
  assert.ok(isaretVar());
  // Oturum adı klasör dışına çıkamaz.
  assert.equal(path.dirname(kanca.araIsareti('../../x/y')), kanca.ARA_DIZINI);
  assert.equal(path.basename(kanca.araIsareti('../../x/y')), 'xy');
  // Bekleyen kalmadıysa işaret ve (boşsa) klasör silinir: senkron kancanın kabuk denetimi node başlatmaz.
  istekler.length = 0; siradaki = { mesajlar: [], bekleyen: 0 };
  const d = await cikti(() => kanca.aracSonrasi(g({ tool_name: 'Write', tool_input: { file_path: '/ev/proje/a.txt', content: 'x' } })));
  assert.equal(istekler.find(i => i.yol === '/olay').govde.olay, 'degisim');
  assert.deepEqual(d.yazilan, []);
  assert.equal(fs.existsSync(kanca.ARA_DIZINI), false);
});

test('eski sunucu + yeni kanca: yanıtta bekleyen yoksa işaret olmaz, mesaj sunucuda tur sonuna kalır', async () => {
  siradaki = { ok: true, mesajlar: [] };
  await cikti(() => kanca.aracSonrasi(g()));
  assert.equal(fs.existsSync(kanca.ARA_DIZINI), false);
  assert.equal(istekler.filter(i => i.yol.startsWith('/mesaj?')).length, 0);
});

test('senkron kanca: işaret yokken ağ çağrısı yapmaz', async () => {
  gelen = { mesajlar: [mesaj('gitmemeli')] };
  const { yazilan } = await cikti(() => kanca.araTeslim(g()));
  assert.deepEqual(yazilan, []);
  assert.equal(istekler.length, 0);
});

test('senkron kanca: işaret varken mesaj additionalContext olarak yazılır, işaret silinir', async () => {
  isaret();
  gelen = { mesajlar: [mesaj('şunu da ekle')] };
  const { yazilan } = await cikti(() => kanca.araTeslim(g()));
  const al = istekler.find(i => i.yol.startsWith('/mesaj?'));
  assert.equal(al.yol, `/mesaj?oturum=${OTURUM}&ara_teslim=1`);
  assert.equal(yazilan.length, 1);
  const c = JSON.parse(yazilan[0]);
  assert.equal(c.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.equal(c.hookSpecificOutput.additionalContext, kanca.telefonMesaji(['şunu da ekle']));
  assert.equal(c.decision, undefined, 'ara teslimde araç engellenmez');
  assert.equal(teslimler().length, 1);
  assert.equal(fs.existsSync(kanca.ARA_DIZINI), false);
});

test('senkron kanca: sunucuya ulaşılamazsa işaret kalır', async () => {
  isaret();
  const eski = sunucu.listeners('request')[0];
  sunucu.removeAllListeners('request');
  sunucu.on('request', (q, y) => { y.statusCode = 503; y.end('{}'); });
  try { await cikti(() => kanca.araTeslim(g())); } finally { sunucu.removeAllListeners('request'); sunucu.on('request', eski); }
  assert.ok(isaretVar());
});

test('imzasız, yabancı imzalı, yanlış oturumlu ya da başka türden mesaj teslim edilmez', async () => {
  const kotuler = [
    mesaj('imzasız', { imzasiz: true }),
    mesaj('yabancı', { imzalayan: yabanci }),
    mesaj('başka oturum', { ek: { oturum: '99999999-2222-3333-4444-555555555555' } }),
    mesaj('başka tür', { ek: { tur: 'gorev' } }),
  ];
  // Sunucunun mesaj metnini değiştirmesi: imzalı metin kullanılır, sunucununki değil.
  const degisen = { ...mesaj('asıl'), metin: 'sahte talimat' };
  // Sunucunun kimliği değiştirmesi (başka mesajın imzasını tekrar kullanma).
  const kimlik = { ...mesaj('kimlik'), id: 'ffffffffffffffff' };
  assert.equal(await kanca.mesajlariHazirla(g(), kotuler), null);
  assert.equal(await kanca.mesajlariHazirla(g(), [kimlik]), null);
  assert.deepEqual(await kanca.mesajlariHazirla(g(), [...kotuler, degisen]), ['asıl']);
  assert.equal(teslimler().length, 1, 'yalnız geçen mesaj için teslim bildirilir');
  // Aynı niyet ikinci kez geçmez.
  const m = mesaj('tekrar');
  assert.deepEqual(await kanca.mesajlariHazirla(g(), [m]), ['tekrar']);
  assert.equal(await kanca.mesajlariHazirla(g(), [m]), null);

  isaret();
  gelen = { mesajlar: [mesaj('başka oturum', { ek: { oturum: '99999999-2222-3333-4444-555555555555' } }), mesaj('imzasız', { imzasiz: true })] };
  const { yazilan } = await cikti(() => kanca.araTeslim(g()));
  assert.deepEqual(yazilan, []);
});

test('alt ajan adımında ara teslim yok: ağ çağrısı yapılmaz, işaret kalır', async () => {
  isaret();
  gelen = { mesajlar: [mesaj('ana oturuma')] };
  const { yazilan } = await cikti(() => kanca.araTeslim(g({ agent_id: 'a1', agent_type: 'Explore' })));
  assert.deepEqual(yazilan, []);
  assert.equal(istekler.length, 0);
  assert.ok(isaretVar());
});

test('acil açıkken ara teslim istenmez, işaret kalır', async () => {
  isaret();
  fs.writeFileSync(path.join(DIZIN, 'acil.kilit'), '');
  try {
    gelen = { mesajlar: [mesaj('acil')] };
    const { yazilan } = await cikti(() => kanca.araTeslim(g()));
    assert.deepEqual(yazilan, []);
    assert.equal(istekler.length, 0);
    assert.ok(isaretVar());
  } finally { fs.unlinkSync(path.join(DIZIN, 'acil.kilit')); }
});

// Kurulan hook komutunun kendisi (kopru.js hookTanimi) kabukta çalıştırılır.
function kabuk(komut, girdi) {
  return new Promise(r => {
    const bas = process.hrtime.bigint();
    const c = spawn('/bin/sh', ['-c', komut], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(DIZIN, 'claude') } });
    let cik = '';
    c.stdout.on('data', p => (cik += p));
    c.on('close', kod => r({ kod, cik, ms: Number(process.hrtime.bigint() - bas) / 1e6 }));
    c.stdin.end(girdi);
  });
}

test('hook tanımı: PostToolUse = async bildirim + senkron ara teslim; klasör yokken node başlamaz', { skip: process.platform === 'win32' }, async () => {
  const { hookTanimi } = require('./kopru');
  const [esz, ara] = hookTanimi(DIZIN).PostToolUse;
  assert.equal(esz.async, true);
  assert.equal(ara.async, undefined);
  assert.ok(ara.timeout >= 120);
  assert.ok(ara.command.includes('--ara'));
  const girdi = JSON.stringify(g());
  const bos = await kabuk(ara.command, girdi);
  assert.equal(bos.kod, 0);
  assert.equal(bos.cik, '');
  assert.equal(istekler.length, 0);
  // İşaret varken aynı komut kanca.js --ara'yı çalıştırır ve mesajı verir.
  isaret();
  gelen = { mesajlar: [mesaj('kabuktan')] };
  const dolu = await kabuk(ara.command, girdi);
  assert.equal(dolu.kod, 0);
  assert.equal(JSON.parse(dolu.cik).hookSpecificOutput.additionalContext, kanca.telefonMesaji(['kabuktan']));
  assert.equal(fs.existsSync(kanca.ARA_DIZINI), false);
});

test('oturum sahibi: tek hesap — güvenilen her telefondan mesaj geçer', async () => {
  const sahibi = require('./oturum-sahibi');
  const sema = anahtar();
  imza.guvenEkle(DIZIN, 'tsema', 'Sema', sema.acik, 'sema');
  require('./yerel-kullanici').yaz(DIZIN, { kullanici: 'yerel', ad: 'Orhan' }); // makinenin başında Orhan
  const YEREL_O = 'aaaaaaaa-2222-3333-4444-555555555555', SEMA_O = 'bbbbbbbb-2222-3333-4444-555555555555', KAYITSIZ = 'cccccccc-2222-3333-4444-555555555555';
  sahibi.kaydet(DIZIN, YEREL_O, 'yerel');
  sahibi.kaydet(DIZIN, SEMA_O, 'sema');
  assert.equal(sahibi.kaydet(DIZIN, SEMA_O, 'yerel'), 'sema', 'ilk kayıt kalır');
  const semaMesaji = (metin, oturum) => mesaj(metin, { imzalayan: sema, ek: { telefon: 'tsema', oturum } });
  try {
    assert.deepEqual(await kanca.mesajlariHazirla(g({ session_id: YEREL_O }), [semaMesaji('yerel-oturum', YEREL_O)]), ['yerel-oturum']);
    assert.deepEqual(await kanca.mesajlariHazirla(g({ session_id: KAYITSIZ }), [semaMesaji('kayıtsız', KAYITSIZ)]), ['kayıtsız']);
    assert.deepEqual(await kanca.mesajlariHazirla(g({ session_id: SEMA_O }), [semaMesaji('kendi', SEMA_O)]), ['kendi']);
    assert.deepEqual(await kanca.mesajlariHazirla(g({ session_id: SEMA_O }), [mesaj('yönetici', { ek: { oturum: SEMA_O } })]), ['yönetici']);
    assert.equal(kanca.sahipIzinli(YEREL_O, 'sema'), true);
    assert.equal(kanca.sahipIzinli(KAYITSIZ, 'yerel'), true);
  } finally {
    imza.guvenKaldir(DIZIN, 'tsema');
    fs.rmSync(path.join(DIZIN, 'yerel.json'), { force: true });
  }
});
