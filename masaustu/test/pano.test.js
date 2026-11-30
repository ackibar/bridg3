// Masaustu ortak pano (ana/pano.js ve ana/ayar.js):
// - Parola yoneticisi / gizli pano filtreleme (macOS org.nspasteboard.ConcealedType, Windows ExcludeClipboardContentFromMonitorProcessing vb.)
// - Mac <-> Windows uctan uca sifreli metin ve gorsel (<= 5 MB) esitleme, yanki onleme
// - > 5 MB reddi
// - Son 20 gecmis ve tikla-kopyala
// - panoAcik (varsayilan acik) ve panoTelefon (varsayilan kapali) ayarlari

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PanoEsitleyici, gizliPanoMu, yerelPanoOku, AZAMI_PANO_BOYUT } = require('../ana/pano');
const { ayarDeposu } = require('../ana/ayar');

const EKIP_ANAHTAR = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function sahtePano({ metin = '', gorsel = null, bicimler = [], tamponlar = {} } = {}) {
  let _metin = metin;
  let _gorsel = gorsel;
  let _bicimler = [...bicimler];
  const _tamponlar = { ...tamponlar };
  return {
    availableFormats: () => [..._bicimler],
    has: b => _bicimler.includes(b) || Boolean(_tamponlar[b]?.length),
    readBuffer: b => _tamponlar[b] || Buffer.alloc(0),
    readText: () => _metin,
    writeText: yeni => { _metin = String(yeni ?? ''); _gorsel = null; },
    readImage: () => (_gorsel
      ? { isEmpty: () => false, toPNG: () => _gorsel }
      : { isEmpty: () => true, toPNG: () => Buffer.alloc(0) }),
    writeImage: img => { _gorsel = img?._buf || (typeof img?.toPNG === 'function' ? img.toPNG() : null); _metin = ''; },
    ayarla({ metin: m, gorsel: g, bicimler: b, tamponlar: t } = {}) {
      if (m !== undefined) _metin = m;
      if (g !== undefined) _gorsel = g;
      if (b !== undefined) _bicimler = [...b];
      if (t !== undefined) {
        for (const k of Object.keys(_tamponlar)) delete _tamponlar[k];
        Object.assign(_tamponlar, t);
      }
    },
    durum: () => ({ metin: _metin, gorsel: _gorsel }),
  };
}

const sahteNativeImage = {
  createFromBuffer: buf => ({ _buf: Buffer.from(buf), isEmpty: () => !buf?.length, toPNG: () => Buffer.from(buf) }),
};

function sahteSunucu() {
  const kayitlar = [];
  const r2 = new Map();
  return {
    kayitlar,
    r2,
    istekAt: async (_ayar, yol, { yontem = 'GET', govde = null } = {}) => {
      const u = new URL(yol, 'https://kopru.deneme');
      if (yontem === 'POST' && u.pathname === '/pano') {
        const k = { ...govde };
        if (Buffer.from(k.sifreli, 'base64').length > 64 * 1024) {
          r2.set(k.id, k.sifreli);
          k.sifreli = null;
        }
        kayitlar.unshift(k);
        if (kayitlar.length > 20) kayitlar.length = 20;
        return { ok: true, id: k.id, zaman: k.zaman };
      }
      if (yontem === 'GET' && u.pathname === '/pano') {
        const kul = u.searchParams.get('kullanici') || 'yerel';
        return {
          simdi: Date.now(),
          ogeler: kayitlar.filter(x => (x.kullanici || 'yerel') === kul).slice(0, 20).map(x => ({ ...x })),
        };
      }
      if (yontem === 'GET' && u.pathname.startsWith('/pano/')) {
        const id = decodeURIComponent(u.pathname.slice(6));
        const bul = kayitlar.find(x => x.id === id);
        if (!bul) throw new Error('bulunamadi');
        return { ...bul, sifreli: bul.sifreli || r2.get(id) || null };
      }
      if (yontem === 'POST' && u.pathname === '/pano/temizle') {
        const kul = govde?.kullanici || 'yerel';
        for (let i = kayitlar.length - 1; i >= 0; i--) {
          if ((kayitlar[i].kullanici || 'yerel') === kul) kayitlar.splice(i, 1);
        }
        return { ok: true };
      }
      throw new Error(`beklenmeyen istek: ${yontem} ${yol}`);
    },
  };
}

