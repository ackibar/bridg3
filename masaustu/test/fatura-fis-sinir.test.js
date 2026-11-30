// Fatura fişi sınır/güvenlik testleri: ad doğrulama (yol kaçışı yok), exec argümanları, birleşik sırası, taslak taşıma.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { faturaFis } = require('../ana/fatura-fis');

const GECERLI = 'AC12026000000001.pdf';
const GECERLI2 = 'AC12026000000002.pdf';
const GECERSIZ = [
  '../AC12026000000001.pdf',
  'AC12026000000001.pdf/../x',
  '/tmp/AC12026000000001.pdf',
  'AC1202600000001.pdf',
  'ac12026000000001.pdf',
  'AC12026000000001.PDF',
  '',
  42,
  null,
];

function gecici(onek) { return fs.mkdtempSync(path.join(os.tmpdir(), onek)); }
function sahteExec(cagrilar, cikti = 'ok\n') {
  return (cmd, args, opts, cb) => { cagrilar.push({ cmd, args, opts }); cb(null, cikti, ''); };
}

test('fisYap geçersiz adları reddeder ve exec çağrılmaz', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const cagrilar = [];
  const fis = faturaFis({ masaustu, exec: sahteExec(cagrilar) });
  for (const ad of GECERSIZ) {
    await assert.rejects(fis.fisYap(ad), /Geçersiz fatura adı/, `kabul edilmemeli: ${JSON.stringify(ad)}`);
  }
  assert.equal(cagrilar.length, 0);
});

test('birlesik geçersiz adları reddeder ve exec çağrılmaz', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const cagrilar = [];
  const fis = faturaFis({ masaustu, exec: sahteExec(cagrilar) });
  for (const ad of GECERSIZ) {
    await assert.rejects(fis.birlesik([{ ad }]), /Geçersiz fatura adı/, `kabul edilmemeli: ${JSON.stringify(ad)}`);
  }
  assert.equal(cagrilar.length, 0);
});

test('satır sonu taşıyan ad reddedilir, exec çağrılmaz', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const cagrilar = [];
  const fis = faturaFis({ masaustu, exec: sahteExec(cagrilar) });
  await assert.rejects(fis.fisYap('AC12026000000001.pdf\n'), /Geçersiz fatura adı/);
  await assert.rejects(fis.birlesik([{ ad: 'AC12026000000001.pdf\n' }]), /Geçersiz fatura adı/);
  assert.equal(cagrilar.length, 0);
});

test('fisYap exec argümanları: betik klasörü, masaüstü girişi, kabuk yok, 60 sn', async t => {
  const masaustu = gecici('fis-sinir-');
  const betikler = gecici('fis-betik-');
  t.after(() => { fs.rmSync(masaustu, { recursive: true, force: true }); fs.rmSync(betikler, { recursive: true, force: true }); });
  const cagrilar = [];
  const fis = faturaFis({ masaustu, betikler, python: '/sahte/python', exec: sahteExec(cagrilar) });
  await fis.fisYap(GECERLI);
  assert.equal(cagrilar.length, 1);
  const { cmd, args, opts } = cagrilar[0];
  assert.equal(cmd, '/sahte/python');
  assert.equal(args[0], path.join(betikler, 'termal.py'));
  assert.equal(path.dirname(args[0]), betikler);
  assert.equal(args[1], path.join(masaustu, GECERLI));
  assert.equal(path.dirname(args[1]), masaustu);
  assert.equal(opts.timeout, 60000);
  assert.ok(!('shell' in opts), 'shell seçeneği olmamalı');
  assert.deepEqual(Object.keys(opts).sort(), ['maxBuffer', 'timeout']);
});

test('birlesik boş ve dizi olmayan girdiyi reddeder, exec çağrılmaz', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const cagrilar = [];
  const fis = faturaFis({ masaustu, exec: sahteExec(cagrilar) });
  for (const girdi of [[], null, undefined, 'AC12026000000001.pdf', { ad: GECERLI }]) {
    await assert.rejects(fis.birlesik(girdi), /En az bir fatura seçin/, `kabul edilmemeli: ${JSON.stringify(girdi)}`);
  }
  assert.equal(cagrilar.length, 0);
});

