// İlk kurulum sihirbazı (ana/sihirbaz.js, ana/model-algila.js, arayuz/bilesen/sihirbaz-mantik.js) ve "Bilmen gerekenler"
// tek kaynağı (ortak/guvenlik-maddeleri.js). Her şey geçici dizinde; gerçek ~/.cihaz-koprusu*'ya yazılmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const sh = require('../ana/sihirbaz');
const ma = require('../ana/model-algila');
const { ayarDeposu } = require('../ana/ayar');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-sh-'));
const oku = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const esm = p => import(pathToFileURL(path.join(__dirname, p)).href);

// Bizim kurulumumuzun biçimi: bulut sunucusu + anahtar + cihaz dolu, sunucu_modu yok.
const BIZIM = { sunucu: 'https://kopru.ornek.workers.dev', anahtar: 'x'.repeat(32), cihaz: 'mac-1' };

test('gerekMi: dolu köprü ayarında (bizim kurulum) sihirbaz hiç çıkmaz', () => {
  assert.equal(sh.gerekMi({ kopruAyar: BIZIM, uygulamaAyar: {} }), false);
  assert.equal(sh.gerekMi({ kopruAyar: BIZIM, uygulamaAyar: { sihirbaz: 'suruyor' } }), false, 'yarım kalmış işaret bulut köprüsünü ele geçirmez');
  assert.equal(sh.gerekMi({ kopruAyar: { anahtar: 'a' }, uygulamaAyar: {} }), false);
  assert.equal(sh.gerekMi({ kopruAyar: { sunucu_modu: 'yerel' }, uygulamaAyar: {} }), false);
  assert.equal(sh.gerekMi({ kopruAyar: BIZIM, uygulamaAyar: {}, zorla: false }), false);
});

test('gerekMi: bu makinedeki gerçek köprü ayarıyla da çıkmaz (yalnız okunur, içerik yazılmaz)', { skip: !fs.existsSync(path.join(os.homedir(), '.cihaz-koprusu', 'ayar.json')) }, () => {
  const a = oku(path.join(os.homedir(), '.cihaz-koprusu', 'ayar.json'));
  assert.equal(sh.gerekMi({ kopruAyar: a, uygulamaAyar: {} }), false);
});

test('gerekMi: boş makinede çıkar; bitti, deneme ve yarım kalma durumları', () => {
  assert.equal(sh.gerekMi({ kopruAyar: {}, uygulamaAyar: {} }), true);
  assert.equal(sh.gerekMi({ kopruAyar: null, uygulamaAyar: null }), true);
  assert.equal(sh.gerekMi({ kopruAyar: {}, uygulamaAyar: { sihirbaz: 'bitti' } }), false);
  assert.equal(sh.gerekMi({ kopruAyar: {}, uygulamaAyar: {}, deneme: true }), false);
  // Telefon adımında sunucu_modu yazıldı, kendiniBagla 127.0.0.1 sunucusunu yazdı: yarım kaldıysa yine açılır.
  assert.equal(sh.gerekMi({ kopruAyar: { sunucu_modu: 'yerel', sunucu: 'http://127.0.0.1:8787', anahtar: 'a' }, uygulamaAyar: { sihirbaz: 'suruyor' } }), true);
  assert.equal(sh.gerekMi({ kopruAyar: { sunucu_modu: 'yerel' }, uygulamaAyar: {}, zorla: true }), true);
});

test('ayar.js: sihirbaz alanı yalnız suruyor/bitti kabul eder, makine alanıdır (eşitlenmez)', () => {
  const d = gecici();
  const yol = path.join(d, 'ayar.json');
  const dep = ayarDeposu({ yol: () => yol });
  dep.guncelle({ sihirbaz: 'suruyor' });
  assert.equal(dep.al().sihirbaz, 'suruyor');
  dep.guncelle({ sihirbaz: 'baska' });
  assert.equal(dep.al().sihirbaz, 'suruyor');
  dep.guncelle({ sihirbaz: 'bitti' });
  assert.equal(dep.al().sihirbaz, 'bitti');
  assert.equal('sihirbaz' in dep.tercihlerAl(), false);
  dep.guncelle({ sihirbaz: null });
  assert.equal(dep.al().sihirbaz, undefined);
  fs.rmSync(d, { recursive: true, force: true });
});

