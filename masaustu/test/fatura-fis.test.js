const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { faturaFis } = require('../ana/fatura-fis');

function alanKur() {
  const masaustu = fs.mkdtempSync(path.join(os.tmpdir(), 'fis-test-'));
  fs.writeFileSync(path.join(masaustu, 'AC12345678901234.pdf'), 'invoice');
  fs.writeFileSync(path.join(masaustu, 'AC1234567890123.pdf'), 'bad');
  fs.writeFileSync(path.join(masaustu, 'AC12345678901234-termal-55mm.pdf'), 'receipt');
  fs.writeFileSync(path.join(masaustu, 'not.pdf'), 'other');
  return { masaustu, kapat() { for (const ad of fs.readdirSync(masaustu)) fs.unlinkSync(path.join(masaustu, ad)); fs.rmdirSync(masaustu); } };
}

test('liste yalnız kaynak fatura PDF adlarını döndürür, fiş çıktısını ayırır', t => {
  const a = alanKur(); t.after(a.kapat);
  const fis = faturaFis({ masaustu: a.masaustu });
  assert.deepEqual(fis.listele().map(x => x.ad), ['AC12345678901234.pdf']);
  assert.equal(typeof fis.listele()[0].tarih, 'string');
  assert.equal(fis.listele()[0].boyut, 7);
});

test('termal ve birleşik çağrılar güvenli argüman dizisi, 60 sn zaman aşımı ve doğrulama satırlarını taşır', async t => {
  const a = alanKur(); t.after(a.kapat);
  const calls = [];
  const exec = (cmd, args, opts, cb) => { calls.push({ cmd, args, opts }); cb(null, 'çıktı.pdf  (75 mm, 1 kalem)\n', ''); };
  const fis = faturaFis({ masaustu: a.masaustu, betikler: '/scripts', python: '/python', exec, tarih: () => new Date('2026-10-20T00:00:00Z') });
  const tek = await fis.fisYap('AC12345678901234.pdf');
  assert.equal(tek.cikti, path.join(a.masaustu, 'AC12345678901234-termal-55mm.pdf'));
  assert.deepEqual(tek.satirlar, ['çıktı.pdf  (75 mm, 1 kalem)']);
  await fis.birlesik([{ ad: 'AC12345678901234.pdf', urun: 'GPU', firma: 'Kargo', kod: '123' }]);
  assert.deepEqual(calls[0].args, ['/scripts/termal.py', path.join(a.masaustu, 'AC12345678901234.pdf')]);
  assert.deepEqual(calls[1].args, ['/scripts/birlesik.py', path.join(a.masaustu, 'birlesik-2026-10-20-55mm.pdf'), path.join(a.masaustu, 'AC12345678901234.pdf'), 'GPU', 'Kargo', '123']);
  assert.equal(calls[0].opts.timeout, 60000);
  await assert.rejects(fis.fisYap('../x.pdf'), /Geçersiz/);
});

test('taslak doğrulama satırı uyarı bayrağına dönüşür', async t => {
  const a = alanKur(); t.after(a.kapat);
  fs.unlinkSync(path.join(a.masaustu, 'AC12345678901234-termal-55mm.pdf'));
  const fis = faturaFis({ masaustu: a.masaustu, exec: (_c, _a, _o, cb) => cb(null, 'UYARI: fatura taslak olabilir (TASLAKTIR damgası)', '') });
  const sonuc = await fis.fisYap('AC12345678901234.pdf');
  assert.equal(sonuc.taslak, true);
  assert.equal(sonuc.cikti, null);
});
