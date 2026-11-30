const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'bolmeler.js')).href);

test('izgaraTanimi: 1 tam genişlik, 2 yan yana, 3 üstte iki + altta tam, 4 ise 2x2 ızgara', async () => {
  const { izgaraTanimi } = await yukle();

  const b1 = izgaraTanimi(1);
  assert.equal(b1.duzen, 'tek');
  assert.equal(b1.sutun, 1);
  assert.equal(b1.satir, 1);
  assert.equal(b1.altTam, false);
  assert.deepEqual(b1.hucreler, [{ satir: 1, sutun: 1, sutunSpan: 1 }]);

  const b2 = izgaraTanimi(2);
  assert.equal(b2.duzen, 'yan');
  assert.equal(b2.sutun, 2);
  assert.equal(b2.satir, 1);
  assert.equal(b2.altTam, false);
  assert.deepEqual(b2.hucreler, [
    { satir: 1, sutun: 1, sutunSpan: 1 },
    { satir: 1, sutun: 2, sutunSpan: 1 },
  ]);

  const b3 = izgaraTanimi(3);
  assert.equal(b3.duzen, 'uc');
  assert.equal(b3.sutun, 2);
  assert.equal(b3.satir, 2);
  assert.equal(b3.altTam, true);
  assert.deepEqual(b3.hucreler, [
    { satir: 1, sutun: 1, sutunSpan: 1 },
    { satir: 1, sutun: 2, sutunSpan: 1 },
    { satir: 2, sutun: 1, sutunSpan: 2 },
  ]);

  const b4 = izgaraTanimi(4);
  assert.equal(b4.duzen, 'dort');
  assert.equal(b4.sutun, 2);
  assert.equal(b4.satir, 2);
  assert.equal(b4.altTam, false);
  assert.deepEqual(b4.hucreler, [
    { satir: 1, sutun: 1, sutunSpan: 1 },
    { satir: 1, sutun: 2, sutunSpan: 1 },
    { satir: 2, sutun: 1, sutunSpan: 1 },
    { satir: 2, sutun: 2, sutunSpan: 1 },
  ]);

  assert.equal(izgaraTanimi(0).adet, 1);
  assert.equal(izgaraTanimi(9).adet, 4);
});

test('bolmeEkle ve bolmeKapat: ekleme/kapatma sırası, etkin bölme ve 4 bölme sınırı', async () => {
  const { durumKur, bolmeEkle, bolmeKapat, bolmeSec, bolmeAnahtariYaz } = await yukle();

  let d = durumKur({ bolmeler: ['o1'] });
  assert.deepEqual(d, { surum: 1, duzen: 'tek', etkin: 0, bolmeler: ['o1'] });

  // 2. bölme yana gelir ve etkin olur
  d = bolmeEkle(d, 'o2');
  assert.equal(d.eklendi, true);
  assert.equal(d.duzen, 'yan');
  assert.equal(d.etkin, 1);
  assert.deepEqual(d.bolmeler, ['o1', 'o2']);

  // 3. bölme alta tam genişlik gelir
  d = bolmeEkle(d, null);
  assert.equal(d.eklendi, true);
  assert.equal(d.duzen, 'uc');
  assert.equal(d.etkin, 2);
  assert.deepEqual(d.bolmeler, ['o1', 'o2', null]);

  // 4. bölme 2x2 ızgarayı tamamlar
  d = bolmeEkle(d, 'o4');
  assert.equal(d.eklendi, true);
  assert.equal(d.duzen, 'dort');
  assert.equal(d.etkin, 3);
  assert.deepEqual(d.bolmeler, ['o1', 'o2', null, 'o4']);

  // 4 bölme açıkken yeni bölme açılmaz
  const d5 = bolmeEkle(d, 'o5');
  assert.equal(d5.eklendi, false);
  assert.equal(d5.bolmeler.length, 4);
  assert.equal(d5.etkin, 3);

  // Etkin bölme ve anahtar güncelleme
  d = bolmeSec(d, 2);
  assert.equal(d.etkin, 2);
  d = bolmeAnahtariYaz(d, 2, 'o3');
  assert.deepEqual(d.bolmeler, ['o1', 'o2', 'o3', 'o4']);

  // Etkin bölmeden (2) önceki bölme (0) kapanınca etkin indeks kayar (1 olur -> 'o3')
  d = bolmeKapat(d, 0);
  assert.equal(d.duzen, 'uc');
  assert.deepEqual(d.bolmeler, ['o2', 'o3', 'o4']);
  assert.equal(d.etkin, 1);

  // Son bölme (2) kapanınca etkin değişmez (1)
  d = bolmeKapat(d, 2);
  assert.equal(d.duzen, 'yan');
  assert.deepEqual(d.bolmeler, ['o2', 'o3']);
  assert.equal(d.etkin, 1);

  // Etkin olan son bölme (1) kapanınca etkin bir öncekine (0) düşer
  d = bolmeKapat(d, 1);
  assert.equal(d.duzen, 'tek');
  assert.deepEqual(d.bolmeler, ['o2']);
  assert.equal(d.etkin, 0);

  // Tek bölme kapatılınca bölme sayısı 1 kalır, oturum sıfırlanır
  d = bolmeKapat(d, 0);
  assert.equal(d.duzen, 'tek');
  assert.deepEqual(d.bolmeler, [null]);
  assert.equal(d.etkin, 0);
});

