'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const h = require('./havuz-kolay');

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function repo() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-kolay-'));
  const depo = path.join(home, 'proje'); fs.mkdirSync(depo);
  git(['init', '-b', 'main'], depo); git(['config', 'user.name', 'Test'], depo); git(['config', 'user.email', 'test@example.invalid'], depo);
  fs.writeFileSync(path.join(depo, 'a.txt'), 'base\n'); git(['add', '.'], depo); git(['commit', '-m', 'base'], depo);
  return { home, depo };
}

test('dal yoksa istenen dizinde worktree ve yeni dal açar', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-1', home });
  assert.equal(wt, path.join(home, 'proje-wt', 'is-1'));
  assert.equal(git(['branch', '--show-current'], wt).trim(), 'is-1');
});

test('görev başlığı tekrar eklenmez ve kural metni eklenir', () => {
  const dir = '/tmp/proje-wt/is-1';
  const once = h.gorevMetni('iş metni', dir, 'is-1', 'kural');
  assert.match(once, /^ÇALIŞMA KLASÖRÜ \(HAZIR\):/);
  assert.match(once, /kural/);
  assert.equal(h.gorevMetni(once, dir, 'is-1', 'başka kural'), once);
});

test('çevrilmiş (İngilizce) başlık da tanınır, başlık iki kez eklenmez', () => {
  const dir = '/tmp/proje-wt/is-1';
  const t = (k, p) => ({
    'makine.havuz.gorev_baslik': `WORKING FOLDER (READY): ${p.yol} (branch ${p.dal}). Do all work here and commit here.`,
    'makine.havuz.gorev_baslik_mevcut': `WORKING FOLDER (READY): ${p.yol} (existing branch ${p.dal}). Do all work here and commit here.`,
  }[k]);
  const once = h.gorevMetni('iş metni', dir, 'is-1', 'kural', { t });
  assert.match(once, /^WORKING FOLDER \(READY\):/);
  assert.equal(h.gorevMetni(once, dir, 'is-1', 'başka kural', { t }), once);
  const mevcut = h.gorevMetni(once, dir, 'is-1', 'kural', { mevcut: true, t });
  assert.equal((mevcut.match(/WORKING FOLDER \(READY\):/g) || []).length, 1);
  assert.equal((mevcut.match(/kural/g) || []).length, 1);
  assert.match(mevcut, /existing branch is-1/);
  assert.match(mevcut, /iş metni/);
});

test('gerçek sözlüklerdeki her dildeki başlık tanınır, başlık iki kez eklenmez', () => {
  const { mt } = require('./dil');
  const dir = '/tmp/proje-wt/is-1';
  for (const dil of ['tr', 'en']) {
    const t = (k, p) => mt({ dil }, k, p);
    const once = h.gorevMetni('iş metni', dir, 'is-1', 'kural', { t });
    assert.equal(h.gorevMetni(once, dir, 'is-1', 'başka kural', { t }), once, `${dil}: başlık ikinci kez eklendi`);
    const mevcut = h.gorevMetni(once, dir, 'is-1', 'kural', { mevcut: true, t });
    assert.equal((mevcut.match(/WORKING FOLDER|ÇALIŞMA KLASÖRÜ/g) || []).length, 1, `${dil}: başlık iki kez var`);
  }
});

