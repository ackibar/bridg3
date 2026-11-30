'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Windows yuvaları: Win-OC (Mac-OC kartının ikinci yuvası; hesabı eski Mac-OC2 hesabı) ve Win-GM (Mac-GM hesabının Windows yuvası).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dagitici = require('./dagitici');
const { tur } = require('./havuz-tur');
const havuz = require('./havuz');
const oc = require('./opencode-arka');
const kredi = require('./opencode-kredi');
const gm = require('./gm-baslat');

const SIMDI = 1_800_000_000_000;
const acik = (ad, platform = /^Win/.test(ad) ? 'win32' : 'darwin') => ({ ad, son: SIMDI - 1000, yetenek: JSON.stringify({ platform }) });
const kapali = ad => ({ ...acik(ad), son: SIMDI - 60 * 60 * 1000 });

test('isciAdi: Win-OC tek OpenCode kartına (Mac-OC) bağlanır; havuz_isci Mac-OC2 yalnız hesabı belirler, Mac-OC2 ayrı kalır', () => {
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Win-OC' }), 'Mac-OC');
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Win-OC', havuz_isci: 'Mac-OC2' }), 'Mac-OC');
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Baska-OC', havuz_isci: 'Mac-OC2' }), 'Mac-OC2');
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Mac-OC2' }), 'Mac-OC2');
  assert.equal(dagitici.isciAdi({ tur: 'opencode', cihaz: 'Mac-OC' }), 'Mac-OC');
  assert.equal(dagitici.isciAdi({ tur: 'gemini', cihaz: 'Win-GM' }), 'Mac-GM');
  assert.deepEqual(dagitici.HESAP_YUVALARI['Mac-OC'], ['Mac-OC', 'Win-OC']);
  assert.deepEqual(dagitici.HESAP_YUVALARI['Mac-OC2'], ['Mac-OC2']);
  assert.equal(dagitici.yuvaninHesabi('Win-OC'), 'Mac-OC');
  // Hesap/model zinciri yuva başına ayrı: Win-OC hâlâ eski OpenCode 2 hesabıdır.
  assert.equal(oc.ikinciHesapMi({ cihaz: 'Win-OC' }), true);
  assert.equal(oc.ikinciHesapMi({ cihaz: 'Mac-OC' }), false);
});

test('yuvaSec: çevrimiçi yuva, klasör sistemi ve belirli yuva', () => {
  const ikisi = [acik('Mac-GM'), acik('Win-GM')];
  assert.equal(dagitici.yuvaSec('Mac-GM', {}, ikisi, SIMDI), 'Mac-GM');
  assert.equal(dagitici.yuvaSec('Mac-GM', {}, [kapali('Mac-GM'), acik('Win-GM')], SIMDI), 'Win-GM');
  assert.equal(dagitici.yuvaSec('Mac-GM', { proje: 'C:\\Users\\kullanici\\proje' }, ikisi, SIMDI), 'Win-GM');
  assert.equal(dagitici.yuvaSec('Mac-GM', { proje: '/Users/kullanici/proje' }, [kapali('Mac-GM'), acik('Win-GM')], SIMDI), 'Mac-GM');
  assert.equal(dagitici.yuvaSec('Mac-GM', { proje: 'C:\\x' }, [acik('Mac-GM')], SIMDI), null);
  assert.equal(dagitici.yuvaSec('Mac-GM', { kime: 'Win-GM' }, ikisi, SIMDI), 'Win-GM');
  // Mac-OC çevrimiçiyse asıl yuva; yalnız Win-OC çevrimiçiyse o.
  assert.equal(dagitici.yuvaSec('Mac-OC', {}, [acik('Mac-OC'), acik('Win-OC')], SIMDI), 'Mac-OC');
  assert.equal(dagitici.yuvaSec('Mac-OC', {}, [kapali('Mac-OC'), acik('Win-OC')], SIMDI), 'Win-OC');
  // Mac-OC havuzda kapalıyken Win-OC kapalı sayılmaz ve iş alır.
  assert.equal(dagitici.yuvaSec('Mac-OC', {}, [acik('Mac-OC'), acik('Win-OC')], SIMDI, ['Mac-OC']), 'Win-OC');
  assert.equal(dagitici.yuvaSec('Mac-OC', {}, [acik('Mac-OC'), acik('Win-OC')], SIMDI, ['Mac-OC', 'Win-OC']), null);
  // Liste yoksa ya da hesabın tek yuvası varsa ad aynen.
  assert.equal(dagitici.yuvaSec('Mac-GM', {}, null, SIMDI), 'Mac-GM');
  assert.equal(dagitici.yuvaSec('Mac-CX', { proje: 'C:\\x' }, ikisi, SIMDI), 'Mac-CX');
});

