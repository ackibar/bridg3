const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { olayMedyasi, degismeZamani, SAAT_PAYI_MS, KART_SINIRI } = require('../ana/medya-secim');

const BASLANGIC = 1_700_000_000_000;
const aday = (yol, ek = {}) => ({ yol, ad: path.basename(yol), tur: 'gorsel', boyut: 1, etiket: 'PNG', ...ek });
const secim = (adaylar, ek = {}) => ({ ev: '/ev', kokler: ['/ev'], gosterilen: new Set(), medyaBul: () => adaylar, ...ek });

test('ikinci argüman: Set, nesne, null ve geçersiz değerler; metin türünde tekrar serbest', () => {
  const yeni = aday('/sahte/yeni.png', { mtimeMs: BASLANGIC + 1000 });
  const olay = { tur: 'arac-sonuc', metin: 'çıktı' };

  // Doğrudan Set (3. argüman tur başlangıcı, 4. argüman ek ayarlar; ek gösterilen kümesini ezmemeli).
  const ek = { ev: '/ev', kokler: ['/ev'], medyaBul: () => [yeni] };
  const gosterilen = new Set();
  assert.deepEqual(olayMedyasi(olay, gosterilen, BASLANGIC, ek).map(b => b.yol), [yeni.yol]);
  assert.deepEqual(olayMedyasi(olay, gosterilen, BASLANGIC, ek), []);
  assert.ok(gosterilen.has(yeni.yol));

  // undefined varsayılan boş Set'e düşer: Set biçimi gibi ek ayarlar geçerlidir.
  assert.deepEqual(olayMedyasi(olay, undefined, BASLANGIC, ek).map(b => b.yol), [yeni.yol]);
  // Öteki boş değerler {} kabul edilir; 4. argüman yok sayılır, tarama gerçek medyaBul ile yapılır.
  for (const bos of [null, '', 0, false]) {
    assert.deepEqual(olayMedyasi(olay, bos, BASLANGIC, secim([yeni])), []);
    assert.deepEqual(olayMedyasi({ tur: 'metin', metin: '/olmayan/yol.png' }, bos, undefined, secim([yeni])), []);
  }
  // Nesne biçiminde tüm ayarlar nesnenin kendi alanlarındandır; dördüncü argüman yok sayılır.
  const nesne = { ...secim([yeni]), turBaslangic: BASLANGIC };
  assert.deepEqual(olayMedyasi(olay, nesne, 0, secim([])).map(b => b.yol), [yeni.yol]);
  // Set olmayan sayı/metin gibi geçersizlerde alan yoktur; çökmeden boş döner.
  for (const tuhaf of [5, true, 'metin']) {
    assert.deepEqual(olayMedyasi(olay, tuhaf, BASLANGIC, secim([yeni])), []);
    assert.deepEqual(olayMedyasi(olay, tuhaf, undefined, secim([yeni])), []);
  }

  // Metin türünde aynı yol her çağrıda kart olur; küme yalnız bir kez büyür.
  const metin = { tur: 'metin', metin: yeni.yol };
  const metinKumesi = new Set();
  const ms = { ...secim([yeni]), gosterilen: metinKumesi };
  assert.deepEqual(olayMedyasi(metin, ms).map(b => b.yol), [yeni.yol]);
  assert.deepEqual(olayMedyasi(metin, ms).map(b => b.yol), [yeni.yol]);
  assert.equal(metinKumesi.size, 1);
});

test('arac-sonuc: geçersiz tur başlangıçları kart üretmez; metin türü başlangıçtan bağımsız', () => {
  const yeni = aday('/sahte/yeni.png', { mtimeMs: 0 });
  const metin = { tur: 'metin', metin: 'ekte' };

  for (const baslangic of [NaN, Infinity, -Infinity, '1700000000000', null, true, false]) {
    const gosterilen = new Set();
    const s = { ...secim([yeni]), gosterilen };
    assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: 'çıktı' }, { ...s, turBaslangic: baslangic }), []);
    assert.equal(gosterilen.size, 0);
    // Metin türünde tur başlangıcı hiç kullanılmaz.
    assert.deepEqual(olayMedyasi(metin, { ...s, turBaslangic: baslangic }).map(b => b.yol), [yeni.yol]);
  }

  // Pozitif ama 1'den küçük başlangıç geçerlidir; alt sınır saati kaydırır.
  const s = { ...secim([yeni]), turBaslangic: 0.5 };
  assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: 'çıktı' }, s).map(b => b.yol), [yeni.yol]);
  const eski = aday('/sahte/eski.png', { mtimeMs: -Math.ceil(SAAT_PAYI_MS) });
  const s2 = { ...secim([eski]), turBaslangic: 0.5 };
  assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: 'çıktı' }, s2), []);
});