test('başka bir sözlük dosyasındaki başlık da tanınır', () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'dil-'));
  fs.writeFileSync(path.join(dizin, 'zz.js'),
    'export default {\n  "makine.havuz.gorev_baslik": "WORKING FOLDER (READY): {yol} (branch {dal}).",\n  "makine.havuz.gorev_baslik_mevcut": "WORKING FOLDER (READY): {yol} (existing branch {dal}).",\n};\n');
  const t = (k, p) => ({ 'makine.havuz.gorev_baslik': `WORKING FOLDER (READY): ${p.yol} (branch ${p.dal}).`, 'makine.havuz.gorev_baslik_mevcut': `WORKING FOLDER (READY): ${p.yol} (existing branch ${p.dal}).` }[k]);
  const once = h.gorevMetni('iş metni', '/tmp/proje-wt/is-1', 'is-1', 'kural', { t, dilDizini: dizin });
  assert.match(once, /^WORKING FOLDER \(READY\):/);
  assert.equal(h.gorevMetni(once, '/tmp/proje-wt/is-1', 'is-1', 'başka kural', { t, dilDizini: dizin }), once);
  assert.equal(h.gorevBasligiMi('WORKING FOLDER (READY): ~/x', dizin), true);
});

test('aynı dalın worktree klasörü varsa yeniden oluşturmaz ve mevcut dal der', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-mevcut', home });
  assert.equal(h.mevcutDalWorktree({ depo, dal: 'is-mevcut', home }), true);
  assert.equal(h.hazirlaDal({ depo, dal: 'is-mevcut', home }), wt);
  const metin = h.gorevMetni('iş metni', wt, 'is-mevcut', 'kural', { mevcut: true });
  assert.match(metin, /^ÇALIŞMA KLASÖRÜ \(HAZIR\): .* \(mevcut dal is-mevcut\)/);
  assert.match(metin, /kural/);
});

test('mevcut worktree kirliyse (opencode.json dışında) yeniden kullanılmaz', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-kirli-var', home });
  fs.writeFileSync(path.join(wt, 'a.txt'), 'dirty\n');
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-kirli-var', home }), /kirli.*a\.txt/s);
});

test('yalnız opencode.json değişikliği yeniden kullanıma engel değil', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-opencode', home });
  fs.writeFileSync(path.join(wt, 'opencode.json'), '{}\n');
  assert.equal(h.hazirlaDal({ depo, dal: 'is-opencode', home }), wt);
});

test('havuzda bekleyen/gönderildi görevi olan dal yeniden kullanılmaz', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-mesgul', home });
  const kayitlar = [{ id: 'abcdef123456', durum: 'bekliyor', proje: wt, baslik: 'iş' }];
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-mesgul', home, kayitlar }), /görev.*abcdef12/s);
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-mesgul', home, kayitlar: [{ ...kayitlar[0], durum: 'gonderildi' }] }), /görev/);
  assert.equal(h.hazirlaDal({ depo, dal: 'is-mesgul', home, kayitlar: [{ ...kayitlar[0], durum: 'bitti' }] }), wt);
});

test('havuzdaki görev dal adıyla eşleşirse de yeniden kullanılmaz', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-dal', home });
  const kayitlar = [{ id: '12ab34cd56', durum: 'bekliyor', dal: 'is-dal', baslik: 'iş' }];
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-dal', home, kayitlar }), /görev.*12ab34cd/s);
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-dal', home, kayitlar: [{ ...kayitlar[0], durum: 'gonderildi' }] }), /görev/);
  assert.equal(h.hazirlaDal({ depo, dal: 'is-dal', home, kayitlar: [{ ...kayitlar[0], durum: 'bitti' }] }), wt);
  assert.equal(h.hazirlaDal({ depo, dal: 'is-dal', home, kayitlar: [{ ...kayitlar[0], dal: 'baska-dal' }] }), wt);
});

test('klasör başka dalın worktree ise hata verir', () => {
  const { home, depo } = repo();
  const dizin = path.join(home, 'proje-wt', 'istenen');
  fs.mkdirSync(path.dirname(dizin), { recursive: true });
  git(['worktree', 'add', dizin, '-b', 'baska'], depo);
  assert.equal(h.mevcutDalWorktree({ depo, dal: 'istenen', home }), false);
  assert.throws(() => h.hazirlaDal({ depo, dal: 'istenen', home }), /zaten var/);
});