test('uzakKararlar: yalnız asıl yuvası olmayan ve uzak yuvası çevrimiçi hesaba karar eklenir', () => {
  assert.deepEqual(dagitici.uzakKararlar([], [acik('Mac-OC'), acik('Win-OC')], SIMDI), []);
  const k = dagitici.uzakKararlar([], [kapali('Mac-OC'), acik('Win-OC')], SIMDI);
  assert.deepEqual(k.map(x => [x.hesap, x.vites, x.eszamanli]), [['Mac-OC', 'normal', 2]]);
  assert.deepEqual(dagitici.uzakKararlar([], [kapali('Win-OC')], SIMDI), []);
  // Mac-GM Mac'te çevrimiçi: ölçüm onundur, karar uydurulmaz.
  assert.deepEqual(dagitici.uzakKararlar([], [acik('Mac-GM'), acik('Win-GM')], SIMDI), []);
  const olcum = [{ hesap: 'Mac-OC', vites: 'dur', eszamanli: 0 }];
  assert.deepEqual(dagitici.uzakKararlar(olcum, [acik('Win-OC')], SIMDI), olcum);
});

test('hesapKapaliMi: Mac-OC kapalıyken Win-OC açık sayılır; hesap yalnız iki yuva da kapalıysa kapalı', () => {
  assert.equal(dagitici.hesapKapaliMi('Mac-OC', new Set(['Mac-OC'])), false);
  assert.equal(dagitici.hesapKapaliMi('Mac-OC', new Set(['Mac-OC', 'Win-OC'])), true);
  assert.equal(dagitici.hesapKapaliMi('Mac-OC', new Set()), false);
  assert.equal(dagitici.hesapKapaliMi('Mac-GM', new Set(['Mac-GM'])), true);
  const rec = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'ucuz', ...ek });
  const kar = [{ hesap: 'Mac-OC', vites: 'normal', eszamanli: 2 }];
  assert.deepEqual(dagitici.planla([rec('u')], kar, [], {}, { havuz_kapali_isciler: ['Mac-OC'] }).map(x => x.isci), ['Mac-OC']);
  assert.deepEqual(dagitici.planla([rec('u')], kar, [], {}, { havuz_kapali_isciler: ['Mac-OC', 'Win-OC'] }), []);
});

test('planla: Win-OC yuvası Mac-OC hesabının kurallarıyla (yalnız ucuz kademe), kime Win-GM Mac-GM kotasıyla', () => {
  const rec = (id, ek = {}) => ({ id, baslik: id, metin: id, oncelik: 1, eklenme: '2026-01-01', durum: 'bekliyor', kademe: 'ucuz', ...ek });
  const kararlar = dagitici.uzakKararlar([], [acik('Win-OC')], SIMDI);
  const p = dagitici.planla([rec('n', { kademe: 'normal' }), rec('u1'), rec('u2'), rec('u3')], kararlar, []);
  assert.deepEqual(p.map(x => [x.isci, x.kayit.id]), [['Mac-OC', 'u1'], ['Mac-OC', 'u2']]);
  const ag = [{ hesap: 'Mac-GM', kapsam: 'Gemini Models', vites: 'normal', eszamanli: 2 }];
  const p2 = dagitici.planla([rec('w', { kime: 'Win-GM', kademe: 'normal' })], ag, [{ isci: 'Mac-GM', durum: 'suruyor' }], { 'Mac-GM': 2 });
  assert.deepEqual(p2.map(x => x.isci), ['Mac-GM']);
  // Mac-GM ve Win-GM eşzamanlılığı tek hesapta toplanır.
  const p3 = dagitici.planla([rec('w', { kime: 'Win-GM', kademe: 'normal' })], ag,
    [{ isci: 'Mac-GM', durum: 'suruyor' }, { isci: 'Mac-GM', durum: 'basladi' }], { 'Mac-GM': 2 });
  assert.deepEqual(p3, []);
});

