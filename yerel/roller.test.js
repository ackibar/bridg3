require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Roller okuma katmanı (ortak/roller.cjs): eşdeğerlik (gömülü değerler eski koddaki sabitlerle birebir), şema doğrulama,
// kullanıcı dosyası önceliği ve güvenlik tabanı (silme + güvenlik yasakları kaldırılamaz, ücretli işçi ücretsizleşmez).
// Gerçek ~/.cihaz-koprusu dizinine dokunmaz: yol hep BRIDG3_ROLLER_DOSYA ile geçici dizine ezilir, kullanıcı dosyalı
// durumlar ayrı node sürecinde denenir (modüller sabitlerini yüklenirken alır).
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'roller-test-'));
// Modüllerden ÖNCE: bu süreçte kullanıcı dosyası yok (gömülü düzen).
process.env.BRIDG3_ROLLER_DOSYA = path.join(GECICI, 'yok', 'roller.json');

const test = require('node:test');
const assert = require('node:assert/strict');
const roller = require('../ortak/roller.cjs');
const dagitici = require('./dagitici');
const oc = require('./opencode-arka');
const isciSec = require('../mcp/isci-sec');

test.after(() => fs.rmSync(GECICI, { recursive: true, force: true }));

// --- Eski koddaki sabitlerin birebir kopyası (değiştirilmeden önceki hâl) ---
const ESKI = {
  IS: ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel', 'Mac-API', 'Mac-GA'],
  UCRETLI_ISCILER: ['Mac-API', 'Mac-GA'],
  DAGITICI_YUVALARI: { 'Mac-GM': ['Mac-GM', 'Win-GM'], 'Mac-OC': ['Mac-OC', 'Win-OC'], 'Mac-OC2': ['Mac-OC2'], 'Mac-OR': ['Mac-OR'], 'Mac-API': ['Mac-API'], 'Mac-GA': ['Mac-GA'] },
  ISCILER_YUVALARI: {
    'Mac-2': ['Mac-2', 'Win-2'], 'Mac-CX': ['Mac-CX'], 'Mac-GM': ['Mac-GM', 'Win-GM'],
    'Mac-OC': ['Mac-OC', 'Win-OC'], 'Mac-OC2': ['Mac-OC2'], 'Mac-OR': ['Mac-OR'], 'Mac-Yerel': ['Mac-Yerel'],
  },
  MODEL: ['haiku', 'sonnet', 'opus'],
  SILME_YASAK: ['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash', 'sudo', 'dd', 'diskutil', 'git clean', 'git reset --hard',
    'git push --force', 'git push -f', 'git branch -D', 'git branch -d', 'git checkout --', 'git restore', 'git stash drop', 'git stash clear',
    'git worktree remove', 'git rm',
    'Remove-Item', 'ri', 'del', 'erase', 'rd', 'Clear-RecycleBin', 'Format-Volume', 'cmd /c del', 'cmd /c rd', 'cmd /c rmdir'],
  GUVENLIK_YASAK: ['git push', ...['deploy', 'publish', 'd1', 'secret', 'r2', 'kv'].flatMap(k => [`wrangler ${k}`, `npx wrangler ${k}`]), 'npx vercel', 'firebase deploy', 'eas submit', 'fastlane',
    'ssh', 'scp', 'sftp', 'rsync -e ssh', 'security', 'launchctl', 'crontab', 'pkill', 'killall', 'shutdown', 'reboot',
    'bash -c', 'sh -c', 'zsh -c', 'eval',
    'node yerel/kopru.js guvenli-yeniden-baslat', 'node yerel/kopru.js kur', 'kopru guvenli-yeniden-baslat', 'kopru kur',
    'Stop-Process', 'Restart-Computer', 'Stop-Computer', 'schtasks', 'reg add', 'reg delete', 'powershell -c', 'powershell -Command', 'cmd /c'],
  TEK_UCRETLI_MODEL: 'openrouter/deepseek/deepseek-v4.1-flash',
  YUVA_BIRINCIL_MODELLER: { A: 'opencode/deepseek-v4.1-flash-free', B: 'openrouter/thinkingmachines/inkling-small:free' },
  VARSAYILAN_VERI_DIZINLERI: { 'Mac-OC2': '~/.opencode-2/data' },
  OPENCODE_KADEME_VARSAYILAN: ['ucuz'],
  UCUZ_ONCE: ['Mac-OR'],
};