test('klasör başka deponun worktree ise hata verir', () => {
  const { home, depo } = repo();
  const diger = path.join(home, 'diger'); fs.mkdirSync(diger);
  git(['init', '-b', 'main'], diger); git(['config', 'user.name', 'Test'], diger); git(['config', 'user.email', 'test@example.invalid'], diger);
  fs.writeFileSync(path.join(diger, 'a.txt'), 'base\n'); git(['add', '.'], diger); git(['commit', '-m', 'base'], diger);
  const dizin = path.join(home, 'proje-wt', 'is-1');
  fs.mkdirSync(path.dirname(dizin), { recursive: true });
  git(['worktree', 'add', dizin, '-b', 'is-1'], diger);
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-1', home }), /zaten var/);
});

test('klasör worktree değilse hata verir', () => {
  const { home, depo } = repo();
  const dizin = path.join(home, 'proje-wt', 'is-duz');
  fs.mkdirSync(dizin, { recursive: true });
  assert.throws(() => h.hazirlaDal({ depo, dal: 'is-duz', home }), /zaten var/);
});

test('geçersiz kademe hata verir', () => {
  assert.throws(() => h.kademeDogrula('yuksek'), /--kademe/);
  assert.equal(h.kademeDogrula('guclu'), 'guclu');
});

test('Mac-OC için izinli olmayan varsayılan kademe öneri verir', () => {
  assert.match(h.macOcUyarisi('Mac-OC', undefined), /Öneri: --kademe ucuz/);
  assert.equal(h.macOcUyarisi('Mac-OC', 'ucuz'), '');
});

test('birleştirme kuru modu değişiklik yapmaz', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-kuru', home });
  fs.writeFileSync(path.join(wt, 'b.txt'), 'new'); git(['add', '.'], wt); git(['commit', '-m', 'dal'], wt);
  const before = git(['rev-parse', 'HEAD'], depo);
  const r = h.birlestir({ dal: 'is-kuru', depo, kuru: true, home });
  assert.equal(r.kuru, true);
  assert.equal(git(['rev-parse', 'HEAD'], depo), before);
});

test('kirli dalda birleştirmeyi durdurup değişen dosyayı listeler', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-kirli', home });
  fs.writeFileSync(path.join(wt, 'a.txt'), 'dirty\n');
  assert.throws(() => h.birlestir({ dal: 'is-kirli', depo, home }), /a\.txt/);
});

test('çakışan dallarda git çakışan dosyayı bildirir', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-cakisma', home });
  fs.writeFileSync(path.join(wt, 'a.txt'), 'dal\n'); git(['commit', '-am', 'dal'], wt);
  fs.writeFileSync(path.join(depo, 'a.txt'), 'hedef\n'); git(['commit', '-am', 'hedef'], depo);
  assert.throws(() => h.birlestir({ dal: 'is-cakisma', depo, home }), /a\.txt/);
  // Canlı depo yarım birleşmede kalmaz: çakışma işareti yok, çalışma alanı temiz.
  assert.equal(fs.readFileSync(path.join(depo, 'a.txt'), 'utf8'), 'hedef\n');
  assert.equal(git(['status', '--porcelain'], depo).trim(), '');
});

test('birleştirme uzun çıktıyı günlük dosyasına yazar, sonuçta yolu verir', () => {
  const { home, depo } = repo();
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-log-')), 'birlestir.log');
  const wt = h.hazirlaDal({ depo, dal: 'is-log', home });
  fs.writeFileSync(path.join(wt, 'b.txt'), 'new'); git(['add', '.'], wt); git(['commit', '-m', 'dal'], wt);
  const r = h.birlestir({ dal: 'is-log', depo, home, logDosyasi: log });
  assert.equal(r.log, log);
  const metin = fs.readFileSync(log, 'utf8');
  assert.match(metin, /\$ git merge --no-edit is-log/);
  assert.match(metin, /\$ git rev-parse HEAD/);
});