test('havuz turu: hesap planlanır, görev çevrimiçi Windows yuvasına gider; uygun yuva yoksa kayıt bekler', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'win-isci-tur-'));
  const k1 = havuz.ekle(d, { baslik: 'a', metin: 'b', kime: 'Mac-GM', proje: 'C:\\Users\\kullanici\\proje' });
  const kararlar = [{ hesap: 'Mac-GM', kapsam: 'Gemini Models', vites: 'normal', eszamanli: 2 }];
  const giden = [];
  const ortak = { ayar: { havuz_otomatik: true }, dizin: d, kararlar, isciSinirlari: { 'Mac-GM': 2 },
    gonder: async g => { giden.push(g); return { id: 'g' + giden.length }; } };
  // Windows klasörlü iş: Win-GM çevrimdışı olsa da listede, görev sunucuda onu bekler (Mac-GM'ye gitmez).
  await tur({ ...ortak, durum: async () => ({ cihazlar: [acik('Mac-GM'), { ...acik('Win-GM'), son: 0 }] }) });
  assert.equal(giden.length, 1);
  assert.equal(giden[0].kime, 'Win-GM');
  const k = havuz.listele(d).find(x => x.id === k1.id);
  assert.equal(k.isci, 'Mac-GM'); assert.equal(k.yuva, 'Win-GM'); assert.equal(k.durum, 'gonderildi');

  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'win-isci-tur-'));
  havuz.ekle(d2, { baslik: 'a', metin: 'b', kime: 'Mac-GM', proje: 'C:\\x' });
  // Win-GM hiç kayıtlı değil: gönderilmez, deneme artmaz.
  let n = 0;
  await tur({ ...ortak, dizin: d2, gonder: async () => { n++; return { id: 'x' }; }, durum: async () => ({ cihazlar: [acik('Mac-GM')] }) });
  assert.equal(n, 0);
  const k2 = havuz.listele(d2)[0];
  assert.equal(k2.durum, 'bekliyor'); assert.equal(k2.deneme, undefined);
});

