// Tezgâh ürün görselleri testleri (ana/tezgah-gorsel.js): veri şeması, 1:1 kare kırpma (Dolap oranı), beyaz zemin,
// parlaklık düzeltme, sıralama, kapak seçme, çöp kutusuna taşıyarak silme, Dolap sırasıyla dışa aktarma ve IPC.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tz = require('../ana/istasyon-tezgah');
const g = require('../ana/tezgah-gorsel');

const sharp = require(path.join(os.homedir(), 'tezgah', 'node_modules', 'sharp'));

function geciciDizin() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tezgah-gorsel-test-'));
}

function copeTasiDizin(dizin) {
  if (!dizin || !fs.existsSync(dizin)) return;
  const cop = path.join(os.homedir(), '.Trash', `${ path.basename(dizin) }-${ Date.now() }-${ Math.random().toString(36).slice(2, 6) }`);
  fs.renameSync(dizin, cop);
}

// Gri zemin (180,180,180) ortasında renkli ürün karesi olan dikdörtgen (200x120) örnek fotoğraf üretir.
async function ornekFotoUret(hedefYol, { en = 200, boy = 120, icRenk = [40, 90, 160], zemin = [185, 185, 185] } = {}) {
  const buf = Buffer.alloc(en * boy * 3);
  for (let y = 0; y < boy; y++) {
    for (let x = 0; x < en; x++) {
      const ortada = x >= en * 0.3 && x < en * 0.7 && y >= boy * 0.25 && y < boy * 0.75;
      const renk = ortada ? icRenk : zemin;
      const o = (y * en + x) * 3;
      buf[o] = renk[0]; buf[o + 1] = renk[1]; buf[o + 2] = renk[2];
    }
  }
  await sharp(buf, { raw: { width: en, height: boy, channels: 3 } }).png().toFile(hedefYol);
  return hedefYol;
}

test('veri şeması: ürün kodu doğrulaması, kırpma/parlaklık sınırları ve kapak geri dönüşü', () => {
  assert.equal(tz.gorsel, g);
  assert.equal(g.kodDogrula('KLV-0026'), 'KLV-0026');
  assert.equal(g.kodDogrula('  mou_0193 '), 'mou_0193');
  for (const kotu of ['', '../kacis', 'a/b', '.gizli', '-bas', 'a'.repeat(61), null, 42]) {
    assert.throws(() => g.kodDogrula(kotu));
  }
  assert.deepEqual(g.kirpmaNormal({ x: -5, y: 2, boy: 0.01 }), { x: 0, y: 1, boy: 0.1 });
  assert.deepEqual(g.kirpmaNormal({}), { x: 0.5, y: 0.5, boy: 1 });

  const s = g.semaDogrula({
    ad: '  Logitech G Pro X  ',
    kapak: 'olmayan',
    fotolar: [
      { id: 'f1', ad: 'on.jpg', kaynak: 'kaynak/f1.jpg', islendi: 'islendi/f1.jpg', kirpma: { x: 0.2, y: 0.8, boy: 0.6 }, parlaklik: 150, beyazZemin: 1, boyut: 1200 },
      { id: 'f1', ad: 'tekrar.jpg', kaynak: 'kaynak/f1.jpg', islendi: 'islendi/f1.jpg' },
      { id: '../kotu', kaynak: 'kaynak/x.jpg', islendi: 'islendi/x.jpg' },
      { id: 'f2', kaynak: '../kacis.jpg', islendi: 'islendi/f2.jpg' },
      { id: 'f3', ad: 'arka.jpg', kaynak: 'kaynak/f3.jpg', islendi: 'islendi/f3.jpg', parlaklik: -140, beyazZemin: 0 },
    ],
  }, 'KLV-0026');

  assert.equal(s.surum, 1);
  assert.equal(s.kod, 'KLV-0026');
  assert.equal(s.ad, 'Logitech G Pro X');
  assert.deepEqual(s.fotolar.map(f => f.id), ['f1', 'f3']);
  assert.equal(s.kapak, 'f1');
  assert.equal(s.fotolar[0].parlaklik, 100);
  assert.equal(s.fotolar[0].beyazZemin, true);
  assert.deepEqual(s.fotolar[0].kirpma, { x: 0.2, y: 0.8, boy: 0.6 });
  assert.equal(s.fotolar[1].parlaklik, -100);
  assert.equal(s.fotolar[1].beyazZemin, false);
});