test('payMs: sıfır, eksi, kesirli, NaN, metin ve null/varsayılan sınırları', () => {
  const kart = mtimeMs => aday(`/sahte/${mtimeMs}.png`, { mtimeMs });
  const calistir = (adaylar, payMs) => olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim(adaylar), turBaslangic: BASLANGIC, payMs }
  ).map(b => b.mtimeMs);

  // Sıfır pay: tam eşit kabul, 1 ms eski değil.
  assert.deepEqual(calistir([kart(BASLANGIC), kart(BASLANGIC - 1)], 0), [BASLANGIC]);
  // Eksi pay: alt sınır başlangıcın ilerisine kayar.
  assert.deepEqual(calistir([kart(BASLANGIC + 499), kart(BASLANGIC + 500)], -500), [BASLANGIC + 500]);
  // Kesirli pay: tam eşit kabul.
  assert.deepEqual(calistir([kart(BASLANGIC - 0.5), kart(BASLANGIC - 1)], 0.5), [BASLANGIC - 0.5]);
  // Metin pay sayıya çevrilir.
  assert.deepEqual(calistir([kart(BASLANGIC - 1500), kart(BASLANGIC - 2500)], '2000'), [BASLANGIC - 1500]);
  // NaN pay hiçbir adayı geçirmez.
  assert.deepEqual(calistir([kart(BASLANGIC), kart(BASLANGIC + 10_000)], NaN), []);
  // null/undefined varsayılan SAAT_PAYI_MS'e düşer.
  const sinir = BASLANGIC - SAAT_PAYI_MS;
  assert.deepEqual(calistir([kart(sinir), kart(sinir - 1)], null), [sinir]);
  assert.deepEqual(calistir([kart(sinir), kart(sinir - 1)], undefined), [sinir]);
});

test('sinir: 0, kesirli, Infinity, metin, NaN ve null (varsayılan)', () => {
  const adaylar = Array.from({ length: 7 }, (_, i) => aday(`/sahte/${i}.png`, { mtimeMs: BASLANGIC + i }));
  const calistir = sinir => olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim(adaylar), turBaslangic: BASLANGIC, sinir }
  );

  assert.deepEqual(calistir(0), []);
  assert.equal(calistir(2.9).length, 2);
  assert.equal(calistir(Infinity).length, 7);
  assert.equal(calistir('2').length, 2);
  assert.deepEqual(calistir(NaN), []);
  const varsayilan = calistir(null);
  assert.equal(varsayilan.length, KART_SINIRI);
  assert.deepEqual(varsayilan.map(b => b.yol), adaylar.slice(0, KART_SINIRI).map(b => b.yol));

  const tek = calistir(1);
  assert.deepEqual(tek.map(b => b.yol), ['/sahte/0.png']);
});

test.todo('sinir: negatif değer "kart yok" sayılmalı; şu an slice(0, -n) son n adayı düşürüp kart üretiyor');

test('alt ajan: altAjan doğru değerleri ve alt-* olay türleri kart üretmez, yanlışları üretir', () => {
  const yeni = aday('/sahte/ajan.png', { mtimeMs: BASLANGIC + 1000 });
  const gosterilen = new Set();
  const s = { ...secim([yeni]), gosterilen, turBaslangic: BASLANGIC };

  for (const deger of [true, 1, 'evet', {}]) {
    assert.deepEqual(olayMedyasi({ tur: 'metin', metin: 'ajan çıktısı', altAjan: deger }, s), []);
    assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: 'ajan çıktısı', altAjan: deger }, s), []);
  }
  for (const deger of [false, 0, '', null, undefined]) {
    assert.deepEqual(olayMedyasi({ tur: 'metin', metin: 'asistan', altAjan: deger }, s).map(b => b.yol), [yeni.yol]);
  }
  for (const tur of ['alt-metin', 'alt-arac-sonuc', 'Alt-Metin', '']) {
    assert.deepEqual(olayMedyasi({ tur, metin: 'ajan çıktısı' }, s), []);
  }
  assert.ok(gosterilen.has(yeni.yol));
  assert.equal(gosterilen.size, 1);
});

test('mtime: aday alanı geçersizse dosyadan ölçülür; 0 geçerli değerdir', () => {
  const alanli = ek => aday('/sahte/a.png', ek);
  const aralik = BASLANGIC - SAAT_PAYI_MS;

  for (const mtimeMs of [NaN, Infinity, -Infinity, '123', null, undefined, {}]) {
    const b = alanli({ mtimeMs });
    let cagri = 0;
    const m = olayMedyasi(
      { tur: 'arac-sonuc', metin: 'çıktı' },
      { ...secim([b]), turBaslangic: BASLANGIC, statFn: () => { cagri += 1; return { mtime: new Date(BASLANGIC + 1) }; } }
    );
    assert.deepEqual(m.map(x => x.yol), [b.yol], `mtimeMs=${String(mtimeMs)}`);
    assert.equal(cagri, 1, 'geçersiz mtimeMs dosyadan ölçülmeli');
  }

  // Geçerli mtimeMs varken dosyaya hiç bakılmaz.
  let bakildi = 0;
  const gecerli = alanli({ mtimeMs: BASLANGIC });
  olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim([gecerli]), turBaslangic: BASLANGIC, statFn: () => { bakildi += 1; return { mtimeMs: 0 }; } }
  );
  assert.equal(bakildi, 0);

  // mtimeMs 0 "yok" sayılmaz; geçerli sayı olarak sınır denetiminde kullanılır.
  const sifir = alanli({ mtimeMs: 0 });
  let sifirStat = 0;
  assert.deepEqual(olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim([sifir]), turBaslangic: 1000, statFn: () => { sifirStat += 1; return { mtimeMs: 0 }; } }
  ).map(b => b.yol), [sifir.yol]);
  assert.equal(sifirStat, 0, '0 geçerli mtimeMs kabul edilmeli');

  // Alt sınır tam eşitliği ve Date mtime yolu.
  const tam = alanli({ mtimeMs: aralik });
  const msEski = alanli({ mtimeMs: aralik - 1 });
  assert.deepEqual(olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim([tam, msEski]), turBaslangic: BASLANGIC }
  ).map(b => b.yol), [tam.yol]);
});

