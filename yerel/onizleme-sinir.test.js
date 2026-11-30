// onizleme.js sınır testleri: turu, gerekirMi ve hazirla. Ağ yok, gerçek süreç yok:
// hazirla'ya sahte calistir verilir, yalnız geçici klasörde sahte çıktı dosyası yazılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hazirla, gerekirMi, turu, GORSEL_ESIK, AKIS_ESIK } = require('./onizleme');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'onizleme-sinir-'));
const sahteDosya = (dizin, ad, boyut = 8) => {
  const yol = path.join(dizin, ad);
  fs.writeFileSync(yol, Buffer.alloc(boyut, 1));
  return yol;
};

test('eşik değerleri sabit: görsel 2 MB, akış 40 MB', () => {
  assert.equal(GORSEL_ESIK, 2 * 1000 * 1000);
  assert.equal(AKIS_ESIK, 40 * 1000 * 1000);
});

test('turu: uzantısız, noktalı, bilinmeyen ve uzantı gibi olmayan adlar null', () => {
  for (const ad of ['dosya', 'arsiv.tar.gz', 'belge.pdf', 'video.mp', 'foto.', '.jpg', 'x.JPG.exe']) {
    assert.equal(turu(ad), null, ad);
  }
  assert.equal(turu('kapak.jpg'), 'gorsel');
  assert.equal(turu('klip.mp4'), 'video');
  assert.equal(turu('ses.mp3'), 'ses');
});

test('turu: büyük harfli ve karışık harfli uzantı tanınır', () => {
  assert.equal(turu('FOTO.JPG'), 'gorsel');
  assert.equal(turu('FOTO.JpEg'), 'gorsel');
  assert.equal(turu('VIDEO.MP4'), 'video');
  assert.equal(turu('SES.Mp3'), 'ses');
  assert.equal(turu('KAPAK.HEIC'), 'gorsel');
});

test('turu: Türkçe karakterli adlar uzantıya göre tanınır', () => {
  assert.equal(turu('İstanbul Çekim.JPG'), 'gorsel');
  assert.equal(turu('çğışöü video.MP4'), 'video');
  assert.equal(turu('Şarkı ıı.m4a'), 'ses');
  assert.equal(turu('Ölçüm Tablosu.xlsx'), null);
});

test('turu: boş, null, undefined ve sayı girdilerde null', () => {
  for (const ad of ['', null, undefined, 0, 42, false]) {
    assert.equal(turu(ad), null, String(ad));
  }
});

test('turu: POSIX ve Windows yollarında uzantı okunur', () => {
  assert.equal(turu('/Users/kullanici/Videolar/tatil.mp4'), 'video');
  assert.equal(turu('C:\\Users\\kullanici\\Videolar\\tatil.mp4'), 'video');
  assert.equal(turu('D:/medya/çekim/foto.jpeg'), 'gorsel');
  assert.equal(turu('\\\\sunucu\\paylasim\\ses.flac'), 'ses');
  assert.equal(turu('C:\\Users\\kullanici\\uzantisiz'), null);
});

test('gerekirMi: görsel eşiği kesin büyüktür (eşik-1, eşik, eşik+1, 0, -1)', () => {
  assert.equal(gerekirMi('foto.jpg', GORSEL_ESIK - 1), false);
  assert.equal(gerekirMi('foto.jpg', GORSEL_ESIK), false);
  assert.equal(gerekirMi('foto.jpg', GORSEL_ESIK + 1), true);
  assert.equal(gerekirMi('foto.jpg', 0), false);
  assert.equal(gerekirMi('foto.jpg', -1), false);
});

test('gerekirMi: heic/tif/tiff/bmp boyuttan bağımsız her zaman çevrilir', () => {
  for (const ad of ['foto.heic', 'foto.HEIF', 'foto.tif', 'foto.TIFF', 'foto.bmp']) {
    assert.equal(gerekirMi(ad, 0), true, ad);
    assert.equal(gerekirMi(ad, -1), true, ad);
    assert.equal(gerekirMi(ad, GORSEL_ESIK - 1), true, ad);
  }
});

test('gerekirMi: video ve ses akış eşiğinde kesin büyüktür', () => {
  for (const ad of ['klip.mp4', 'klip.MOV', 'ses.mp3', 'ses.FLAC']) {
    assert.equal(gerekirMi(ad, AKIS_ESIK - 1), false, ad);
    assert.equal(gerekirMi(ad, AKIS_ESIK), false, ad);
    assert.equal(gerekirMi(ad, AKIS_ESIK + 1), true, ad);
    assert.equal(gerekirMi(ad, 0), false, ad);
    assert.equal(gerekirMi(ad, -1), false, ad);
  }
});

test('gerekirMi: bilinmeyen tür ve boş girdi her boyutta false', () => {
  for (const ad of ['belge.pdf', 'dosya', '', null, undefined]) {
    assert.equal(gerekirMi(ad, 0), false, String(ad));
    assert.equal(gerekirMi(ad, AKIS_ESIK + 1), false, String(ad));
  }
  assert.equal(gerekirMi('foto.jpg', null), false);
  assert.equal(gerekirMi('foto.jpg', undefined), false);
});

test('gerekirMi: Windows ve POSIX yollarında tür ve eşik aynı', () => {
  assert.equal(gerekirMi('C:\\medya\\foto.jpg', GORSEL_ESIK + 1), true);
  assert.equal(gerekirMi('/medya/foto.jpg', GORSEL_ESIK), false);
  assert.equal(gerekirMi('C:\\medya\\klip.mp4', AKIS_ESIK + 1), true);
  assert.equal(gerekirMi('/medya/klip.mp4', AKIS_ESIK), false);
});