test('fotoğraf ekleme, sıralama, kapak seçme ve silinen fotoğrafı ~/.Trash altına taşıma', async () => {
  const tmp = geciciDizin();
  try {
    const koku = path.join(tmp, 'urunler');
    const copKoku = path.join(tmp, 'cop');
    const girdi = path.join(tmp, 'girdi');
    fs.mkdirSync(girdi, { recursive: true });
    const p1 = await ornekFotoUret(path.join(girdi, 'bir.png'), { icRenk: [200, 40, 40] });
    const p2 = await ornekFotoUret(path.join(girdi, 'iki.png'), { icRenk: [40, 180, 60] });
    const p3 = await ornekFotoUret(path.join(girdi, 'uc.png'), { icRenk: [40, 70, 210] });

    await g.urunAc('KLV-0026', { ad: 'Mekanik Klavye', koku });
    const eklenen = await g.fotoEkle('KLV-0026', [p1, p2, p3], { koku });
    assert.equal(eklenen.urun.fotolar.length, 3);
    assert.equal(eklenen.urun.kapak, 'f1');
    assert.equal(eklenen.fotolar[0].kapakMi, true);

    // Kapak değiştirme: f3 kapak olur
    const kapakli = g.kapakSec('KLV-0026', 'f3', { koku });
    assert.equal(kapakli.urun.kapak, 'f3');
    assert.equal(kapakli.fotolar.find(f => f.id === 'f3').kapakMi, true);

    // Sıralama: f2, f3, f1
    const sirali = g.sirala('KLV-0026', ['f2', 'f3', 'f1'], { koku });
    assert.deepEqual(sirali.fotolar.map(f => f.id), ['f2', 'f3', 'f1']);
    assert.equal(sirali.urun.kapak, 'f3');

    // Kapak olan f3 silindiğinde dosyaları çöpe taşınır, kapak ilk sıradaki f2'ye düşer
    const kalan = g.fotoSil('KLV-0026', 'f3', { koku, copKoku });
    assert.deepEqual(kalan.fotolar.map(f => f.id), ['f2', 'f1']);
    assert.equal(kalan.urun.kapak, 'f2');
    assert.ok(fs.readdirSync(copKoku).length >= 2);
  } finally {
    copeTasiDizin(tmp);
  }
});

test('düzenleme: 1:1 kare kırpma (Dolap oranı), parlaklık düzeltme ve beyaz zemin temizleme', async () => {
  const tmp = geciciDizin();
  try {
    const koku = path.join(tmp, 'urunler');
    const kaynakFoto = await ornekFotoUret(path.join(tmp, 'dikdortgen.png'), {
      en: 200, boy: 120, icRenk: [50, 100, 150], zemin: [190, 190, 190],
    });
    const ilk = await g.fotoEkle('MOU-0193', [kaynakFoto], { koku });
    const islendiYol = ilk.fotolar[0].islendiYolu;

    // 200x120 dikdortgen -> 120x120 1:1 kare kırpılmış olmalı
    const meta1 = await sharp(islendiYol).metadata();
    assert.equal(meta1.width, 120);
    assert.equal(meta1.height, 120);

    // boy: 0.5 ile yakınlaştırma -> 60x60 1:1 kare
    await g.duzenle('MOU-0193', 'f1', { kirpma: { x: 0.5, y: 0.5, boy: 0.5 } }, { koku });
    const meta2 = await sharp(islendiYol).metadata();
    assert.equal(meta2.width, 60);
    assert.equal(meta2.height, 60);

    // Parlaklık karşılaştırması: -50 ile +50
    await g.duzenle('MOU-0193', 'f1', { kirpma: { x: 0.5, y: 0.5, boy: 1 }, parlaklik: -50, beyazZemin: false }, { koku });
    const koyu = await sharp(islendiYol).raw().toBuffer();
    await g.duzenle('MOU-0193', 'f1', { kirpma: { x: 0.5, y: 0.5, boy: 1 }, parlaklik: 50, beyazZemin: false }, { koku });
    const acik = await sharp(islendiYol).raw().toBuffer();
    const ort = buf => buf.reduce((a, b) => a + b, 0) / buf.length;
    assert.ok(ort(acik) > ort(koyu) + 40, `parlaklık artmalı: ${ ort(koyu) } -> ${ ort(acik) }`);

    // Beyaz zemin: gri kenar pikselleri #FFFFFF olurken ortadaki renkli ürün korunur
    await g.duzenle('MOU-0193', 'f1', { kirpma: { x: 0.5, y: 0.5, boy: 1 }, parlaklik: 0, beyazZemin: true }, { koku });
    const { data, info } = await sharp(islendiYol).raw().toBuffer({ resolveWithObject: true });
    // Sol-üst köşe (zemin) bembeyaz olmalı
    assert.ok(data[0] >= 250 && data[1] >= 250 && data[2] >= 250, `köşe beyaz değil: ${ data[0] },${ data[1] },${ data[2] }`);
    // Merkez piksel (ürün) renkli kalmalı
    const merkez = ((info.height >> 1) * info.width + (info.width >> 1)) * info.channels;
    assert.ok(data[merkez] < 100 && data[merkez + 2] > 120, `merkez ürün bozuldu: ${ data[merkez] },${ data[merkez + 1] },${ data[merkez + 2] }`);
  } finally {
    copeTasiDizin(tmp);
  }
});