test('parola yoneticisi ve gizli pano bicimleri asla okunmaz ve iletilmez', async () => {
  // 1. macOS NSPasteboard ConcealedType
  const macGizli = sahtePano({
    metin: 'CokGizliParola123!',
    bicimler: ['public.utf8-plain-text', 'org.nspasteboard.ConcealedType'],
  });
  assert.equal(gizliPanoMu(macGizli), true);
  assert.deepEqual(yerelPanoOku(macGizli), { gizli: true });

  // 2. Windows ExcludeClipboardContentFromMonitorProcessing (bicim veya tampon)
  const winGizli = sahtePano({
    metin: 'WindowsBitwardenParola!',
    tamponlar: { ExcludeClipboardContentFromMonitorProcessing: Buffer.from([1, 0, 0, 0]) },
  });
  assert.equal(gizliPanoMu(winGizli), true);
  assert.deepEqual(yerelPanoOku(winGizli), { gizli: true });

  // 3. Windows CanIncludeInClipboardHistory = 0 (DWORD 0)
  const winGecmisKapali = sahtePano({
    metin: 'GizliKopya',
    tamponlar: { CanIncludeInClipboardHistory: Buffer.from([0, 0, 0, 0]) },
  });
  assert.equal(gizliPanoMu(winGecmisKapali), true);

  // 4. PanoEsitleyici gizli panoyu sunucuya hic gondermez
  const sunucu = sahteSunucu();
  const esitleyici = new PanoEsitleyici({
    clipboard: macGizli,
    nativeImage: sahteNativeImage,
    kopruAyar: () => ({ sunucu: 'https://kopru.deneme', anahtar: 'm'.repeat(64), cihaz: 'Mac', ekip: EKIP_ANAHTAR }),
    istekAt: sunucu.istekAt,
  });
  const sonuc = await esitleyici.yerelDenetle();
  assert.deepEqual(sonuc, { atlandi: 'gizli' });
  assert.equal(sunucu.kayitlar.length, 0);
});

test('Mac <-> Windows uctan uca sifreli metin ve gorsel esitleme, yanki onleme ve tikla-kopyala', async () => {
  const sunucu = sahteSunucu();
  const macClip = sahtePano();
  const winClip = sahtePano();
  let saat = 1700000000000;

  const mac = new PanoEsitleyici({
    clipboard: macClip,
    nativeImage: sahteNativeImage,
    kopruAyar: () => ({ sunucu: 'https://kopru.deneme', anahtar: 'm'.repeat(64), cihaz: 'Mac', ekip: EKIP_ANAHTAR }),
    istekAt: sunucu.istekAt,
    simdi: () => (saat += 1000),
  });

  const win = new PanoEsitleyici({
    clipboard: winClip,
    nativeImage: sahteNativeImage,
    kopruAyar: () => ({ sunucu: 'https://kopru.deneme', anahtar: 'w'.repeat(64), cihaz: 'Win', ekip: EKIP_ANAHTAR }),
    istekAt: sunucu.istekAt,
    simdi: () => (saat += 1000),
  });

  // 1. Mac'te metin kopyalanir
  macClip.ayarla({ metin: 'Mac uzerinden kopyalanan metin' });
  const r1 = await mac.yerelDenetle();
  assert.equal(r1.ok, true);
  assert.equal(sunucu.kayitlar.length, 1);
  // Sunucudaki veri sifrelidir, duz metin icermez
  assert.equal(sunucu.kayitlar[0].sifreli.includes('Mac uzerinden'), false);
  assert.equal(sunucu.kayitlar[0].telefon, 0, 'varsayilan olarak telefona iletilmez');

  // 2. Windows canli olayla (ya da Mac kapandiktan sonra acilista) yeniler ve panosuna yazar
  await win.uzaktanYenile();
  assert.equal(winClip.durum().metin, 'Mac uzerinden kopyalanan metin');
  assert.equal(win.liste().length, 1);

  // 3. Windows kendi panosuna yazdigi uzaktan gelen metni geri yuklemez (yanki onleme)
  const yanki = await win.yerelDenetle();
  assert.deepEqual(yanki, { atlandi: 'ayni' });
  assert.equal(sunucu.kayitlar.length, 1);

  // 4. Windows'ta 90 KB gorsel kopyalanir (R2 yolu) -> Mac alir
  const sahtePng = Buffer.alloc(90 * 1024, 0x89);
  winClip.ayarla({ metin: '', gorsel: sahtePng });
  const r2 = await win.yerelDenetle();
  assert.equal(r2.ok, true);
  assert.equal(r2.tur, 'gorsel');
  assert.equal(sunucu.r2.has(r2.id), true);

  await mac.uzaktanYenile();
  assert.equal(Buffer.compare(macClip.durum().gorsel, sahtePng), 0);
  assert.equal(mac.liste().length, 2);

  // 5. Gecmis listesinden tikla-kopyala ile ilk metin yeniden panoya kopyalanir
  const kopya = mac.kopyala(r1.id);
  assert.equal(kopya.ok, true);
  assert.equal(macClip.durum().metin, 'Mac uzerinden kopyalanan metin');
  // Tikla-kopyala sonrasi gereksiz yeniden yukleme yapmaz
  assert.deepEqual(await mac.yerelDenetle(), { atlandi: 'ayni' });
});