test('hazirla: darwin dışında ve eşik altında null; sahte calistir çağrılmaz', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'foto.jpg');
    const cagrilar = [];
    const calistir = async (...a) => { cagrilar.push(a); };
    assert.equal(await hazirla(kaynak, GORSEL_ESIK, { platform: 'linux', calistir, tmp: d }), null);
    assert.equal(await hazirla(kaynak, GORSEL_ESIK, { platform: 'darwin', calistir, tmp: d }), null);
    assert.equal(await hazirla(kaynak, GORSEL_ESIK + 1, { platform: 'win32', calistir, tmp: d }), null);
    assert.equal(cagrilar.length, 0);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: görsel eşik üstü sips ile çevrilir, temizle klasörü siler', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'İstanbul Çekim.JPG', 16);
    const cagrilar = [];
    const calistir = async (komut, arg) => {
      cagrilar.push({ komut, arg });
      fs.writeFileSync(arg[arg.length - 1], Buffer.from([1, 2, 3]));
    };
    const s = await hazirla(kaynak, GORSEL_ESIK + 1, { platform: 'darwin', calistir, tmp: d });
    assert.ok(s);
    assert.equal(cagrilar.length, 1);
    assert.equal(cagrilar[0].komut, '/usr/bin/sips');
    assert.equal(s.tur, 'gorsel');
    assert.equal(s.ad, 'İstanbul Çekim.jpg');
    assert.match(s.yol, /İstanbul Çekim\.jpg$/);
    assert.ok(fs.existsSync(s.yol));
    s.temizle();
    assert.equal(fs.existsSync(path.dirname(s.yol)), false);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: heic küçük dosyada da çevrilir', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'foto.HEIC', 4);
    const calistir = async (komut, arg) => { fs.writeFileSync(arg[arg.length - 1], Buffer.from([1])); };
    const s = await hazirla(kaynak, 0, { platform: 'darwin', calistir, tmp: d });
    assert.ok(s);
    assert.equal(s.tur, 'gorsel');
    assert.match(s.yol, /foto\.jpg$/);
    s.temizle();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: çıktı üretilmezse null ve geçici klasör temizlenir', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'foto.jpg', 16);
    const calistir = async () => {};
    const s = await hazirla(kaynak, GORSEL_ESIK + 1, { platform: 'darwin', calistir, tmp: d });
    assert.equal(s, null);
    assert.equal(fs.readdirSync(d).sort().join(','), 'foto.jpg');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: ses akış eşiği üstü m4a preset ile çevrilir', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'Şarkı ıı.mp3', 16);
    const cagrilar = [];
    const calistir = async (komut, arg) => {
      cagrilar.push({ komut, arg });
      fs.writeFileSync(arg[arg.indexOf('--output') + 1], Buffer.from([9]));
    };
    const s = await hazirla(kaynak, AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d });
    assert.ok(s);
    assert.equal(s.tur, 'ses');
    assert.match(s.yol, /Şarkı ıı\.m4a$/);
    assert.equal(cagrilar[0].komut, '/usr/bin/avconvert');
    assert.ok(cagrilar[0].arg.includes('PresetAppleM4A'));
    s.temizle();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: video avconvert başarılıysa m4v döner', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'klip.MP4', 16);
    const calistir = async (komut, arg) => { fs.writeFileSync(arg[arg.indexOf('--output') + 1], Buffer.from([7])); };
    const s = await hazirla(kaynak, AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d });
    assert.ok(s);
    assert.equal(s.tur, 'video');
    assert.match(s.yol, /klip\.m4v$/);
    s.temizle();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: video çevrilemezse qlmanage kapağı görsel olarak döner', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'bozuk.mp4', 16);
    let cagri = 0;
    const calistir = async (komut, arg) => {
      cagri++;
      if (komut === '/usr/bin/avconvert') throw new Error('çevrilemedi');
      if (komut === '/usr/bin/qlmanage') fs.writeFileSync(path.join(arg[arg.indexOf('-o') + 1], 'bozuk.mp4.png'), Buffer.from([5]));
    };
    const s = await hazirla(kaynak, AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d });
    assert.ok(s);
    assert.equal(cagri, 2);
    assert.equal(s.tur, 'gorsel');
    assert.equal(s.kapak, true);
    assert.match(s.yol, /bozuk\.mp4\.png$/);
    s.temizle();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: video kapak da üretilmezse null, geçici klasör temizlenir', async () => {
  const d = gecici();
  try {
    const kaynak = sahteDosya(d, 'bozuk.mp4', 16);
    const calistir = async (komut) => { if (komut === '/usr/bin/avconvert') throw new Error('yok'); };
    const s = await hazirla(kaynak, AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d });
    assert.equal(s, null);
    assert.equal(fs.readdirSync(d).sort().join(','), 'bozuk.mp4');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('hazirla: bilinmeyen tür ve boş yol null; calistir çağrılmaz', async () => {
  const d = gecici();
  try {
    const cagrilar = [];
    const calistir = async (...a) => { cagrilar.push(a); };
    assert.equal(await hazirla(path.join(d, 'belge.pdf'), AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d }), null);
    assert.equal(await hazirla('', AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d }), null);
    assert.equal(await hazirla(null, AKIS_ESIK + 1, { platform: 'darwin', calistir, tmp: d }), null);
    assert.equal(cagrilar.length, 0);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