test('sablonOner / sablonHazirla: bizim-duzen yok, işaretlenmeyen ücretsiz bağlantı kapalı gelir', () => {
  assert.deepEqual([...sh.SABLONLAR], ['tek-claude', 'claude-ucretsiz']);
  assert.equal(sh.sablonOner(['claude']), 'tek-claude');
  assert.equal(sh.sablonOner(['claude', 'opencode']), 'claude-ucretsiz');
  assert.equal(sh.sablonOner(['opencode']), 'tek-claude');
  assert.throws(() => sh.sablonHazirla('bizim-duzen'), e => e.kod === 'sablon');
  assert.throws(() => sh.sablonHazirla('../x'), e => e.kod === 'sablon');
  const a = sh.sablonHazirla('claude-ucretsiz', ['claude']);
  assert.deepEqual(a.hatalar, []);
  assert.equal(a.ayar.baglantilar.find(b => b.saglayici === 'opencode').aktif, false);
  assert.ok(a.ayar.baglantilar.filter(b => b.rol === 'yonetici' && b.aktif).length >= 1);
  assert.equal('_aciklama' in a.ayar, false);
  const b = sh.sablonHazirla('claude-ucretsiz', ['claude', 'opencode']);
  assert.equal(b.ayar.baglantilar.find(x => x.saglayici === 'opencode').aktif, true);
});

test('sablonYaz: geçici dizine yazar, önceki dosyayı yedekler, roller.yukle okur; BRIDG3_ROLLER_DOSYA yolu izlenir', () => {
  const d = gecici();
  const yol = path.join(d, 'alt', 'roller.json');
  const r1 = sh.sablonYaz({ ad: 'tek-claude', secili: ['claude'], yol });
  assert.equal(r1.yedek, null);
  assert.equal(oku(yol).sablon, 'tek-claude');
  if (process.platform !== 'win32') assert.equal(fs.statSync(yol).mode & 0o777, 0o600);
  const r2 = sh.sablonYaz({ ad: 'claude-ucretsiz', secili: ['claude', 'opencode'], yol, simdi: () => new Date('2026-11-17T10:00:00Z') });
  assert.ok(r2.yedek && fs.existsSync(r2.yedek));
  assert.equal(oku(r2.yedek).sablon, 'tek-claude');
  assert.equal(oku(yol).sablon, 'claude-ucretsiz');
  const roller = require('../../ortak/roller.cjs');
  const y = roller.yukle({ yol });
  assert.equal(y.kaynak, 'kullanici');
  assert.deepEqual(y.hatalar, []);
  assert.equal(roller.rollerYolu({ env: { BRIDG3_ROLLER_DOSYA: yol } }), yol);
  assert.throws(() => sh.sablonYaz({ ad: 'bizim-duzen', yol }), e => e.kod === 'sablon');
  assert.equal(fs.readdirSync(path.dirname(yol)).some(f => f.endsWith('.yaziliyor')), false);
  fs.rmSync(d, { recursive: true, force: true });
});