test('birlesik her fatura için pdf, ürün, firma, kod sırasını korur; sayı/undefined metne çevrilir', async t => {
  const masaustu = gecici('fis-sinir-');
  const betikler = gecici('fis-betik-');
  t.after(() => { fs.rmSync(masaustu, { recursive: true, force: true }); fs.rmSync(betikler, { recursive: true, force: true }); });
  const cagrilar = [];
  const fis = faturaFis({
    masaustu, betikler, python: '/sahte/python', exec: sahteExec(cagrilar),
    tarih: () => new Date('2026-10-20T10:00:00Z'),
  });
  await fis.birlesik([
    { ad: GECERLI, urun: 'GPU', firma: 'Kargo', kod: 'K42' },
    { ad: GECERLI2, urun: 42, firma: undefined, kod: 7 },
  ]);
  const { args } = cagrilar[0];
  const cikti = path.join(masaustu, 'birlesik-2026-10-20-55mm.pdf');
  assert.equal(args[0], path.join(betikler, 'birlesik.py'));
  assert.equal(args[1], cikti);
  assert.equal(path.dirname(args[1]), masaustu);
  assert.deepEqual(args.slice(2), [
    path.join(masaustu, GECERLI), 'GPU', 'Kargo', 'K42',
    path.join(masaustu, GECERLI2), '42', '', '7',
  ]);
  assert.equal(args.length, 2 + 2 * 4, 'her fatura 4 argüman');
  for (const giris of [args[2], args[6]]) assert.equal(path.dirname(giris), masaustu);
});

test('TASLAKTIR çıktısında cikti null olur ve dosya ~/.Trash altına taşınır', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const islemler = [];
  const cikti = path.join(masaustu, 'AC12026000000001-termal-55mm.pdf');
  const fsMod = {
    existsSync: y => y === cikti,
    mkdirSync: (d, o) => islemler.push({ tur: 'mkdir', d, o }),
    renameSync: (a, b) => islemler.push({ tur: 'rename', a, b }),
  };
  const fis = faturaFis({ masaustu, fsMod, exec: sahteExec([], 'UYARI: fatura taslak olabilir (TASLAKTIR damgası)\n') });
  const sonuc = await fis.fisYap(GECERLI);
  assert.equal(sonuc.taslak, true);
  assert.equal(sonuc.cikti, null);
  const trash = path.join(os.homedir(), '.Trash');
  assert.ok(islemler.some(i => i.tur === 'mkdir' && i.d === trash && i.o?.recursive === true), 'çöp kutusu oluşturulmalı');
  const tasima = islemler.find(i => i.tur === 'rename');
  assert.equal(tasima.a, cikti);
  assert.equal(path.dirname(tasima.b), trash);
  assert.match(path.basename(tasima.b), /^AC12026000000001-termal-55mm-\d+\.pdf$/);
});

test('birleşik TASLAKTIR çıktısında da dosya ~/.Trash altına taşınır', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const islemler = [];
  const cikti = path.join(masaustu, 'birlesik-2026-10-20-55mm.pdf');
  const fsMod = {
    existsSync: y => y === cikti,
    mkdirSync: () => {},
    renameSync: (a, b) => islemler.push({ a, b }),
  };
  const fis = faturaFis({
    masaustu, fsMod, tarih: () => new Date('2026-10-20T10:00:00Z'),
    exec: sahteExec([], 'TASLAKTIR\n'),
  });
  const sonuc = await fis.birlesik([{ ad: GECERLI }]);
  assert.equal(sonuc.taslak, true);
  assert.equal(sonuc.cikti, null);
  assert.equal(islemler.length, 1);
  assert.equal(islemler[0].a, cikti);
  assert.equal(path.dirname(islemler[0].b), path.join(os.homedir(), '.Trash'));
});

test('TASLAKTIR geçmezse çıktı dosyası yerinde kalır', async t => {
  const masaustu = gecici('fis-sinir-');
  t.after(() => fs.rmSync(masaustu, { recursive: true, force: true }));
  const cikti = path.join(masaustu, 'AC12026000000001-termal-55mm.pdf');
  fs.writeFileSync(cikti, 'receipt');
  const fis = faturaFis({ masaustu, exec: sahteExec([], 'çıktı.pdf (75 mm, 1 kalem)\n') });
  const sonuc = await fis.fisYap(GECERLI);
  assert.equal(sonuc.taslak, false);
  assert.equal(sonuc.cikti, cikti);
  assert.ok(fs.existsSync(cikti), 'dosya yerinde olmalı');
});