const DEVIR_ORNEK = `# Devir

Son güncelleme: 1 Eki 2026, main/havuz-duzelt = abcdef0.

## Süren iş

- eski iş.
- 22 Eki birleşenler: agc-duzelt (AGC kimliği).

## Açık işler

- kullanıcıda.
`;

test('devirMetni son güncelleme satırını ve aynı günün birleşenler satırını günceller', () => {
  const simdi = new Date(2026, 9, 22, 12).getTime();
  const bir = h.devirMetni(DEVIR_ORNEK, { dal: 'yeni-dal', baslik: 'Yeni iş', hash: '1234567890', simdi });
  assert.match(bir, /^Son güncelleme: 22 Eki 2026, main\/havuz-duzelt = 1234567\.$/m);
  assert.match(bir, /^- 22 Eki birleşenler: agc-duzelt \(AGC kimliği\), yeni-dal \(Yeni iş\)\.$/m);
  const iki = h.devirMetni(bir, { dal: 'ikinci', hash: 'fedcba9876', simdi });
  assert.equal((iki.match(/^- 22 Eki birleşenler:/gm) || []).length, 1, 'aynı gün için tek satır');
  assert.match(iki, /^- 22 Eki birleşenler: agc-duzelt \(AGC kimliği\), yeni-dal \(Yeni iş\), ikinci\.$/m);
  assert.match(iki, /main\/havuz-duzelt = fedcba9\./);
});

test('DEVIR.md yoksa birleştirme sessizce sürer', () => {
  const { home, depo } = repo();
  const wt = h.hazirlaDal({ depo, dal: 'is-devir-yok', home });
  fs.writeFileSync(path.join(wt, 'b.txt'), 'new'); git(['add', '.'], wt); git(['commit', '-m', 'dal'], wt);
  const r = h.birlestir({ dal: 'is-devir-yok', depo, home });
  assert.equal(r.devir.atlandi, true);
  assert.ok(fs.existsSync(path.join(depo, 'b.txt')));
});

test('birleştirmeden sonra DEVIR.md ayrı küçük commit olarak güncellenir', () => {
  const { home, depo } = repo();
  fs.writeFileSync(path.join(depo, 'DEVIR.md'), DEVIR_ORNEK); git(['add', 'DEVIR.md'], depo); git(['commit', '-m', 'devir'], depo);
  const wt = h.hazirlaDal({ depo, dal: 'is-devir', home });
  fs.writeFileSync(path.join(wt, 'b.txt'), 'new'); git(['add', '.'], wt); git(['commit', '-m', 'dal'], wt);
  const simdi = new Date(2026, 9, 22, 12).getTime();
  const r = h.birlestir({ dal: 'is-devir', depo, home, baslik: 'DEVIR işi', simdi });
  const metin = fs.readFileSync(path.join(depo, 'DEVIR.md'), 'utf8');
  assert.match(metin, new RegExp(`^Son güncelleme: 22 Eki 2026, main/havuz-duzelt = ${r.commit.slice(0, 7)}\\.$`, 'm'));
  assert.match(metin, /^- 22 Eki birleşenler: agc-duzelt \(AGC kimliği\), is-devir \(DEVIR işi\)\.$/m);
  assert.equal(git(['log', '-1', '--format=%s'], depo).trim(), 'DEVIR: is-devir birleşti');
  assert.match(git(['log', '-2', '--format=%s'], depo), /dal/);
  assert.equal(git(['status', '--porcelain'], depo).trim(), '');
});