test('sablonYaz: içerik aynıysa dosyaya dokunmaz ve yeni .yedek-* açmaz (her açılışta yedek birikmez)', () => {
  const d = gecici();
  const yol = path.join(d, 'roller.json');
  sh.sablonYaz({ ad: 'tek-claude', secili: ['claude'], yol });
  const once = fs.statSync(yol).mtimeMs;
  for (let i = 0; i < 3; i++) {
    const r = sh.sablonYaz({ ad: 'tek-claude', secili: ['claude'], yol, simdi: () => new Date(Date.UTC(2026, 10, 17, 10, i)) });
    assert.equal(r.yedek, null);
    assert.equal(r.degisti, false);
  }
  assert.deepEqual(fs.readdirSync(d).filter(f => f.includes('.yedek-')), []);
  assert.equal(fs.statSync(yol).mtimeMs, once);
  const r = sh.sablonYaz({ ad: 'claude-ucretsiz', secili: ['claude', 'opencode'], yol, simdi: () => new Date('2026-11-17T11:00:00Z') });
  assert.ok(r.yedek && r.degisti);
  assert.equal(fs.readdirSync(d).filter(f => f.includes('.yedek-')).length, 1);
  fs.rmSync(d, { recursive: true, force: true });
});

test('sunucuModuYaz: boş köprüye yerel + hızlı tünel yazar, bulut köprüsüne asla yazmaz', () => {
  const d = gecici();
  assert.deepEqual(sh.sunucuModuYaz(d), { degisti: true });
  assert.deepEqual(oku(path.join(d, 'ayar.json')), { sunucu_modu: 'yerel', tunel: { tur: 'hizli' } });
  assert.deepEqual(sh.sunucuModuYaz(d), { degisti: false });
  const b = gecici();
  fs.writeFileSync(path.join(b, 'ayar.json'), JSON.stringify(BIZIM));
  assert.throws(() => sh.sunucuModuYaz(b), e => e.kod === 'bulut');
  assert.deepEqual(oku(path.join(b, 'ayar.json')), BIZIM, 'bizim ayar dokunulmadı');
  const c = gecici();
  fs.writeFileSync(path.join(c, 'ayar.json'), JSON.stringify({ tunel: { tur: 'tailscale' }, cihaz: 'X' }));
  sh.sunucuModuYaz(c);
  assert.deepEqual(oku(path.join(c, 'ayar.json')), { tunel: { tur: 'tailscale' }, cihaz: 'X', sunucu_modu: 'yerel' });
  for (const x of [d, b, c]) fs.rmSync(x, { recursive: true, force: true });
});

// Sahte IPC ile ana süreç akışı: Başla → roller → sunucu → bitir.
function sahteIpc({ kopru = {}, uygulama = {}, deneme = false } = {}) {
  const k = {};
  const d = gecici();
  fs.writeFileSync(path.join(d, 'ayar.json'), JSON.stringify(kopru));
  const durum = { uygulama: { ...uygulama }, sunucuAcildi: 0, rollerYol: path.join(d, 'roller.json') };
  sh.ipcBagla({ h: (ad, fn) => { k[ad] = fn; }, ayarAl: () => durum.uygulama, ayarYaz: y => Object.assign(durum.uygulama, y), kopruAyar: () => oku(path.join(d, 'ayar.json')),
    ayarDizini: () => d, deneme: () => deneme, sunucuAc: async () => { durum.sunucuAcildi++; }, modeller: () => [{ id: 'claude', saglayici: 'claude', bulundu: true, giris: true }],
    rollerYolu: () => durum.rollerYol });
  return { k, d, durum };
}

test('ipcBagla: bizim kurulumda durum gerek=false ve yazan kanallar reddeder', async () => {
  const { k, d, durum } = sahteIpc({ kopru: BIZIM });
  assert.deepEqual(Object.keys(k).sort(), ['guvenlik-durum', 'sihirbaz-basla', 'sihirbaz-bitir', 'sihirbaz-durum', 'sihirbaz-modeller', 'sihirbaz-roller-yaz', 'sihirbaz-sunucu-ac']);
  assert.equal(k['sihirbaz-durum']().gerek, false);
  assert.throws(() => k['sihirbaz-basla'](), /masaustu\.sihirbaz\.hata\.kapali/);
  assert.throws(() => k['sihirbaz-roller-yaz']('tek-claude', ['claude']), /kapali/);
  await assert.rejects(k['sihirbaz-sunucu-ac'](), /kapali/);
  assert.equal(fs.existsSync(durum.rollerYol), false);
  assert.deepEqual(oku(path.join(d, 'ayar.json')), BIZIM);
  assert.equal(durum.sunucuAcildi, 0);
  assert.deepEqual(durum.uygulama, {});
  fs.rmSync(d, { recursive: true, force: true });
});

