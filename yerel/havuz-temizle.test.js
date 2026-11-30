'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const h = require('./havuz-temizle');

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const varMi = (args, cwd) => { try { git(args, cwd); return true; } catch { return false; } };

function repo(ad = 'proje') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-temizle-'));
  const depo = path.join(home, ad); fs.mkdirSync(depo);
  git(['init', '-b', 'main'], depo); git(['config', 'user.name', 'Test'], depo); git(['config', 'user.email', 'test@example.invalid'], depo);
  fs.writeFileSync(path.join(depo, 'a.txt'), 'base\n'); git(['add', '.'], depo); git(['commit', '-m', 'base'], depo);
  return { home, depo };
}

function worktree(depo, home, dal) {
  const yol = path.join(home, 'proje-wt', dal);
  git(['worktree', 'add', yol, '-b', dal], depo);
  return yol;
}

function birlestir(depo, dal) { git(['merge', '--no-edit', dal], depo); }

test('birleşmiş ve temiz worktree kaldırılır, dal canlıya göre doğrulanıp silinir', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-1');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-1');
  const r = h.temizle({ depo, home });
  assert.equal(r.temizlenen.length, 1);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(varMi(['rev-parse', '--verify', 'refs/heads/is-1'], depo), false);
  assert.match(r.sonuc.join('\n'), /Kaldırıldı: .*is-1/);
});

test('kuru modda ne klasör ne dal silinir', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-kuru');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-kuru');
  const r = h.temizle({ depo, home, kuru: true });
  assert.equal(r.temizlenen.length, 1);
  assert.equal(fs.existsSync(wt), true);
  assert.equal(varMi(['rev-parse', '--verify', 'refs/heads/is-kuru'], depo), true);
  assert.match(r.sonuc.join('\n'), /Kuru: kaldırılacak .*is-kuru/);
});

test('birleşmemiş worktree ve dalı korunur, neden yazılır', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-yarim');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  const r = h.temizle({ depo, home });
  assert.equal(r.temizlenen.length, 0);
  assert.equal(fs.existsSync(wt), true);
  assert.equal(varMi(['rev-parse', '--verify', 'refs/heads/is-yarim'], depo), true);
  assert.match(r.sonuc.join('\n'), /birleşmemiş/);
});

test('kirli worktree korunur ve değişen dosya yazılır', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-kirli');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-kirli');
  fs.writeFileSync(path.join(wt, 'a.txt'), 'kirli\n');
  const r = h.temizle({ depo, home });
  assert.equal(r.temizlenen.length, 0);
  assert.equal(fs.existsSync(wt), true);
  assert.match(r.sonuc.join('\n'), /kirli: a\.txt/);
});

test('yalnız opencode.json değişmişse worktree kaldırılır', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-ayar');
  fs.writeFileSync(path.join(wt, 'opencode.json'), '{}\n');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', 'b.txt'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-ayar');
  const r = h.temizle({ depo, home });
  assert.equal(r.temizlenen.length, 1);
  assert.equal(fs.existsSync(wt), false);
});

test('havuzda bekleyen ya da gönderilmiş görevi olan worktree korunur', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-gorev');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-gorev');
  const kayitlar = [{ id: 'abcdef123456', durum: 'gonderildi', baslik: 'iş', metin: 'x', proje: wt }];
  const r = h.temizle({ depo, home, kayitlar });
  assert.equal(fs.existsSync(wt), true);
  assert.match(r.sonuc.join('\n'), /havuzda gonderildi görev: abcdef12/);
});

test('bitmiş görev temizliği engellemez', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-bitti');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-bitti');
  const r = h.temizle({ depo, home, kayitlar: [{ id: 'bitmis', durum: 'bitti', metin: 'x', proje: wt }] });
  assert.equal(r.temizlenen.length, 1);
});

test('.claude/worktrees altındaki worktree\'lere dokunulmaz', () => {
  const { home, depo } = repo();
  const yol = path.join(depo, '.claude', 'worktrees', 'is-c');
  fs.mkdirSync(path.dirname(yol), { recursive: true });
  git(['worktree', 'add', yol, '-b', 'is-c'], depo);
  fs.writeFileSync(path.join(yol, 'c.txt'), 'c\n'); git(['add', '.'], yol); git(['commit', '-m', 'c'], yol);
  birlestir(depo, 'is-c');
  const r = h.temizle({ depo, home });
  assert.equal(fs.existsSync(yol), true);
  assert.equal(r.temizlenen.length, 0);
  assert.doesNotMatch(r.sonuc.join('\n'), /is-c/);
});

test('depo canlı dalda değilken canlıya birleşmiş dal silinir', () => {
  const { home, depo } = repo('cihaz-koprusu');
  git(['branch', 'havuz-duzelt', 'main'], depo);
  const wt = worktree(depo, home, 'is-1');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  git(['branch', '-f', 'havuz-duzelt', 'is-1'], depo);
  const r = h.temizle({ depo, home });
  assert.equal(r.canli, 'havuz-duzelt');
  assert.equal(r.temizlenen.length, 1);
  assert.equal(fs.existsSync(wt), false);
  assert.equal(varMi(['rev-parse', '--verify', 'refs/heads/is-1'], depo), false);
  assert.match(r.sonuc.join('\n'), /Kaldırıldı: .*is-1/);
});

test('worktree gidip dal silinemezse ayrı ve doğru raporlanır', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-kilit');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'yeni\n'); git(['add', '.'], wt); git(['commit', '-m', 'is'], wt);
  birlestir(depo, 'is-kilit');
  const runner = (args, cwd) => {
    if (args[0] === 'branch' && args[1] === '-D') {
      const e = new Error('çıkış 1'); e.stderr = 'hata: dal korumalı\n'; throw e;
    }
    return git(args, cwd);
  };
  const r = h.temizle({ depo, home, runner });
  assert.equal(fs.existsSync(wt), false);
  assert.equal(varMi(['rev-parse', '--verify', 'refs/heads/is-kilit'], depo), true);
  assert.equal(r.temizlenen.length, 0);
  assert.match(r.sonuc.join('\n'), /Klasör kaldırıldı, dal kaldı: is-kilit \(hata: dal korumalı\)/);
});

test('canlı dal yoksa ham git hatası değil çevrilmiş mesaj verilir', () => {
  const { home, depo } = repo('cihaz-koprusu');
  assert.throws(() => h.temizle({ depo, home }), /Canlı dal bulunamadı: havuz-duzelt/);
});

test('havuz projesi olmayan kayıt dal adıyla eşleşir', () => {
  const { home, depo } = repo();
  const wt = worktree(depo, home, 'is-metin');
  birlestir(depo, 'is-metin');
  const kayitlar = [{ id: 'x', durum: 'bekliyor', metin: 'ÇALIŞMA KLASÖRÜ (HAZIR): /tmp/x (dal is-metin).' }];
  const r = h.temizle({ depo, home, kayitlar });
  assert.equal(fs.existsSync(wt), true);
  assert.match(r.sonuc.join('\n'), /bekliyor/);
});
