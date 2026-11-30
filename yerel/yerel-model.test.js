'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('./yerel-model');

const ok = { ramGb: 23, pressure: 1, diskGb: 20, processes: [] };
const gece = new Date('2026-11-09T02:00:00');
const gun = new Date('2026-11-09T12:00:00');
const SUNUCU = { komut: '/py/python', arg: ['/lamq/lamq-baslat.py', 'serve', '/Volumes/Disk/model', '--port', '8090'], ortam: { LAMQ_GLOBAL_KV: 'q4' },
  gerekli: ['/py/python', '/lamq/lamq-baslat.py', '/Volumes/Disk/model'], port: 8090, hazir_sn: 300 };
const TAMAM = { sunucu: SUNUCU, varMi: () => true, psListe: () => [] };

test('başlangıç kapısı her kaynak şartını ve saat penceresini uygular', () => {
  assert.equal(vm.baslamaUygunMu({ ...ok, ramGb: 16.9 }, {}, { now: gece }).neden, 'boş bellek yetersiz');
  assert.equal(vm.baslamaUygunMu({ ...ok, ramGb: 23 }, {}, { now: gece }).uygun, true);
  assert.equal(vm.baslamaUygunMu({ ...ok, pressure: 2 }, {}, { now: gece }).uygun, false);
  assert.equal(vm.baslamaUygunMu({ ...ok, diskGb: 14 }, {}, { now: gece }).uygun, false);
  assert.equal(vm.baslamaUygunMu({ ...ok, processes: ['/Applications/Unity.app/Unity'] }, {}, { now: gece }).neden, 'Unity açık');
  assert.equal(vm.baslamaUygunMu(ok, {}, { now: gun, kademe: 'normal' }).neden, 'gece penceresi dışında');
  assert.equal(vm.baslamaUygunMu(ok, {}, { now: gun, kademe: 'ucuz' }).uygun, true);
});

test('çalışma bekçisi durdurur bellek baskısı, kritik RAM ve ağır uygulamada', () => {
  assert.equal(vm.bekciKarari({ ...ok, pressure: 2 }).karar, 'durdur');
  assert.equal(vm.bekciKarari({ ...ok, ramGb: 1.4 }).karar, 'durdur');
  assert.equal(vm.bekciKarari({ ...ok, processes: ['Adobe Premiere Pro'] }).karar, 'durdur');
  assert.equal(vm.bekciKarari(ok).karar, 'devam');
});

test('ölçüm Mac dışı platformlarda güvenli biçimde kapalı kalır', () => {
  const r = vm.olcumAl({ platform: 'linux' });
  assert.equal(r.hata, 'yalnız macOS desteklenir');
});

test('sunucu başlangıcı sahte süreçle hazır olana kadar bekler ve PID kaydeder', async () => {
  const files = new Map();
  const fakeFs = { mkdirSync() {}, writeFileSync: (p, v) => files.set(p, v), readFileSync: p => files.get(p), unlinkSync: p => files.delete(p) };
  let ready = false, clock = 0;
  const proc = { pid: 123, exitCode: null, kill(sig) { this.signals.push(sig); if (sig === 'SIGTERM' || sig === 'SIGKILL') this.exitCode = 0; }, signals: [] };
  const server = vm.sunucuYasamDongusu({ ...TAMAM, spawn: () => proc, portKontrol: async () => false, fetch: async () => ({ status: ready && proc.exitCode == null ? 200 : 503 }), fsMod: fakeFs, dizin: '/fake', now: () => clock, sleep: async ms => { clock += ms; ready = true; } });
  assert.deepEqual(await server.sunucuBaslat(), { basladi: true, pid: 123 });
  assert.equal(files.get('/fake/yerel-model.pid'), '123');
  await server.sunucuDurdur();
  assert.deepEqual(proc.signals, ['SIGTERM']);
  assert.equal(files.has('/fake/yerel-model.pid'), false);
});