test('ipcBagla: boş makinede adım akışı ve yarıda kalınca devam', async () => {
  const { k, d, durum } = sahteIpc();
  assert.deepEqual(k['sihirbaz-durum'](), { gerek: true, suruyor: false, yerel: false });
  assert.equal(k['sihirbaz-basla'](), true);
  assert.equal(durum.uygulama.sihirbaz, 'suruyor');
  assert.deepEqual(k['sihirbaz-modeller']().map(m => m.id), ['claude']);
  assert.throws(() => k['sihirbaz-roller-yaz']('bizim-duzen', ['claude']), /masaustu\.sihirbaz\.hata\.sablon/);
  assert.deepEqual(k['sihirbaz-roller-yaz']('tek-claude', ['claude', 'uydurma']), { sablon: 'tek-claude', yedek: false });
  assert.equal(oku(durum.rollerYol).sablon, 'tek-claude');
  assert.equal(await k['sihirbaz-sunucu-ac'](), true);
  assert.equal(durum.sunucuAcildi, 1);
  assert.equal(oku(path.join(d, 'ayar.json')).sunucu_modu, 'yerel');
  // Yarıda kaldı (uygulama kapandı): sunucu_modu yazılmış olsa da sihirbaz yine açılır.
  assert.deepEqual(k['sihirbaz-durum'](), { gerek: true, suruyor: true, yerel: true });
  assert.equal(k['sihirbaz-bitir'](), true);
  assert.equal(durum.uygulama.sihirbaz, 'bitti');
  assert.equal(k['sihirbaz-durum']().gerek, false);
  fs.rmSync(d, { recursive: true, force: true });
});

test('ipcBagla: deneme örneğinde hiçbir şey yazılmaz', async () => {
  const { k, d, durum } = sahteIpc({ deneme: true });
  assert.equal(k['sihirbaz-durum']().gerek, false);
  assert.throws(() => k['sihirbaz-basla'](), /kapali/);
  assert.equal(k['sihirbaz-bitir'](), false);
  assert.deepEqual(durum.uygulama, {});
  fs.rmSync(d, { recursive: true, force: true });
});

test('guvenlikDurumu: tünel türü, cihaz sayısı (bu bilgisayar hariç), uzak terminal', async () => {
  const sunucu = { tunelDurum: () => ({ tur: 'hizli', durum: 'acik', adres: 'https://gizli.trycloudflare.com' }),
    yonet: { cihazlar: async () => ({ telefonlar: [{ id: 't1' }, { id: 't2' }], bilgisayarlar: [{ id: 'b0', bu: true }, { id: 'b1' }] }) } };
  const kapali = () => ({ ayar: { roller: [{ id: 'yonetici', izinler: { uzak_terminal: false } }] } });
  const d = await sh.guvenlikDurumu({ kopruAyar: { sunucu_modu: 'yerel' }, sunucu, rollerYukle: kapali });
  assert.deepEqual(d, { sunucuModu: 'yerel', tunelTur: 'hizli', tunelDurum: 'acik', telefon: 2, bilgisayar: 1, uzakTerminal: false, disModel: true });
  // Kendi paketi varsayılanı: oturum özetleri ve arşiv kapalı -> dış modele gönderim kapalı; biri açılınca açık görünür.
  const kapaliAyar = { oturumDiziniAcik: false, oturumArsivAcik: false };
  assert.equal((await sh.guvenlikDurumu({ kopruAyar: { sunucu_modu: 'yerel' }, sunucu, uygulamaAyar: kapaliAyar, rollerYukle: kapali })).disModel, false);
  assert.equal((await sh.guvenlikDurumu({ kopruAyar: { sunucu_modu: 'yerel' }, sunucu, uygulamaAyar: { ...kapaliAyar, oturumDiziniAcik: true }, rollerYukle: kapali })).disModel, true);
  assert.equal(JSON.stringify(d).includes('trycloudflare'), false, 'adres dönmez');
  const acik = () => ({ ayar: { roller: [{ id: 'genel', izinler: { uzak_terminal: true } }] } });
  assert.equal((await sh.guvenlikDurumu({ kopruAyar: { sunucu_modu: 'yerel' }, sunucu, rollerYukle: acik })).uzakTerminal, true);
  const bulut = await sh.guvenlikDurumu({ kopruAyar: BIZIM, sunucu: null, rollerYukle: kapali });
  assert.equal(bulut.sunucuModu, null);
  assert.equal(bulut.telefon, 0);
});

