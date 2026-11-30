'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const kategori = require('../ana/oturum-kategori');
const { arsivKur } = require('../ana/oturum-arsiv');
const { arsivBagla } = require('../ana/oturum-arsiv-bagla');
// Kural testleri kişisel kategori sözlüğüne göre yazılmış; açık kaynak kopyada yalnız genel ("Diğer") sözlük var, bu testler atlanır.
const SOZLUK = require('../ana/oturum-kategori-sozluk.json');
const KISISEL_YOK = SOZLUK.kategoriler.length < 2 && 'kişisel kategori sözlüğü yok (yalnız genel sözlük)';

const IYI_NOT = `---
oturum: kil1
cwd: /Users/kullanici/Desktop/161 - Demofilm-ORHAN
tarih: 2026-10-25T10:00:00.000Z
---
# 161 Demofilm Reels kurgu ve ses senkronu

## Hedef
- 161 Demofilm Premiere projesinde Reels 01 kesimini ve ses senkronunu tamamlamak
## Kullanıcı kararları ve düzeltmeleri
- Müzik geçişi 12. saniyede sert kesim yerine 8 kare çapraz geçiş olacak
## Yapılanlar
- \`/Users/kullanici/Desktop/161 - Demofilm-ORHAN/demofilm.prproj\` içinde Reels 01 sekansı düzenlendi
- Ses kanalları -14 LUFS değerine dengelendi
## Açık işler
- Son renk kontrolü yapılacak
## Ölçülmüş değerler / tuzaklar
- Toplam süre 38.4 sn, 1080x1920 25 fps olarak doğrulandı
`;

function geciciDizin(onek = 'not-kat-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), onek));
}

function ornekOturumYaz(kok, id, cwd = '/Users/kullanici/cihaz-koprusu-wt/havuz-test') {
  const p = path.join(kok, 'p1');
  fs.mkdirSync(p, { recursive: true });
  const dosya = path.join(p, `${id}.jsonl`);
  const satirlar = [];
  for (let i = 0; i < 4; i++) {
    satirlar.push(JSON.stringify({ type: 'user', cwd, message: { content: `Havuz birlestir ve worktree dagit adimi ${i}: durumu kontrol et` } }));
    satirlar.push(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: `Tamamlandi ${i}` }] } }));
  }
  fs.writeFileSync(dosya, satirlar.join('\n') + '\n');
  const eski = Date.now() - 12 * 86400 * 1000;
  fs.utimesSync(dosya, eski / 1000, eski / 1000);
  return dosya;
}

test('oturum-kategori: surumlu sema, atomik yazma ve telefon alt konusu birlesimi', { skip: KISISEL_YOK }, () => {
  const dizin = geciciDizin();
  assert.deepStrictEqual(kategori.oku(dizin), { surum: 1, kayitlar: {} });

  const yol1 = '/ornek/devir/a1.md';
  const r1 = kategori.ata(dizin, yol1, { kategori: 'Bridg3 / altyapı', alt_konu: 'telefon' });
  assert.deepStrictEqual(r1, { kategori: 'Bridg3 / altyapı', alt_konu: 'telefon uygulaması' });
  assert.deepStrictEqual(kategori.bul(dizin, yol1), { kategori: 'Bridg3 / altyapı', alt_konu: 'telefon uygulaması' });

  const ham = JSON.parse(fs.readFileSync(path.join(dizin, 'oturum-kategori.json'), 'utf8'));
  assert.strictEqual(ham.surum, 1);
  assert.deepStrictEqual(ham.kayitlar[yol1], { kategori: 'Bridg3 / altyapı', alt_konu: 'telefon uygulaması' });
  assert.strictEqual(fs.readdirSync(dizin).filter(a => a.endsWith('.tmp')).length, 0);

  const r2 = kategori.ata(dizin, '/ornek/devir/a2.md', { kategori: 'Bilinmeyen Kategori', alt_konu: '' });
  assert.deepStrictEqual(r2, { kategori: 'Diğer', alt_konu: 'Genel' });
});

