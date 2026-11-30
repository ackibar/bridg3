import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { gorevGerekenleri } from '../arayuz/bilesen/gorev-gerekenleri.mjs';

const require = createRequire(import.meta.url);
const { secimYap, kuyrukYuvasi } = require('../ana/veri.js');
const { gorevIstemi } = require('../../mcp/istemci.js');

test('medya görevi araç gereksinimlerini metin ve eklerden çıkarır', () => {
  assert.deepEqual(gorevGerekenleri('Premiere projesini Media Encoder ile render et'), ['premiere', 'ame']);
  assert.deepEqual(gorevGerekenleri('Bunu render al', [{ ad: 'kurgu.prproj' }]), ['premiere', 'ame']);
  assert.deepEqual(gorevGerekenleri('ffmpeg ile dönüştür ve Whisper ile yazıya dök'), ['ffmpeg', 'whisper']);
  assert.deepEqual(gorevGerekenleri('Google Flow ile sahne üret'), ['mac']);
  assert.deepEqual(gorevGerekenleri('CUDA kullanan GPU ile çalış'), ['gpu']);
  assert.deepEqual(gorevGerekenleri('Metni düzelt'), []);
});

test('çevrimdışı makinede görev kuyruğa alınır ve açılınca yapılacak yazar', async () => {
  const simdi = 1_000_000_000;
  const sahteIst = (gonderen, cihazlar) => ({
    cihaz: gonderen,
    durum: async () => ({
      simdi,
      cihazlar,
      hesaplar: [
        { id: 'hesap-1', ad: 'Hesap 1', yuvalar: ['Mac', 'Sema'] },
      ],
      isler: {},
      klasorler: {},
    }),
    kullanim: async () => ({ kullanim: {} }),
  });

  // Windows'tan kapalı Mac'e
  const winIst = sahteIst('Sema', [
    { ad: 'Sema', makine: 'Sema', platform: 'win32', son: simdi - 1000, yetenek: { platform: 'win32', araclar: ['ffmpeg'] } },
    { ad: 'Mac', makine: 'Mac', platform: 'darwin', son: simdi - 3600_000, yetenek: { platform: 'darwin', uygulamalar: { premiere: '2025', ame: '2025' }, araclar: ['ffmpeg'], whisper: ['whisper-cli'] } },
  ]);
  const macSecim = await secimYap(winIst, { kime: 'otomatik', makine: 'Mac', gerekenler: ['premiere', 'ame'] });
  assert.equal(macSecim.secim.kime, 'Mac');
  assert.equal(macSecim.secim.makine, 'Mac');
  assert.equal(macSecim.secim.kuyrukta, true);
  assert.equal(macSecim.secim.neden, 'Mac açılınca yapılacak');

  // Otomatik seçimde yalnız kapalı Mac'te Premiere varsa yine Mac kuyruğuna düşer
  const otoSecim = await secimYap(winIst, { kime: 'otomatik', gerekenler: ['premiere', 'ame'] });
  assert.equal(otoSecim.secim.kime, 'Mac');
  assert.equal(otoSecim.secim.kuyrukta, true);
  assert.equal(otoSecim.secim.neden, 'Mac açılınca yapılacak');

  // Ters yön: Mac'ten kapalı Windows'a (Sema)
  const macIst = sahteIst('Mac', [
    { ad: 'Mac', makine: 'Mac', platform: 'darwin', son: simdi - 1000, yetenek: { platform: 'darwin', araclar: ['ffmpeg'] } },
    { ad: 'Sema', makine: 'Sema', platform: 'win32', son: simdi - 3600_000, yetenek: { platform: 'win32', araclar: ['ffmpeg'], gpu: ['NVIDIA GeForce RTX 4080'] } },
  ]);
  const winSecim = await secimYap(macIst, { kime: 'otomatik', makine: 'Sema' });
  assert.equal(winSecim.secim.kime, 'Sema');
  assert.equal(winSecim.secim.makine, 'Sema');
  assert.equal(winSecim.secim.kuyrukta, true);
  assert.equal(winSecim.secim.neden, 'Sema açılınca yapılacak');

  // "Win" kısayolu da Windows yuvasını (Sema) bulur
  const kisaWin = await kuyrukYuvasi(macIst, 'Win');
  assert.equal(kisaWin.kime, 'Sema');
  assert.equal(kisaWin.neden, 'Sema açılınca yapılacak');
});

test('görev istemi ≤100 MB köprü ve >100 MB Drive/taşınabilir disk aktarım yolunu yazar', () => {
  const istem = gorevIstemi({
    id: 'g1',
    kimden: 'Sema',
    kullanici: 'yerel',
    baslik: 'Premiere render',
    metin: 'Projeyi dışa aktar',
    gerekenler: ['premiere', 'ame'],
  });
  assert.match(istem, /≤100 MB/);
  assert.match(istem, /Bridg3\/Ortak\/aktarim\//);
  assert.match(istem, /taşınabilir disk/);
});

test('açık hedef makine kuyruğa düşmez; kuyruk dışı hata (acil) aynen döner', async () => {
  const simdi = 1_000_000_000;
  const cihazlar = [
    { ad: 'Sema', makine: 'Sema', platform: 'win32', son: simdi - 1000 },
    { ad: 'Mac', makine: 'Mac', platform: 'darwin', son: simdi - 1000 },
  ];
  const ist = (ek = {}) => ({
    cihaz: 'Sema',
    durum: async () => ({ simdi, cihazlar, hesaplar: [{ id: 'hesap-1', ad: 'Hesap 1', tur: 'claude', yuvalar: ['Mac', 'Sema'] }], isler: {}, klasorler: {}, ...ek }),
    kullanim: async () => ({ kullanim: {} }),
  });
  const { secim } = await secimYap(ist(), { kime: 'otomatik', makine: 'Mac' });
  assert.equal(secim.kime, 'Mac');
  assert.equal(!!secim.kuyrukta, false);
  await assert.rejects(() => secimYap(ist(), { kime: 'Sema' }), /kendisi/);
});
