'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const not = require('../ana/oturum-not');
const kutuphane = require('../ana/oturum-kutuphane');
const { arsivKur } = require('../ana/oturum-arsiv');

const GUN = 24 * 3600 * 1000;
const IYI = `---
oturum: x
cwd: /p/proje
tarih: 2026-01-01
durum: arsiv
---
# Başlık

## Hedef
- Oturum arşivi modülünü masaustu/ana/oturum-arsiv.js içinde yazmak
## Kullanıcı kararları ve düzeltmeleri
- Kullanıcı kuralı: ham oturum saklanmaz, yalnız nitelikli özet kalır
- Kullanıcı kararı: devir aynı sohbet sayfasında sürer
## Yapılanlar
- masaustu/ana/oturum-not.js kalite kapısı yazıldı
- masaustu/ana/oturum-kutuphane.js ile kütüphane ekleme yapıldı
- Tur sınırı 20 oturum olarak ayarlandı
- Testler eklendi ve geçti
- Duman düzeneği çalıştırıldı
- Ayar anahtarları eklendi
## Açık işler
- Ekran görüntüsü kontrolü yapılacak
- Telefon tarafı denenecek
## Ölçülmüş değerler / tuzaklar
- 15 GB oturum klasörü ölçüldü
- Tuzak: edit_file aynı argümanla tekrar denenirse döngü bekçisi durdurur
`;

function kur(ayarlar = {}) {
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'arsiv-'));
  const kok = path.join(k, 'projects'), dizin = path.join(k, 'ayar'), devir = path.join(k, 'devir');
  fs.mkdirSync(path.join(kok, 'p1'), { recursive: true });
  const t = { simdi: 100 * GUN, acik: new Set(), sabit: new Set(), uretim: 0 };
  const a = arsivKur({
    dizin, devirDizini: devir, kokler: () => [kok], acik: () => t.acik, sabit: () => t.sabit, simdi: () => t.simdi, ayar: () => ayarlar,
    uret: async () => { t.uretim++; return { metin: IYI }; }, kutuphaneYaz: async () => ({ id: 'k1' }),
  });
  t.kok = kok; t.dizin = dizin; t.devir = devir; t.a = a;
  t.oturum = (id, gunOnce, kullanici = 5) => {
    const d = path.join(kok, 'p1', `${id}.jsonl`);
    const satirlar = [];
    for (let i = 0; i < kullanici; i++) {
      satirlar.push(JSON.stringify({ type: 'user', message: { role: 'user', content: `mesaj numarası ${i} yeterince uzun` }, timestamp: '2026-01-01T00:00:00Z' }));
      satirlar.push(JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: `yanıt ${i}` }] }, timestamp: '2026-01-01T00:00:01Z' }));
    }
    fs.writeFileSync(d, satirlar.join('\n') + '\n');
    const z = (t.simdi - gunOnce * GUN) / 1000;
    fs.utimesSync(d, z, z);
    return d;
  };
  return t;
}

test('kalite kapısı: iyi not geçer, zayıf ve boş geçmez', () => {
  assert.strictEqual(not.notKalitesi(IYI, { kullaniciMesaji: 5 }).gecti, true);
  assert.strictEqual(not.notKalitesi('').gecti, false);
  const zayif = '## Hedef\n- Çeşitli işler yapıldı\n## Yapılanlar\n- Bazı değişiklikler yapıldı\n';
  const r = not.notKalitesi(zayif);
  assert.strictEqual(r.gecti, false);
  assert.ok(r.nedenler.length >= 2);
  assert.strictEqual(not.notKalitesi(IYI.replace('Ö', 'Ã–')).gecti, false);
});

test('7 gün sınırı: yeni oturum kalır, eski nota çevrilip silinir', async () => {
  const t = kur();
  const yeni = t.oturum('yeni1', 2), eski = t.oturum('eski1', 9);
  const r = await t.a.tur({ gun: 7 });
  assert.strictEqual(r.arsiv, 1);
  assert.ok(fs.existsSync(yeni));
  assert.ok(!fs.existsSync(eski));
  assert.ok(fs.existsSync(path.join(t.devir, 'eski1.md')));
  assert.strictEqual(t.a.satirlar()[0].arsiv, true);
});

test('sabitlenmiş oturum: günlük tur ve "N günden eskileri temizle" silmez', async () => {
  const t = kur();
  const sabit = t.oturum('sabit1', 30), eski = t.oturum('eski4', 30);
  t.sabit.add('sabit1');
  const r = await t.a.tur({ gun: 7 });
  assert.strictEqual(r.arsiv, 1);
  assert.ok(fs.existsSync(sabit));
  assert.ok(!fs.existsSync(eski));
  await t.a.temizleGunden(1);
  assert.ok(fs.existsSync(sabit));
  assert.strictEqual(t.uretim, 1, 'sabitlenmiş oturumdan not bile üretilmez');
});

test('not yoksa silme: üretim başarısızsa kayıt kalır', async () => {
  const t = kur();
  const eski = t.oturum('eski2', 10);
  const a = arsivKur({ dizin: t.dizin, devirDizini: t.devir, kokler: () => [t.kok], simdi: () => t.simdi, uret: async () => ({ hata: 'model-yok' }) });
  const r = await a.tur({ gun: 7 });
  assert.strictEqual(r.uretilemedi, 1);
  assert.ok(fs.existsSync(eski));
});