test('iceAktar: ilk acilista kategoriler.json aktarilir, telefon birlesir, mevcut kayit ezilmez', { skip: KISISEL_YOK }, () => {
  const dizin = geciciDizin();
  const kaynak = path.join(dizin, 'kaynak-kategoriler.json');
  fs.writeFileSync(kaynak, JSON.stringify([
    { oturum: 'o1', baslik: 'Telefon cekmecesi', kategori: 'Bridg3 / altyapı', alt_konu: 'telefon', dosya: '/d/o1.md' },
    { oturum: 'o2', baslik: 'Demofilm Reels', kategori: 'Video kurgu', alt_konu: '161 Demofilm', dosya: '/d/o2.md' },
  ]));

  assert.deepStrictEqual(kategori.iceAktar(dizin, path.join(dizin, 'olmayan.json')), { durum: 'kaynak-yok', eklenen: 0 });
  const ilk = kategori.iceAktar(dizin, kaynak);
  assert.deepStrictEqual(ilk, { durum: 'aktarildi', eklenen: 2 });
  assert.deepStrictEqual(kategori.bul(dizin, '/d/o1.md'), { kategori: 'Bridg3 / altyapı', alt_konu: 'telefon uygulaması' });
  assert.deepStrictEqual(kategori.bul(dizin, '/d/o2.md'), { kategori: 'Video kurgu', alt_konu: '161 Demofilm' });

  kategori.ata(dizin, '/d/o1.md', { kategori: 'Diğer', alt_konu: 'Sistem' });
  const ikinci = kategori.iceAktar(dizin, kaynak);
  assert.deepStrictEqual(ikinci, { durum: 'mevcut', eklenen: 0 });
  assert.deepStrictEqual(kategori.bul(dizin, '/d/o1.md'), { kategori: 'Diğer', alt_konu: 'Sistem' });
});

test('siniflandir: modelsiz kuralla kategori verir, emin degilse Diger doner', { skip: KISISEL_YOK }, () => {
  assert.deepStrictEqual(
    kategori.siniflandir({ metin: IYI_NOT }),
    { kategori: 'Video kurgu', alt_konu: '161 Demofilm' }
  );
  assert.deepStrictEqual(
    kategori.siniflandir({ cwd: '/Users/kullanici/Ornekapp', baslik: 'Paddle webhook ve abonelik odeme testi', hedef: 'Paddle checkout akisini dogrulamak' }),
    { kategori: 'Ornekapp / Site', alt_konu: 'Paddle ve ödeme' }
  );
  assert.deepStrictEqual(
    kategori.siniflandir({ cwd: '/Users/kullanici', baslik: 'Kisa deneme notu', hedef: 'Merak edilen genel bir soruya bakmak' }),
    { kategori: 'Diğer', alt_konu: 'Genel' }
  );
});

test('arsivleme ve IPC: yeni not kuralla siniflanir, okundu notlari okunur, sag tik atamasi kaydedilir', { skip: KISISEL_YOK }, async () => {
  const dizin = geciciDizin('arsiv-kat-');
  const devir = path.join(dizin, 'devir');
  const kok = path.join(dizin, 'claude');
  fs.mkdirSync(devir, { recursive: true });

  ornekOturumYaz(kok, 'ot1');
  const havuzNot = IYI_NOT
    .replace('oturum: kil1', 'oturum: ot1')
    .replace('/Users/kullanici/Desktop/161 - Demofilm-ORHAN', '/Users/kullanici/cihaz-koprusu-wt/havuz-test')
    .replace('# 161 Demofilm Reels kurgu ve ses senkronu', '# Bridg3 havuz birlestir ve worktree dagitimi')
    .replace('161 Demofilm Premiere projesinde Reels 01 kesimini ve ses senkronunu tamamlamak', 'Bridg3 is havuzu ve worktree birlestirme akisini duzeltmek');

  const bag = arsivBagla({
    veri: { AYAR_DIZINI: dizin, ayarOku: () => ({}) },
    sohbetler: new Map(),
    cliKayit: () => null,
    kokler: () => [kok],
    ayar: () => ({ oturumArsivGun: 7 }),
    devirDizini: devir,
    kategoriKaynak: false,
    uret: async () => ({ metin: havuzNot, baslik: 'Bridg3 havuz birlestir ve worktree dagitimi' }),
  });

  const turSonuc = await bag.arsiv.tur({ gun: 7 });
  assert.strictEqual(turSonuc.arsiv, 1);
  const ot1Yol = path.join(devir, 'ot1.md');
  assert.deepStrictEqual(kategori.bul(dizin, ot1Yol), { kategori: 'Bridg3 / altyapı', alt_konu: 'havuz' });

  // Basliksiz .okundu.md dosyasi da devir/ veya oturum-arsiv.json degistirilmeden listelenir ve okunur.
  const okunduYol = path.join(devir, 'eski99.okundu.md');
  fs.writeFileSync(okunduYol, `---\noturum: eski99\ncwd: ${os.homedir()}\ntarih: 2026-10-26T12:00:00.000Z\n---\n\n## Hedef\nFodem sosyal medya kurgu planini cikarmak\n`);

  const kanallar = {};
  bag.ipcKur((ad, fn) => { kanallar[ad] = fn; });

  const veri = await kanallar['oturum-not-kategoriler']();
  assert.strictEqual(veri.kategoriler.length, 6);
  assert.strictEqual(veri.notlar.length, 2);
  const okunduKayit = veri.notlar.find(n => n.id === 'eski99.okundu');
  assert.ok(okunduKayit);
  assert.strictEqual(okunduKayit.kategori, 'Müşteri ve içerik projeleri');
  assert.strictEqual(okunduKayit.alt_konu, 'Fodem');
  assert.match(okunduKayit.baslik, /Fodem/);

  const kart = await kanallar['oturum-arsiv-not']('eski99.okundu');
  assert.ok(kart && kart.metin.includes('Fodem'));
  const devam = await kanallar['arsiv-notuyla-yeni']('eski99.okundu');
  assert.ok(devam && devam.istem.includes('Fodem'));

  // Sag tikla elle kategori degistirme kayda yazar; gecersiz yol reddedilir.
  assert.strictEqual(await kanallar['oturum-not-kategori-ata']('../kacis', { kategori: 'Diğer', alt_konu: 'Genel' }), null);
  const yeniKat = await kanallar['oturum-not-kategori-ata']('eski99.okundu', { kategori: 'Video kurgu', alt_konu: 'Klip kurgusu' });
  assert.deepStrictEqual(yeniKat, { kategori: 'Video kurgu', alt_konu: 'Klip kurgusu' });
  assert.deepStrictEqual(kategori.bul(dizin, okunduYol), { kategori: 'Video kurgu', alt_konu: 'Klip kurgusu' });

  const arama = await kanallar['oturum-not-kategori-ara']('LUFS');
  assert.strictEqual(arama.length, 1);
  assert.strictEqual(arama[0].oturum, 'ot1');
});

