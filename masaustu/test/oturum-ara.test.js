const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const ara = require('../ana/oturum-ara');
const oturumlar = require('../ana/oturumlar');

const satir = o => `${JSON.stringify(o)}\n`;
function dokum(kok, id, satirlar) {
  const d = path.join(kok, '-p-proje');
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, `${id}.jsonl`);
  fs.writeFileSync(f, satirlar.map(satir).join(''));
  return f;
}
const ben = (m, uuid) => ({ type: 'user', uuid, cwd: '/p/proje', message: { role: 'user', content: m } });
const o = (m, uuid) => ({ type: 'assistant', uuid, message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: m }] } });

test('oturum-ara: mesajlarda Türkçe duyarsız arar, oturum başına en yeni eşleşme ve parça; araç çıktısı taranmaz', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-'));
  const f1 = dokum(kok, 'bir', [ben('İstanbul ofisinin Wi-Fi ŞİFRESİ nedir?', 'u1'), o('Şifre kasada yazıyor.', 'u2'),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'gizli şifre 1234' }] } }]);
  const f2 = dokum(kok, 'iki', [ben('Fiyat tablosu', 'u3'), o('Aylık plan 750 TL, yıllık plan 7500 TL olsun.', 'u4')]);
  const l = [{ id: 'bir', dosya: f1 }, { id: 'iki', dosya: f2 }];
  let r = await ara.ara('sifre', l);
  assert.deepEqual(r.map(x => [x.oturum, x.uuid, x.adet]), [['bir', 'u2', 2]], 'en yeni eşleşen mesaj; araç sonucu sayılmaz');
  assert.match(r[0].parca, /Şifre kasada/);
  r = await ara.ara('istanbul wi-fi', l);
  assert.deepEqual(r.map(x => x.uuid), ['u1']);
  r = await ara.ara('750 yıllık', l);
  assert.deepEqual(r.map(x => x.oturum), ['iki']);
  assert.deepEqual(await ara.ara('  ', l), []);
  // Dosya büyüyünce yalnız eklenen kısım okunur ve yeni mesaj bulunur.
  fs.appendFileSync(f2, satir(o('Kampanya kodu: KASIM25', 'u5')));
  r = await ara.ara('kasım25', l);
  assert.deepEqual(r.map(x => x.uuid), ['u5']);
  assert.equal(ara._onbellek.get(f2).mesajlar.length, 3);
});

test('oturum-ara: katla ana süreçte ve arayüzde aynı; parça kısaltılır', async () => {
  const { katla } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'oturum-listesi-duzen.js')).href);
  for (const m of ['IŞIK ılık İnce', 'Çağrı ÖĞÜŞ âşık', 'Ünicode 漢字 😀 ß', '']) assert.equal(ara.katla(m), katla(m));
  const p = ara.parcaCikar(`${'a'.repeat(100)} bulunan ${'b'.repeat(200)}`, 101, 7);
  assert.ok(p.startsWith('…') && p.endsWith('…') && p.includes('bulunan'));
});

test('oturumlar: görev oturumu işareti; sondaki özel ad; adYaz ve boş adla varsayılana dönüş', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-'));
  dokum(kok, 'gorev', [ben('Kütüphane öneki\n\n[Cihaz Köprüsü] "Mac" cihazından görev #42\nBaşlık: Rapor derle\n\nmetin', 'u1')]);
  dokum(kok, 'rutin', [ben('[Cihaz Köprüsü] Rutin görev #7 (zamanı gelince kendiliğinden oluştu)\nBaşlık: Sabah özeti\n\nx', 'u1')]);
  dokum(kok, 'elle', [ben('[Cihaz Köprüsü] Gönderdiğin görevin raporu geldi. Oku', 'u1')]);
  // Büyük döküm: özel ad baştaki 256 KB'ın dışında, sonda.
  const buyuk = dokum(kok, 'buyuk', [ben('Uzun oturum', 'u1'), ...Array.from({ length: 300 }, (_, i) => o('x'.repeat(1000) + i, `a${i}`))]);
  fs.appendFileSync(buyuk, satir({ type: 'custom-title', customTitle: 'Yeni ad', sessionId: 'buyuk' }));
  const l = Object.fromEntries(oturumlar.listele({ dizin: kok }).map(x => [x.id, x]));
  assert.equal(l.gorev.gorev, true);
  assert.equal(l.gorev.baslik, 'Kütüphane öneki', 'başlık her zamanki gibi');
  assert.equal(l.rutin.gorev, true);
  assert.equal(l.rutin.baslik, 'Sabah özeti');
  assert.equal(l.elle.gorev, false, 'rapor iletisi görev istemi değil');
  assert.equal(l.buyuk.baslik, 'Yeni ad', 'sondaki özel ad okunur');
  assert.equal(oturumlar.adYaz('gorev', '  Haftalık   rapor ', { dizin: kok }), 'Haftalık rapor');
  assert.equal(oturumlar.listele({ dizin: kok }).find(x => x.id === 'gorev').baslik, 'Haftalık rapor');
  assert.equal(oturumlar.adYaz('gorev', '', { dizin: kok }), 'Kütüphane öneki', 'boş ad ilk başlığa döner');
  const son = fs.readFileSync(path.join(kok, '-p-proje', 'gorev.jsonl'), 'utf8').trim().split('\n').pop();
  assert.deepEqual(JSON.parse(son), { type: 'custom-title', customTitle: 'Kütüphane öneki', sessionId: 'gorev' }, "/rename ile aynı satır (servis telefona iletir)");
  assert.throws(() => oturumlar.adYaz('../x', 'a', { dizin: kok }));
  assert.throws(() => oturumlar.adYaz('yok', 'a', { dizin: kok }));
});
