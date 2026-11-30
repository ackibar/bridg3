'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const yo = require('./yonetici');

function gecici(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-yonetici-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

function hazirla(d, not = 'Devir notu\n') {
  const kurallar = path.join(d, '_yonetici-kurallari.txt');
  const notDosya = path.join(d, 'not.txt');
  fs.writeFileSync(kurallar, 'KURAL-A\nKURAL-B\n');
  fs.writeFileSync(notDosya, not);
  return { kurallar, notDosya };
}

test('kim varsayılanı: dosya yoksa "Mac (Hesap 1)"', t => {
  const d = gecici(t);
  assert.deepEqual(yo.kimOku(d), { hesap: 'Mac (Hesap 1)', zaman: null, not: null });
  fs.writeFileSync(path.join(d, 'yonetici.json'), '{bozuk');
  assert.equal(yo.kimOku(d).hesap, 'Mac (Hesap 1)');
});

test('paket sırası: kurallar → not → havuz özeti → birleşmemiş dallar', async t => {
  const d = gecici(t), { notDosya } = hazirla(d);
  const r = await yo.devret({
    kime: 'Mac-2', notDosya, kuru: true, dizin: d,
    havuzOzet: 'HAVUZ-C', dallar: ['dal-b', 'dal-a'], simdi: new Date(2026, 9, 20, 14, 5),
  });
  assert.equal(path.basename(r.yol), '2026-10-20-1405-Mac-2.txt');
  const metin = fs.readFileSync(r.yol, 'utf8');
  const iKural = metin.indexOf('KURAL-A\nKURAL-B\n');
  const iNot = metin.indexOf('Devir notu');
  const iHavuz = metin.indexOf('HAVUZ-C');
  const iDal = metin.indexOf('dal-b');
  assert.ok(iKural >= 0 && iKural < iNot && iNot < iHavuz && iHavuz < iDal, metin);
  assert.match(metin, /- dal-b\n- dal-a/u);
});

test('--kuru paketi yazar, göndermez ve yolunu döndürür', async t => {
  const d = gecici(t), { notDosya } = hazirla(d);
  let cagrildi = false;
  const r = await yo.devret({
    kime: 'Mac-GM', notDosya, kuru: true, dizin: d, havuzOzet: 'özet', dallar: [],
    gonder: async () => { cagrildi = true; return { id: 'x' }; },
  });
  assert.equal(cagrildi, false);
  assert.equal(r.gonderildi, false);
  assert.equal(r.kuru, true);
  assert.equal(r.hata, null);
  assert.ok(fs.existsSync(r.yol));
  assert.equal(fs.existsSync(path.join(d, 'yonetici.json')), false);
});

test('40 KB sınırı: not kırpılmaz, paket gönderilmez', async t => {
  const not = 'a'.repeat(yo.AZAMI_BAYT + 10);
  const d = gecici(t), { notDosya } = hazirla(d, not);
  let cagrildi = false;
  const r = await yo.devret({
    kime: 'Mac-CX', notDosya, dizin: d, havuzOzet: '', dallar: [],
    gonder: async () => { cagrildi = true; return { id: 'x' }; },
  });
  assert.equal(cagrildi, false);
  assert.equal(r.gonderildi, false);
  assert.equal(r.buyuk, true);
  assert.equal(r.hata, 'buyuk');
  assert.ok(fs.readFileSync(r.yol, 'utf8').includes(not));
});

test('gizli satır denetimi: anahtar/token/parola geçen satırın numarası, gönderim yok', async t => {
  const d = gecici(t), { notDosya } = hazirla(d, 'ilk satır\nAPI TOKEN: abc\nson satır\n');
  let cagrildi = false;
  const r = await yo.devret({
    kime: 'Mac-2', notDosya, dizin: d, havuzOzet: '', dallar: [],
    gonder: async () => { cagrildi = true; return { id: 'x' }; },
  });
  const satirlar = fs.readFileSync(r.yol, 'utf8').split(/\r?\n/);
  const beklenen = satirlar.findIndex(s => s.includes('TOKEN')) + 1;
  assert.deepEqual(r.gizli, [beklenen]);
  assert.equal(r.hata, 'gizli');
  assert.equal(cagrildi, false);
  assert.equal(r.gonderildi, false);
});

test('gönderim mevcut yolu kullanır, görev metni devir cümlesiyle başlar ve yonetici.json güncellenir', async t => {
  const d = gecici(t), { notDosya } = hazirla(d, 'Not satırı\n');
  const simdi = new Date(2026, 9, 20, 14, 5);
  let giden = null;
  const r = await yo.devret({
    kime: 'Mac-2', notDosya, dizin: d, havuzOzet: 'özet', dallar: [], simdi,
    gonder: async o => { giden = o; return { id: 'g1' }; },
  });
  assert.equal(r.gonderildi, true);
  assert.equal(r.gorev, 'g1');
  assert.equal(giden.kime, 'Mac-2');
  assert.equal(giden.baslik, 'Yönetici devri');
  assert.ok(giden.metin.startsWith(yo.DEVIR_NOTE));
  assert.equal(giden.dosya, r.yol);
  assert.ok(fs.existsSync(giden.dosya));
  assert.deepEqual(yo.kimOku(d), { hesap: 'Mac-2', zaman: simdi.toISOString(), not: 'Not satırı\n' });
});

test('birleşmemiş dallar: git branch --no-merged havuz-duzelt, yalnız adlar', () => {
  let cagri = null;
  const dallar = yo.birlesmemisDallar('/depo', (arg, cwd) => {
    cagri = { arg, cwd };
    return 'dal-a\ndal-b\n\ndal-a\n';
  });
  assert.deepEqual(cagri, { arg: ['branch', '--no-merged', 'havuz-duzelt', '--format=%(refname:short)'], cwd: '/depo' });
  assert.deepEqual(dallar, ['dal-a', 'dal-b']);
  assert.deepEqual(yo.birlesmemisDallar('/depo', () => { throw new Error('yok'); }), []);
});

test('CLI yonetici kim: yonetici.json yoksa varsayılan hesabı yazar', t => {
  const home = gecici(t), r = spawnSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'yonetici', 'kim'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Mac \(Hesap 1\)/u);
});

