const test = require('node:test');
const assert = require('node:assert/strict');
const { gorselIzni } = require('../ana/gorsel-izin');

function kur() {
  const arananlar = [], izinler = [];
  const deps = {
    uzantiTuru: yol => /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(yol) ? 'gorsel' : 'video',
    medyaBul: metin => {
      arananlar.push(metin);
      return metin.split('\n').map(yol => ({ yol: yol.slice(1, -1) }));
    },
    izinVer: dosya => izinler.push(dosya.yol),
  };
  return { arananlar, izinler, calistir: gorev => gorselIzni(gorev, deps) };
}

const gorev = rapor => ({ baslik: '[GÖRSEL] Tasarım', durum: 'bitti', rapor: JSON.stringify({ tur: 'gorsel', dosyalar: rapor }) });

test('yalnız ortak GORSEL_ONEK başlıklı bitmiş görsel görevinin dosyalarını işler', () => {
  const { arananlar, izinler, calistir } = kur();
  calistir(gorev(['/tmp/kapak.png']));
  assert.deepEqual(arananlar, ['"/tmp/kapak.png"']);
  assert.deepEqual(izinler, ['/tmp/kapak.png']);
});

test('başlık veya durum eşleşmezse raporu işlemez', () => {
  const { arananlar, izinler, calistir } = kur();
  calistir({ ...gorev(['/tmp/kapak.png']), baslik: 'Kapak' });
  calistir({ ...gorev(['/tmp/kapak.png']), durum: 'çalışıyor' });
  assert.deepEqual(arananlar, []);
  assert.deepEqual(izinler, []);
});

test('bozuk JSON ve görsel olmayan rapor biçimleri yok sayılır', () => {
  const { arananlar, izinler, calistir } = kur();
  calistir({ ...gorev([]), rapor: '{bozuk' });
  calistir({ ...gorev([]), rapor: JSON.stringify({ tur: 'video', dosyalar: ['/tmp/x.png'] }) });
  assert.deepEqual(arananlar, []);
  assert.deepEqual(izinler, []);
});

test('yalnız görsel uzantıları medya doğrulamasına yollar', () => {
  const { arananlar, izinler, calistir } = kur();
  calistir(gorev(['/tmp/kapak.png', '/tmp/film.mp4']));
  assert.deepEqual(arananlar, ['"/tmp/kapak.png"']);
  assert.deepEqual(izinler, ['/tmp/kapak.png']);
});

test('tırnak veya satır sonu içeren yolları reddeder', () => {
  const { arananlar, izinler, calistir } = kur();
  calistir(gorev(['/tmp/a"b.png', '/tmp/a\nb.png', '/tmp/a\rb.png', '/tmp/temiz.png']));
  assert.deepEqual(arananlar, ['"/tmp/temiz.png"']);
  assert.deepEqual(izinler, ['/tmp/temiz.png']);
});

test('izin fonksiyonunu yalnız medyaBul tarafından doğrulanan yollar için çağırır', () => {
  const izinler = [];
  gorselIzni(gorev(['/tmp/kapak.png']), {
    uzantiTuru: () => 'gorsel',
    medyaBul: () => [],
    izinVer: yol => izinler.push(yol),
  });
  assert.deepEqual(izinler, []);
});