test('sunucu zaman aşımı süreç kapanır; port doluyken hiçbir süreç başlatılmaz', async () => {
  const files = new Map();
  const fakeFs = { mkdirSync() {}, writeFileSync: (p, v) => files.set(p, v), readFileSync: p => files.get(p), unlinkSync: p => files.delete(p) };
  let spawned = 0, clock = 0;
  const proc = { pid: 456, exitCode: null, kill() { this.exitCode = 0; } };
  const opts = { ...TAMAM, spawn: () => { spawned++; return proc; }, portKontrol: async () => false, fetch: async () => ({ status: 503 }), fsMod: fakeFs, dizin: '/fake', now: () => clock, sleep: async ms => { clock += ms; }, timeoutMs: 2000 };
  assert.equal((await vm.sunucuYasamDongusu(opts).sunucuBaslat()).neden, 'sunucu zaman aşımı');
  assert.equal(spawned, 1);
  const port = vm.sunucuYasamDongusu({ ...opts, portKontrol: async () => true, fetch: async () => ({ status: 200 }) });
  assert.equal((await port.sunucuBaslat()).neden, 'port dolu');
  assert.equal(spawned, 1);
});

test('sunucu durdurma 10 saniye sonra SIGKILL yollar', async () => {
  const files = new Map(); let clock = 0;
  const fakeFs = { mkdirSync() {}, writeFileSync: (p, v) => files.set(p, v), readFileSync: p => files.get(p), unlinkSync: p => files.delete(p) };
  const proc = { pid: 789, exitCode: null, signals: [], kill(sig) { this.signals.push(sig); if (sig === 'SIGKILL') this.exitCode = 0; } };
  const server = vm.sunucuYasamDongusu({ ...TAMAM, spawn: () => proc, portKontrol: async () => false, fetch: async () => ({ status: 503 }), fsMod: fakeFs, dizin: '/fake', now: () => clock, sleep: async ms => { clock += ms; } });
  await server.sunucuBaslat();
  await server.sunucuDurdur();
  assert.deepEqual(proc.signals, ['SIGTERM', 'SIGKILL']);
});

test('dağıtıcı: Mac-Yerel yalnız kendisine verilen işi alır; kapı uygun değilse onu da almaz', () => {
  const d = require('./dagitici');
  const kapali = ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OC2', 'Mac-OR'];
  const ayar = { yerel_olcum: { ramGb: 25, pressure: 1, diskGb: 50, processes: [] }, yerel_now: new Date('2026-11-09T02:00:00'), havuz_kapali_isciler: kapali };
  const havuz = [
    { id: 'acik', durum: 'bekliyor', oncelik: 1, eklenme: '1', kademe: 'ucuz' },
    { id: 'yerel', durum: 'bekliyor', oncelik: 1, eklenme: '2', kademe: 'ucuz', kime: 'Mac-Yerel' },
  ];
  assert.deepEqual(d.planla(havuz, [], [], {}, ayar).map(p => [p.isci, p.kayit.id]), [['Mac-Yerel', 'yerel']]);
  const unityAcik = { ...ayar, yerel_olcum: { ...ayar.yerel_olcum, processes: ['/Applications/Unity/Hub/Editor/6000.3/Unity.app/Contents/MacOS/Unity'] } };
  assert.deepEqual(d.planla(havuz, [], [], {}, unityAcik), []);
});

test('takılma bekçisi: Mac-Yerel işi hiçbir işçiye taşınmaz (buluta gitmez); diğer OpenCode işleri Mac-Yerel\'e taşınmaz', () => {
  const tb = require('./takilma-bekcisi');
  assert.deepEqual(tb.alternatifler({ kime: 'Mac-Yerel' }), []);
  assert.ok(!tb.alternatifler({ kime: 'Mac-OC' }).includes('Mac-Yerel'));
  assert.ok(!tb.alternatifler({ kime: 'Mac-OR' }).includes('Mac-Yerel'));
  assert.equal(vm.bekciKarari({ ...ok, ramGb: 2 }).karar, 'devam');
});

test('havuz: "Mac-Yerel bekliyor" reddi geçici sayılır; iş kuyruğa döner, işçi değişmez, onay beklemez', () => {
  const havuz = require('./havuz');
  assert.equal(havuz.geciciRetMi('Mac-Yerel bekliyor: boş bellek kritik düzeyde'), true);
  assert.equal(havuz.geciciRetMi('derleme hatası'), false);
});

