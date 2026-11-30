// Ayarlar > İşçi ekle, ana süreç (ana/isci-ekle-ana.js): IPC kanalları, Kural D/B engeli (alt süreç başlamadan, arayüz
// dilinde), kopru isci-ekle/isci-kaldir alt süreci (gerçek Node, ELECTRON_RUN_AS_NODE yok), açılışta çakışma bildirimi.
// Alt süreç ve yerel/isci-ekle.js sahte; dosyaya, servise, ağa dokunulmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const M = require('../ana/isci-ekle-ana');

const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);
const SATIRLAR = { claude: { id: 'claude', ana: true }, codex: { id: 'codex' }, gemini: { id: 'gemini' }, opencode: { id: 'opencode' } };

function kur(o = {}) {
  const kanal = {};
  const cagri = [];
  const giden = [];
  const isci = {
    satir: id => SATIRLAR[id] || null,
    engel: id => (o.engel || {})[id] || null,
    durum: ({ algilanan }) => [{ id: 'codex', algilanan }],
  };
  M.ipcBagla({
    h: (ad, fn) => { kanal[ad] = fn; }, depo: '/depo', t, isci, algila: () => ['algi'], gonder: (k, v) => giden.push([k, v]),
    ortamAl: () => ({ HOME: '/ev', ELECTRON_RUN_AS_NODE: '1', BRIDG3_DIL: 'en' }), nodeBul: () => (o.node === undefined ? '/bin/node' : o.node),
    platform: o.platform || 'darwin', engelli: () => !!o.engelli,
    calistir: async (komut, arglar, s) => { cagri.push({ komut, arglar, env: s.env }); s.satir('adim 1'); return o.sonuc || { kod: 0, cikti: 'adim 1\nEklendi: Mac-CX' }; },
  });
  return { kanal, cagri, giden };
}

test('isci-durum: yerel/isci-ekle durum() algılanan araçlarla', async () => {
  const { kanal } = kur();
  assert.deepEqual(await kanal['isci-durum'](), [{ id: 'codex', algilanan: ['algi'] }]);
});