test('5 MB ustu pano icerigi reddedilir, panoAcik ve panoTelefon ayarlari uygulanir', async () => {
  const sunucu = sahteSunucu();
  const clip = sahtePano({ gorsel: Buffer.alloc(AZAMI_PANO_BOYUT + 10, 1) });
  let ayarDurumu = { panoAcik: true, panoTelefon: false };
  let saat = 1700000000000;

  const esitleyici = new PanoEsitleyici({
    clipboard: clip,
    nativeImage: sahteNativeImage,
    kopruAyar: () => ({ sunucu: 'https://kopru.deneme', anahtar: 'm'.repeat(64), cihaz: 'Mac', ekip: EKIP_ANAHTAR }),
    ayarOku: () => ayarDurumu,
    istekAt: sunucu.istekAt,
    simdi: () => saat,
  });

  // > 5 MB gorsel atlanir
  const buyuk = await esitleyici.yerelDenetle();
  assert.equal(buyuk.atlandi, 'buyuk');
  assert.equal(sunucu.kayitlar.length, 0);

  // panoAcik: false iken kopyalanan metin gonderilmez (ayar 10 sn önbellekte)
  ayarDurumu = { panoAcik: false, panoTelefon: false };
  saat += 10000;
  clip.ayarla({ gorsel: null, metin: 'Esitleme kapaliyken kopyalandi' });
  assert.deepEqual(await esitleyici.yerelDenetle(), { atlandi: 'kapali' });
  assert.equal(sunucu.kayitlar.length, 0);

  // panoAcik: true ve panoTelefon: true iken telefon=1 ve telefonMetin gonderilir
  ayarDurumu = { panoAcik: true, panoTelefon: true };
  saat += 10000;
  clip.ayarla({ metin: 'Telefona da gidecek metin' });
  const gonderilen = await esitleyici.yerelDenetle();
  assert.equal(gonderilen.ok, true);
  assert.equal(sunucu.kayitlar[0].telefon, 1);
  assert.equal(sunucu.kayitlar[0].telefonMetin, 'Telefona da gidecek metin');

  // ayar.js kalicilik testi
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'pano-ayar-'));
  const depo = ayarDeposu({
    yol: () => path.join(gecici, 'ayar.json'),
    varsayilan: { panoAcik: true, panoTelefon: false },
  });
  assert.equal(depo.al().panoAcik, true);
  assert.equal(depo.al().panoTelefon, false);
  depo.guncelle({ panoAcik: false, panoTelefon: true });
  assert.equal(depo.al().panoAcik, false);
  assert.equal(depo.al().panoTelefon, true);
});

