// Ortak pano (sunucu/src/pano.js + mcp/ekip.js):
// - Uçtan uca şifreleme (AES-256-GCM + ekip HMAC imzası)
// - Kullanıcı yalıtımı (Orhan ↔ Sema; başkasının panosunu okuyamaz ve şifresini çözemez)
// - Metin ve küçük görsel (<= 5 MB, büyük şifreli içerik R2'de pano/<id>)
// - > 5 MB sınırı (413)
// - Son 20 geçmiş sınırı (eskiler ve R2 nesneleri silinir)
// - Telefona iletim varsayılan kapalı (telefon=0 /t/pano'da görünmez; telefon=1 görünür)
// - Mac kapalıyken de çalışma (sunucuda saklanır, Windows sonradan açılınca çeker)

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const require = createRequire(import.meta.url);
const ekip = require('../mcp/ekip.js');

const EKIP_GIZLI = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const ayar = { ekip: EKIP_GIZLI };

function sahteR2() {
  const depo = new Map();
  return {
    depo,
    async put(anahtar, veri) {
      const b = veri instanceof Uint8Array ? new Uint8Array(veri) : new Uint8Array(await new Response(veri).arrayBuffer());
      depo.set(anahtar, b);
    },
    async get(anahtar) {
      const b = depo.get(anahtar);
      if (!b) return null;
      return {
        size: b.byteLength,
        body: b,
        arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
      };
    },
    async delete(anahtar) { depo.delete(anahtar); },
    async list({ prefix = '' } = {}) {
      return { objects: [...depo.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key, uploaded: new Date() })) };
    },
  };
}

function panoPaketi({ id, cihaz, kullanici = 'yerel', tur = 'metin', mime, veri, telefon = 0, zaman = Date.now() }) {
  const sifreli = ekip.panoSifrele(ayar, veri, kullanici);
  const ust = {
    id,
    cihaz,
    kullanici,
    tur,
    mime: mime || (tur === 'gorsel' ? 'image/png' : 'text/plain'),
    boyut: sifreli.boyut,
    ozet: sifreli.ozet,
    telefon: telefon ? 1 : 0,
    zaman,
  };
  const imza = ekip.panoImzala(ayar, ust);
  return {
    ...ust,
    imza,
    sifreli: sifreli.sifreli,
    ...(telefon && tur === 'metin' ? { telefonMetin: Buffer.isBuffer(veri) ? veri.toString('utf8') : String(veri) } : {}),
  };
}

function yuvaKaydet(o, ad, yerel = 'yerel') {
  const m = o.makine(ad);
  o.ekle('INSERT INTO cihazlar (ad, platform, son, bosta, yerel) VALUES (?, ?, ?, 0, ?)', ad, 'darwin', Date.now(), yerel);
  return m;
}