test('CLI yonetici devret --kuru: paketi yazar, göndermez', t => {
  const home = gecici(t), devir = path.join(home, 'Kopru-Gelen', 'devir');
  fs.mkdirSync(devir, { recursive: true });
  fs.writeFileSync(path.join(devir, '_yonetici-kurallari.txt'), 'KURAL\n');
  const notDosya = path.join(home, 'not.txt');
  fs.writeFileSync(notDosya, 'NOT\n');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'yonetici', 'devret', '--kime', 'Mac-2', '--not-dosya', notDosya, '--kuru'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Paket: .*2026|\d{4}-\d{2}-\d{2}-\d{4}-Mac-2\.txt/u);
  assert.match(r.stdout, /Deneme: gönderilmedi/u);
  assert.deepEqual(fs.readdirSync(devir).filter(f => /-Mac-2\.txt$/.test(f)).length, 1);
  assert.equal(fs.existsSync(path.join(devir, 'yonetici.json')), false);
});

test('gizli satır denetimi: değersiz "token" geçen tablo başlığı engellemez, anahtar biçimi yakalanır', () => {
  assert.deepEqual(yo.gizliSatirlar('İşçi    Bugün token  Bekliyor\ntoken tasarrufu yapıldı\nAPI TOKEN: abc\nsk-test-xxxxxxxxxxxxxxxx'), [3, 4]);
});

test('havuzOzeti ve devret: ayar.havuz_kapali_isciler ile havuzOzet çağrılır, özette ve devir paketinde kapalı işçi görünür', async t => {
  const d = gecici(t), { notDosya } = hazirla(d, 'Devir notu\n');
  const havuzDizini = path.join(d, 'kopru');
  fs.mkdirSync(havuzDizini, { recursive: true });
  fs.writeFileSync(path.join(havuzDizini, 'ayar.json'), JSON.stringify({ havuz_kapali_isciler: ['Mac-OC', 'Mac-GM'] }));
  fs.writeFileSync(path.join(havuzDizini, 'havuz.json'), JSON.stringify([
    { id: '1', baslik: 'İş 1', kime: 'Mac-2', durum: 'bekliyor' },
  ]));

  const tablo = yo.havuzOzeti(havuzDizini);
  assert.match(tablo, /Mac-OC\s+kapalı\s+—\s+0\s+0\s+0\s+0/u);
  assert.match(tablo, /Mac-GM\s+kapalı\s+—\s+0\s+0\s+0\s+0/u);

  const r = await yo.devret({
    kime: 'Mac-2', notDosya, kuru: true, dizin: d, havuzDizini, dallar: [],
  });
  assert.equal(r.hata, null);
  const paket = fs.readFileSync(r.yol, 'utf8');
  assert.match(paket, /=== Havuz özeti ===[\s\S]*Mac-OC[\s\S]*kapalı/u);
  assert.match(paket, /=== Havuz özeti ===[\s\S]*Mac-GM[\s\S]*kapalı/u);
});