// İşçi yasak listesi, CLI izin ayarlarındaki deny biçiminde (command(<önek>)).
const yasakDeny = () => roller.isciYasaklari().map(k => `command(${k})`);

// Ayrı süreçte kullanıcı dosyasıyla modülleri yükler; türetilmiş değerleri JSON döndürür.
function kullaniciSureci(icerik, { ham = false } = {}) {
  const dizin = fs.mkdtempSync(path.join(GECICI, 'k-'));
  const dosya = path.join(dizin, 'roller.json');
  fs.writeFileSync(dosya, ham ? icerik : JSON.stringify(icerik));
  const betik = `
    const r = require(${JSON.stringify(path.join(__dirname, '..', 'ortak', 'roller.cjs'))});
    const d = require(${JSON.stringify(path.join(__dirname, 'dagitici.js'))});
    const oc = require(${JSON.stringify(path.join(__dirname, 'opencode-arka.js'))});
    const e = r.etkin();
    process.stdout.write(JSON.stringify({
      kaynak: e.kaynak, hatalar: e.hatalar, IS: d.IS, HESAP_YUVALARI: d.HESAP_YUVALARI, ucretli: r.ucretliIsciler(),
      gorunum: r.gorunumYuvalari(), model: d.secim({ kademe: 'guclu' }, { model: 'guclu' }).model,
      deny: r.isciYasaklari().map(k => 'command(' + k + ')'),
      zincirOnaysiz: oc.modelZinciri({ havuz_isci: 'Mac-OC2' }), zincirOnayli: oc.modelZinciri({ havuz_isci: 'Mac-OC2', opencode_ucretli: true }),
      tek: oc.TEK_UCRETLI_MODEL, ayar: e.ayar,
    }));`;
  const cikti = execFileSync(process.execPath, ['-e', betik], { env: { ...process.env, BRIDG3_ROLLER_DOSYA: dosya }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(cikti);
}

// ---------------- Eşdeğerlik ----------------

test('roller eşdeğerlik: bu süreç gömülü düzende (kullanıcı dosyası yok)', () => {
  assert.equal(roller.etkin().kaynak, 'gomulu');
  assert.deepEqual(roller.etkin().hatalar, []);
});

test('roller eşdeğerlik: dagitici IS, ücretli işçiler, yuvalar (anahtar sırası dahil) eski sabitlerle aynı', () => {
  assert.deepEqual(dagitici.IS, ESKI.IS);
  assert.deepEqual(roller.ucretliIsciler(), ESKI.UCRETLI_ISCILER);
  assert.deepEqual(Object.entries(dagitici.HESAP_YUVALARI), Object.entries(ESKI.DAGITICI_YUVALARI));
  assert.deepEqual(dagitici.HESAP_YUVALARI['Mac-OR'], oc.OPENROUTER_YUVALARI);
});

test('roller eşdeğerlik: masaüstü işçi kartı yuvaları (isciler.js HESAP_YUVALARI) eskisiyle aynı', () => {
  assert.deepEqual(Object.entries(roller.gorunumYuvalari()), Object.entries(ESKI.ISCILER_YUVALARI));
});

test('roller eşdeğerlik: kademe → model (dagitici secim) eskisiyle aynı', () => {
  assert.deepEqual(roller.kademeModelleri(), ESKI.MODEL);
  const K = ['ucuz', 'normal', 'guclu'];
  for (const k of K) for (const m of K) {
    const i = Math.min(K.indexOf(k), K.indexOf(m));
    assert.deepEqual(dagitici.secim({ kademe: k }, { model: m }), { kademe: K[i], model: ESKI.MODEL[i] });
  }
  assert.deepEqual(dagitici.secim({}, {}), { kademe: 'normal', model: 'sonnet' });
});

test('roller eşdeğerlik: OpenCode/yerel işçinin varsayılan kademesi ve ucuz iş sırası eskisiyle aynı', () => {
  for (const isci of ['Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel']) assert.deepEqual(dagitici.opencodeKademeler({}, {}, null, isci), ESKI.OPENCODE_KADEME_VARSAYILAN);
  assert.deepEqual(dagitici.opencodeKademeler(), ESKI.OPENCODE_KADEME_VARSAYILAN);
  assert.deepEqual(dagitici.opencodeKademeler({ opencode_kademeler: ['ucuz', 'normal'] }), ['ucuz', 'normal']);
  assert.deepEqual(roller.ucuzOnce(), ESKI.UCUZ_ONCE);
});

test('roller eşdeğerlik: işçi yasak listesi ([...SILME_YASAK, ...GUVENLIK_YASAK]) birebir aynı', () => {
  assert.deepEqual([...roller.SILME_YASAK], ESKI.SILME_YASAK);
  assert.deepEqual([...roller.GUVENLIK_YASAK], ESKI.GUVENLIK_YASAK);
  assert.deepEqual(roller.isciYasaklari(), [...ESKI.SILME_YASAK, ...ESKI.GUVENLIK_YASAK]);
  assert.deepEqual(yasakDeny(), [...ESKI.SILME_YASAK, ...ESKI.GUVENLIK_YASAK].map(k => `command(${k})`));
  // Şablondaki döküm de kodla aynı.
  const s = roller.sablonOku('bizim-duzen');
  assert.deepEqual(s.yasak_paketleri, { silme: ESKI.SILME_YASAK, guvenlik: ESKI.GUVENLIK_YASAK });
});

test('roller eşdeğerlik: önce-ücretsiz zinciri sabitleri ve ücretli onay bayrağı eskisi gibi', () => {
  assert.equal(oc.TEK_UCRETLI_MODEL, ESKI.TEK_UCRETLI_MODEL);
  assert.deepEqual(oc.YUVA_BIRINCIL_MODELLER, ESKI.YUVA_BIRINCIL_MODELLER);
  assert.deepEqual(oc.VARSAYILAN_VERI_DIZINLERI, ESKI.VARSAYILAN_VERI_DIZINLERI);
  assert.equal(oc.VARSAYILAN_MODELLER_OC2.at(-1), ESKI.TEK_UCRETLI_MODEL);
  assert.equal(oc.VARSAYILAN_MODELLER_OR[0], ESKI.YUVA_BIRINCIL_MODELLER.B);
  // Onaysız ücretli yok; onay yalnız ayar.opencode_ucretli === true.
  for (const ayar of [{}, { havuz_isci: 'Mac-OC2' }, { havuz_isci: 'Mac-OR' }, { havuz_isci: 'Mac-OC2', opencode_ucretli: 'evet' }]) {
    assert.ok(!oc.modelZinciri(ayar).includes(ESKI.TEK_UCRETLI_MODEL), JSON.stringify(ayar));
  }
  assert.equal(oc.modelZinciri({ havuz_isci: 'Mac-OC2', opencode_ucretli: true }).at(-1), ESKI.TEK_UCRETLI_MODEL);
});

test('roller eşdeğerlik: koda bağlanmayan kurallar (gerekenler, bildirim seviyesi) şablonla uyumlu', async () => {
  const gerekenler = Object.keys(isciSec.GEREKENLER);
  for (const ad of roller.sablonlar()) for (const r of roller.sablonOku(ad).roller) for (const g of r.gerekenler || []) assert.ok(gerekenler.includes(g), g);
  const { SEVIYELER } = await import('../ortak/bildirim-kural.js');
  assert.deepEqual(roller.BILDIRIM_SEVIYELERI, SEVIYELER);
  const esm = await import('../ortak/roller.js');
  assert.deepEqual(esm.havuzIscileri(), ESKI.IS);
});

// ---------------- Şema ve şablonlar ----------------

test('roller şablonlar: üç şablon geçerli; gömülü = bizim-duzen', () => {
  assert.deepEqual(roller.sablonlar(), ['bizim-duzen', 'claude-ucretsiz', 'tek-claude']);
  for (const ad of roller.sablonlar()) assert.deepEqual(roller.dogrula(roller.sablonOku(ad)).hatalar, [], ad);
  assert.deepEqual(roller.gomulu(), roller.dogrula(roller.sablonOku('bizim-duzen')).deger);
  assert.deepEqual(roller.havuzIscileri(roller.dogrula(roller.sablonOku('tek-claude')).deger), []);
  assert.throws(() => roller.sablonOku('../gizli'), /Geçersiz şablon/);
});

test('roller şema: hatalı alanlar yakalanır', () => {
  const t = () => roller.dogrula(roller.sablonOku('tek-claude')).deger;
  const hata = (degistir, beklenen) => {
    const o = t(); degistir(o);
    const d = roller.dogrula(o);
    assert.equal(d.gecerli, false);
    assert.ok(d.hatalar.some(h => beklenen.test(h)), d.hatalar.join(' | '));
  };
  hata(o => { o.surum = 2; }, /surum/);
  hata(o => { o.roller[1].tur = 'yonetici'; }, /tam bir yönetici/);
  hata(o => { o.roller = o.roller.filter(r => r.tur !== 'yonetici'); o.baglantilar = []; }, /tam bir yönetici/);
  hata(o => { o.roller[1].kademe.varsayilan = 'ucuz'; o.roller[1].kademe.izinli = ['normal']; }, /varsayılanı içermeli/);
  hata(o => { o.roller[1].gerekenler = ['uzay-gemisi']; }, /gerekenler bilinmeyen/);
  hata(o => { o.roller[1].yasak_paketleri = ['hepsi']; }, /yasak_paketleri/);
  hata(o => { o.roller[1].bildirim = { seviye: 'hepsi' }; }, /bildirim/);
  hata(o => { o.roller[1].maliyet.gunluk_ust = -1; }, /gunluk_ust/);
  hata(o => { o.baglantilar[0].rol = 'yok'; }, /bilinmeyen rol/);
  hata(o => { o.baglantilar[0].saglayici = 'acme'; }, /saglayici/);
  hata(o => { o.baglantilar[1].id = o.baglantilar[0].id; }, /tekrar/);
  hata(o => { o.baglantilar[0].yedek_sira = ['d9']; }, /yedek_sira/);
  hata(o => { o.yasak_paketleri = { her_sey: [] }; }, /bilinmeyen paket/);
  assert.equal(roller.dogrula(null).gecerli, false);
});

test('roller şema: şartname adları (doldurenler, hesap{etiket, veri_dizini}, gunluk_ust_usd) okunur', () => {
  const o = roller.sablonOku('claude-ucretsiz');
  o.doldurenler = o.baglantilar.map(({ hesap_etiketi, veri_dizini, ...b }) => ({ ...b, hesap: { etiket: hesap_etiketi || 'x', veri_dizini: '~/.claude' } }));
  delete o.baglantilar;
  o.roller[2].maliyet = { ucretsiz_once: true, ucretli_yedek: false, gunluk_ust_usd: 2 };
  const d = roller.dogrula(o);
  assert.deepEqual(d.hatalar, []);
  assert.equal(d.deger.baglantilar.length, 4);
  assert.equal(d.deger.baglantilar[0].veri_dizini, '~/.claude');
  assert.equal(d.deger.roller[2].maliyet.gunluk_ust, 2);
});

test('roller yol: BRIDG3_ROLLER_DOSYA yolu ezer, yoksa ~/.cihaz-koprusu/roller.json', () => {
  assert.equal(roller.rollerYolu({ env: {}, ev: '/ev' }), path.join('/ev', '.cihaz-koprusu', 'roller.json'));
  assert.equal(roller.rollerYolu({ env: { BRIDG3_ROLLER_DOSYA: '/x/r.json' } }), path.resolve('/x/r.json'));
});

// ---------------- Kullanıcı dosyası ----------------

test('roller kullanıcı: geçerli dosya önceliklidir; eksik katalog bölümleri gömülüden tamamlanır', () => {
  const o = kullaniciSureci(roller.sablonOku('tek-claude'));
  assert.equal(o.kaynak, 'kullanici');
  assert.deepEqual(o.IS, []);
  assert.deepEqual(o.HESAP_YUVALARI, {});
  assert.equal(o.model, 'opus');
  assert.equal(o.tek, ESKI.TEK_UCRETLI_MODEL);
  assert.deepEqual(o.deny, [...ESKI.SILME_YASAK, ...ESKI.GUVENLIK_YASAK].map(k => `command(${k})`));
});

test('roller kullanıcı: bozuk ya da geçersiz dosya gömülü düzene düşer, servis çökmez', () => {
  const bozuk = kullaniciSureci('{ bozuk json', { ham: true });
  assert.equal(bozuk.kaynak, 'gomulu');
  assert.match(bozuk.hatalar[0], /JSON/);
  assert.deepEqual(bozuk.IS, ESKI.IS);
  const s = roller.sablonOku('tek-claude');
  s.roller[1].tur = 'yonetici';
  const gecersiz = kullaniciSureci(s);
  assert.equal(gecersiz.kaynak, 'gomulu');
  assert.ok(gecersiz.hatalar.some(h => /yönetici/.test(h)));
  assert.deepEqual(gecersiz.IS, ESKI.IS);
});

test('roller GÜVENLİK: kullanıcı silme/güvenlik yasaklarını kaldıramaz, yalnız ekler', () => {
  const s = roller.sablonOku('bizim-duzen');
  // Kaldırma denemeleri: paket listeleri kırpılır, roller paketsiz bırakılır, izinler açılır.
  s.yasak_paketleri = { silme: ['rm', 'ozel-sil'], guvenlik: [] };
  for (const r of s.roller) {
    r.yasak_paketleri = [];
    r.izinler = { ...r.izinler, silme: true, git_push: true, disari_gonder: true, uzak_terminal: true };
  }
  s.roller.find(r => r.id === 'kolay').yasaklar = ['curl', 'git push'];
  const o = kullaniciSureci(s);
  assert.equal(o.kaynak, 'kullanici');
  const deny = o.deny.map(x => x.slice('command('.length, -1));
  // Taban eksiksiz ve başta, aynı sırada.
  assert.deepEqual(deny.slice(0, ESKI.SILME_YASAK.length), ESKI.SILME_YASAK);
  const sonra = deny.slice(ESKI.SILME_YASAK.length);
  assert.ok(sonra.indexOf('ozel-sil') === 0);
  assert.deepEqual(sonra.slice(1, 1 + ESKI.GUVENLIK_YASAK.length), ESKI.GUVENLIK_YASAK);
  // Ekler geldi, tekrar yok.
  assert.ok(deny.includes('curl'));
  assert.equal(deny.filter(x => x === 'git push').length, 1);
  assert.equal(new Set(deny).size, deny.length);
});

test('roller GÜVENLİK: Claude API işçisi ayarla ücretsiz sayılamaz; ücretli yedek yine opencode_ucretli ister', () => {
  const s = roller.sablonOku('bizim-duzen');
  s.baglantilar.find(b => b.id === 'Mac-API').havuz.ucretli = false;
  s.baglantilar.find(b => b.id === 'Mac-GA').havuz.ucretli = false;
  for (const r of s.roller) r.maliyet = { ucretsiz_once: false, ucretli_yedek: true, gunluk_ust: 100 };
  const o = kullaniciSureci(s);
  assert.equal(o.kaynak, 'kullanici');
  assert.deepEqual(o.ucretli, ['Mac-API', 'Mac-GA']);
  assert.ok(!o.zincirOnaysiz.includes(ESKI.TEK_UCRETLI_MODEL));
  assert.equal(o.zincirOnayli.at(-1), ESKI.TEK_UCRETLI_MODEL);
});

test('roller kullanıcı: bizim-duzen kopyası gömülüyle aynı sonucu verir', () => {
  const o = kullaniciSureci(roller.sablonOku('bizim-duzen'));
  assert.equal(o.kaynak, 'kullanici');
  assert.deepEqual(o.IS, ESKI.IS);
  assert.deepEqual(Object.entries(o.HESAP_YUVALARI), Object.entries(ESKI.DAGITICI_YUVALARI));
  assert.deepEqual(Object.entries(o.gorunum), Object.entries(ESKI.ISCILER_YUVALARI));
  assert.deepEqual(o.deny, [...ESKI.SILME_YASAK, ...ESKI.GUVENLIK_YASAK].map(k => `command(${k})`));
});

// ---------------- Bağlanan iki yer: gerekenler ve bildirim ----------------

test('roller bağlantı: dosya yokken GEREKENLER taban, bildirim kuralına rol verilmez (bugünkü davranış)', async () => {
  roller.etkin();
  assert.deepEqual(isciSec.GEREKENLER, isciSec.TABAN_GEREKENLER);
  const b = await import('../ortak/bildirim-kural.js');
  assert.equal(b.rolSeviyesi({ tur: 'izin' }), 'onemli');
  assert.equal(b.bildirimKarari({ tur: 'izin' }, 'onemli'), 'sesli');
  // yetenek taraması ek araç aramaz
  const yetenek = require('./yetenek');
  const y = await yetenek.topla({ platform: 'darwin', ortam: { PATH: '/yok' }, ev: GECICI, dosya: { var: () => false, liste: () => [], bos: () => false }, calistir: async () => '', cpus: [], ram: 1, disk: null });
  assert.deepEqual(y.araclar, ['node']);
});

test('roller bağlantı: kullanıcı katalogu gerekenlere eklenir, yetenek taraması o aracı arar', async () => {
  const s = roller.sablonOku('tek-claude');
  s.gerekenler = { blender: 'Blender' };
  s.roller[1].gerekenler = ['blender'];
  const o = kullaniciSureci(s);
  assert.equal(o.kaynak, 'kullanici');
  assert.deepEqual(o.ayar.gerekenler, { blender: 'Blender' });
  const yetenek = require('./yetenek');
  const y = await yetenek.topla({ platform: 'darwin', ortam: { PATH: '/b' }, ev: GECICI, ekAraclar: ['blender'],
    dosya: { var: f => f === '/b/blender', liste: () => [], bos: () => false }, calistir: async () => '', cpus: [], ram: 1, disk: null });
  assert.ok(y.araclar.includes('blender'));
});

test('gömülü düzen: kendi paketinde tek-claude, bizim kurulumda bizim-duzen', () => {
  const R = require('../ortak/roller.cjs');
  const sahte = tur => ({ readFileSync: () => JSON.stringify({ tur }) });
  const yok = { readFileSync: () => { const e = new Error('yok'); e.code = 'ENOENT'; throw e; } };
  assert.equal(R.gomuluSablonAdi('/sahte-depo', sahte('kendi')), 'tek-claude');
  assert.equal(R.gomuluSablonAdi('/sahte-depo', sahte('bizim')), 'bizim-duzen');
  assert.equal(R.gomuluSablonAdi('/sahte-depo', yok), 'bizim-duzen');
  assert.equal(R.gomuluSablonAdi(), 'bizim-duzen');
});

test('gömülü düzen: kendi paketinde (tek-claude) katalog bölümleri tamamlanır, dagitici yüklenir', () => {
  const R = require('../ortak/roller.cjs');
  const t = R.gomuluHazirla('tek-claude');
  assert.deepEqual(t.kademe_modelleri, { claude: { ucuz: 'haiku', normal: 'sonnet', guclu: 'opus' } });
  assert.deepEqual(t.dagitim, { ucuz_once: [] });
  assert.ok(t.ucretsiz_zincir && t.ucretsiz_zincir.yuva_birincil);
  // bizim-duzen olduğu gibi kalır (dağıtım sırası dahil).
  assert.deepEqual(R.gomuluHazirla('bizim-duzen'), R.dogrula(R.sablonOku('bizim-duzen')).deger);
  // Gerçek kendi paketi düzeni: kökte paket.json tur kendi, roller.json yok. Önceden kademeModelleri() burada çöküyordu.
  const depo = fs.mkdtempSync(path.join(os.tmpdir(), 'roller-kendi-'));
  fs.cpSync(path.join(__dirname, '..', 'ortak'), path.join(depo, 'ortak'), { recursive: true });
  fs.writeFileSync(path.join(depo, 'paket.json'), JSON.stringify({ tur: 'kendi' }));
  const cikti = execFileSync(process.execPath, ['-e', `const R = require(${JSON.stringify(path.join(depo, 'ortak', 'roller.cjs'))});
    process.stdout.write(JSON.stringify({ ad: R.gomuluSablonAdi(), m: R.kademeModelleri(), u: R.ucuzOnce() }));`],
    { env: { ...process.env, BRIDG3_ROLLER_DOSYA: path.join(depo, 'yok', 'roller.json') } }).toString();
  assert.deepEqual(JSON.parse(cikti), { ad: 'tek-claude', m: ['haiku', 'sonnet', 'opus'], u: [] });
  fs.rmSync(depo, { recursive: true, force: true });
});
