const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { olayMedyasi, SAAT_PAYI_MS, KART_SINIRI } = require('../ana/medya-secim');
const { degismeZamani } = require('../ana/medya-secim');

const geciciler = [];
test.after(() => geciciler.forEach(d => fs.rmSync(d, { recursive: true, force: true })));

function ortamKur() {
  const kok = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'medya-secim-')));
  geciciler.push(kok);
  const dosyaYaz = (ad, mtimeMs) => {
    const tam = path.join(kok, ad);
    fs.mkdirSync(path.dirname(tam), { recursive: true });
    fs.writeFileSync(tam, 'veri');
    if (mtimeMs !== undefined) {
      const sn = mtimeMs / 1000;
      fs.utimesSync(tam, sn, sn);
    }
    return tam;
  };
  return { kok, dosyaYaz, sec: { ev: kok, kokler: [kok] } };
}

test('arac-sonuc: eski dosyalar (hafıza notunda geçen eski ses/görsel yolları) kart olmaz', () => {
  const { dosyaYaz, sec } = ortamKur();
  const turBaslangic = 1_700_000_000_000;
  const eski1 = dosyaYaz('seslendirme-EN-v1.wav', turBaslangic - 60_000);
  const eski2 = dosyaYaz('seslendirme-v1.wav', turBaslangic - SAAT_PAYI_MS - 1000);
  const gosterilen = new Set();
  const izinli = [];

  const m = olayMedyasi(
    { tur: 'arac-sonuc', metin: `Notlar:\n${eski1}\n${eski2}` },
    { ...sec, gosterilen, turBaslangic, izinVer: b => { izinli.push(b.yol); return b; } }
  );

  assert.deepEqual(m, []);
  assert.equal(gosterilen.size, 0);
  assert.deepEqual(izinli, []);
  // Tur başlangıcı bilinmiyorsa (ör. geçmiş döküm okunurken) araç sonucu yine kart üretmez.
  assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: eski1 }, { ...sec, gosterilen }), []);
});

test('arac-sonuc: bu turda üretilen (ve 2 sn saat kayması payı içindeki) dosya kart olur, tekrar gösterilmez', () => {
  const { dosyaYaz, sec } = ortamKur();
  const turBaslangic = 1_700_000_000_000;
  const eski = dosyaYaz('eski.wav', turBaslangic - 10_000);
  const payIcinde = dosyaYaz('pay.wav', turBaslangic - 1500);
  const yeni = dosyaYaz('yeni.png', turBaslangic + 3000);
  const gosterilen = new Set();

  const m1 = olayMedyasi(
    { tur: 'arac-sonuc', metin: `${eski} ${payIcinde} ${yeni}` },
    gosterilen,
    turBaslangic,
    sec
  );
  assert.deepEqual(m1.map(b => b.ad), ['pay.wav', 'yeni.png']);
  assert.ok(gosterilen.has(payIcinde) && gosterilen.has(yeni) && !gosterilen.has(eski));

  // Aynı turda sonraki araç çıktısında aynı dosyalar yeniden kart olmaz.
  const m2 = olayMedyasi(
    { tur: 'arac-sonuc', metin: `${payIcinde} ${yeni}` },
    gosterilen,
    turBaslangic,
    sec
  );
  assert.deepEqual(m2, []);
});

test('metin: asistanın kendi metninde açıkça yazdığı eski dosya eskisi gibi kart olur', () => {
  const { dosyaYaz, sec } = ortamKur();
  const turBaslangic = 1_700_000_000_000;
  const eski = dosyaYaz('arsiv.mp3', turBaslangic - 86_400_000);
  const gosterilen = new Set();

  const m = olayMedyasi(
    { tur: 'metin', metin: `Hazırladığım ses kaydı şurada: ${eski}` },
    gosterilen,
    turBaslangic,
    sec
  );
  assert.deepEqual(m.map(b => b.ad), ['arsiv.mp3']);
  assert.ok(gosterilen.has(eski));
});

test('sınır: bir kartta en çok KART_SINIRI (6) medya öğesi döner ve yalnız seçilenler izin alır', () => {
  const { dosyaYaz, sec } = ortamKur();
  const turBaslangic = 1_700_000_000_000;
  const yollar = [];
  for (let i = 1; i <= 9; i++) yollar.push(dosyaYaz(`kare-${i}.png`, turBaslangic + i * 1000));
  const gosterilen = new Set();
  const izinli = [];

  const m = olayMedyasi(
    { tur: 'arac-sonuc', metin: yollar.join('\n') },
    { ...sec, gosterilen, turBaslangic, izinVer: b => { izinli.push(b.ad); return b; } }
  );

  assert.equal(KART_SINIRI, 6);
  assert.equal(m.length, 6);
  assert.deepEqual(m.map(b => b.ad), ['kare-1.png', 'kare-2.png', 'kare-3.png', 'kare-4.png', 'kare-5.png', 'kare-6.png']);
  assert.equal(izinli.length, 6);
  assert.equal(gosterilen.size, 6);
});