test('model-algila: sahte dosya sistemiyle bulunan / giriş / ücretsiz; yol dönmez', () => {
  const ev = '/ev/kisi';
  const var_ = new Set(['/k/claude', path.join(ev, '.claude.json'), path.join(ev, '.local', 'bin', 'codex'), '/k/opencode']);
  const l = ma.algila({ platform: 'darwin', ev, env: {}, varMi: f => var_.has(f), kabuk: () => ({ claude: '/k/claude', opencode: '/k/opencode' }) });
  const m = Object.fromEntries(l.map(x => [x.id, x]));
  assert.deepEqual(l.map(x => x.id), ['claude', 'codex', 'gemini', 'opencode']);
  assert.deepEqual(m.claude, { id: 'claude', saglayici: 'claude', bulundu: true, giris: true, ucretsiz: false });
  assert.equal(m.codex.bulundu, true);
  assert.equal(m.codex.giris, false, 'auth.json yok: giriş gerek');
  assert.equal(m.gemini.bulundu, false);
  assert.deepEqual(m.opencode, { id: 'opencode', saglayici: 'opencode', bulundu: true, giris: true, ucretsiz: true });
  assert.equal(JSON.stringify(l).includes('/k/'), false);
});

test('model-algila: kabuktaAra tek çağrı, geçersiz ad elenir, hata boş döner', () => {
  const cagrilar = [];
  const o = ma.kabuktaAra(['claude', 'kötü;ad', 'codex'], { platform: 'darwin', calistir: (k, a) => { cagrilar.push([k, a]); return 'claude\t/opt/x/claude\ncodex\tgöreli\n'; } });
  assert.equal(cagrilar.length, 1);
  assert.equal(cagrilar[0][1][1].includes('kötü'), false);
  assert.deepEqual(o, { claude: '/opt/x/claude' });
  assert.deepEqual(ma.kabuktaAra(['claude'], { platform: 'darwin', calistir: () => { throw new Error('yok'); } }), {});
});