test('opencode Windows komutu: npm paketindeki exe, yoksa opencode.cmd; .cmd node ile çalışır', () => {
  const ev = 'C:\\Users\\kullanici', APPDATA = 'C:\\Users\\kullanici\\AppData\\Roaming';
  const exe = path.win32.join(APPDATA, 'npm', 'node_modules', 'opencode-ai', 'node_modules', 'opencode-windows-x64', 'bin', 'opencode.exe');
  const cmd = path.win32.join(APPDATA, 'npm', 'opencode.cmd');
  const sahte = l => ({ existsSync: y => l.includes(y) });
  const sec = { platform: 'win32', ortam: { APPDATA }, ev };
  assert.equal(oc.komutYolu({}, sahte([exe, cmd]), sec), exe);
  assert.equal(oc.komutYolu({}, sahte([cmd]), sec), cmd);
  assert.equal(oc.komutYolu({}, sahte([]), sec), 'opencode');
  assert.equal(oc.komutYolu({ opencode_yol: 'D:\\oc.exe' }, sahte([]), sec), 'D:\\oc.exe');
  const js = path.win32.join(APPDATA, 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode');
  assert.deepEqual(oc.calistirmaKomutu(cmd, 'win32', 'C:\\node.exe', y => y === js), { komut: 'C:\\node.exe', on: [js] });
  assert.deepEqual(oc.calistirmaKomutu(exe, 'win32', 'C:\\node.exe', () => true), { komut: exe, on: [] });
  assert.deepEqual(oc.calistirmaKomutu('/usr/local/bin/opencode', 'darwin'), { komut: '/usr/local/bin/opencode', on: [] });
});

test('Win-OC: Mac-OC2 model zinciri, varsayılan veri dizini ve auth yolu', () => {
  assert.deepEqual(oc.modelZinciri({ cihaz: 'Win-OC' }), oc.modelZinciri({ cihaz: 'Mac-OC2' }));
  assert.equal(oc.veriDizini({ cihaz: 'Win-OC', havuz_isci: 'Mac-OC2' }, '/ev'), null);
  assert.equal(oc.veriDizini({ cihaz: 'Mac-OC2' }, '/ev'), path.resolve('/ev/.opencode-2/data'));
  assert.equal(kredi.authYollari({ isci: 'Mac-OC2', ayar: { cihaz: 'Win-OC', havuz_isci: 'Mac-OC2' }, ev: '/ev' })[0],
    path.join('/ev', '.local', 'share', 'opencode', 'opencode', 'auth.json'));
  assert.equal(kredi.authYollari({ isci: 'Mac-OC2', ayar: {}, ev: '/ev' })[0], path.join(path.resolve('/ev/.opencode-2/data'), 'opencode', 'auth.json'));
});

test('kredi: Windows yuvası Win-OC .cihaz-koprusu-oc altında Mac-OC2 adıyla okunur', async () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'win-isci-kredi-'));
  fs.mkdirSync(path.join(ev, '.cihaz-koprusu-oc'));
  fs.writeFileSync(path.join(ev, '.cihaz-koprusu-oc', 'ayar.json'), JSON.stringify({ cihaz: 'Win-OC', tur: 'opencode', havuz_isci: 'Mac-OC2' }));
  const auth = path.join(ev, '.local', 'share', 'opencode', 'opencode', 'auth.json');
  fs.mkdirSync(path.dirname(auth), { recursive: true });
  fs.writeFileSync(auth, JSON.stringify({ openrouter: { key: 'sahte-anahtar' } }));
  kredi.onbellekTemizle();
  const r = await kredi.hepsiniOku({ ev, fetchFn: async () => ({ ok: true, json: async () => ({ data: { total_credits: 10, total_usage: 4 } }) }) });
  assert.deepEqual(Object.keys(r), ['Mac-OC2']);
  assert.equal(r['Mac-OC2'].durum, 'tamam'); assert.equal(r['Mac-OC2'].kalan, 6);
});

test('Gemini CLI Windows: gemini.cmd yanındaki paket betiği node ile; yoksa cmd.exe tırnaklı çalışır', () => {
  const cmd = 'C:\\Users\\a b\\AppData\\Roaming\\npm\\gemini.cmd';
  const js = 'C:\\Users\\a b\\AppData\\Roaming\\npm\\node_modules\\@google\\gemini-cli\\dist\\index.js';
  assert.deepEqual(gm.komutHazirla(cmd, ['-p', ''], { platform: 'win32', node: 'C:\\node.exe', varMi: y => y === js }).arglar, [js, '-p', '']);
  const c = gm.komutHazirla(cmd, ['--output-format', 'json'], { platform: 'win32', varMi: () => false, comspec: 'cmd.exe' });
  assert.deepEqual(c.arglar.slice(0, 3), ['/d', '/s', '/c']);
  assert.equal(c.secenek.windowsVerbatimArguments, true);
  assert.deepEqual(gm.komutHazirla('C:\\x\\gemini.exe', ['-p'], { platform: 'win32' }), { komut: 'C:\\x\\gemini.exe', arglar: ['-p'], secenek: {} });
});
