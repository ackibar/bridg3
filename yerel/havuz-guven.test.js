'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const kolay = require('./havuz-kolay');

function sonucDene(git) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-guven-'));
  const k = havuz.ekle(d, { baslik: 'b', metin: 'm', proje: '/sahte/dal-x' });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-1' });
  havuz.gorevSonucu(d, 'g-1', 'bitti', 'tamam', { git });
  return havuz.listele(d)[0];
}

test('dalda yeni commit yoksa bitti hata olur', () => {
  const k = sonucDene(args => args[0] === 'status' ? '' : '');
  assert.equal(k.durum, 'hata');
  assert.match(k.rapor, /dalda değişiklik yok/);
});

test('çalışma kopyası kirliyse bitti hata olur', () => {
  const k = sonucDene(args => args[0] === 'status' ? ' M a.js\n' : 'abc commit\n');
  assert.equal(k.durum, 'hata');
  assert.match(k.rapor, /commit edilmemiş değişiklik var/);
});

test('yeni commit varsa ve temizse bitti kalır', () => {
  const k = sonucDene(args => args[0] === 'status' ? '' : 'abc commit\n');
  assert.equal(k.durum, 'bitti');
});

function sahteRunner(kayit) { return args => { kayit.push(args.join(' ')); return 'x'; }; }
function sahteRun(sonuclar) {
  return komut => {
    const ad = komut.includes('duman') ? 'duman' : komut.includes('yerel') ? 'yerel' : 'diger';
    const s = (sonuclar[ad] || ['ok']).shift() || 'ok';
    if (s === 'fail') { const e = new Error('x'); e.stdout = '# pass 1\n# fail 1\n'; throw e; }
    return ad === 'duman' ? 'DUMAN TESTI GECTI (3/3)' : '# pass 5\n# fail 0\n';
  };
}
function kok() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cihaz-koprusu')); const e = path.join(d, 'cihaz-koprusu'); fs.mkdirSync(e); return e; }

test('test kalırsa birleştirme geri alınır', () => {
  const git = [];
  const r = kolay.dogrulaGeriAl({ depo: kok(), onceki: 'aaaaaaaaaaaaaaaa', yaz: () => {}, runner: sahteRunner(git), run: sahteRun({ yerel: ['fail'] }) });
  assert.equal(r.saglam, false); assert.equal(r.geriAlindi, true);
  assert.equal(r.kalanTestler, 'yerel');
  assert.ok(git.includes('reset --hard aaaaaaaaaaaaaaaa'));
});

test('duman bir kez kalırsa yeniden denenir ve geçerse geri alınmaz', () => {
  const git = [];
  const r = kolay.dogrulaGeriAl({ depo: kok(), onceki: 'bbbb', yaz: () => {}, runner: sahteRunner(git), run: sahteRun({ duman: ['fail', 'ok'] }) });
  assert.equal(r.saglam, true);
  assert.ok(!git.some(x => x.startsWith('reset')));
});

test('duman iki kez kalırsa geri alınır', () => {
  const git = [];
  const r = kolay.dogrulaGeriAl({ depo: kok(), onceki: 'cccc', yaz: () => {}, runner: sahteRunner(git), run: sahteRun({ duman: ['fail', 'fail'] }) });
  assert.equal(r.geriAlindi, true); assert.equal(r.kalanTestler, 'duman');
  assert.ok(git.includes('reset --hard cccc'));
});