test('pano: kapalıyken/ kilitliyken zamanlayıcı hiç kurulmaz; açılınca ve kilit açılınca yeniden kurulur', async () => {
  let ayar = { panoAcik: false, panoTelefon: false };
  let kilitli = false;
  let istek = 0;
  const zamanlayicilar = [];
  const esitleyici = new PanoEsitleyici({
    clipboard: sahtePano({ metin: 'kapalıyken okunmamalı' }),
    nativeImage: sahteNativeImage,
    kopruAyar: () => ({ sunucu: 'https://kopru.deneme', anahtar: 'm'.repeat(64), cihaz: 'Mac', ekip: EKIP_ANAHTAR }),
    ayarOku: () => ayar,
    kilitliMi: () => kilitli,
    istekAt: async () => { istek++; return []; },
    zamanla: (f, ms) => { const t = { f, ms }; zamanlayicilar.push(t); return t; },
    iptal: t => { t.iptal = true; },
  });

  // panoAcik: false → hiç zamanlayıcı ve sunucu isteği yok.
  esitleyici.baslat();
  assert.equal(zamanlayicilar.length, 0);
  assert.equal(istek, 0);
  assert.deepEqual(await esitleyici.uzaktanYenile(), []);

  // Ayar açılınca (ana.js ayarDegisti) 2,5 sn'lik zamanlayıcı kurulur.
  ayar = { panoAcik: true, panoTelefon: false };
  esitleyici.ayarDegisti();
  assert.equal(zamanlayicilar.length, 1);
  assert.equal(zamanlayicilar[0].ms, 2500);
  await new Promise(r => setImmediate(r));
  assert.equal(istek, 1, 'açılınca uzak pano bir kez okunur');

  // Kilit kapanınca zamanlayıcı iptal edilir; açılınca yeniden kurulur.
  kilitli = true;
  esitleyici.kilitDegisti();
  assert.equal(zamanlayicilar[0].iptal, true);
  assert.equal(esitleyici._sayac, null);
  esitleyici.baslat();
  assert.equal(zamanlayicilar.length, 1, 'kilitliyken yeniden kurulmaz');

  kilitli = false;
  esitleyici.kilitDegisti();
  assert.equal(zamanlayicilar.length, 2);
  assert.equal(zamanlayicilar[1].iptal, undefined);
  await new Promise(r => setImmediate(r));
  assert.equal(istek, 2, 'kilit açılınca bir tur atılır');
});

test('pano: görsel değişmediğinde her turda yeniden toPNG() sıkıştırması yapılmaz', async () => {
  let pngSayisi = 0;
  let bmp = Buffer.from([1, 2, 3, 4]);
  const clipboard = {
    availableFormats: () => ['image/png'],
    readImage: () => ({
      isEmpty: () => false,
      getSize: () => ({ width: 1, height: 1 }),
      toBitmap: () => bmp,
      toPNG: () => { pngSayisi++; return Buffer.concat([Buffer.from('PNG:'), bmp]); },
    }),
    readText: () => '',
  };
  const onbellek = { bmpOzet: null, sonuc: null };
  const ilk = yerelPanoOku(clipboard, onbellek);
  assert.equal(pngSayisi, 1);
  assert.equal(ilk.tur, 'gorsel');
  const ikinci = yerelPanoOku(clipboard, onbellek);
  const ucuncu = yerelPanoOku(clipboard, onbellek);
  assert.equal(pngSayisi, 1, 'aynı bitmap için toPNG tekrar çağrılmaz');
  assert.equal(ikinci.ozet, ilk.ozet);
  assert.equal(ucuncu.ozet, ilk.ozet);
  bmp = Buffer.from([5, 6, 7, 8]);
  const yeni = yerelPanoOku(clipboard, onbellek);
  assert.equal(pngSayisi, 2, 'görsel değişince toPNG yeniden çağrılır');
  assert.notEqual(yeni.ozet, ilk.ozet);
});