test('degismeZamani: 0, negatif, NaN, Date ve çökmeden NaN dönen bozuk girdiler', () => {
  assert.equal(degismeZamani('/x', () => ({ mtimeMs: 0 })), 0);
  assert.equal(degismeZamani('/x', () => ({ mtimeMs: -25 })), -25);
  const nan = degismeZamani('/x', () => ({ mtimeMs: NaN }));
  assert.ok(Number.isNaN(nan));
  // mtimeMs sayı değilse mtime Date'e düşülür; geçersiz Date NaN.
  assert.equal(degismeZamani('/x', () => ({ mtimeMs: '5', mtime: new Date(42) })), 42);
  assert.ok(Number.isNaN(degismeZamani('/x', () => ({ mtime: new Date('geçersiz') }))));
  // null/undefined/sayı dönen statFn NaN verir (statFn null iken TypeError yakalanır).
  for (const donus of [null, undefined, 5, []]) {
    assert.ok(Number.isNaN(degismeZamani('/x', () => donus)));
  }
  assert.ok(Number.isNaN(degismeZamani('/x', null)));
  assert.ok(Number.isNaN(degismeZamani(undefined, () => { throw new Error('yok'); })));
});

test('izinVer: yalnız sınır içinde kalan seçilenlere uygulanır, dönüşü sonucu belirler', () => {
  const adaylar = Array.from({ length: 4 }, (_, i) => aday(`/sahte/${i}.png`, { mtimeMs: BASLANGIC + i }));
  const izinli = [];
  const gosterilen = new Set();
  const m = olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    {
      ...secim(adaylar), gosterilen, turBaslangic: BASLANGIC, sinir: 2,
      izinVer: b => { izinli.push(b.ad); return null; },
    }
  );
  assert.deepEqual(izinli, ['0.png', '1.png']);
  assert.deepEqual(m, [null, null]);
  assert.equal(gosterilen.size, 2);

  const tek = secim([adaylar[3]]);
  const donus = olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...tek, turBaslangic: BASLANGIC, izinVer: () => false }
  );
  assert.deepEqual(donus, [false]);
});

test('kart sınırı: çağrı başına uygulanır, kalan adaylar sonraki çağrıya kalır', () => {
  const adaylar = Array.from({ length: 9 }, (_, i) => aday(`/sahte/${i}.png`, { mtimeMs: BASLANGIC + i }));
  const gosterilen = new Set();
  const calistir = () => olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim(adaylar), gosterilen, turBaslangic: BASLANGIC }
  ).map(b => b.yol);

  assert.deepEqual(calistir(), adaylar.slice(0, 6).map(b => b.yol));
  assert.deepEqual(calistir(), adaylar.slice(6).map(b => b.yol));
  assert.deepEqual(calistir(), []);
  assert.equal(gosterilen.size, 9);
});

test('gösterilen: önceden eklenen yollar slota sayılmaz, sonrakiler döner', () => {
  const adaylar = Array.from({ length: 9 }, (_, i) => aday(`/sahte/${i}.png`, { mtimeMs: BASLANGIC + i }));
  const gosterilen = new Set(adaylar.slice(0, 3).map(b => b.yol));
  const m = olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    { ...secim(adaylar), gosterilen, turBaslangic: BASLANGIC }
  );
  assert.deepEqual(m.map(b => b.yol), adaylar.slice(3, 9).map(b => b.yol));
  assert.equal(gosterilen.size, 9);
});

test('boş metin ve boşluk: metni olmayan olaylar sessizce boş döner', () => {
  const yeni = aday('/sahte/yeni.png', { mtimeMs: BASLANGIC + 1000 });
  const s = { ...secim([yeni]), turBaslangic: BASLANGIC };
  for (const metin of [undefined, null, '', 0, false, NaN]) {
    assert.deepEqual(olayMedyasi({ tur: 'metin', metin }, s), []);
    assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin }, s), []);
  }
  // Boşluk metin "var" sayılır; adayı olmayan medyaBul boş döner.
  const bosluk = olayMedyasi({ tur: 'metin', metin: '   ' }, { ...secim([]), turBaslangic: BASLANGIC });
  assert.deepEqual(bosluk, []);
});