test('bolmeleriOku ve bolmeleriYaz: localStorage biçimi ve hata dayanıklılığı (try/catch)', async () => {
  const { bolmeleriOku, bolmeleriYaz, DEPO_ANAHTARI } = await yukle();

  const bellek = new Map();
  const sahteDepo = {
    getItem: k => bellek.get(k) ?? null,
    setItem: (k, v) => bellek.set(k, v),
  };

  // Boş depo varsayılan tek bölme döner
  assert.deepEqual(bolmeleriOku(sahteDepo), { surum: 1, duzen: 'tek', etkin: 0, bolmeler: [null] });

  // Yazılan düzen ve oturum anahtarları geri okunur
  bolmeleriYaz(sahteDepo, { bolmeler: ['oturum-a', null, 'oturum-b'], etkin: 2 });
  assert.ok(bellek.has(DEPO_ANAHTARI));
  assert.deepEqual(bolmeleriOku(sahteDepo), {
    surum: 1,
    duzen: 'uc',
    etkin: 2,
    bolmeler: ['oturum-a', null, 'oturum-b'],
  });

  // Fazla bölme 4 ile sınırlanır, geçersiz etkin düzeltilir
  bellek.set(DEPO_ANAHTARI, JSON.stringify({ bolmeler: ['a', 'b', 'c', 'd', 'e'], etkin: 99 }));
  assert.deepEqual(bolmeleriOku(sahteDepo), {
    surum: 1,
    duzen: 'dort',
    etkin: 3,
    bolmeler: ['a', 'b', 'c', 'd'],
  });

  // Bozuk JSON ve patlayan localStorage try/catch ile yakalanır
  bellek.set(DEPO_ANAHTARI, '{bozuk-json');
  assert.deepEqual(bolmeleriOku(sahteDepo), { surum: 1, duzen: 'tek', etkin: 0, bolmeler: [null] });

  const patlayanDepo = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  assert.deepEqual(bolmeleriOku(patlayanDepo), { surum: 1, duzen: 'tek', etkin: 0, bolmeler: [null] });
  assert.deepEqual(bolmeleriYaz(patlayanDepo, { bolmeler: ['x', 'y'], etkin: 1 }), {
    surum: 1,
    duzen: 'yan',
    etkin: 1,
    bolmeler: ['x', 'y'],
  });
});

test('sohbet bölme metinleri tr ve en sözlükte tanımlı; masaustu/arayuz içinde gömülü Türkçe metin yok', async () => {
  const { cevirici } = require('../ana/dil');
  const { kalanSatirlar } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'ortak', 'dil', 'tara.mjs')).href);

  const tr = cevirici('tr'), en = cevirici('en');
  assert.equal(tr('masaustu.sohbet.bol'), 'Böl');
  assert.equal(en('masaustu.sohbet.bol'), 'Split');
  assert.equal(tr('masaustu.sohbet.bolme_kapat'), 'Bölmeyi kapat');
  assert.equal(en('masaustu.sohbet.bolme_kapat'), 'Close pane');
  assert.ok(!en('masaustu.sohbet.bol_ipucu').startsWith('masaustu.'));

  const kalan = kalanSatirlar([
    path.join(__dirname, '..', 'arayuz', 'bilesen', 'bolmeler.js'),
    path.join(__dirname, '..', 'arayuz', 'ekranlar', 'sohbet.js'),
  ]);
  assert.deepEqual(kalan, []);
});

test('bolmeBaslikMetni: tek satır, boşluk/satır sonu temizliği ve varsayılan başlık', async () => {
  const { bolmeBaslikMetni } = await yukle();

  assert.equal(bolmeBaslikMetni('Proje planı'), 'Proje planı');
  assert.equal(bolmeBaslikMetni('  Çok satırlı\nbaşlık\r\ndeneme  '), 'Çok satırlı başlık deneme');
  assert.equal(bolmeBaslikMetni('', 'Yeni sohbet'), 'Yeni sohbet');
  assert.equal(bolmeBaslikMetni(null, 'Yeni sohbet'), 'Yeni sohbet');
  assert.equal(bolmeBaslikMetni(undefined, 'Yeni sohbet'), 'Yeni sohbet');
  assert.equal(bolmeBaslikMetni('   ', 'Yeni sohbet'), 'Yeni sohbet');
  assert.equal(bolmeBaslikMetni('Birinci satır\nİkinci satır'), 'Birinci satır İkinci satır');
});