describe('Ortak pano — sunucu ve uçtan uca şifreleme', () => {
  it('Mac kopyalar, Mac kapansa bile Windows sonradan açılıp şifreyi çözer', async () => {
    const o = await kullaniciOrtami({ sema: false });
    try {
      o.env.DOSYA = sahteR2();
      const mac = yuvaKaydet(o, 'Mac', 'yerel');
      const win = yuvaKaydet(o, 'Win', 'yerel');

      const paket = panoPaketi({
        id: '0123456789abcdef',
        cihaz: 'Mac',
        kullanici: 'yerel',
        tur: 'metin',
        veri: 'Merhaba Mac -> Windows ortak pano!',
        zaman: 1700000001000,
      });

      const ekle = await o.istek('POST', '/pano', { anahtar: mac.anahtar, govde: paket });
      assert.equal(ekle.kod, 200);
      assert.equal(ekle.veri.id, '0123456789abcdef');

      // Canlı yayında 'pano' kaynağıyla haber gider
      const canliHaber = o.yayin.yayinlar.find(y => y.veri?.kaynak === 'pano');
      assert.ok(canliHaber, 'canlı yayın pano olayını duyurmalı');
      assert.equal(canliHaber.veri.id, '0123456789abcdef');

      // Mac artık çevrimdışı / kapalı; Windows kendi makine anahtarıyla listeyi çeker
      const liste = await o.istek('GET', '/pano?kullanici=yerel', { anahtar: win.anahtar });
      assert.equal(liste.kod, 200);
      assert.equal(liste.veri.ogeler.length, 1);
      const gelen = liste.veri.ogeler[0];
      assert.equal(ekip.panoGecerli(ayar, gelen, gelen.sifreli), true);
      const cozulen = ekip.panoCoz(ayar, gelen.sifreli, 'yerel');
      assert.equal(cozulen.toString('utf8'), 'Merhaba Mac -> Windows ortak pano!');
    } finally {
      o.kapat();
    }
  });

  it('büyük görsel (<= 5 MB) R2 üzerinden saklanır ve indirilir; > 5 MB 413 döner', async () => {
    const o = await kullaniciOrtami({ sema: false });
    try {
      const r2 = sahteR2();
      o.env.DOSYA = r2;
      const mac = yuvaKaydet(o, 'Mac', 'yerel');
      const win = yuvaKaydet(o, 'Win', 'yerel');

      // 100 KB sahte PNG (> 64 KB DOGRUDAN_SINIR, <= 5 MB)
      const gorselBayt = Buffer.alloc(100 * 1024, 0x42);
      const paket = panoPaketi({
        id: 'abcdef0123456789',
        cihaz: 'Mac',
        kullanici: 'yerel',
        tur: 'gorsel',
        mime: 'image/png',
        veri: gorselBayt,
        zaman: 1700000002000,
      });

      const ekle = await o.istek('POST', '/pano', { anahtar: mac.anahtar, govde: paket });
      assert.equal(ekle.kod, 200);
      assert.equal(r2.depo.has('pano/abcdef0123456789'), true, 'büyük şifreli içerik R2 içinde tutulmalı');

      // Liste sorgusunda sifreli sütunu null gelir, Windows /pano/:id ile indirir
      const liste = await o.istek('GET', '/pano?kullanici=yerel', { anahtar: win.anahtar });
      assert.equal(liste.veri.ogeler[0].sifreli, null);

      const detay = await o.istek('GET', '/pano/abcdef0123456789?kullanici=yerel', { anahtar: win.anahtar });
      assert.equal(detay.kod, 200);
      assert.ok(detay.veri.sifreli, 'detay ucu R2 verisini base64 döndürmeli');
      assert.equal(ekip.panoGecerli(ayar, detay.veri, detay.veri.sifreli), true);
      const cozulen = ekip.panoCoz(ayar, detay.veri.sifreli, 'yerel');
      assert.equal(Buffer.compare(cozulen, gorselBayt), 0);

      // > 5 MB reddedilmeli (413)
      const cokBuyuk = await o.istek('POST', '/pano', {
        anahtar: mac.anahtar,
        govde: {
          id: '9999999999999999',
          cihaz: 'Mac',
          kullanici: 'yerel',
          tur: 'gorsel',
          mime: 'image/png',
          boyut: 5 * 1024 * 1024 + 1,
          ozet: 'a'.repeat(64),
          imza: 'b'.repeat(64),
          sifreli: 'AAAA',
        },
      });
      assert.equal(cokBuyuk.kod, 413);
    } finally {
      o.kapat();
    }
  });

  it('son 20 sınırı: 25 öğe eklenince yalnız en yeni 20 öğe kalır', async () => {
    const o = await kullaniciOrtami({ sema: false });
    try {
      o.env.DOSYA = sahteR2();
      const mac = yuvaKaydet(o, 'Mac', 'yerel');

      for (let i = 1; i <= 25; i++) {
        const id = i.toString(16).padStart(16, '0');
        const p = panoPaketi({ id, cihaz: 'Mac', kullanici: 'yerel', veri: `oge-${i}`, zaman: 1700000000000 + i * 1000 });
        const y = await o.istek('POST', '/pano', { anahtar: mac.anahtar, govde: p });
        assert.equal(y.kod, 200);
      }

      const liste = await o.istek('GET', '/pano?kullanici=yerel', { anahtar: mac.anahtar });
      assert.equal(liste.kod, 200);
      assert.equal(liste.veri.ogeler.length, 20);
      assert.equal(liste.veri.ogeler[0].id, (25).toString(16).padStart(16, '0'));
      assert.equal(liste.veri.ogeler[19].id, (6).toString(16).padStart(16, '0'));
    } finally {
      o.kapat();
    }
  });

  it('telefona iletim varsayılan kapalıdır; yalnız telefon=1 olanlar /t/pano ucunda görünür', async () => {
    const o = await kullaniciOrtami({ sema: false });
    try {
      o.env.DOSYA = sahteR2();
      const mac = yuvaKaydet(o, 'Mac', 'yerel');
      const tel = await o.telefon('Orhan-Tel', 'yerel');

      const kapaliPaket = panoPaketi({
        id: 'aaaa000000000001',
        cihaz: 'Mac',
        kullanici: 'yerel',
        veri: 'Yalniz masaustu metni',
        telefon: 0,
        zaman: 1700000100000,
      });
      const acikPaket = panoPaketi({
        id: 'aaaa000000000002',
        cihaz: 'Mac',
        kullanici: 'yerel',
        veri: 'Telefona da giden metin',
        telefon: 1,
        zaman: 1700000200000,
      });

      await o.istek('POST', '/pano', { anahtar: mac.anahtar, govde: kapaliPaket });
      await o.istek('POST', '/pano', { anahtar: mac.anahtar, govde: acikPaket });

      const telYanit = await tel.api('GET', '/pano');
      assert.equal(telYanit.kod, 200);
      assert.equal(telYanit.veri.ogeler.length, 1);
      assert.equal(telYanit.veri.ogeler[0].id, 'aaaa000000000002');
      assert.equal(telYanit.veri.ogeler[0].metin, 'Telefona da giden metin');
    } finally {
      o.kapat();
    }
  });
});
