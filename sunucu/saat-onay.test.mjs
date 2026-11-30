// Saatten onay (MediaSession) secme, zaman asimi, karar uygulama ve bildirim ipucu birim testleri.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAAT_ONAY_SURE_MS,
  bekleyenOnaylariTopla,
  enEskiOnaySec,
  saatOnayOturumPlani,
  onayKarariUygula,
} from './public/saat-onay-mantik.js';
import { SAAT_ONAY_IPUCU, onayBildirimiMi, onayIpucuEkle } from './src/fcm.js';

describe('saat-onay-mantik: en eski bekleyen onay ve zaman asimi', () => {
  const simdi = 1_000_000;

  it('yalniz arac izni (izin) kayitlarini toplar, telefon ve erisim kayitlarini toplamaz ve en eski izni secer', () => {
    const durum = {
      simdi,
      izinler: [
        { id: 'iz-2', durum: 'bekliyor', olusma: simdi - 20_000, ozet: 'npm test' },
        { id: 'iz-1', durum: 'bekliyor', olusma: simdi - 35_000, ozet: 'git status' },
      ],
      erisimIstekleri: [{ id: 'er-1', durum: 'bekliyor', olusma: simdi - 45_000, hedef: 'Mac', ne: 'ekran' }],
      bekleyenTelefonlar: [{ id: 'tl-1', olusma: simdi - 50_000, ad: 'Redmi' }],
    };
    const liste = bekleyenOnaylariTopla(durum, simdi);
    assert.deepEqual(liste.map(x => `${x.tur}:${x.id}`), ['izin:iz-1', 'izin:iz-2']);
    const enEski = enEskiOnaySec(durum, simdi);
    assert.equal(enEski.tur, 'izin');
    assert.equal(enEski.id, 'iz-1');
    assert.equal(enEski.kalanSureMs, SAAT_ONAY_SURE_MS - 35_000);

    const yalnizDigerleri = {
      simdi,
      izinler: [],
      erisimIstekleri: [{ id: 'er-1', durum: 'bekliyor', olusma: simdi - 10_000, hedef: 'Mac', ne: 'ekran' }],
      bekleyenTelefonlar: [{ id: 'tl-1', olusma: simdi - 5_000, ad: 'Redmi' }],
    };
    assert.deepEqual(bekleyenOnaylariTopla(yalnizDigerleri, simdi), []);
    assert.equal(enEskiOnaySec(yalnizDigerleri, simdi), null);
  });

  it('2 dakikayi (120 sn) gecmis onaylari zaman asimiyla eler ve oturumu kapatir', () => {
    const durum = {
      simdi,
      izinler: [
        { id: 'eski', durum: 'bekliyor', olusma: simdi - SAAT_ONAY_SURE_MS, ozet: 'eski komut' },
        { id: 'cok-eski', durum: 'bekliyor', olusma: simdi - SAAT_ONAY_SURE_MS - 5_000, ozet: 'cok eski' },
      ],
      erisimIstekleri: [],
      bekleyenTelefonlar: [],
    };
    assert.equal(enEskiOnaySec(durum, simdi), null);
    assert.deepEqual(saatOnayOturumPlani(durum, { acik: true, simdi }), {
      aktif: false,
      onay: null,
      sureMs: 0,
    });
  });

  it('en eski onay zaman asimina ugradiginda siradaki gecerli onaya gecer', () => {
    const durum = {
      simdi,
      izinler: [
        { id: 'zaman-asimi', durum: 'bekliyor', olusma: simdi - 130_000, ozet: 'eski' },
        { id: 'yeni', durum: 'bekliyor', olusma: simdi - 30_000, ozet: 'yeni' },
      ],
    };
    const plan = saatOnayOturumPlani(durum, { acik: true, simdi });
    assert.equal(plan.aktif, true);
    assert.equal(plan.onay?.id, 'yeni');
    assert.equal(plan.sureMs, 90_000);
  });

  it('ayar kapaliysa bekleyen onay olsa bile MediaSession acilmaz', () => {
    const durum = {
      simdi,
      izinler: [{ id: 'iz-1', durum: 'bekliyor', olusma: simdi - 5_000, ozet: 'ls' }],
    };
    assert.deepEqual(saatOnayOturumPlani(durum, { acik: false, simdi }), {
      aktif: false,
      onay: null,
      sureMs: 0,
    });
  });

  it('suresi bitmis erisim isteklerini ve seceneksiz sorulari atlar, secenekli soruda ilk secenegi alir', () => {
    const durum = {
      simdi,
      izinler: [
        {
          id: 'soru-secenekli',
          durum: 'bekliyor',
          olusma: simdi - 15_000,
          ozet: 'Soru',
          veri: JSON.stringify({
            questions: [{ question: 'Hangi dal?', options: [{ label: 'main' }, { label: 'dev' }] }],
          }),
        },
      ],
      erisimIstekleri: [
        { id: 'er-bitmis', durum: 'bekliyor', olusma: simdi - 40_000, bitis: simdi - 1_000, hedef: 'Mac', ne: 'ekran' },
      ],
    };
    const secilen = enEskiOnaySec(durum, simdi);
    assert.equal(secilen?.id, 'soru-secenekli');
    assert.deepEqual(secilen?.cevaplar, { 'Hangi dal?': 'main' });
  });
});