test('DEVIR commit hatası birleştirmeyi bozmaz, dosyayı eski hâline döndürür', () => {
  const { home, depo } = repo();
  fs.writeFileSync(path.join(depo, 'DEVIR.md'), DEVIR_ORNEK); git(['add', 'DEVIR.md'], depo); git(['commit', '-m', 'devir'], depo);
  const wt = h.hazirlaDal({ depo, dal: 'is-devir-hata', home });
  fs.writeFileSync(path.join(wt, 'b.txt'), 'new'); git(['add', '.'], wt); git(['commit', '-m', 'dal'], wt);
  const runner = (args, cwd) => {
    if (args[0] === 'commit' && args.join(' ').includes('DEVIR:')) throw new Error('commit patladı');
    return git(args, cwd);
  };
  const r = h.birlestir({ dal: 'is-devir-hata', depo, home, baslik: 'hata işi', runner });
  assert.ok(fs.existsSync(path.join(depo, 'b.txt')), 'birleştirme tamamlandı');
  assert.ok(r.devir.hata, 'uyarı döndü');
  assert.equal(fs.readFileSync(path.join(depo, 'DEVIR.md'), 'utf8'), DEVIR_ORNEK);
  assert.equal(git(['status', '--porcelain'], depo).trim(), '');
});

test('dogrula tam test çıktısını günlüğe yazar, ekrana yalnız özet ve hata satırlarını basar', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), ''));
  const depo = path.join(kok, 'cihaz-koprusu'); fs.mkdirSync(depo);
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-log-')), 'testler.log');
  const ekran = [];
  const runner = () => '';
  const run = (komut) => komut.includes('dil') ? 'ℹ pass 9\nℹ fail 1\nAssertionError: dil anahtarı eksik' : 'ℹ pass 3\nℹ fail 0';
  const r = h.dogrula({ depo, runner, run, yaz: s => ekran.push(s), logDosyasi: log });
  assert.equal(r.saglam, false);
  assert.equal(r.log, log);
  const metin = fs.readFileSync(log, 'utf8');
  assert.match(metin, /## dil/);
  assert.match(metin, /AssertionError: dil anahtarı eksik/);
  assert.ok(ekran.some(s => /^dil: pass 9 fail 1$/.test(s)));
  assert.ok(ekran.some(s => /AssertionError: dil anahtarı eksik/.test(s)));
  assert.ok(ekran.some(s => /^Tam günlük: /.test(s)));
});

test('sonucOku: spec/TAP, duman, unittest tanınır; okunamayan çıktı başarısız sayılır', () => {
  const { sonucOku } = require('./havuz-kolay');
  assert.deepEqual(sonucOku('yerel', 'ℹ pass 375\nℹ fail 0', false), { pass: 375, fail: 0 });
  assert.deepEqual(sonucOku('yerel', '# pass 3\n# fail 1', true), { pass: 3, fail: 1 });
  assert.equal(sonucOku('yerel', '', false).fail, 1);
  assert.deepEqual(sonucOku('duman', 'DUMAN TESTI GECTI (3/3)', false), { pass: 3, fail: 0 });
  assert.ok(sonucOku('duman', 'DUMAN TESTI KALDI (2/3)', true).fail > 0);
  assert.deepEqual(sonucOku('havuz-test', 'Ran 34 tests in 8s\n\nOK', false), { pass: 34, fail: 0 });
  assert.ok(sonucOku('havuz-test', 'Ran 34 tests\nFAILED (failures=2)', true).fail > 0);
});

test('gitYazar: git yapılandırması varsa bayrak eklenmez, yoksa BRIDG3_GIT_YAZAR ya da nötr kimlik', () => {
  const var_ = (a) => ({ 'user.name': 'Ad', 'user.email': 'ad@example.invalid' }[a[1]]);
  assert.deepStrictEqual(h.gitYazar(var_, '/x', {}), []);
  const yok = () => { throw new Error('yok'); };
  assert.deepStrictEqual(h.gitYazar(yok, '/x', {}), ['-c', 'user.name=Bridg3', '-c', 'user.email=bridg3@localhost']);
  assert.deepStrictEqual(h.gitYazar(yok, '/x', { BRIDG3_GIT_YAZAR: 'Ali Veli <ali@example.invalid>' }), ['-c', 'user.name=Ali Veli', '-c', 'user.email=ali@example.invalid']);
});