test('sihirbaz-mantik: adım sırası, varsayılan depolama, devam koşulu, model durum anahtarı', async () => {
  const m = await esm('../arayuz/bilesen/sihirbaz-mantik.js');
  assert.deepEqual([...m.ADIMLAR], ['basla', 'depolama', 'modeller', 'roller', 'telefon', 'bilgi']);
  assert.equal(m.ADIM_SAYISI, 5);
  const yol = []; let a = 'basla';
  while (true) { yol.push(a); const s = m.sonraki(a); if (s === a) break; a = s; }
  assert.deepEqual(yol, [...m.ADIMLAR]);
  assert.equal(m.onceki('depolama'), 'basla');
  assert.equal(m.onceki('basla'), 'basla');
  assert.equal(m.adimNo('telefon'), 4);
  assert.deepEqual(m.varsayilanDepolama({ bulunan: [{ tur: 'dropbox', kok: '/D' }, { tur: 'icloud', kok: '/I' }] }), { tur: 'dropbox', kok: '/D' });
  assert.deepEqual(m.varsayilanDepolama({ secili: { tur: 'klasor', yol: '/K' }, bulunan: [{ tur: 'dropbox', kok: '/D' }] }), { tur: 'klasor', kok: '/K' });
  assert.equal(m.varsayilanDepolama({ bulunan: [] }), null);
  assert.equal(m.devamOlurMu('depolama', { depolama: null }), false);
  assert.equal(m.devamOlurMu('depolama', { depolama: { tur: 'icloud' } }), true);
  assert.equal(m.devamOlurMu('modeller', { secili: ['opencode'] }), false);
  assert.equal(m.devamOlurMu('modeller', { secili: ['claude'] }), true);
  assert.deepEqual(m.varsayilanSecim([{ saglayici: 'claude', bulundu: true }, { saglayici: 'codex', bulundu: false }]), ['claude']);
  assert.equal(m.sablonOner(['claude', 'opencode']), sh.sablonOner(['claude', 'opencode']));
  assert.deepEqual([...m.SABLONLAR], [...sh.SABLONLAR]);
  assert.equal(m.modelDurumAnahtari({ bulundu: false }), 'masaustu.sihirbaz.model.yok');
  assert.equal(m.modelDurumAnahtari({ bulundu: true, giris: false }), 'masaustu.sihirbaz.model.giris_gerek');
  assert.equal(m.modelDurumAnahtari({ bulundu: true, giris: true }), 'masaustu.sihirbaz.model.hazir');
  assert.equal(m.modelDurumAnahtari({ bulundu: true, giris: null }), 'masaustu.sihirbaz.model.bulundu');
  assert.equal(m.modelDurumAnahtari({ bulundu: true, giris: true, ucretsiz: true }), 'masaustu.sihirbaz.model.ucretsiz');
});

test('guvenlik-maddeleri: tek kaynak, istenen maddeler var, her anahtar iki sözlükte de dolu', async () => {
  const { GUVENLIK_MADDELERI } = await esm('../../ortak/guvenlik-maddeleri.js');
  const tr = (await esm('../../ortak/dil/tr.js')).default;
  const en = (await esm('../../ortak/dil/en.js')).default;
  const idler = GUVENLIK_MADDELERI.map(m => m.id);
  for (const id of ['komut', 'tunel', 'kayip', 'uzak_terminal', 'depolama', 'ucret']) assert.ok(idler.includes(id), id);
  assert.equal(new Set(idler).size, idler.length);
  for (const m of GUVENLIK_MADDELERI) for (const k of ['risk', 'biz', 'sen']) {
    assert.equal(m[k], `masaustu.guvenlik.${m.id}.${k}`);
    assert.ok(tr[m[k]] && en[m[k]], m[k]);
  }
  assert.ok(Object.isFrozen(GUVENLIK_MADDELERI));
  // Sihirbaz ve Ayarlar aynı listeyi çizer: ikisi de guvenlikListesi'ni kullanır.
  const sihirbazJs = fs.readFileSync(path.join(__dirname, '../arayuz/bilesen/sihirbaz.js'), 'utf8');
  const ayarJs = fs.readFileSync(path.join(__dirname, '../arayuz/bilesen/guvenlik-ayari.js'), 'utf8');
  assert.match(sihirbazJs, /guvenlikListesi\(\)/);
  assert.match(ayarJs, /from '\/ortak\/guvenlik-maddeleri\.js'/);
  // Emoji yok.
  for (const k of Object.keys(tr).filter(x => x.startsWith('masaustu.sihirbaz.') || x.startsWith('masaustu.guvenlik.'))) {
    assert.equal(/\p{Extended_Pictographic}/u.test(tr[k] + en[k]), false, k);
  }
});