describe('saat-onay-mantik: sunucu karar cagrilari', () => {
  it('izin onay ve red kararlarini /t/izin/:id uzerinden imzali gonderir', async () => {
    const cagrilar = [];
    const yardimcilar = {
      api: async (...a) => { cagrilar.push(['api', ...a]); },
      imzaliApi: async (...a) => { cagrilar.push(['imzaliApi', ...a]); },
      ozetHex: async s => `ozet:${s}`,
    };
    const onay = { tur: 'izin', id: 'iz-42', ozet: 'git status' };

    await onayKarariUygula(onay, 'onay', yardimcilar);
    await onayKarariUygula(onay, 'red', yardimcilar);

    assert.equal(cagrilar.length, 2);
    assert.deepEqual(cagrilar[0], [
      'imzaliApi',
      '/t/izin/iz-42',
      { karar: 'izin' },
      { tur: 'izin', izin: 'iz-42', karar: 'izin', ozet: 'ozet:git status' },
    ]);
    assert.deepEqual(cagrilar[1], [
      'imzaliApi',
      '/t/izin/iz-42',
      { karar: 'red' },
      { tur: 'izin', izin: 'iz-42', karar: 'red', ozet: 'ozet:git status' },
    ]);
  });

  it('erisim ve telefon onay/red kararlarinda false doner ve api cagrilmaz', async () => {
    const cagrilar = [];
    const yardimcilar = {
      api: async (...a) => { cagrilar.push(['api', ...a]); },
      imzaliApi: async (...a) => { cagrilar.push(['imzaliApi', ...a]); },
      ozetHex: async s => `ozet:${s}`,
    };
    const erisim = { tur: 'erisim', id: 'er-7', kayit: { id: 'er-7', hedef: 'Mac', ne: 'ekran' } };
    assert.equal(await onayKarariUygula(erisim, 'onay', yardimcilar), false);
    assert.equal(await onayKarariUygula(erisim, 'red', yardimcilar), false);

    const telefon = { tur: 'telefon', id: 'tl-9', kayit: { id: 'tl-9' } };
    assert.equal(await onayKarariUygula(telefon, 'onay', yardimcilar), false);
    assert.equal(await onayKarariUygula(telefon, 'red', yardimcilar), false);

    assert.equal(cagrilar.length, 0);
  });

  it('oturum acildiginda baglanan onay id degisince karar uygulanmaz ve api cagrilmaz', async () => {
    const simdi = 1_000_000;
    const cagrilar = [];
    const yardimcilar = {
      api: async (...a) => { cagrilar.push(['api', ...a]); },
      imzaliApi: async (...a) => { cagrilar.push(['imzaliApi', ...a]); },
      ozetHex: async s => `ozet:${s}`,
    };

    // Oturum 'iz-1' icin acildi ama tus geldiginde en eski bekleyen 'iz-2' oldu (baska yerden yanitlandi / degisti)
    const guncelOnay = { tur: 'izin', id: 'iz-2', ozet: 'rm -rf' };
    assert.equal(
      await onayKarariUygula(guncelOnay, 'onay', { ...yardimcilar, bagliId: 'iz-1' }),
      false
    );
    assert.equal(
      await onayKarariUygula(guncelOnay, 'red', { ...yardimcilar, aktifId: 'iz-1' }),
      false
    );

    // Oturum 'iz-1' icin acildi ama durum icinde en eski bekleyen artik 'iz-0' (arada daha eski onay geldi)
    const bagliOnay = { tur: 'izin', id: 'iz-1', ozet: 'ls' };
    const yeniDurum = {
      simdi,
      izinler: [
        { id: 'iz-0', durum: 'bekliyor', olusma: simdi - 50_000, ozet: 'cat /etc/hosts' },
        { id: 'iz-1', durum: 'bekliyor', olusma: simdi - 20_000, ozet: 'ls' },
      ],
    };
    assert.equal(
      await onayKarariUygula(bagliOnay, 'onay', { ...yardimcilar, bagliId: 'iz-1', durum: yeniDurum, simdi }),
      false
    );
    assert.equal(cagrilar.length, 0);

    // Bagli id hala en eski bekleyen ise karar uygulanir
    const eslesenDurum = {
      simdi,
      izinler: [{ id: 'iz-1', durum: 'bekliyor', olusma: simdi - 20_000, ozet: 'ls' }],
    };
    assert.equal(
      await onayKarariUygula(bagliOnay, 'onay', { ...yardimcilar, bagliId: 'iz-1', durum: eslesenDurum, simdi }),
      true
    );
    assert.equal(cagrilar.length, 1);
  });
});

describe('fcm: onay bildirimi saat ipucu', () => {
  it('yalniz soru olmayan izin bildirimlerinin sonuna "Oynat: onay · İleri: ret" ipucunu ekler; erisim ve guvenlik icin false doner', () => {
    assert.equal(onayBildirimiMi({ tur: 'izin' }), true);
    assert.equal(onayBildirimiMi({ tur: 'izin', soru: true }), false);
    assert.equal(onayBildirimiMi({ tur: 'erisim' }), false);
    assert.equal(onayBildirimiMi({ tur: 'guvenlik', etiket: 'telefon-123' }), false);
    assert.equal(onayBildirimiMi({ tur: 'bitti' }), false);

    assert.equal(
      onayIpucuEkle('Mac — Bash: npm test', { tur: 'izin' }),
      `Mac — Bash: npm test · ${SAAT_ONAY_IPUCU}`
    );
    assert.equal(
      onayIpucuEkle('Mac — Bash: npm test', { tur: 'izin', saatOnay: false }),
      'Mac — Bash: npm test'
    );
    assert.equal(
      onayIpucuEkle('Ekran erisimi istendi', { tur: 'erisim' }),
      'Ekran erisimi istendi'
    );
    assert.equal(
      onayIpucuEkle('Yeni telefon eslestirme', { tur: 'guvenlik', etiket: 'telefon-123' }),
      'Yeni telefon eslestirme'
    );
    assert.equal(
      onayIpucuEkle('Gorev tamamlandi', { tur: 'bitti' }),
      'Gorev tamamlandi'
    );
  });
});
