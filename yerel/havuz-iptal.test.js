'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const { havuzOzet, ozetTablo } = require('./havuz-ozet');
const { planla } = require('./dagitici');
const { gorevOturumuDurdur, turIptalDenetle } = require('./gorev-durdur');

function geciciDizin() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-iptal-test-'));
}

test('önek eşleşme: tek eşleşmede kayıt iptal edilir, eşleşmeyen veya çakışan önekte hata fırlatılır', async () => {
  const d = geciciDizin();
  const k1 = havuz.ekle(d, { baslik: 'İş 1', metin: 'Metin 1' });
  const k2 = havuz.ekle(d, { baslik: 'İş 2', metin: 'Metin 2' });

  // Eşleşmeyen önek
  await assert.rejects(
    () => havuz.iptal(d, 'olmayan-id'),
    /Eşleşen havuz kaydı bulunamadı/
  );

  // Çakışma senaryosu: ikisine de uyan ortak önek ya da yapay olarak aynı öneke sahip iki kayıt
  const l = havuz.listele(d);
  l.push({ ...k1, id: 'test-cakisma-1', baslik: 'Çakışan 1' });
  l.push({ ...k2, id: 'test-cakisma-2', baslik: 'Çakışan 2' });
  havuz.yaz(d, l);

  await assert.rejects(
    () => havuz.iptal(d, 'test-cakisma'),
    /Birden çok havuz kaydı eşleşti/
  );

  // Tek eşleşmede başarılı iptal
  const sonuc = await havuz.iptal(d, k1.id.slice(0, 8));
  assert.equal(sonuc.id, k1.id);
  assert.equal(sonuc.durum, 'iptal');
  const guncel = havuz.listele(d).find(x => x.id === k1.id);
  assert.equal(guncel.durum, 'iptal');
});

test('bekleyen ve gönderilmiş kayıt: bekleyen doğrudan iptal olur, gönderilmiş kayıt sahte istemciyi çağırarak sunucuda da iptal edilir', async () => {
  const d = geciciDizin();
  const bekleyen = havuz.ekle(d, { baslik: 'Bekleyen iş', metin: 'Metin' });
  const gonderilen = havuz.ekle(d, { baslik: 'Gönderilmiş iş', metin: 'Metin' });
  havuz.isaretle(d, gonderilen.id, 'gonderildi', { gorevId: 'g-sunucu-42' });

  // Bekleyen kaydın iptali (istemci olmadan da başarılı)
  const iptalBekleyen = await havuz.iptal(d, bekleyen.id);
  assert.equal(iptalBekleyen.durum, 'iptal');

  // Gönderilmiş kaydın iptali (sahte istemci ile)
  const cagrilar = [];
  const sahteIstemci = {
    async gorevGuncelle(id, durum, neden) {
      cagrilar.push({ id, durum, neden });
    },
  };

  const iptalGonderilen = await havuz.iptal(d, gonderilen.id, {
    neden: 'Kullanıcı durdurdu',
    istemci: sahteIstemci,
  });

  assert.equal(iptalGonderilen.durum, 'iptal');
  assert.equal(iptalGonderilen.iptalNedeni, 'Kullanıcı durdurdu');
  assert.deepEqual(cagrilar, [
    { id: 'g-sunucu-42', durum: 'iptal', neden: 'Kullanıcı durdurdu' },
  ]);
});

test('dagit / planla iptal edilen kayıtları atlar', () => {
  const isler = [
    { id: '1', baslik: 'Bekleyen', metin: 'm', oncelik: 1, kademe: 'normal', durum: 'bekliyor', eklenme: '2026-01-01' },
    { id: '2', baslik: 'İptal edilen', metin: 'm', oncelik: 3, kademe: 'normal', durum: 'iptal', eklenme: '2026-01-01' },
  ];
  const kararlar = [{ hesap: 'Mac-2', vites: 'normal', eszamanli: 1, model: 'normal' }];
  const plan = planla(isler, kararlar);

  assert.equal(plan.length, 1);
  assert.equal(plan[0].kayit.id, '1');
  assert.equal(plan.some(x => x.kayit.id === '2'), false);
});