test('koruma: metni olmayan ya da tur tipi tanınmayan olay ve geçersiz tur başlangıcı kart üretmez', () => {
  const { dosyaYaz, sec } = ortamKur();
  const turBaslangic = 1_700_000_000_000;
  const yeni = dosyaYaz('yeni.png', turBaslangic + 1000);
  const gosterilen = new Set();

  // Metni olmayan olay (araç çıktısı boş gelmiş olabilir) kart üretmez.
  assert.deepEqual(olayMedyasi({ tur: 'metin' }, { ...sec, gosterilen, turBaslangic }), []);
  assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc' }, { ...sec, gosterilen, turBaslangic }), []);
  // Tur tipi tanınmıyorsa (yeni bir olay tipi) kart üretmez.
  assert.deepEqual(olayMedyasi({ tur: 'bilinmeyen', metin: yeni }, { ...sec, gosterilen, turBaslangic }), []);
  // Olayın kendisi yoksa da kart üretmez.
  assert.deepEqual(olayMedyasi(null, { ...sec, gosterilen, turBaslangic }), []);
  // Tur başlangıcı 0 ya da negatifse araç sonucu "her şey yeni" sayılmaz; kart üretmez.
  assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: yeni }, { ...sec, gosterilen, turBaslangic: 0 }), []);
  assert.deepEqual(olayMedyasi({ tur: 'arac-sonuc', metin: yeni }, { ...sec, gosterilen, turBaslangic: -5 }), []);
  // Hiçbir aday seçilmediği için "gösterildi" kümesi boş kalır.
  assert.equal(gosterilen.size, 0);
});

test('mtime ölçümü: adayın mtimeMs değeri varsa o kullanılır, yoksa dosyadan ölçülür; ölçülemeyen dosya kart olmaz', () => {
  const { sec } = ortamKur();
  const turBaslangic = 1_700_000_000_000;
  const altSinir = turBaslangic - SAAT_PAYI_MS;
  const aday = (yol, ek = {}) => ({ yol, ad: path.basename(yol), tur: 'gorsel', boyut: 1, etiket: 'PNG', ...ek });
  const secMedya = (adaylar, ek = {}) => ({ ...sec, turBaslangic, gosterilen: new Set(), medyaBul: () => adaylar, ...ek });

  // degismeZamani: mtimeMs sayıysa o, yalnız Date mtime varsa getTime(), aksi hâlde NaN.
  assert.equal(degismeZamani('/x', () => ({ mtimeMs: 1234 })), 1234);
  assert.equal(degismeZamani('/x', () => ({ mtime: new Date(5678) })), 5678);
  assert.ok(Number.isNaN(degismeZamani('/x', () => ({}))));
  assert.ok(Number.isNaN(degismeZamani('/x', () => { throw new Error('erişilemiyor'); })));

  // 1) mtimeMs adayda varsa dosyaya bakılmaz; alt sınırın tam eşiti kabul edilir, 1 ms eskisi edilmez.
  const tam = aday('/sahte/tam.png', { mtimeMs: altSinir });
  const eski = aday('/sahte/bir-ms-eski.png', { mtimeMs: altSinir - 1 });
  const m1 = olayMedyasi({ tur: 'arac-sonuc', metin: 'çıktı' }, secMedya([tam, eski]));
  assert.deepEqual(m1.map(b => b.yol), [tam.yol]);

  // 2) mtimeMs yoksa dosyanın kendisi ölçülür; yalnız Date mtime dönen statFn de kullanılır.
  const olculecek = aday('/sahte/olculecek.png');
  const m2 = olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    secMedya([olculecek], { statFn: () => ({ mtime: new Date(turBaslangic + 5000) }) })
  );
  assert.deepEqual(m2.map(b => b.yol), [olculecek.yol]);

  // 3) Dosya ölçülemiyorsa (stat hata veriyor) tarih NaN olur ve dosya kart olmaz.
  const olunamayan = aday('/sahte/olunamayan.png');
  const m3 = olayMedyasi(
    { tur: 'arac-sonuc', metin: 'çıktı' },
    secMedya([olunamayan], { statFn: () => { throw new Error('dosya yok'); } })
  );
  assert.deepEqual(m3, []);
});