test('zayıf not: silinmez ve "zayıf" işaretlenir', async () => {
  const t = kur();
  const eski = t.oturum('eski3', 10);
  const a = arsivKur({ dizin: t.dizin, devirDizini: t.devir, kokler: () => [t.kok], simdi: () => t.simdi, uret: async () => ({ zayif: true, nedenler: ['kisa'] }) });
  const r = await a.tur({ gun: 7 });
  assert.strictEqual(r.zayif, 1);
  assert.ok(fs.existsSync(eski));
  assert.ok(a.zayifKimlikleri().has('eski3'));
});

test('çalışan oturum korunur', async () => {
  const t = kur();
  const eski = t.oturum('acik1', 30);
  t.acik.add('acik1');
  await t.a.tur({ gun: 7 });
  assert.ok(fs.existsSync(eski));
  assert.strictEqual((await t.a.kullaniciSil('acik1')).durum, 'acik');
  assert.ok(fs.existsSync(eski));
});

test('tur sınırı: en çok 20 oturum', async () => {
  const t = kur();
  for (let i = 0; i < 25; i++) t.oturum(`o${i}`, 10 + i);
  const r = await t.a.tur({ gun: 7 });
  assert.strictEqual(r.arsiv, 20);
  assert.strictEqual(fs.readdirSync(path.join(t.kok, 'p1')).length, 5);
});

test('değersiz oturum: not üretilmez, tek satırlık kayıt', async () => {
  const t = kur();
  const d = t.oturum('bos1', 10, 1);
  const r = await t.a.tur({ gun: 7 });
  assert.strictEqual(r.degersiz, 1);
  assert.strictEqual(t.uretim, 0);
  assert.ok(!fs.existsSync(d));
});

test('Sil düğmesi akışı: not üretip siler, notsuz seçenek yalnız siler', async () => {
  const t = kur();
  const a1 = t.oturum('sil1', 1), a2 = t.oturum('sil2', 1);
  t.simdi += 3600 * 1000; // yeni yazma eşiği geçsin
  assert.strictEqual((await t.a.kullaniciSil('sil1', { notUret: true })).durum, 'arsiv');
  assert.ok(!fs.existsSync(a1));
  assert.strictEqual((await t.a.kullaniciSil('sil2', { notUret: false })).durum, 'silindi');
  assert.ok(!fs.existsSync(a2));
});

test('devir: not + yeni oturum yanıtı sonrası eski kayıt silinir; açıksa bekler; not bozuksa silinmez', async () => {
  const t = kur();
  const eski = t.oturum('dev1', 0);
  t.simdi += 3600 * 1000;
  fs.mkdirSync(t.devir, { recursive: true });
  assert.strictEqual((await t.a.devirArsivle({ eskiId: 'dev1', yeniId: 'yeni9' })).durum, 'not-bozuk');
  assert.ok(fs.existsSync(eski));
  fs.writeFileSync(path.join(t.devir, 'dev1.md'), IYI);
  t.acik.add('dev1');
  assert.strictEqual((await t.a.devirArsivle({ eskiId: 'dev1', yeniId: 'yeni9' })).durum, 'bekle');
  t.acik.delete('dev1');
  assert.strictEqual((await t.a.devirArsivle({ eskiId: 'dev1', yeniId: 'yeni9' })).durum, 'devredildi');
  assert.ok(!fs.existsSync(eski));
  assert.strictEqual(t.a.satirlar()[0].devredildi, 'yeni9');
  assert.strictEqual(t.uretim, 0);
});

test('kütüphane: kalıcı bilgi eklenir, tekrar eklenmez', async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kut-'));
  let yazilan = 0;
  const yaz = async () => { yazilan++; return { id: 'k1' }; };
  const r1 = await kutuphane.kutuphaneyeEkle({ not: IYI, cwd: '/p/proje' }, { dizin, yazIslev: yaz });
  assert.strictEqual(r1.durum, 'eklendi');
  const r2 = await kutuphane.kutuphaneyeEkle({ not: IYI, cwd: '/p/proje' }, { dizin, yazIslev: yaz });
  assert.strictEqual(r2.durum, 'ayni');
  assert.strictEqual(yazilan, 1);
  const gecici = IYI.replace(/## Kullanıcı kararları[\s\S]*?## Yapılanlar/, '## Kullanıcı kararları ve düzeltmeleri\n- Bugün kota doldu, yarın devam edilecek\n## Yapılanlar');
  assert.ok(kutuphane.kaliciMaddeler(gecici).every(m => !/kota/.test(m)));
});

test('elle silme 10 dakika sınırına takılmaz', async () => {
  const t = kur();
  const d = t.oturum('taze1', 0); // şu an yazılmış kayıt
  assert.strictEqual((await t.a.kullaniciSil('taze1', { notUret: false })).durum, 'silindi');
  assert.ok(!fs.existsSync(d));
  t.acik.add('taze2'); t.oturum('taze2', 0);
  assert.strictEqual((await t.a.kullaniciSil('taze2', { notUret: false })).durum, 'acik');
});