test('Dolap dışa aktarma: kapak 01 sırada, diğerleri sırayla yazılır; yapay zekâ düğmesi yakında döner', async () => {
  const tmp = geciciDizin();
  try {
    const koku = path.join(tmp, 'urunler');
    const copKoku = path.join(tmp, 'cop');
    const p1 = await ornekFotoUret(path.join(tmp, '1.png'), { icRenk: [120, 30, 30] });
    const p2 = await ornekFotoUret(path.join(tmp, '2.png'), { icRenk: [30, 120, 30] });
    const p3 = await ornekFotoUret(path.join(tmp, '3.png'), { icRenk: [30, 30, 120] });

    await g.fotoEkle('KLV-0099', [p1, p2, p3], { koku });
    g.sirala('KLV-0099', ['f3', 'f1', 'f2'], { koku });
    g.kapakSec('KLV-0099', 'f2', { koku });

    const akt = await g.disaAktar('KLV-0099', { koku, copKoku });
    assert.equal(akt.dosyalar.length, 3);
    assert.deepEqual(akt.dosyalar.map(d => d.ad), [
      '01-KLV-0099-kapak.jpg',
      '02-KLV-0099.jpg',
      '03-KLV-0099.jpg',
    ]);
    assert.deepEqual(akt.dosyalar.map(d => d.id), ['f2', 'f3', 'f1']);
    for (const d of akt.dosyalar) assert.ok(fs.existsSync(d.yol));

    const ai = g.aiUret();
    assert.equal(ai.yakinda, true);
    assert.ok(ai.mesaj.length > 5);

    const araclar = g.aracDurumu();
    assert.equal(araclar.sharp.kurulu, true);
    assert.equal(araclar.rembg.indirmeGerekli, true);
  } finally {
    copeTasiDizin(tmp);
  }
});

test('IPC kanalları: tezgah-gorsel-* uçları ve medya izinleri', async () => {
  const tmp = geciciDizin();
  try {
    const koku = path.join(tmp, 'urunler');
    const copKoku = path.join(tmp, 'cop');
    const p1 = await ornekFotoUret(path.join(tmp, 'ipc.png'));
    const kanallar = {};
    const izinler = new Set();
    let gosterilen = null;

    tz.gorselIpcBagla({
      ipcMain: { handle: (ad, fn) => { kanallar[ad] = (...a) => fn({}, ...a); } },
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [p1] }) },
      pencere: () => ({}),
      shell: { showItemInFolder: y => { gosterilen = y; } },
      izinVer: y => izinler.add(y),
      koku,
      copKoku,
    });

    const acilan = await kanallar['tezgah-gorsel-ac']('KLV-0010', 'Test Klavye');
    assert.equal(acilan.urun.kod, 'KLV-0010');
    const secilen = await kanallar['tezgah-gorsel-sec']('KLV-0010');
    assert.equal(secilen.fotolar.length, 1);
    assert.ok(izinler.has(secilen.fotolar[0].islendiYolu));

    const liste = await kanallar['tezgah-gorsel-liste']();
    assert.equal(liste.length, 1);
    assert.equal(liste[0].fotoSayisi, 1);

    const aktarim = await kanallar['tezgah-gorsel-disa-aktar']('KLV-0010');
    assert.equal(aktarim.dosyalar.length, 1);
    await kanallar['tezgah-gorsel-finder']('KLV-0010', 'dolap');
    assert.ok(gosterilen.endsWith(path.join('KLV-0010', 'dolap')));
  } finally {
    copeTasiDizin(tmp);
  }
});

test('arayüz ve önyükleme bağlantısı: Ürün görselleri kartı, 1:1 kırpma, beyaz zemin, parlaklık, Yakında ve tek ana eylem', () => {
  const ekranKod = fs.readFileSync(path.join(__dirname, '..', 'arayuz', 'ekranlar', 'istasyon-tezgah.js'), 'utf8');
  const onyukleKod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'onyukle.js'), 'utf8');
  const anaKod = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');

  for (const kanal of [
    'tezgahGorselListe', 'tezgahGorselAc', 'tezgahGorselEkle', 'tezgahGorselSec',
    'tezgahGorselDuzenle', 'tezgahGorselSirala', 'tezgahGorselKapak', 'tezgahGorselSil',
    'tezgahGorselDisaAktar', 'tezgahGorselAiUret', 'tezgahGorselFinder',
  ]) {
    assert.ok(onyukleKod.includes(kanal), `onyukle.js içinde ${ kanal } olmalı`);
  }
  assert.ok(anaKod.includes('istasyonTezgah.gorselIpcBagla'), 'ana.js gorselIpcBagla bağlamalı');

  for (const oznitelik of [
    'data-tg-kart', 'data-tg-damla', 'data-tg-foto-sec', 'data-tg-yon',
    'data-tg-kapak', 'data-tg-sil', 'data-tg-boy', 'data-tg-x', 'data-tg-y',
    'data-tg-parlaklik', 'data-tg-beyaz', 'data-tg-ai', 'data-tg-aktar',
  ]) {
    assert.ok(ekranKod.includes(oznitelik), `ekran içinde ${ oznitelik } olmalı`);
  }
  // Ekran başına tek ana eylem: yalnız Dolap için dışa aktar düğmesi "dugme ana" sınıfını taşır
  const anaDugmeler = ekranKod.match(/dugme ana\b/g) || [];
  assert.equal(anaDugmeler.length, 1);
});