test('havuz özeti ve ozetTablo iptal kayıtlarını ayrı sayar', () => {
  const isler = [
    { id: '1', kime: 'Mac-2', durum: 'bekliyor' },
    { id: '2', kime: 'Mac-2', durum: 'gonderildi' },
    { id: '3', kime: 'Mac-2', durum: 'bitti' },
    { id: '4', kime: 'Mac-2', durum: 'hata' },
    { id: '5', kime: 'Mac-2', durum: 'iptal' },
  ];
  const ozet = havuzOzet(isler, Date.now());
  assert.equal(ozet.durumlar.iptal, 1);
  assert.equal(ozet.isciler['Mac-2'].iptal, 1);

  const tablo = ozetTablo(ozet);
  assert.match(tablo, /İptal/);
  assert.match(tablo, /Mac-2\s+—\s+1\s+1\s+1\s+1\s+1/);
  assert.match(tablo, /TOPLAM\s+0\s+1\s+1\s+1\s+1\s+1/);
});

test('servis tarafı durdurma mantığı: iptal edilen çalışan görev SIGTERM alır, 10 sn sonra çıkmazsa SIGKILL alır', async () => {
  const sinyaller = [];
  let zamanlayiciTetikleyici = null;
  const sahteZamanlayici = fn => {
    zamanlayiciTetikleyici = fn;
    return { unref() {} };
  };

  const sahteSurec = {
    exitCode: null,
    kill(sig) { sinyaller.push(sig); },
  };

  const cocuklar = new Map([
    ['g-gorev-1', { gorev: 'gorev-1', surec: sahteSurec, durduruldu: false }],
    ['g-gorev-diger', { gorev: 'gorev-diger', surec: { exitCode: null, kill() { assert.fail('başka sürece dokunulmamalı'); } }, durduruldu: false }],
  ]);

  const durduruldu = gorevOturumuDurdur('gorev-1', {
    cocuklar,
    zamanlayici: sahteZamanlayici,
  });

  assert.equal(durduruldu, true);
  assert.deepEqual(sinyaller, ['SIGTERM']);
  assert.equal(typeof zamanlayiciTetikleyici, 'function');

  // Zamanlayıcı tetiklenir ve süreç henüz çıkmamıştır: SIGKILL gönderilmeli
  zamanlayiciTetikleyici();
  assert.deepEqual(sinyaller, ['SIGTERM', 'SIGKILL']);
});

test('servis tarafı durdurma mantığı: süreç SIGTERM sonrası çıkarsa SIGKILL gönderilmez', () => {
  const sinyaller = [];
  let zamanlayiciTetikleyici = null;
  const sahteZamanlayici = fn => {
    zamanlayiciTetikleyici = fn;
    return { unref() {} };
  };

  const sahteSurec = {
    exitCode: null,
    kill(sig) {
      sinyaller.push(sig);
      if (sig === 'SIGTERM') this.exitCode = 0; // Süreç nazikçe kapandı
    },
  };

  const codex = {
    calisanlar: new Map([
      ['gorev-cx', { surec: sahteSurec, durduruldu: false }],
    ]),
  };

  const durduruldu = gorevOturumuDurdur('gorev-cx', {
    codex,
    zamanlayici: sahteZamanlayici,
  });

  assert.equal(durduruldu, true);
  assert.deepEqual(sinyaller, ['SIGTERM']);

  // Zamanlayıcı tetiklenir ama exitCode !== null olduğundan SIGKILL gönderilmez
  zamanlayiciTetikleyici();
  assert.deepEqual(sinyaller, ['SIGTERM']);
});

test('turIptalDenetle: sunucuda iptal durumuna geçen çalışan görevi durdurur ve havuz kaydını iptal yapar', async () => {
  const sinyaller = [];
  const sahteSurec = {
    exitCode: null,
    kill(sig) { sinyaller.push(sig); },
  };

  const opencodeArka = {
    calisanlar: new Map([
      ['gorev-oc', { surec: sahteSurec, durduruldu: false }],
      ['gorev-aktif', { surec: { exitCode: null, kill() { assert.fail('aktif göreve dokunulmamalı'); } }, durduruldu: false }],
    ]),
  };

  const sahteIstemci = {
    async gorev(id) {
      if (id === 'gorev-oc') return { id, durum: 'iptal' };
      if (id === 'gorev-aktif') return { id, durum: 'basladi' };
      return null;
    },
  };

  const havuzIsaretleri = [];
  const durdurulanlar = await turIptalDenetle({
    ist: sahteIstemci,
    opencodeArka,
    havuzKaydiIsaretle: (id, durum) => havuzIsaretleri.push({ id, durum }),
    sinyalMs: 10000,
  });

  assert.deepEqual(durdurulanlar, ['gorev-oc']);
  assert.deepEqual(sinyaller, ['SIGTERM']);
  assert.deepEqual(havuzIsaretleri, [{ id: 'gorev-oc', durum: 'iptal' }]);
});