test('isci-ekle: kopru isci-ekle alt süreci gerçek Node ile; Electron bayrağı ortamdan çıkar; çıktı arayüze', async () => {
  const { kanal, cagri, giden } = kur();
  const r = await kanal['isci-ekle']('codex');
  assert.equal(r.tamam, true);
  assert.deepEqual(r.satirlar, [{ id: 'codex', algilanan: ['algi'] }]);
  assert.equal(cagri.length, 1);
  assert.equal(cagri[0].komut, '/bin/node');
  assert.deepEqual(cagri[0].arglar, [path.join('/depo', 'yerel', 'kopru.js'), 'isci-ekle', 'codex']);
  assert.equal(cagri[0].env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(cagri[0].env.BRIDG3_DIL, 'en');
  assert.deepEqual(giden, [['isci-cikti', { metin: 'adim 1', saglayici: 'codex' }]]);
  await kanal['isci-kaldir']('gemini');
  assert.deepEqual(cagri[1].arglar.slice(1), ['isci-kaldir', 'gemini']);
});

test('isci-ekle: Windows yolu (node.exe doğrudan, kabuksuz)', async () => {
  const { kanal, cagri } = kur({ platform: 'win32', node: 'C:\\Program Files\\nodejs\\node.exe' });
  await kanal['isci-ekle']('opencode');
  assert.equal(cagri[0].komut, 'C:\\Program Files\\nodejs\\node.exe');
  assert.equal(cagri[0].arglar[2], 'opencode');
});

test('Kural D ve B: engel varsa alt süreç başlamaz, metin arayüz dilinde', async () => {
  const { kanal, cagri } = kur({ engel: { gemini: { kod: 'sirket', sirketAd: 'Google' }, opencode: { kod: 'eklenti', eklentiler: ['x-claude-auth'] } } });
  await assert.rejects(kanal['isci-ekle']('gemini'), /masaustu\.isci\.engel_sirket \{"sirket":"Google"\}/);
  await assert.rejects(kanal['isci-ekle']('opencode'), /masaustu\.isci\.engel_eklenti \{"eklentiler":"x-claude-auth"\}/);
  // Kaldırma engellenmez (çakışmayı çözmenin yolu kaldırmaktır).
  await kanal['isci-kaldir']('gemini');
  assert.equal(cagri.length, 1);
});

test('Claude Code ana yuva, bilinmeyen tür, deneme örneği, Node yok, alt süreç hatası', async () => {
  let x = kur();
  await assert.rejects(x.kanal['isci-ekle']('claude'), /masaustu\.isci\.engel_ana/);
  await assert.rejects(x.kanal['isci-ekle']('openai'), /masaustu\.isci\.hata_bilinmeyen/);
  await assert.rejects(kur({ engelli: true }).kanal['isci-ekle']('codex'), /masaustu\.kurulum\.deneme/);
  await assert.rejects(kur({ node: null }).kanal['isci-ekle']('codex'), /masaustu\.isci\.hata_node/);
  x = kur({ sonuc: { kod: 1, cikti: 'adim\nHata: ana yuva köprüye katılmamış\n' } });
  await assert.rejects(x.kanal['isci-ekle']('codex'), /ana yuva köprüye katılmamış/);
  assert.equal(x.cagri.length, 1, 'engelli durumlarda alt süreç yok');
});

test('aynı anda tek işlem', async () => {
  const kanal = {};
  let bitir;
  M.ipcBagla({ h: (ad, fn) => { kanal[ad] = fn; }, depo: '/depo', t, isci: { satir: id => SATIRLAR[id], engel: () => null, durum: () => [] }, algila: () => [],
    nodeBul: () => '/bin/node', calistir: () => new Promise(c => { bitir = () => c({ kod: 0, cikti: '' }); }) });
  const ilk = kanal['isci-ekle']('codex');
  await assert.rejects(kanal['isci-ekle']('gemini'), /masaustu\.kurulum\.suruyor/);
  bitir();
  await ilk;
});

test('açılışta çakışma: kapatılan bağlantılar tek bildirimde; boşsa bildirim yok; hata açılışı durdurmaz', () => {
  const bildirim = [];
  const l = M.acilisCakisma({ t, bildir: b => bildirim.push(b), isci: { cakismaCoz: () => [{ id: 'Mac-API', sirketAd: 'Anthropic', ilk: 'Mac' }] } });
  assert.equal(l.length, 1);
  assert.deepEqual(bildirim, ['masaustu.isci.cakisma_bildirim {"sirket":"Anthropic","ilk":"Mac","kapanan":"Mac-API"}']);
  M.acilisCakisma({ t, bildir: b => bildirim.push(b), isci: { cakismaCoz: () => [] } });
  assert.deepEqual(M.acilisCakisma({ t, bildir: b => bildirim.push(b), isci: { cakismaCoz: () => { throw new Error('x'); } } }), []);
  assert.equal(bildirim.length, 1);
});

test('kullanılan sözlük anahtarları TR ve EN sözlükte var; Kural D metni', async () => {
  const kok = path.join(__dirname, '..', '..');
  const tr = (await import(path.join(kok, 'ortak', 'dil', 'tr.js'))).default;
  const en = (await import(path.join(kok, 'ortak', 'dil', 'en.js'))).default;
  const kaynak = ['ana/isci-ekle-ana.js', 'arayuz/bilesen/isci-ekle.js'].map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  const anahtarlar = [...new Set([...kaynak.matchAll(/'(masaustu\.(?:isci|kurulum)\.[a-z_]+)'/g)].map(m => m[1]))];
  assert.ok(anahtarlar.length >= 15);
  for (const a of anahtarlar) { assert.ok(tr[a], `tr: ${a}`); assert.ok(en[a], `en: ${a}`); }
  assert.equal(tr['masaustu.isci.engel_sirket'].replace('{sirket}', 'Anthropic'), 'Anthropic zaten bağlı; değiştirmek için önce onu kaldır.');
  assert.equal(en['masaustu.isci.engel_sirket'].replace('{sirket}', 'Anthropic'), 'Anthropic is already connected; remove it first to switch.');
});