test('dağıtıcı: Mac-Yerel\'e gönderilmiş (henüz başlamamış) iş varken ikinci iş gönderilmez', () => {
  const d = require('./dagitici');
  const kapali = ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OC2', 'Mac-OR'];
  const ayar = { yerel_olcum: { ramGb: 25, pressure: 1, diskGb: 50, processes: [] }, yerel_now: new Date('2026-11-09T02:00:00'), havuz_kapali_isciler: kapali };
  const havuz = [
    { id: 'a', durum: 'gonderildi', kime: 'Mac-Yerel', isci: 'Mac-Yerel', gorevId: 'y-1', oncelik: 2, eklenme: '1' },
    { id: 'b', durum: 'bekliyor', kime: 'Mac-Yerel', kademe: 'ucuz', oncelik: 1, eklenme: '2' },
  ];
  assert.deepEqual(d.planla(havuz, [], [], {}, ayar), []);
});

test('havuz: Mac-Yerel işi süre sınırı gibi işçi kaynaklı retten sonra da başka işçiye taşınmaz (hata kalır)', () => {
  const havuz = require('./havuz');
  const fs = require('fs'), os = require('os'), path = require('path');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yerel-sabit-'));
  const k = havuz.ekle(d, { baslik: 'x', metin: 'y', kime: 'Mac-Yerel', kademe: 'ucuz' });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-1', isci: 'Mac-Yerel' });
  havuz.gorevSonucu(d, 'g-1', 'reddedildi', 'OpenCode görevi 45 dakikalık süre sınırını aştı; durduruldu.');
  const son = havuz.oku(d).find(x => x.id === k.id);
  assert.equal(son.kime, 'Mac-Yerel');
  assert.equal(son.durum, 'hata');
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-2', isci: 'Mac-Yerel' });
  havuz.gorevSonucu(d, 'g-2', 'reddedildi', 'Mac-Yerel bekliyor: boş bellek kritik düzeyde');
  assert.equal(havuz.oku(d).find(x => x.id === k.id).durum, 'bekliyor');
});

test('takılma bekçisi: takılmış Mac-Yerel işi için taşıma hedefi yok', () => {
  const tb = require('./takilma-bekcisi');
  const ctx = { oturumlar: [], kapali: new Set(), gizli: new Set(), kararlar: [], isciSinirlari: {}, ayar: {}, dolu: {}, worktree: new Set() };
  assert.equal(tb.tasimaHedefi({ id: 'a', kime: 'Mac-Yerel', isci: 'Mac-Yerel', kademe: 'ucuz' }, ctx, []), null);
  assert.equal(tb.tasimaHedefi({ id: 'b', kime: null, isci: 'Mac-Yerel', kademe: 'ucuz' }, ctx, []), null);
});

test('kapı varsayılanı 17 GB; kalan eşikler değişmedi', () => {
  assert.equal(vm.varsayilan.yerel_min_ram_gb, 17);
  assert.equal(vm.varsayilan.yerel_acil_ram_gb, 1.5);
  assert.equal(vm.varsayilan.yerel_min_disk_gb, 15);
  assert.equal(vm.baslamaUygunMu({ ...ok, ramGb: 17 }, {}, { now: gece }).uygun, true);
});

test('kapı: eksik model ve yabancı sunucu nedenle reddedilir (saf: ölçüm alanlarına bakar)', () => {
  assert.deepEqual(vm.baslamaUygunMu({ ...ok, yerelEksik: 'model diski takılı değil' }, {}, { now: gece }), { uygun: false, neden: 'model diski takılı değil' });
  assert.equal(vm.baslamaUygunMu({ ...ok, yerelEksik: 'yerel model kurulu değil' }, {}, { now: gece }).neden, 'yerel model kurulu değil');
  assert.deepEqual(vm.baslamaUygunMu({ ...ok, yabanciSunucu: true }, {}, { now: gece }), { uygun: false, neden: 'başka yerel model sunucusu açık' });
  assert.equal(vm.baslamaUygunMu({ ...ok, yerelEksik: null, yabanciSunucu: false }, {}, { now: gece }).uygun, true);
});