test('arayuz saf mantigi: arama, kategori sayilari, alt konu gruplama ve tembel dilimleme', async () => {
  const duzen = await import('../arayuz/bilesen/oturum-not-kategori-duzen.js');
  const ornekler = [];
  for (let i = 1; i <= 55; i++) {
    ornekler.push({
      id: `n${i}`,
      baslik: `Not ${i}`,
      kategori: i <= 50 ? 'Video kurgu' : 'Diğer',
      alt_konu: i % 2 === 0 ? '161 Demofilm' : 'Klip kurgusu',
      guncel: i * 1000,
      cwd: '/Users/kullanici',
    });
  }
  const sayilar = duzen.kategoriSayilari(kategori.ANA_KATEGORILER, ornekler);
  assert.strictEqual(sayilar.get('Video kurgu'), 50);
  assert.strictEqual(sayilar.get('Diğer'), 5);

  const gruplar = duzen.notlariGrupla(ornekler, 'Video kurgu');
  assert.strictEqual(gruplar.length, 2);
  assert.strictEqual(gruplar[0].alt_konu, '161 Demofilm');
  assert.ok(gruplar[0].notlar[0].guncel > gruplar[0].notlar[1].guncel);

  const ilkDilim = duzen.dilimliGruplar(gruplar, duzen.ILK_PARCA);
  assert.strictEqual(ilkDilim.gosterilen, 40);
  assert.strictEqual(ilkDilim.toplam, 50);

  const ikinciDilim = duzen.dilimliGruplar(gruplar, duzen.ILK_PARCA + duzen.EK_PARCA);
  assert.strictEqual(ikinciDilim.gosterilen, 50);

  const suzulen = duzen.notlariSuz(ornekler, 'olmayan-kelime', new Map([['n12', { parca: 'icerik eslesmesi' }]]));
  assert.strictEqual(suzulen.length, 1);
  assert.strictEqual(suzulen[0].id, 'n12');
  assert.strictEqual(suzulen[0].parca, 'icerik eslesmesi');
});

test('418 kayittan rastgele 50 ornekte ana kategori isabeti >= %80', { skip: KISISEL_YOK }, t => {
  if (!fs.existsSync(kategori.VARSAYILAN_KAYNAK)) {
    t.skip('kategoriler.json bu makinede yok');
    return;
  }
  const tum = JSON.parse(fs.readFileSync(kategori.VARSAYILAN_KAYNAK, 'utf8'))
    .filter(k => k?.dosya && fs.existsSync(k.dosya));
  assert.ok(tum.length >= 50);

  // Tekrarlanabilir rastgele ornekleme (Fisher-Yates, LCG tohum = 20261101)
  const kopya = [...tum];
  let tohum = 20261101;
  const rastgele = () => { tohum = (tohum * 1664525 + 1013904223) >>> 0; return tohum / 0x100000000; };
  for (let i = kopya.length - 1; i > 0; i--) {
    const j = Math.floor(rastgele() * (i + 1));
    [kopya[i], kopya[j]] = [kopya[j], kopya[i]];
  }
  const ornek50 = kopya.slice(0, 50);
  let dogru = 0;
  for (const k of ornek50) {
    const metin = fs.readFileSync(k.dosya, 'utf8');
    const tahmin = kategori.siniflandir({ baslik: k.baslik, metin });
    if (tahmin.kategori === k.kategori) dogru++;
  }
  const oran = dogru / ornek50.length;
  t.diagnostic(`50 rastgele kayitta ana kategori isabeti: ${dogru}/50 (%${(oran * 100).toFixed(1)})`);
  assert.ok(oran >= 0.8, `Beklenen >= %80, olculen: ${dogru}/50 (%${(oran * 100).toFixed(1)})`);
});