test('yerelEksikNedeni: disk takılı değil / dosya eksik / kurulu değil', () => {
  assert.equal(vm.yerelEksikNedeni(SUNUCU, () => true), null);
  assert.equal(vm.yerelEksikNedeni(SUNUCU, y => !y.startsWith('/Volumes/')), 'model diski takılı değil');
  assert.equal(vm.yerelEksikNedeni(SUNUCU, y => y !== '/lamq/lamq-baslat.py'), 'yerel model dosyası eksik');
  assert.equal(vm.yerelEksikNedeni(SUNUCU, y => y !== '/Volumes/Disk/model'), 'yerel model dosyası eksik', 'disk var, klasör yok');
  assert.equal(vm.yerelEksikNedeni(null), 'yerel model kurulu değil');
  assert.equal(vm.yerelEksikNedeni({}), 'yerel model kurulu değil');
});

test('olcumAl: eksik yol ve yabancı sunucu alanları ps çıktısından gelir', () => {
  const run = (komut, args) => {
    if (komut === 'vm_stat') return 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 1000000.\nPages inactive: 0.\nPages speculative: 0.\nPages purgeable: 0.\n';
    if (komut === 'sysctl') return '1\n';
    if (komut === 'df') return 'Filesystem 1K-blocks Used Available\n/dev/x 100 50 52428800\n';
    return args[1] === 'comm=' ? 'launchd\n' : '/py/python /lamq/lamq-baslat.py serve /m --port 8000\n/usr/bin/foo\n';
  };
  const o = vm.olcumAl({ run, platform: 'darwin', sunucu: SUNUCU, varMi: y => !y.startsWith('/Volumes/') });
  assert.equal(o.yabanciSunucu, true);
  assert.equal(o.yerelEksik, 'model diski takılı değil');
  const o2 = vm.olcumAl({ run: (k, a) => (a[1] === 'command=' ? '/py/python /lamq/lamq-baslat.py serve /m --port 8090\n' : run(k, a)), platform: 'darwin', sunucu: SUNUCU, varMi: () => true });
  assert.equal(o2.yabanciSunucu, false, 'kendi portundaki sunucu yabancı değil');
  assert.equal(o2.yerelEksik, null);
});

test('sunucu: spawn tarifteki komut, argüman, ortam ve cwd ile; çıktı log dosyasına; hazır bekleme tariften', async () => {
  const files = new Map(); const acilan = [], kapanan = []; let clock = 0, cagri;
  const fakeFs = { mkdirSync() {}, writeFileSync: (p, v) => files.set(p, v), readFileSync: p => files.get(p), unlinkSync: p => files.delete(p),
    statSync: () => ({ size: 6 * 1024 * 1024 }), openSync: (p, mod) => { acilan.push([p, mod]); return 42; }, closeSync: fd => kapanan.push(fd) };
  const proc = { pid: 5, exitCode: null, kill() { this.exitCode = 0; } };
  const sv = vm.sunucuYasamDongusu({ ...TAMAM, spawn: (k, a, o) => { cagri = { k, a, o }; return proc; }, portKontrol: async () => false, fetch: async () => ({ status: 503 }), fsMod: fakeFs, dizin: '/fake', now: () => clock, sleep: async ms => { clock += ms; } });
  assert.equal((await sv.sunucuBaslat()).neden, 'sunucu zaman aşımı');
  assert.equal(clock >= 300000 && clock < 320000, true, 'hazır bekleme 300 sn');
  assert.equal(cagri.k, '/py/python');
  assert.deepEqual(cagri.a, SUNUCU.arg);
  assert.equal(cagri.o.cwd, '/lamq');
  assert.equal(cagri.o.env.LAMQ_GLOBAL_KV, 'q4');
  assert.equal(cagri.o.env.PATH, process.env.PATH);
  assert.deepEqual(cagri.o.stdio, ['ignore', 42, 42]);
  assert.deepEqual(acilan, [['/fake/yerel-model.log', 'w']], '5 MB üstü baştan');
  assert.deepEqual(kapanan, [42]);
  const kucuk = { ...fakeFs, statSync: () => ({ size: 10 }) };
  acilan.length = 0; clock = 0;
  await vm.sunucuYasamDongusu({ ...TAMAM, spawn: () => proc, portKontrol: async () => false, fetch: async () => ({ status: 200 }), fsMod: kucuk, dizin: '/fake', now: () => clock, sleep: async ms => { clock += ms; } }).sunucuBaslat();
  assert.equal(acilan[0][1], 'a', 'küçük log sona eklenir');
});

test('sunucu: gerekli yol eksikken başlamaz; iki neden metni; sunucu alanı yoksa kurulu değil', async () => {
  let spawned = 0;
  const base = { ...TAMAM, spawn: () => { spawned++; return { pid: 1 }; }, portKontrol: async () => false, dizin: '/fake' };
  assert.equal((await vm.sunucuYasamDongusu({ ...base, varMi: y => !y.startsWith('/Volumes/') }).sunucuBaslat()).neden, 'model diski takılı değil');
  assert.equal((await vm.sunucuYasamDongusu({ ...base, varMi: y => y !== '/lamq/lamq-baslat.py' }).sunucuBaslat()).neden, 'yerel model dosyası eksik');
  assert.equal((await vm.sunucuYasamDongusu({ ...base, sunucu: null }).sunucuBaslat()).neden, 'yerel model kurulu değil');
  assert.equal(spawned, 0);
});

test('sunucu: yabancı sunucu varken başlamaz ve onu öldürmez', async () => {
  let spawned = 0; const oldurulen = [];
  const yabanci = '/py/python /lamq/lamq-baslat.py serve /m --port 8000';
  const orijinal = process.kill; process.kill = (...a) => { oldurulen.push(a); };
  try {
    const sv = vm.sunucuYasamDongusu({ ...TAMAM, psListe: () => [yabanci], spawn: () => { spawned++; return { pid: 1 }; }, portKontrol: async () => false, dizin: '/fake', yetimTemizle: true,
      fsMod: { readFileSync() { throw new Error('yok'); } } });
    assert.deepEqual(await sv.sunucuBaslat(), { basladi: false, neden: 'başka yerel model sunucusu açık' });
  } finally { process.kill = orijinal; }
  assert.equal(spawned, 0);
  assert.deepEqual(oldurulen, []);
});

test('yetim temizliği yalnız betik adı ve kendi portu birlikte geçen süreci yakalar', () => {
  assert.equal(vm.kendiSunucuSatiri('/py/python /lamq/lamq-baslat.py serve /m --port 8090 --x', SUNUCU), true);
  assert.equal(vm.kendiSunucuSatiri('/py/python /lamq/lamq-baslat.py serve /m --port 8000', SUNUCU), false);
  assert.equal(vm.kendiSunucuSatiri('/py/python /lamq/lamq-baslat.py serve /m --port 80900', SUNUCU), false);
  assert.equal(vm.kendiSunucuSatiri('python -m mlx_lm.server --port 8090', SUNUCU), false);
  assert.equal(vm.kendiSunucuSatiri('python baska.py --port 8090', SUNUCU), false);
});

test('sunucu: pid dosyasındaki yetim kendi sunucusu değilse öldürülmez', async () => {
  const files = new Map([['/fake/yerel-model.pid', '99999999']]);
  let spawned = 0;
  const sv = vm.sunucuYasamDongusu({ ...TAMAM, spawn: () => { spawned++; return { pid: 1, exitCode: null, kill() {} }; }, portKontrol: async () => false, fetch: async () => ({ status: 200 }), dizin: '/fake', yetimTemizle: true,
    fsMod: { mkdirSync() {}, writeFileSync: (p, v) => files.set(p, v), readFileSync: p => files.get(p), unlinkSync: p => files.delete(p) }, sleep: async () => {} });
  const orijinal = process.kill; const oldurulen = []; process.kill = (...a) => oldurulen.push(a);
  try { await sv.sunucuBaslat(); } finally { process.kill = orijinal; }
  assert.deepEqual(oldurulen, []);
  assert.equal(spawned, 1);
});
